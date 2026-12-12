import type pino from "pino";
import type { SessionDelivery } from "../owned-subscriptions/index.js";
import { isAbsolute } from "node:path";
import { getErrorMessage } from "@pimi/protocol/error-utils";
import { getForgeDefinitionOrNeutral } from "@pimi/protocol/forge-manifest";
import { validateBranchSlug } from "@pimi/protocol/branch-slug";
import type {
  BranchSuggestionsRequest,
  CheckoutCommitsListRequest,
  CheckoutCommitFileDiffRequest,
  CheckoutBlameRequest,
  CheckoutFileGetBaseRequest,
  CheckoutNestedRefreshRequest,
  CheckoutNestedSetWatchedRootsRequest,
  CheckoutNestedSubscribeChangesRequest,
  CheckoutRefreshRequest,
  CheckoutRenameBranchRequest,
  CheckoutStatusRequest,
  SessionInboundMessage,
  SessionOutboundMessage,
  SubscribeCheckoutDiffRequest,
  UnsubscribeCheckoutDiffRequest,
  ValidateBranchRequest,
} from "../../messages.js";
import type {
  CheckoutDiffSnapshotPayload,
  CheckoutDiffListener,
  CheckoutDiffSubscription,
  CheckoutDiffSubscriptionRequest,
} from "../../checkout-diff-manager.js";
import { toCheckoutError } from "../../checkout-git-utils.js";
import {
  discoverNestedRepositories,
  type NestedChangesService,
  type NestedChangesSubscription,
  type NestedChangesUpdate,
} from "../../checkout/nested-changes.js";
import { readFileBase } from "../../checkout/file-base.js";
import {
  buildCheckoutPrStatusPayloadFromSnapshot,
  buildCheckoutStatusPayloadFromSnapshot,
} from "../../checkout/status-projection.js";
import type {
  WorkspaceGitRuntimeSnapshot,
  WorkspaceGitService,
  WorkspaceGitSnapshotOptions,
} from "../../workspace-git-service.js";
import { assertSafeGitRef } from "../../worktree-session.js";
import type { GitMutationService } from "../git-mutation/git-mutation-service.js";
import type {
  ForgeAuthState,
  ForgeService,
  PullRequestTimelineItem,
} from "../../../services/forge-service.js";
import {
  commitChanges,
  createPullRequest,
  discardChanges,
  forgeAuthStateFromError,
  isForgeAuthError,
  mergeFromBase,
  mergeToBase,
  pullCurrentBranch,
  pushCurrentBranch,
  listCheckoutCommits,
  getCommitFileDiff,
} from "../../../utils/checkout-git.js";
import { runGitCommand } from "../../../utils/run-git-command.js";
import { getLineBlame } from "../../../utils/git-blame.js";
import { expandTilde } from "../../../utils/path.js";
import type { GitMetadataGenerator } from "./git-metadata-generator.js";

/**
 * The collaborators a checkout command reaches that are NOT part of the checkout
 * domain and stay owned by the Session shell: client emit, workspace-update
 * emission, the git branch-snapshot notifier, and the current-branch rename
 * primitive. CheckoutSession orchestrates them but does not own them. The
 * git-mutation primitives it performs (switch branch, force snapshot refresh) are
 * injected separately as `gitMutation`, since they are shared with worktree and
 * workspace creation.
 */
export interface CheckoutSessionHost {
  emit(msg: SessionOutboundMessage): void;
  emitWorkspaceUpdateForCwd(cwd: string): Promise<void>;
  handleWorkspaceGitBranchSnapshot(cwd: string, branchName: string | null): void;
  renameCurrentBranch(
    cwd: string,
    branch: string,
  ): Promise<{ previousBranch: string | null; currentBranch: string | null }>;
}

type CurrentWorkspacePullRequest = NonNullable<
  WorkspaceGitRuntimeSnapshot["forge"]["pullRequest"]
> & {
  number: number;
};

class NoResolvedForgeServiceError extends Error {
  readonly authState = "no_remote" satisfies ForgeAuthState;

  constructor(cwd: string) {
    super(`No supported forge remote is configured for ${cwd}`);
    this.name = "NoResolvedForgeServiceError";
  }
}

/**
 * The slice of CheckoutDiffManager that CheckoutSession needs: open a live diff
 * subscription, and nudge open subscriptions to recompute after a mutation. The
 * real CheckoutDiffManager satisfies this structurally; tests supply a fake.
 */
export interface CheckoutDiffSubscriber {
  read(
    params: Omit<CheckoutDiffSubscriptionRequest, "signal">,
  ): Promise<CheckoutDiffSnapshotPayload>;
  subscribe(
    params: CheckoutDiffSubscriptionRequest,
    listener: CheckoutDiffListener,
  ): Promise<CheckoutDiffSubscription>;
  scheduleRefreshForCwd(cwd: string): void;
}

export interface CheckoutSessionOptions {
  host: CheckoutSessionHost;
  gitMutation: Pick<GitMutationService, "checkoutExistingBranch" | "notifyGitMutation">;
  workspaceGitService: WorkspaceGitService;
  checkoutDiffManager: CheckoutDiffSubscriber;
  nestedChanges: NestedChangesService;
  gitMetadataGenerator: GitMetadataGenerator;
  pimiHome: string;
  worktreesRoot: string | undefined;
  logger: pino.Logger;
}

/**
 * A client's checkout view, both sides: the read & live-stream side (status
 * queries, branch validation/suggestions, manual refresh, live git-diff and
 * checkout-status subscriptions) and the command side (switch/rename/commit/
 * merge/pull/push/stash and the GitHub-PR operations).
 *
 * Command operations keep the live diff in sync by calling scheduleDiffRefresh()
 * and refresh the workspace git snapshot through gitMutation.notifyGitMutation(); the
 * workspace git observer streams branch changes through emitStatusUpdate().
 */
/** A relative or empty folder would resolve against the daemon's own working directory. */
function assertAbsoluteFolder(cwd: string): void {
  if (!isAbsolute(cwd)) throw new Error(`Folder must be an absolute path: "${cwd}"`);
}

export class CheckoutSession {
  private static readonly PIMI_STASH_PREFIX = "pimi-auto-stash:";

  private readonly host: CheckoutSessionHost;
  private readonly gitMutation: Pick<
    GitMutationService,
    "checkoutExistingBranch" | "notifyGitMutation"
  >;
  private readonly workspaceGitService: WorkspaceGitService;
  private readonly checkoutDiffManager: CheckoutDiffSubscriber;
  private readonly nestedChanges: NestedChangesService;
  private readonly nestedChangesSubscriptions = new Map<string, NestedChangesSubscription>();
  private readonly gitMetadataGenerator: GitMetadataGenerator;
  private readonly pimiHome: string;
  private readonly worktreesRoot: string | undefined;
  private readonly logger: pino.Logger;
  private readonly statusUpdateFingerprints = new Map<string, string>();

  constructor(options: CheckoutSessionOptions) {
    this.host = options.host;
    this.gitMutation = options.gitMutation;
    this.workspaceGitService = options.workspaceGitService;
    this.checkoutDiffManager = options.checkoutDiffManager;
    this.nestedChanges = options.nestedChanges;
    this.gitMetadataGenerator = options.gitMetadataGenerator;
    this.pimiHome = options.pimiHome;
    this.worktreesRoot = options.worktreesRoot;
    this.logger = options.logger;
  }

  private async resolveForgeService(
    cwd: string,
  ): Promise<{ forge: string; service: ForgeService } | null> {
    const resolution = await this.workspaceGitService.resolveForge(cwd);
    if (!resolution) {
      return null;
    }
    return { forge: resolution.forge, service: resolution.service };
  }

  private async requireForgeService(
    cwd: string,
  ): Promise<{ forge: string; service: ForgeService }> {
    const resolution = await this.resolveForgeService(cwd);
    if (!resolution) {
      throw new NoResolvedForgeServiceError(cwd);
    }
    return resolution;
  }

  private async resolveForgeIdForError(cwd: string): Promise<string> {
    try {
      return (await this.workspaceGitService.resolveForge(cwd))?.forge ?? "github";
    } catch {
      return "github";
    }
  }

  private async resolveAuthStateForError(cwd: string, error: unknown): Promise<ForgeAuthState> {
    if (error instanceof NoResolvedForgeServiceError) {
      return error.authState;
    }
    try {
      return (await this.workspaceGitService.resolveForge(cwd)) ? "error" : "no_remote";
    } catch {
      return "error";
    }
  }

  /**
   * Combines resolveForgeIdForError + resolveAuthStateForError into a single
   * resolveForge(cwd) call for the (common) case where the failure isn't a
   * NoResolvedForgeServiceError — both helpers otherwise resolve the same cwd
   * independently in the same error path.
   */
  private async resolveForgeContextForError(
    cwd: string,
    error: unknown,
  ): Promise<{ forge: string; authState: ForgeAuthState }> {
    if (error instanceof NoResolvedForgeServiceError) {
      return { forge: await this.resolveForgeIdForError(cwd), authState: error.authState };
    }
    try {
      const resolution = await this.workspaceGitService.resolveForge(cwd);
      return {
        forge: resolution?.forge ?? "github",
        authState: resolution ? "error" : "no_remote",
      };
    } catch {
      return { forge: "github", authState: "error" };
    }
  }

  async handleStatusRequest(msg: CheckoutStatusRequest): Promise<void> {
    const { cwd, requestId } = msg;
    const resolvedCwd = expandTilde(cwd);

    try {
      // The status payload carries no forge data, so it must not wait for the forge lookup.
      const snapshot = await this.workspaceGitService.getLocalSnapshot(resolvedCwd);
      this.host.emit({
        type: "checkout_status_response",
        payload: buildCheckoutStatusPayloadFromSnapshot({
          cwd,
          requestId,
          snapshot,
        }),
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_status_response",
        payload: {
          cwd,
          isGit: false,
          repoRoot: null,
          currentBranch: null,
          isDirty: null,
          baseRef: null,
          aheadBehind: null,
          aheadOfOrigin: null,
          behindOfOrigin: null,
          hasRemote: false,
          remoteUrl: null,
          isPimiOwnedWorktree: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCommitsListRequest(msg: CheckoutCommitsListRequest): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      const { baseRef, commits } = await listCheckoutCommits({
        cwd: expandTilde(cwd),
        context: { pimiHome: this.pimiHome, worktreesRoot: this.worktreesRoot },
      });
      this.host.emit({
        type: "checkout.commits.list.response",
        payload: { cwd, baseRef, commits, error: null, requestId },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.commits.list.response",
        payload: { cwd, baseRef: null, commits: [], error: toCheckoutError(error), requestId },
      });
    }
  }

  async handleCommitFileDiffRequest(
    msg: CheckoutCommitFileDiffRequest,
    signal: AbortSignal,
  ): Promise<void> {
    const { cwd, sha, path, requestId } = msg;

    try {
      assertSafeGitRef(sha, "commit");
      if (path.length === 0 || isAbsolute(path) || path.split(/[\\/]/).includes("..")) {
        throw new Error(`Invalid path: ${path}`);
      }
      const file = await getCommitFileDiff({ cwd: expandTilde(cwd), sha, path, signal });
      this.host.emit({
        type: "checkout.commits.file_diff.response",
        payload: { cwd, sha, path, file, error: null, requestId },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.commits.file_diff.response",
        payload: { cwd, sha, path, file: null, error: toCheckoutError(error), requestId },
      });
    }
  }

  async handleBlameRequest(msg: CheckoutBlameRequest, signal: AbortSignal): Promise<void> {
    try {
      const result = await getLineBlame({ ...msg, cwd: expandTilde(msg.cwd), signal });
      if (signal.aborted) return;
      this.host.emit({
        type: "checkout.blame.response",
        payload: { result, requestId: msg.requestId },
      });
    } catch (error) {
      if (signal.aborted) return;
      this.logger.debug({ err: error }, "Editor line blame unavailable");
      this.host.emit({
        type: "checkout.blame.response",
        payload: { result: { status: "unavailable" }, requestId: msg.requestId },
      });
    }
  }

  async handleValidateBranchRequest(msg: ValidateBranchRequest): Promise<void> {
    const { cwd, branchName, requestId } = msg;

    try {
      const resolvedCwd = expandTilde(cwd);
      assertSafeGitRef(branchName, "branch");

      const resolution = await this.workspaceGitService.validateBranchRef(resolvedCwd, branchName);
      switch (resolution.kind) {
        case "local":
          this.host.emit({
            type: "validate_branch_response",
            payload: {
              exists: true,
              resolvedRef: resolution.name,
              isRemote: false,
              error: null,
              requestId,
            },
          });
          return;
        case "remote-only":
          this.host.emit({
            type: "validate_branch_response",
            payload: {
              exists: true,
              resolvedRef: resolution.remoteRef,
              isRemote: true,
              error: null,
              requestId,
            },
          });
          return;
        case "not-found":
          this.host.emit({
            type: "validate_branch_response",
            payload: {
              exists: false,
              resolvedRef: null,
              isRemote: false,
              error: null,
              requestId,
            },
          });
          return;
        default: {
          const exhaustiveCheck: never = resolution;
          throw new Error(`Unhandled branch resolution: ${getErrorMessage(exhaustiveCheck)}`);
        }
      }
    } catch (error) {
      this.host.emit({
        type: "validate_branch_response",
        payload: {
          exists: false,
          resolvedRef: null,
          isRemote: false,
          error: error instanceof Error ? error.message : String(error),
          requestId,
        },
      });
    }
  }

  async handleBranchSuggestionsRequest(msg: BranchSuggestionsRequest): Promise<void> {
    const { cwd, query, limit, refMode, requestId } = msg;

    try {
      const resolvedCwd = expandTilde(cwd);
      const branchDetails = await this.workspaceGitService.suggestBranchesForCwd(resolvedCwd, {
        query,
        limit,
        refMode,
      });
      this.host.emit({
        type: "branch_suggestions_response",
        payload: {
          branches: branchDetails.map((branch) => branch.name),
          branchDetails,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "branch_suggestions_response",
        payload: {
          branches: [],
          branchDetails: [],
          error: error instanceof Error ? error.message : String(error),
          requestId,
        },
      });
    }
  }

  async handleReadDiffRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout.diff.get.request" }>,
  ): Promise<void> {
    const snapshot = await this.checkoutDiffManager.read({
      cwd: expandTilde(msg.cwd),
      compare: msg.compare,
    });
    this.host.emit({
      type: "checkout.diff.get.response",
      payload: { ...snapshot, requestId: msg.requestId },
    });
  }

  /**
   * Lists the Git checkouts inside a folder, most recently used first, without running Git or
   * watching them.
   */
  async handleListNestedCheckoutsRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout.nested.list.request" }>,
  ): Promise<void> {
    const cwd = expandTilde(msg.cwd);
    let checkouts: string[] = [];
    let truncated = false;
    let error: string | null = null;
    try {
      assertAbsoluteFolder(cwd);
      const discovery = await discoverNestedRepositories(cwd, { depth: msg.depth });
      checkouts = discovery.repositories.map((repository) => repository.root);
      truncated = discovery.truncated;
    } catch (err) {
      error = getErrorMessage(err);
    }
    this.host.emit({
      type: "checkout.nested.list.response",
      payload: { cwd, checkouts, truncated, error, requestId: msg.requestId },
    });
  }

  /**
   * Streams the changes of every repository inside a folder: the response carries the repositories
   * (statuses still pending), `checkout.nested.changes.update` messages carry each result.
   * Released through the generic `subscription.release.request`.
   */
  async handleNestedChangesSubscribeRequest(
    msg: CheckoutNestedSubscribeChangesRequest,
    ownership: SessionDelivery,
  ): Promise<void> {
    let bootstrap: Promise<NestedChangesSubscription> | undefined;
    const owner = ownership.begin("nested-changes", async () => {
      this.nestedChangesSubscriptions.delete(owner.id);
      await bootstrap?.then(
        (subscription) => subscription.unsubscribe(),
        () => undefined,
      );
    });
    let ready = false;
    const pending: NestedChangesUpdate[] = [];
    const emitUpdate = (update: NestedChangesUpdate) =>
      owner.emit({
        type: "checkout.nested.changes.update",
        payload: { subscriptionId: owner.id, ...update },
      });
    const cwd = expandTilde(msg.cwd);
    try {
      assertAbsoluteFolder(cwd);
      bootstrap = this.nestedChanges.subscribe(
        cwd,
        { depth: msg.depth, signal: owner.signal },
        (update) => {
          if (owner.signal.aborted) return;
          if (ready) emitUpdate(update);
          else pending.push(update);
        },
      );
      const subscription = await bootstrap;
      if (owner.signal.aborted) {
        await subscription.unsubscribe();
        return;
      }
      this.nestedChangesSubscriptions.set(owner.id, subscription);
      this.host.emit({
        type: "checkout.nested.subscribe_changes.response",
        payload: {
          subscriptionId: owner.id,
          cwd,
          repositories: subscription.initial.repositories,
          truncated: subscription.initial.truncated,
          error: null,
          requestId: msg.requestId,
        },
      });
      ready = true;
      for (const update of pending) emitUpdate(update);
    } catch (error) {
      await owner.release();
      this.host.emit({
        type: "checkout.nested.subscribe_changes.response",
        payload: {
          subscriptionId: owner.id,
          cwd,
          repositories: [],
          truncated: false,
          error: getErrorMessage(error),
          requestId: msg.requestId,
        },
      });
    }
  }

  /** A file's content at HEAD, the base the editor diffs its buffer against. */
  async handleFileGetBaseRequest(msg: CheckoutFileGetBaseRequest): Promise<void> {
    const cwd = expandTilde(msg.cwd);
    try {
      const base = await readFileBase({ cwd, path: msg.path });
      this.host.emit({
        type: "checkout.file.get_base.response",
        payload: {
          cwd,
          path: msg.path,
          status: base.status,
          content: base.content,
          error: null,
          requestId: msg.requestId,
        },
      });
    } catch (err) {
      this.host.emit({
        type: "checkout.file.get_base.response",
        payload: {
          cwd,
          path: msg.path,
          status: "missing",
          content: null,
          error: getErrorMessage(err),
          requestId: msg.requestId,
        },
      });
    }
  }

  async handleNestedChangesRefreshRequest(msg: CheckoutNestedRefreshRequest): Promise<void> {
    const subscription = this.nestedChangesSubscriptions.get(msg.subscriptionId);
    let error: string | null = null;
    if (!subscription) {
      error = `Unknown nested changes subscription ${msg.subscriptionId}`;
    } else {
      try {
        await subscription.refresh(msg.root);
      } catch (err) {
        error = getErrorMessage(err);
      }
    }
    this.host.emit({
      type: "checkout.nested.refresh.response",
      payload: { error, requestId: msg.requestId },
    });
  }

  async handleNestedChangesSetWatchedRootsRequest(
    msg: CheckoutNestedSetWatchedRootsRequest,
  ): Promise<void> {
    const subscription = this.nestedChangesSubscriptions.get(msg.subscriptionId);
    let watched: string[] = [];
    let error: string | null = null;
    if (!subscription) {
      error = `Unknown nested changes subscription ${msg.subscriptionId}`;
    } else {
      try {
        watched = await subscription.setWatchedRoots(msg.roots);
      } catch (err) {
        error = getErrorMessage(err);
      }
    }
    this.host.emit({
      type: "checkout.nested.set_watched_roots.response",
      payload: { watched, error, requestId: msg.requestId },
    });
  }

  async handleSubscribeDiffRequest(
    msg: SubscribeCheckoutDiffRequest,
    ownership: SessionDelivery,
  ): Promise<void> {
    let bootstrap: Promise<CheckoutDiffSubscription> | undefined;
    const owner = ownership.begin("diffs", async () => {
      await bootstrap?.then(
        (subscription) => subscription.unsubscribe(),
        () => undefined,
      );
    });
    let ready = false;
    // Updates that arrive before the response is sent; a property, so the closure's writes stay visible below.
    const early: {
      pending: { snapshot: CheckoutDiffSnapshotPayload; fingerprint: string } | null;
    } = { pending: null };
    const emitSnapshot = (snapshot: CheckoutDiffSnapshotPayload) =>
      owner.emit({
        type: "checkout_diff_update",
        payload: { ...snapshot, subscriptionId: owner.id },
      });
    try {
      bootstrap = this.checkoutDiffManager.subscribe(
        { cwd: expandTilde(msg.cwd), compare: msg.compare, signal: owner.signal },
        (snapshot, fingerprint) => {
          if (owner.signal.aborted) return;
          if (ready) emitSnapshot(snapshot);
          else early.pending = { snapshot, fingerprint };
        },
      );
      const subscription = await bootstrap;
      if (owner.signal.aborted) {
        subscription.unsubscribe();
        return;
      }
      this.host.emit({
        type: "subscribe_checkout_diff_response",
        payload: {
          ...subscription.initial,
          subscriptionId: owner.id,
          requestId: msg.requestId,
        },
      });
      ready = true;
      // A refresh that finished while the subscription opened is the initial snapshot again
      // unless the tree changed since; sending it twice costs a second multi-megabyte frame.
      const { pending } = early;
      if (pending && pending.fingerprint !== subscription.initialFingerprint) {
        emitSnapshot(pending.snapshot);
      }
    } catch (error) {
      await owner.release();
      throw error;
    }
  }

  async handleUnsubscribeDiffRequest(
    msg: UnsubscribeCheckoutDiffRequest,
    ownership: SessionDelivery,
  ): Promise<void> {
    await ownership.release(msg.subscriptionId);
  }

  async handleRefreshRequest(msg: CheckoutRefreshRequest): Promise<void> {
    const { cwd, requestId } = msg;
    const resolvedCwd = expandTilde(cwd);

    try {
      (await this.resolveForgeService(resolvedCwd))?.service.invalidate({ cwd: resolvedCwd });
      await this.workspaceGitService.getSnapshot(resolvedCwd, {
        force: true,
        includeForge: true,
        reason: "manual-refresh",
      });
      this.checkoutDiffManager.scheduleRefreshForCwd(resolvedCwd);
      this.host.emit({
        type: "checkout.refresh.response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.refresh.response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  emitStatusUpdate(cwd: string, snapshot: WorkspaceGitRuntimeSnapshot): void {
    try {
      const requestId = `subscription:${cwd}`;
      const payload = {
        ...buildCheckoutStatusPayloadFromSnapshot({
          cwd,
          requestId,
          snapshot,
        }),
        prStatus: buildCheckoutPrStatusPayloadFromSnapshot({
          cwd,
          requestId,
          snapshot,
        }),
      };
      const fingerprint = JSON.stringify(payload);
      if (this.statusUpdateFingerprints.get(cwd) === fingerprint) return;
      this.statusUpdateFingerprints.set(cwd, fingerprint);
      this.host.emit({
        type: "checkout_status_update",
        payload,
      });
    } catch (error) {
      this.logger.warn({ err: error, cwd }, "Failed to emit workspace checkout status update");
    }
  }

  /**
   * Notify the live diff subscriptions that the working tree at `cwd` changed.
   * Called by the command handlers below after they mutate the repository.
   */
  private scheduleDiffRefresh(cwd: string): void {
    this.checkoutDiffManager.scheduleRefreshForCwd(cwd);
  }

  // ---------------------------------------------------------------------------
  // Command operations (writes) and GitHub-PR operations
  // ---------------------------------------------------------------------------

  async handleCheckoutSwitchBranchRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_switch_branch_request" }>,
  ): Promise<void> {
    const { cwd, branch, requestId } = msg;

    try {
      const checkoutResult = await this.gitMutation.checkoutExistingBranch(cwd, branch);
      this.scheduleDiffRefresh(cwd);

      // Push a workspace_update immediately so the sidebar/header reflect
      // the new branch name without waiting for the background git watcher.
      await this.host.emitWorkspaceUpdateForCwd(cwd);

      this.host.emit({
        type: "checkout_switch_branch_response",
        payload: {
          cwd,
          success: true,
          branch,
          source: checkoutResult.source,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_switch_branch_response",
        payload: {
          cwd,
          success: false,
          branch,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutRenameBranchRequest(msg: CheckoutRenameBranchRequest): Promise<void> {
    const { cwd, branch, requestId } = msg;
    const validation = validateBranchSlug(branch);

    if (!validation.valid) {
      this.host.emit({
        type: "checkout.rename_branch.response",
        payload: {
          cwd,
          success: false,
          currentBranch: null,
          error: toCheckoutError(new Error(validation.error ?? "Invalid branch name")),
          requestId,
        },
      });
      return;
    }

    try {
      const result = await this.host.renameCurrentBranch(cwd, branch);
      await this.gitMutation.notifyGitMutation(cwd, "rename-branch", { invalidateForge: true });
      this.scheduleDiffRefresh(cwd);
      this.host.handleWorkspaceGitBranchSnapshot(cwd, result.currentBranch);

      // Branch is a git fact derived per-descriptor from each workspace's own
      // live git snapshot (id → cwd); the reconciliation pass re-persists the
      // `branch` field per workspace from its own cwd. No cwd → ids fan-out here.

      // Push a workspace_update immediately so the sidebar/header reflect
      // the new branch name without waiting for the background git watcher.
      await this.host.emitWorkspaceUpdateForCwd(cwd);

      this.host.emit({
        type: "checkout.rename_branch.response",
        payload: {
          cwd,
          success: true,
          currentBranch: result.currentBranch,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.rename_branch.response",
        payload: {
          cwd,
          success: false,
          currentBranch: null,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutDiscardChangesRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout.discard_changes.request" }>,
  ): Promise<void> {
    const { cwd, paths, requestId } = msg;
    try {
      await discardChanges(cwd, paths);
      await this.gitMutation.notifyGitMutation(cwd, "discard-changes");
      this.scheduleDiffRefresh(cwd);
      this.host.emit({
        type: "checkout.discard_changes.response",
        payload: { cwd, success: true, error: null, requestId },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.discard_changes.response",
        payload: { cwd, success: false, error: toCheckoutError(error), requestId },
      });
    }
  }

  async handleStashSaveRequest(
    msg: Extract<SessionInboundMessage, { type: "stash_save_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;
    try {
      const branchLabel = msg.branch?.trim() ?? "";
      const message = branchLabel
        ? `${CheckoutSession.PIMI_STASH_PREFIX} ${branchLabel}`
        : `${CheckoutSession.PIMI_STASH_PREFIX} unnamed`;
      await runGitCommand(["stash", "push", "--include-untracked", "-m", message], {
        cwd,
        timeout: 120_000,
      });
      await this.gitMutation.notifyGitMutation(cwd, "stash-push");
      this.scheduleDiffRefresh(cwd);
      this.host.emit({
        type: "stash_save_response",
        payload: { cwd, success: true, error: null, requestId },
      });
    } catch (error) {
      this.host.emit({
        type: "stash_save_response",
        payload: { cwd, success: false, error: toCheckoutError(error), requestId },
      });
    }
  }

  async handleStashPopRequest(
    msg: Extract<SessionInboundMessage, { type: "stash_pop_request" }>,
  ): Promise<void> {
    const { cwd, stashIndex, requestId } = msg;
    try {
      await runGitCommand(["stash", "pop", `stash@{${stashIndex}}`], {
        cwd,
        timeout: 120_000,
      });
      await this.gitMutation.notifyGitMutation(cwd, "stash-pop");
      this.scheduleDiffRefresh(cwd);
      this.host.emit({
        type: "stash_pop_response",
        payload: { cwd, success: true, error: null, requestId },
      });
    } catch (error) {
      this.host.emit({
        type: "stash_pop_response",
        payload: { cwd, success: false, error: toCheckoutError(error), requestId },
      });
    }
  }

  async handleStashListRequest(
    msg: Extract<SessionInboundMessage, { type: "stash_list_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;
    const pimiOnly = msg.pimiOnly !== false;
    try {
      const entries = await this.workspaceGitService.listStashes(cwd, { pimiOnly });

      this.host.emit({
        type: "stash_list_response",
        payload: { cwd, entries, error: null, requestId },
      });
    } catch (error) {
      this.host.emit({
        type: "stash_list_response",
        payload: { cwd, entries: [], error: toCheckoutError(error), requestId },
      });
    }
  }

  async handleCheckoutCommitRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_commit_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      let message = msg.message?.trim() ?? "";
      if (!message) {
        message = await this.gitMetadataGenerator.generateCommitMessage(cwd);
      }
      if (!message) {
        throw new Error("Commit message is required");
      }

      await commitChanges(cwd, {
        message,
        addAll: msg.addAll ?? true,
      });
      await this.gitMutation.notifyGitMutation(cwd, "commit-changes");
      this.scheduleDiffRefresh(cwd);

      this.host.emit({
        type: "checkout_commit_response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_commit_response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutMergeRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_merge_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      const snapshot = await this.workspaceGitService.getSnapshot(cwd);
      if (!snapshot.git.isGit) {
        throw new Error(`Not a git repository: ${cwd}`);
      }

      if (msg.requireCleanTarget) {
        if (snapshot.git.isDirty) {
          throw new Error("Working directory has uncommitted changes.");
        }
      }

      let baseRef = msg.baseRef ?? snapshot.git.baseRef;
      if (!baseRef) {
        throw new Error("Base branch is required for merge");
      }
      if (baseRef.startsWith("origin/")) {
        baseRef = baseRef.slice("origin/".length);
      }

      const mutatedCwd = await mergeToBase(
        cwd,
        {
          baseRef,
          mode: msg.strategy === "squash" ? "squash" : "merge",
        },
        { pimiHome: this.pimiHome, worktreesRoot: this.worktreesRoot },
      );
      await Promise.all([
        this.gitMutation.notifyGitMutation(mutatedCwd, "merge-to-base", { invalidateForge: true }),
        ...(mutatedCwd !== cwd ? [this.gitMutation.notifyGitMutation(cwd, "merge-to-base")] : []),
      ]);
      this.scheduleDiffRefresh(cwd);

      this.host.emit({
        type: "checkout_merge_response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_merge_response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutMergeFromBaseRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_merge_from_base_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      if (msg.requireCleanTarget ?? true) {
        const snapshot = await this.workspaceGitService.getSnapshot(cwd);
        if (snapshot.git.isDirty) {
          throw new Error("Working directory has uncommitted changes.");
        }
      }

      await mergeFromBase(
        cwd,
        {
          baseRef: msg.baseRef,
          requireCleanTarget: msg.requireCleanTarget ?? true,
        },
        { pimiHome: this.pimiHome, worktreesRoot: this.worktreesRoot },
      );
      await this.gitMutation.notifyGitMutation(cwd, "merge-from-base", { invalidateForge: true });
      this.scheduleDiffRefresh(cwd);

      this.host.emit({
        type: "checkout_merge_from_base_response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_merge_from_base_response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutPullRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_pull_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      await pullCurrentBranch(cwd);
      await this.gitMutation.notifyGitMutation(cwd, "pull", { invalidateForge: true });
      this.scheduleDiffRefresh(cwd);

      this.host.emit({
        type: "checkout_pull_response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_pull_response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutPushRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_push_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      await pushCurrentBranch(cwd);
      await this.gitMutation.notifyGitMutation(cwd, "push", { invalidateForge: true });
      this.host.emit({
        type: "checkout_push_response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_push_response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutPrCreateRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_pr_create_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      let title = msg.title?.trim() ?? "";
      let body = msg.body?.trim() ?? "";

      if (!title || !body) {
        const generated = await this.gitMetadataGenerator.generatePullRequestText(cwd, msg.baseRef);
        if (!title) title = generated.title;
        if (!body) body = generated.body;
      }

      const { service } = await this.requireForgeService(cwd);
      const result = await createPullRequest(
        cwd,
        {
          title,
          body,
          base: msg.baseRef,
        },
        service,
        { pimiHome: this.pimiHome, worktreesRoot: this.worktreesRoot },
      );
      await this.gitMutation.notifyGitMutation(cwd, "create-pr", { invalidateForge: true });

      this.host.emit({
        type: "checkout_pr_create_response",
        payload: {
          cwd,
          url: result.url ?? null,
          number: result.number ?? null,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_pr_create_response",
        payload: {
          cwd,
          url: null,
          number: null,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutPrMergeRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_pr_merge_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      const pullRequest = await this.resolveCurrentPullRequest(cwd, "merge", {
        force: true,
        includeForge: true,
        reason: "merge-pr-validation",
      });
      const { service } = await this.requireForgeService(cwd);
      await service.mergePullRequest({
        cwd,
        prNumber: pullRequest.number,
        mergeMethod: msg.mergeMethod,
        status: pullRequest,
      });
      await this.gitMutation.notifyGitMutation(cwd, "merge-pr", { invalidateForge: true });

      this.host.emit({
        type: "checkout_pr_merge_response",
        payload: {
          cwd,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout_pr_merge_response",
        payload: {
          cwd,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handleCheckoutForgeSetAutoMergeRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout.forge.set_auto_merge.request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      const pullRequest = await this.resolveCurrentPullRequest(cwd, "auto-merge", {
        force: true,
        includeForge: true,
        reason: "auto-merge-validation",
      });
      const { service } = await this.requireForgeService(cwd);
      if (msg.enabled) {
        const mergeMethod = msg.mergeMethod;
        if (!mergeMethod) {
          throw new Error("mergeMethod is required when enabling auto-merge");
        }
        await service.enablePullRequestAutoMerge({
          cwd,
          prNumber: pullRequest.number,
          mergeMethod,
          status: pullRequest,
        });
      } else {
        if (msg.mergeMethod) {
          throw new Error("mergeMethod is not allowed when disabling auto-merge");
        }
        await service.disablePullRequestAutoMerge({
          cwd,
          prNumber: pullRequest.number,
          status: pullRequest,
        });
      }
      await this.gitMutation.notifyGitMutation(
        cwd,
        msg.enabled ? "enable-pr-auto-merge" : "disable-pr-auto-merge",
        {
          invalidateForge: true,
        },
      );

      this.host.emit({
        type: "checkout.forge.set_auto_merge.response",
        payload: {
          cwd,
          enabled: msg.enabled,
          success: true,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.forge.set_auto_merge.response",
        payload: {
          cwd,
          enabled: msg.enabled,
          success: false,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  private async resolveCurrentPullRequest(
    cwd: string,
    operation: "merge" | "auto-merge",
    options?: WorkspaceGitSnapshotOptions,
  ): Promise<CurrentWorkspacePullRequest> {
    const snapshot = await this.workspaceGitService.getSnapshot(cwd, options);
    const pullRequest = snapshot.forge.pullRequest;
    if (!pullRequest || typeof pullRequest.number !== "number") {
      throw new Error(`Unable to determine current change request number for ${operation}`);
    }
    return { ...pullRequest, number: pullRequest.number };
  }

  async handleCheckoutPrStatusRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout_pr_status_request" }>,
  ): Promise<void> {
    const { cwd, requestId } = msg;

    try {
      const snapshot = await this.workspaceGitService.getSnapshot(cwd);
      this.host.emit({
        type: "checkout_pr_status_response",
        payload: buildCheckoutPrStatusPayloadFromSnapshot({
          cwd,
          requestId,
          snapshot,
        }),
      });
    } catch (error) {
      const { forge, authState } = await this.resolveForgeContextForError(cwd, error);
      this.host.emit({
        type: "checkout_pr_status_response",
        payload: {
          cwd,
          status: null,
          githubFeaturesEnabled: authState === "authenticated" || authState === "error",
          authState,
          forge,
          error: toCheckoutError(error),
          requestId,
        },
      });
    }
  }

  async handlePullRequestTimelineRequest(
    msg: Extract<SessionInboundMessage, { type: "pull_request_timeline_request" }>,
  ): Promise<void> {
    const { cwd, prNumber, repoOwner, repoName, requestId } = msg;

    if (!isValidPullRequestTimelineIdentity({ prNumber, repoOwner, repoName })) {
      this.host.emit({
        type: "pull_request_timeline_response",
        payload: {
          cwd,
          prNumber,
          items: [],
          truncated: false,
          error: {
            kind: "unknown",
            message: "Pull request timeline request has invalid PR identity",
          },
          requestId,
          githubFeaturesEnabled: true,
        },
      });
      return;
    }

    const resolvedForge = await this.resolveForgeService(cwd);
    if (!resolvedForge) {
      this.host.emit({
        type: "pull_request_timeline_response",
        payload: {
          cwd,
          prNumber,
          items: [],
          truncated: false,
          error: {
            kind: "unknown",
            message: "No supported forge remote is configured for this workspace",
          },
          requestId,
          githubFeaturesEnabled: false,
          authState: "no_remote",
        },
      });
      return;
    }
    const { forge, service } = resolvedForge;

    // A throwing auth probe (authProbeCanThrow) yields the precise kind; a
    // false return can't distinguish cli_missing from unauthenticated, so
    // authState is omitted rather than guessed.
    let featuresEnabled: boolean;
    let probeAuthState: ForgeAuthState | undefined;
    try {
      featuresEnabled = await service.isAuthenticated({ cwd });
    } catch (error) {
      featuresEnabled = false;
      probeAuthState = forgeAuthStateFromError(error);
    }
    if (!featuresEnabled) {
      this.host.emit({
        type: "pull_request_timeline_response",
        payload: {
          cwd,
          prNumber,
          items: [],
          truncated: false,
          error: {
            kind: "unknown",
            message: `${getForgeDefinitionOrNeutral(forge).displayName} CLI is unavailable or not authenticated`,
          },
          requestId,
          githubFeaturesEnabled: false,
          ...(probeAuthState ? { authState: probeAuthState } : {}),
        },
      });
      return;
    }

    try {
      const timeline = await service.getPullRequestTimeline({
        cwd,
        prNumber,
        repoOwner,
        repoName,
      });
      this.host.emit({
        type: "pull_request_timeline_response",
        payload: {
          cwd,
          prNumber: timeline.prNumber,
          items: timeline.items.map(toPullRequestTimelinePayloadItem),
          truncated: timeline.truncated,
          error: timeline.error,
          requestId,
          githubFeaturesEnabled: true,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "pull_request_timeline_response",
        payload: {
          cwd,
          prNumber,
          items: [],
          truncated: false,
          error: {
            kind: "unknown",
            message: error instanceof Error ? error.message : String(error),
          },
          requestId,
          // A non-auth failure (timeout, API error) must keep reading as
          // "features enabled" for old clients that only understand the
          // boolean, or they render an auth blank instead of this error.
          githubFeaturesEnabled: !isForgeAuthError(error),
          authState: isForgeAuthError(error) ? forgeAuthStateFromError(error) : "error",
        },
      });
    }
  }

  async handleCheckoutForgeGetCheckDetailsRequest(
    msg: Extract<SessionInboundMessage, { type: "checkout.forge.get_check_details.request" }>,
  ): Promise<void> {
    const { cwd, repoOwner, repoName, checkRunId, workflowRunId, changeRequestNumber, requestId } =
      msg;

    try {
      // The payload schema keeps checkRunId and workflowRunId optional (a Gitea
      // Actions run has no check-run id; forge adapters may also route by
      // changeRequestNumber),
      // but a request that addresses no check at all is not actionable — reject
      // it here with a clear message instead of failing deep in an adapter. The
      // schema itself cannot enforce this: it is a discriminated-union member, so
      // a refine would turn it into a ZodEffects and break the union.
      if (checkRunId === undefined && workflowRunId === undefined) {
        throw new Error(
          "Check details request must address a check by checkRunId or workflowRunId",
        );
      }
      const { service } = await this.requireForgeService(cwd);
      const details = await service.getCheckDetails({
        cwd,
        repoOwner,
        repoName,
        checkRunId,
        workflowRunId,
        changeRequestNumber,
      });
      this.host.emit({
        type: "checkout.forge.get_check_details.response",
        payload: {
          cwd,
          success: true,
          details,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      this.host.emit({
        type: "checkout.forge.get_check_details.response",
        payload: {
          cwd,
          success: false,
          details: null,
          error: {
            code: "UNKNOWN",
            message: error instanceof Error ? error.message : String(error),
          },
          requestId,
        },
      });
    }
  }

  async handleForgeSearchRequest(
    msg: Extract<SessionInboundMessage, { type: "forge.search.request" }>,
  ): Promise<void> {
    const { cwd, query, limit, kinds, requestId } = msg;

    try {
      const resolvedCwd = expandTilde(cwd);
      const resolvedForge = await this.resolveForgeService(resolvedCwd);
      if (!resolvedForge) {
        this.host.emit({
          type: "forge.search.response",
          payload: {
            items: [],
            authState: "no_remote",
            error: null,
            requestId,
          },
        });
        return;
      }
      const { forge, service } = resolvedForge;
      const result = await service.searchIssuesAndPrs({
        cwd: resolvedCwd,
        query,
        limit,
        kinds,
      });
      const items = result.items.map((item) =>
        Object.assign({}, item, { forge: item.forge ?? forge }),
      );
      this.host.emit({
        type: "forge.search.response",
        payload: {
          items,
          authState: result.authState,
          error: null,
          requestId,
        },
      });
    } catch (error) {
      const resolvedCwd = expandTilde(cwd);
      const authState = await this.resolveAuthStateForError(resolvedCwd, error);
      this.host.emit({
        type: "forge.search.response",
        payload: {
          items: [],
          authState,
          error: error instanceof Error ? error.message : String(error),
          requestId,
        },
      });
    }
  }

  cleanup(): void {
    this.statusUpdateFingerprints.clear();
  }
}

type PullRequestTimelinePayload = Extract<
  SessionOutboundMessage,
  { type: "pull_request_timeline_response" }
>["payload"];
type PullRequestTimelinePayloadItem = PullRequestTimelinePayload["items"][number];

function isValidPullRequestTimelineIdentity(options: {
  prNumber: number;
  repoOwner: string;
  repoName: string;
}): boolean {
  if (!Number.isInteger(options.prNumber) || options.prNumber <= 0) {
    return false;
  }
  return isValidGitHubRepoSegment(options.repoOwner) && isValidGitHubRepoSegment(options.repoName);
}

function isValidGitHubRepoSegment(value: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(value);
}

function toPullRequestTimelinePayloadItem(
  item: PullRequestTimelineItem,
): PullRequestTimelinePayloadItem {
  return item;
}
