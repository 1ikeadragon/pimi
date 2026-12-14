import { ChunkedTransport, ChunkedTransportProtocolError } from "@pimi/protocol/chunked-transport";
import {
  HOST_ROUTE_OPCODE,
  encodeHostRouteFrame,
  decodeHostRouteFrame,
  type HostRouteFrame,
} from "@pimi/protocol/binary-frames/index";
import { messageTooLargeError } from "./daemon-client-transport-utils.js";
import type { HostAdd, HostUpdate, HostDirectory } from "@pimi/protocol/hosts";
import { subscribeTimeline, type TimelineMessage } from "./timeline-subscription/index.js";
import { ProviderSnapshotUpdates } from "./provider-snapshots/index.js";
import {
  OwnedSubscriptions,
  type OwnedSubscription,
  DEFAULT_CLIENT_CAPABILITIES,
  type TimelineSubscription,
} from "./connection/index.js";
import { CreationClient } from "./creation/index.js";
import type {
  CodeNavigationQueryRequest,
  CreationSnapshot,
  InstructionsTarget,
} from "@pimi/protocol/messages";
import type {
  ChatSearchIndexResponse,
  ChatSearchRequest,
  ChatSearchResponse,
} from "@pimi/protocol/chat-search";
import type {
  WorkspaceSearchFileMatches,
  WorkspaceSearchReplaceFileResult,
  WorkspaceSearchReplaceRequest,
  WorkspaceSearchReplaceResponse,
  WorkspaceSearchRunRequest,
  WorkspaceSearchRunResponse,
} from "@pimi/protocol/workspace-search";
import type { z } from "zod";
import type { SessionEventSubscription } from "@pimi/protocol/messages";
import type { LocalSpeechModel } from "@pimi/protocol/speech/rpc-schemas";
import type {
  AttackLimits,
  AttackRunDefinition,
  AttackScheduleInput,
  FindingStatus,
} from "@pimi/protocol/attack/types";
import type { AutomationDefinition, AutomationOrigin } from "@pimi/protocol/automation/types";
import type { FlowDefinition, FlowOrigin } from "@pimi/protocol/flow/types";
import type { GoalCreateInput, GoalSteerPatch } from "@pimi/protocol/goal/types";
import type { PromptSuggestionPosition, SavedPromptDefinition } from "@pimi/protocol/prompt/types";
import type { HeartbeatCadence } from "@pimi/protocol/heartbeat/types";
import type {
  VaultEnvImportAction,
  VaultGrantBinding,
  VaultRequestDecision,
  VaultSecretSource,
} from "@pimi/protocol/vault/types";
import type { VaultQuickUnlockPurpose } from "@pimi/protocol/vault/rpc-schemas";
import type { AgentAttentionNotificationPayload } from "@pimi/protocol/agent-attention-notification";
import { MAX_WEBSOCKET_MESSAGE_BYTES } from "@pimi/protocol/websocket-message-limit";
import {
  AgentRefreshedStatusPayloadSchema,
  AgentCreateFailedStatusPayloadSchema,
  AgentResumedStatusPayloadSchema,
  CheckoutRenameBranchResponseSchema,
  parseServerInfoStatusPayload,
  RenameTerminalResponseSchema,
  RestartRequestedStatusPayloadSchema,
  ShutdownRequestedStatusPayloadSchema,
  DaemonUpdateResponseSchema,
  SessionInboundMessageSchema,
  type ActiveTurnBehavior,
  type QueuedAgentMessage,
  type ServerInfoStatusPayload,
} from "@pimi/protocol/messages";
import { validateWSOutboundMessage } from "@pimi/protocol/validation/ws-outbound";
import type {
  AgentStreamEventPayload,
  AgentSnapshotPayload,
  ProjectPlacementPayload,
  AgentPermissionResolvedMessage,
  CreateAgentRequestMessage,
  CreatePimiWorktreeRequest,
  FileDownloadTokenResponse,
  FileUploadResponse,
  FileExplorerResponse,
  FileVersion,
  FileWriteResult,
  FetchAgentTimelineResponseMessage,
  AgentForkContextResponseMessage,
  GitSetupOptions,
  CheckoutStatusResponse,
  CheckoutCommit,
  ParsedDiffFile,
  CheckoutCommitResponse,
  CheckoutMergeResponse,
  CheckoutMergeFromBaseResponse,
  CheckoutPullResponse,
  CheckoutPushResponse,
  CheckoutRefreshResponse,
  CheckoutPrCreateResponse,
  CheckoutPrMergeResponse,
  CheckoutPrMergeMethod,
  CheckoutForgeSetAutoMergeResponse,
  CheckoutForgeGetCheckDetailsResponse,
  ForgeChangeRequestListInboxRequest,
  ForgeChangeRequestListInboxResponse,
  ForgeChangeRequestGetOverviewRequest,
  ForgeChangeRequestGetOverviewResponse,
  ForgeChangeRequestCreateCommentRequest,
  ForgeChangeRequestCreateCommentResponse,
  ForgeChangeRequestGetStatusResponse,
  ForgeChangeRequestReplyToThreadRequest,
  ForgeChangeRequestReplyToThreadResponse,
  ForgeChangeRequestSetThreadResolvedRequest,
  ForgeChangeRequestSetThreadResolvedResponse,
  ForgeChangeRequestSubmitReviewRequest,
  ForgeChangeRequestSubmitReviewResponse,
  ForgeChangeRequestListCommitsResponse,
  ForgeChangeRequestListFilesResponse,
  ReviewWalkthroughGetResponse,
  ReviewWalkthroughSource,
  ScmGitHubConnectPatResponse,
  ScmGitHubImportLocalResponse,
  ScmGitHubOAuthDeviceCancelResponse,
  ScmGitHubOAuthDevicePollResponse,
  ScmGitHubOAuthDeviceStartResponse,
  ScmGitHubRemoveAccountResponse,
  ScmGitHubStatusResponse,
  ScmGitHubTestAccountResponse,
  ScmGitHubUpdateAccountResponse,
  ForgeChangeRequestGetFileDiffsRequest,
  ForgeChangeRequestGetFileDiffsResponse,
  ForgeChangeRequestGetTimelineResponse,
  ForgeChangeRequestGetCheckDetailsRequest,
  ForgeChangeRequestGetCheckDetailsResponse,
  CheckoutPrStatusResponse,
  PullRequestTimelineResponse,
  CheckoutSwitchBranchResponse,
  StashSaveResponse,
  StashPopResponse,
  StashListResponse,
  ValidateBranchResponse,
  BranchSuggestionsResponse,
  ForgeSearchResponse,
  ForgeSearchRequest,
  DirectorySuggestionsResponse,
  PimiWorktreeListResponse,
  PimiWorktreeArchiveResponse,
  ProjectIconSource,
  ProjectIconResponse,
  ProjectIconGetResponse,
  ProjectAddResponse,
  ProjectCreateDirectoryResponse,
  OpenProjectResponseMessage,
  WorkspaceGithubSearchRepositoriesResponse,
  ProjectGithubCloneProtocol,
  ProjectGithubCloneResponse,
  ArchiveWorkspaceResponseMessage,
  WorkspaceSetupStatusResponseMessage,
  ListCommandsResponse,
  ListProviderFeaturesResponseMessage,
  ListProviderModelsResponseMessage,
  ListProviderModesResponseMessage,
  ListAvailableProvidersResponse,
  GetProvidersSnapshotResponseMessage,
  RefreshProvidersSnapshotResponseMessage,
  ProviderDiagnosticResponseMessage,
  UsageReportEntry,
  UsageRange,
  UsageGroupBy,
  DaemonGetStatusResponse,
  DaemonGetPairingOfferResponse,
  DaemonConfigReloadResponse,
  DiagnosticsResponse,
  ResourcesSnapshot,
  PackageRunEntry,
  AgentRewindResponseMessage,
  ListTerminalsResponse,
  CreateTerminalResponse,
  SubscribeTerminalResponse,
  SubscribeTerminalRequest,
  CloseItemsResponse,
  KillTerminalResponse,
  CaptureTerminalResponse,
  TerminalInput,
  SessionInboundMessage,
  SessionOutboundMessage,
  SendAgentMessageRequest,
  PimiConfigRaw,
  PimiConfigRevision,
  WorkspaceCreateRequest,
  WorkspaceRecoveryState,
  PluginListItem,
  PluginLogEntry,
  PluginSourceStatusItem,
  PluginUpdateSelection,
  PluginUpdateProposal,
  PluginUpdatePreview,
  PluginUpdateResult,
  AgentSkillSelection,
  AgentSkillsStatus,
  AgentSkillsSaveResult,
  SkillHome,
} from "@pimi/protocol/messages";
import type {
  AgentPermissionRequest,
  AgentPermissionResponse,
  AgentPersistenceHandle,
  AgentProviderNotice,
  AgentProvider,
  AgentSessionConfig,
  ToolCallDetail,
} from "@pimi/protocol/agent-types";
import type {
  AgentConfigApply,
  MutableDaemonConfig,
  MutableDaemonConfigPatch,
} from "@pimi/protocol/messages";
import { isRelayClientWebSocketUrl } from "@pimi/protocol/daemon-endpoints";
import {
  asUint8Array,
  decodeFileTransferFrame,
  encodeFileTransferFrame,
  decodeTerminalStreamFrame,
  FileTransferOpcode,
  TerminalStreamOpcode,
  type FileTransferFrame,
  assertPluginWireValue,
  decodePluginFrame,
  encodePluginInputFrame,
  isPluginFrameOpcode,
  PluginFrameOpcode,
} from "@pimi/protocol/binary-frames/index";
import {
  createRelayE2eeTransportFactory,
  createRelayUpgradeTransportFactory,
  createWebSocketTransportFactory,
  decodeMessageData,
  defaultWebSocketFactory,
  describeEndpointSecurityClose,
  describeTransportClose,
  describeTransportError,
  type DaemonTransport,
  type DaemonTransportFactory,
  type WebSocketFactory,
} from "./daemon-client-transport.js";
import { DaemonClientRuntimeMetrics } from "./daemon-client-runtime-metrics.js";
import {
  normalizeProviderSnapshotUpdateMessage,
  normalizeProvidersSnapshotPayload,
} from "./provider-snapshots.js";
import { TerminalStreamRouter, type TerminalStreamEvent } from "./terminal-stream-router.js";
import type {
  BrowserAutomationExecuteRequest,
  BrowserAutomationExecuteResponse,
} from "@pimi/protocol/browser-automation/rpc-schemas";

export interface Logger {
  debug(obj: object, msg?: string): void;
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

function serializeConsoleLogObject(obj: object): string {
  const seen = new WeakSet<object>();
  try {
    const json = JSON.stringify(obj, (_key, value: unknown) => {
      if (value instanceof Error) {
        const extra: Record<string, unknown> = {
          name: value.name,
          message: value.message,
        };
        if ("code" in value && (value as { code?: unknown }).code !== undefined) {
          extra.code = (value as { code?: unknown }).code;
        }
        if (value.stack) {
          extra.stack = value.stack;
        }
        return extra;
      }
      if (typeof value === "object" && value !== null) {
        if (seen.has(value)) return "[Circular]";
        seen.add(value);
      }
      return value;
    });
    if (!json) return String(obj);
    return json.length > 4000 ? `${json.slice(0, 4000)}…` : json;
  } catch {
    return String(obj);
  }
}

function formatConsoleLogMessage(obj: object, msg?: string): string {
  const details = serializeConsoleLogObject(obj);
  return msg ? `${msg} ${details}` : details;
}

const consoleLogger: Logger = {
  debug: () => {},
  info: (obj, msg) => console.log(formatConsoleLogMessage(obj, msg)),
  warn: (obj, msg) => console.warn(formatConsoleLogMessage(obj, msg)),
  error: (obj, msg) => console.error(formatConsoleLogMessage(obj, msg)),
};

const perfNow: () => number =
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? () => performance.now()
    : () => Date.now();

const PROJECT_GITHUB_CLONE_TIMEOUT_MS = 5 * 60 * 1000;

export interface RecapPeriodOptions {
  startMs: number;
  endMs: number;
  timezoneOffsetMinutes: number;
  requestId?: string;
}

export interface ImportAgentInput {
  providerId: string;
  providerHandleId: string;
  cwd?: string;
  workspaceId?: string;
  labels?: Record<string, string>;
}

function normalizePassword(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  return value.length > 0 ? value : null;
}

function compatibleBearerPassword(password: string | null): string | null {
  return password && /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(password) ? password : null;
}

type HelloAuth =
  | { kind: "password"; password: string }
  | { kind: "localCredential"; token: string }
  | undefined;

export type DaemonAuthFailureReason = "password_required" | "incorrect_password";

export class DaemonAuthenticationError extends Error {
  readonly reason: DaemonAuthFailureReason;

  constructor(reason: DaemonAuthFailureReason) {
    super(reason === "password_required" ? "Password required" : "Incorrect password");
    this.name = "DaemonAuthenticationError";
    this.reason = reason;
  }
}

export function getDaemonAuthFailureReason(error: unknown): DaemonAuthFailureReason | null {
  return error instanceof DaemonAuthenticationError ? error.reason : null;
}

function authFailureFromLegacyClose(event: unknown): DaemonAuthFailureReason | null {
  if (!event || typeof event !== "object" || !("reason" in event)) return null;
  if (event.reason === "Password required") return "password_required";
  if (event.reason === "Incorrect password") return "incorrect_password";
  return null;
}

function chooseConnectionAuth(
  config: DaemonClientConfig,
  localCredential: string | undefined,
): { helloAuth: HelloAuth; headers: Record<string, string>; protocols?: string[] } {
  const password = normalizePassword(config.password);
  let helloAuth: HelloAuth;
  if (localCredential) helloAuth = { kind: "localCredential", token: localCredential };
  else if (password) helloAuth = { kind: "password", password };
  const headers: Record<string, string> = {};
  const compatibleBearer = localCredential ? null : compatibleBearerPassword(password);
  if (compatibleBearer) headers.Authorization = `Bearer ${compatibleBearer}`;
  else if (!localCredential && config.authHeader) headers.Authorization = config.authHeader;
  return {
    helloAuth,
    headers,
    ...(compatibleBearer ? { protocols: [`pimi.bearer.${compatibleBearer}`] } : {}),
  };
}

function resolveConnectionAuth(
  config: DaemonClientConfig,
): ReturnType<typeof chooseConnectionAuth> | Promise<ReturnType<typeof chooseConnectionAuth>> {
  const resolution = config.localCredential?.();
  if (resolution instanceof Promise) {
    return resolution.then((credential) => chooseConnectionAuth(config, credential));
  }
  return chooseConnectionAuth(config, resolution);
}

function extractCorrelatedResponseIdentity(input: unknown): CorrelatedResponseIdentity | null {
  if (!input || typeof input !== "object") {
    return null;
  }

  const envelope = input as { type?: unknown; message?: unknown };
  if (envelope.type !== "session" || !envelope.message || typeof envelope.message !== "object") {
    return null;
  }

  const message = envelope.message as { type?: unknown; payload?: unknown };
  if (
    typeof message.type !== "string" ||
    !(
      message.type === "rpc_error" ||
      message.type.endsWith("_response") ||
      message.type.endsWith(".response") ||
      message.type.endsWith("/response")
    )
  ) {
    return null;
  }
  if (!message.payload || typeof message.payload !== "object") {
    return null;
  }

  const payload = message.payload as { requestId?: unknown };
  if (typeof payload.requestId !== "string") {
    return null;
  }

  return {
    requestId: payload.requestId,
    responseType: message.type,
  };
}

export type {
  DaemonTransport,
  DaemonTransportFactory,
  WebSocketFactory,
  WebSocketLike,
} from "./daemon-client-transport.js";

export type { TerminalStreamEvent };

export type ConnectionState =
  | { status: "idle" }
  | { status: "connecting"; attempt: number }
  | { status: "connected" }
  | { status: "disconnected"; reason?: string; nextRetryAt?: string; failureCode?: string }
  | { status: "disposed" };

export type DaemonEvent =
  | {
      type: "agent_update";
      agentId: string;
      payload: Extract<SessionOutboundMessage, { type: "agent_update" }>["payload"];
    }
  | {
      type: "workspace_update";
      workspaceId: string;
      payload: Extract<SessionOutboundMessage, { type: "workspace_update" }>["payload"];
    }
  | {
      type: "project.update";
      payload: Extract<SessionOutboundMessage, { type: "project.update" }>["payload"];
    }
  | {
      type: "workspace_setup_progress";
      workspaceId: string;
      payload: Extract<SessionOutboundMessage, { type: "workspace_setup_progress" }>["payload"];
    }
  | {
      type: "agent_stream";
      agentId: string;
      event: AgentStreamEventPayload;
      timestamp: string;
      seq?: number;
      epoch?: string;
    }
  | { type: "status"; payload: { status: string } & Record<string, unknown> }
  | { type: "agent_deleted"; agentId: string }
  | {
      type: "agent_permission_request";
      agentId: string;
      request: AgentPermissionRequest;
    }
  | {
      type: "agent_permission_resolved";
      agentId: string;
      requestId: string;
      resolution: AgentPermissionResponse;
    }
  | {
      type: "providers_snapshot_update";
      payload: Extract<SessionOutboundMessage, { type: "providers_snapshot_update" }>["payload"];
    }
  | { type: "error"; message: string };

export type DaemonEventHandler = (event: DaemonEvent) => void;
export type BrowserAutomationExecuteRequestMessage = BrowserAutomationExecuteRequest;
export type BrowserAutomationExecuteResponseMessage = BrowserAutomationExecuteResponse;

export interface PluginClientBundle {
  id: string;
  clientBundleHash: string;
  clientBundle: string;
}

/** Host-scoped storage. load must return only bundles whose contents have been verified. */
export interface PluginClientBundleStore {
  load(): Promise<PluginClientBundle[]>;
  replace(bundles: PluginClientBundle[]): Promise<void>;
}
export interface DaemonClientConfig {
  /** Deliver compact bodies/hash references to a caller-owned snapshot cache.
   * The default keeps public SDK snapshot entries expanded. */
  providerSnapshots?: "wire";
  url: string;
  clientId: string;
  /** Create one cache for the confirmed daemon identity, retained for this client lifetime. */
  createPluginClientBundleStore?: (serverId: string) => PluginClientBundleStore;
  clientType?: "mobile" | "browser" | "cli" | "mcp";
  appVersion?: string;
  runtimeGeneration?: number | null;
  password?: string;
  localCredential?: () => string | undefined | Promise<string | undefined>;
  authHeader?: string;
  suppressSendErrors?: boolean;
  transportFactory?: DaemonTransportFactory;
  webSocketFactory?: WebSocketFactory;
  logger?: Logger;
  connectTimeoutMs?: number;
  e2ee?: {
    enabled?: boolean;
    daemonPublicKeyB64?: string;
  };
  reconnect?: {
    enabled?: boolean;
    baseDelayMs?: number;
    maxDelayMs?: number;
  };
  runtimeMetricsIntervalMs?: number;
  runtimeMetricsWindowMs?: number;
  trace?: DaemonClientTrace;
}

export interface DaemonClientTrace {
  isEnabled(): boolean;
  beginSection(name: string, args?: Record<string, string>): void;
  endSection(): void;
}

export interface SendMessageOptions {
  sourceAgentId?: string;
  sourceAgentServerId?: string;
  sessionMode?: string;
  messageId?: string;
  /** What happens when the agent is mid-turn. The daemon interrupts the turn when omitted. */
  activeTurnBehavior?: ActiveTurnBehavior;
  images?: Array<{ data: string; mimeType: string }>;
  attachments?: SendAgentMessageRequest["attachments"];
}

export interface AgentAttentionRequiredNotification {
  agentId: string;
  reason: "finished" | "error" | "permission";
  timestamp: string;
  shouldNotify: boolean;
  notification?: AgentAttentionNotificationPayload;
}

type AgentConfigOverrides = Partial<Omit<AgentSessionConfig, "provider" | "cwd">>;

export interface CreateAgentRequestOptions extends AgentConfigOverrides {
  agentId?: string;
  onEvent?: (snapshot: CreationSnapshot) => void;
  config?: AgentSessionConfig;
  provider?: AgentProvider;
  cwd?: string;
  env?: CreateAgentRequestMessage["env"];
  workspaceId?: string;
  callerAgentId?: string;
  initialPrompt?: string;
  idempotencyKey?: string;
  clientMessageId?: string;
  outputSchema?: Record<string, unknown>;
  images?: CreateAgentRequestMessage["images"];
  attachments?: CreateAgentRequestMessage["attachments"];
  /** @deprecated Use createWorkspace({ source, agent, idempotencyKey }); rejected by createAgent. */
  git?: GitSetupOptions;
  worktree?: CreateAgentRequestMessage["worktree"];
  autoArchive?: CreateAgentRequestMessage["autoArchive"];
  /** Creates a background agent. A workspace this request creates inherits it. */
  background?: CreateAgentRequestMessage["background"];
  /** @deprecated Use createWorkspace({ source, agent, idempotencyKey }); rejected by createAgent. */
  worktreeName?: string;
  requestId?: string;
  labels?: Record<string, string>;
}

export interface CreateWorkspaceRequestOptions {
  source: WorkspaceCreateRequest["source"];
  title?: string;
  /** Workspace discovery visibility; contents retain normal durability. */
  background?: boolean;
  callerAgentId?: string;
  idempotencyKey?: string;
  workspaceId?: string;
  agent?: Omit<
    CreateAgentRequestOptions,
    "workspaceId" | "onEvent" | "worktree" | "git" | "worktreeName" | "idempotencyKey" | "requestId"
  >;
  onEvent?: (snapshot: CreationSnapshot) => void;
  firstAgentContext?: WorkspaceCreateRequest["firstAgentContext"];
  requestId?: string;
}

export interface CreatePimiWorktreeInput extends Pick<
  CreatePimiWorktreeRequest,
  | "cwd"
  | "projectId"
  | "worktreeSlug"
  | "firstAgentContext"
  | "refName"
  | "action"
  | "checkoutSource"
> {}

type CheckoutStatusPayload = CheckoutStatusResponse["payload"];
type SubscribeCheckoutDiffPayload = Extract<
  SessionOutboundMessage,
  { type: "subscribe_checkout_diff_response" }
>["payload"];
type CheckoutDiffPayload = Omit<SubscribeCheckoutDiffPayload, "subscriptionId">;
type CheckoutCommitPayload = CheckoutCommitResponse["payload"];
type CheckoutMergePayload = CheckoutMergeResponse["payload"];
type CheckoutMergeFromBasePayload = CheckoutMergeFromBaseResponse["payload"];
type CheckoutPullPayload = CheckoutPullResponse["payload"];
type CheckoutPushPayload = CheckoutPushResponse["payload"];
type CheckoutRefreshPayload = CheckoutRefreshResponse["payload"];
type CheckoutPrCreatePayload = CheckoutPrCreateResponse["payload"];
type CheckoutPrMergePayload = CheckoutPrMergeResponse["payload"];
type CheckoutForgeSetAutoMergePayload = CheckoutForgeSetAutoMergeResponse["payload"];
type CheckoutForgeGetCheckDetailsPayload = CheckoutForgeGetCheckDetailsResponse["payload"];
export type ChangeRequestRefInput = Pick<
  ForgeChangeRequestGetOverviewRequest,
  "forgeHost" | "owner" | "name" | "number" | "refresh"
>;
type ForgeChangeRequestListInboxPayload = ForgeChangeRequestListInboxResponse["payload"];
type ForgeChangeRequestGetOverviewPayload = ForgeChangeRequestGetOverviewResponse["payload"];
type ChangeRequestWriteInput<T extends { type: string; requestId: string }> = Omit<
  T,
  "type" | "requestId"
>;
export type ForgeChangeRequestCreateCommentInput =
  ChangeRequestWriteInput<ForgeChangeRequestCreateCommentRequest>;
export type ForgeChangeRequestReplyToThreadInput =
  ChangeRequestWriteInput<ForgeChangeRequestReplyToThreadRequest>;
export type ForgeChangeRequestSetThreadResolvedInput =
  ChangeRequestWriteInput<ForgeChangeRequestSetThreadResolvedRequest>;
export type ForgeChangeRequestSubmitReviewInput =
  ChangeRequestWriteInput<ForgeChangeRequestSubmitReviewRequest>;
type ForgeChangeRequestCreateCommentPayload = ForgeChangeRequestCreateCommentResponse["payload"];
type ForgeChangeRequestReplyToThreadPayload = ForgeChangeRequestReplyToThreadResponse["payload"];
type ForgeChangeRequestSetThreadResolvedPayload =
  ForgeChangeRequestSetThreadResolvedResponse["payload"];
type ForgeChangeRequestSubmitReviewPayload = ForgeChangeRequestSubmitReviewResponse["payload"];
type ForgeChangeRequestGetStatusPayload = ForgeChangeRequestGetStatusResponse["payload"];
type ForgeChangeRequestListCommitsPayload = ForgeChangeRequestListCommitsResponse["payload"];
type ForgeChangeRequestListFilesPayload = ForgeChangeRequestListFilesResponse["payload"];
export type ReviewWalkthroughPayload = ReviewWalkthroughGetResponse["payload"];
export type ScmGitHubStatusResponsePayload = ScmGitHubStatusResponse["payload"];
export type ScmGitHubConnectPatResponsePayload = ScmGitHubConnectPatResponse["payload"];
export type ScmGitHubUpdateAccountResponsePayload = ScmGitHubUpdateAccountResponse["payload"];
export type ScmGitHubRemoveAccountResponsePayload = ScmGitHubRemoveAccountResponse["payload"];
export type ScmGitHubImportLocalResponsePayload = ScmGitHubImportLocalResponse["payload"];
export type ScmGitHubTestAccountResponsePayload = ScmGitHubTestAccountResponse["payload"];
export type ScmGitHubOAuthDeviceStartResponsePayload = ScmGitHubOAuthDeviceStartResponse["payload"];
export type ScmGitHubOAuthDevicePollResponsePayload = ScmGitHubOAuthDevicePollResponse["payload"];
export type ScmGitHubOAuthDeviceCancelResponsePayload =
  ScmGitHubOAuthDeviceCancelResponse["payload"];
type ForgeChangeRequestGetFileDiffsPayload = ForgeChangeRequestGetFileDiffsResponse["payload"];
type ForgeChangeRequestGetTimelinePayload = ForgeChangeRequestGetTimelineResponse["payload"];
type ForgeChangeRequestGetCheckDetailsPayload =
  ForgeChangeRequestGetCheckDetailsResponse["payload"];
type CheckoutPrStatusPayload = CheckoutPrStatusResponse["payload"];
type PullRequestTimelinePayload = PullRequestTimelineResponse["payload"];
type CheckoutSwitchBranchPayload = CheckoutSwitchBranchResponse["payload"];
export type RenameBranchResult = z.infer<typeof CheckoutRenameBranchResponseSchema>["payload"];
type StashSavePayload = StashSaveResponse["payload"];
type StashPopPayload = StashPopResponse["payload"];
type StashListPayload = StashListResponse["payload"];
type ValidateBranchPayload = ValidateBranchResponse["payload"];
type BranchSuggestionsPayload = BranchSuggestionsResponse["payload"];
type ForgeSearchPayload = ForgeSearchResponse["payload"];
type DirectorySuggestionsPayload = DirectorySuggestionsResponse["payload"];
type PimiWorktreeListPayload = PimiWorktreeListResponse["payload"];
type PimiWorktreeArchivePayload = PimiWorktreeArchiveResponse["payload"];
type CreatePimiWorktreePayload = Extract<
  SessionOutboundMessage,
  { type: "create_pimi_worktree_response" }
>["payload"];
type WorkspaceCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "workspace.create.response" }
>["payload"];
type FileExplorerPayload = FileExplorerResponse["payload"];
export type FileExplorerDirectoryPayload = NonNullable<FileExplorerPayload["directory"]>;
type LegacyFileExplorerFilePayload = NonNullable<FileExplorerPayload["file"]>;
export interface FileReadResult {
  bytes: Uint8Array;
  mime: string;
  size: number;
  path: string;
  kind: LegacyFileExplorerFilePayload["kind"];
  modifiedAt: string;
  revision?: string;
}
export interface FileUploadInput {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array | ArrayBuffer;
  modifiedAt?: string;
  requestId?: string;
  chunkSize?: number;
}
export type FileUploadResult = FileUploadResponse["payload"];
type FileDownloadTokenPayload = FileDownloadTokenResponse["payload"];
type ListProviderFeaturesPayload = ListProviderFeaturesResponseMessage["payload"];
type ListProviderModelsPayload = ListProviderModelsResponseMessage["payload"];
type ListProviderModesPayload = ListProviderModesResponseMessage["payload"];
type ListAvailableProvidersPayload = ListAvailableProvidersResponse["payload"];
type GetProvidersSnapshotPayload = GetProvidersSnapshotResponseMessage["payload"];
type RefreshProvidersSnapshotPayload = RefreshProvidersSnapshotResponseMessage["payload"];
type ProviderDiagnosticPayload = ProviderDiagnosticResponseMessage["payload"];
interface UsageListReportsPayload {
  requestId: string;
  reports: UsageReportEntry[];
}
type DaemonStatusPayload = DaemonGetStatusResponse["payload"];
type DaemonPairingOfferPayload = DaemonGetPairingOfferResponse["payload"];
type DiagnosticsPayload = DiagnosticsResponse["payload"];
type ReadProjectConfigPayload = Extract<
  SessionOutboundMessage,
  { type: "read_project_config_response" }
>["payload"];
type WriteProjectConfigPayload = Extract<
  SessionOutboundMessage,
  { type: "write_project_config_response" }
>["payload"];

type ListCommandsPayload = ListCommandsResponse["payload"];
type ListCommandsDraftConfig = Pick<
  AgentSessionConfig,
  "provider" | "cwd" | "modeId" | "model" | "thinkingOptionId" | "featureValues"
>;
export interface WriteProjectConfigInput {
  repoRoot: string;
  config: PimiConfigRaw;
  expectedRevision: PimiConfigRevision | null;
  requestId?: string;
}
interface ListCommandsOptions {
  agentId: string;
  requestId?: string;
  draftConfig?: ListCommandsDraftConfig;
}
type SetVoiceModePayload = Extract<
  SessionOutboundMessage,
  { type: "set_voice_mode_response" }
>["payload"];
type DictationFinishAcceptedPayload = Extract<
  SessionOutboundMessage,
  { type: "dictation_stream_finish_accepted" }
>["payload"];
type AgentPermissionResolvedPayload = AgentPermissionResolvedMessage["payload"];
type ListTerminalsPayload = ListTerminalsResponse["payload"];
type CreateTerminalPayload = CreateTerminalResponse["payload"];
export type RenameTerminalResult = z.infer<typeof RenameTerminalResponseSchema>["payload"];
type SubscribeTerminalPayload = SubscribeTerminalResponse["payload"];
type CloseItemsPayload = CloseItemsResponse["payload"];
type KillTerminalPayload = KillTerminalResponse["payload"];
type CaptureTerminalPayload = CaptureTerminalResponse["payload"];
export type PromptListPayload = Extract<
  SessionOutboundMessage,
  { type: "prompt.list.response" }
>["payload"];
export type PromptCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "prompt.create.response" }
>["payload"];
export type PromptUpdatePayload = Extract<
  SessionOutboundMessage,
  { type: "prompt.update.response" }
>["payload"];
export type PromptDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "prompt.delete.response" }
>["payload"];
export type PromptSuggestionsListPayload = Extract<
  SessionOutboundMessage,
  { type: "prompt.suggestions.list.response" }
>["payload"];
export type PromptSuggestionsDismissPayload = Extract<
  SessionOutboundMessage,
  { type: "prompt.suggestions.dismiss.response" }
>["payload"];
export type FlowCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "flow.create.response" }
>["payload"];
export type FlowGetPayload = Extract<
  SessionOutboundMessage,
  { type: "flow.get.response" }
>["payload"];
export type FlowListPayload = Extract<
  SessionOutboundMessage,
  { type: "flow.list.response" }
>["payload"];
export type FlowUpdatePayload = Extract<
  SessionOutboundMessage,
  { type: "flow.update.response" }
>["payload"];
export type FlowDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "flow.delete.response" }
>["payload"];
export type FlowApprovePayload = Extract<
  SessionOutboundMessage,
  { type: "flow.approve.response" }
>["payload"];
export type FlowRunGetPayload = Extract<
  SessionOutboundMessage,
  { type: "flow.run.get.response" }
>["payload"];
export type FlowRunCancelPayload = Extract<
  SessionOutboundMessage,
  { type: "flow.run.cancel.response" }
>["payload"];
export type FlowRunRetryPayload = Extract<
  SessionOutboundMessage,
  { type: "flow.run.retry.response" }
>["payload"];
export type FlowRunPreparePayload = Extract<
  SessionOutboundMessage,
  { type: "flow.run.prepare.response" }
>["payload"];
export type GoalListPayload = Extract<
  SessionOutboundMessage,
  { type: "goal.list.response" }
>["payload"];
export type GoalGetPayload = Extract<
  SessionOutboundMessage,
  { type: "goal.get.response" }
>["payload"];
export type GoalCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "goal.create.response" }
>["payload"];
export type GoalPausePayload = Extract<
  SessionOutboundMessage,
  { type: "goal.pause.response" }
>["payload"];
export type GoalResumePayload = Extract<
  SessionOutboundMessage,
  { type: "goal.resume.response" }
>["payload"];
export type GoalStopPayload = Extract<
  SessionOutboundMessage,
  { type: "goal.stop.response" }
>["payload"];
export type GoalSteerPayload = Extract<
  SessionOutboundMessage,
  { type: "goal.steer.response" }
>["payload"];
export type GoalFinalizePayload = Extract<
  SessionOutboundMessage,
  { type: "goal.finalize.response" }
>["payload"];
export type GoalDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "goal.delete.response" }
>["payload"];
export type GoalChangedPayload = Extract<
  SessionOutboundMessage,
  { type: "goal.changed" }
>["payload"];
export type AutomationCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.create.response" }
>["payload"];
export type AutomationGetPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.get.response" }
>["payload"];
export type AutomationListPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.list.response" }
>["payload"];
export type AutomationUpdatePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.update.response" }
>["payload"];
export type AutomationDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.delete.response" }
>["payload"];
export type AutomationEnablePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.enable.response" }
>["payload"];
export type AutomationPausePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.pause.response" }
>["payload"];
export type AutomationApprovePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.approve.response" }
>["payload"];
export type AutomationRunStartPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.run.start.response" }
>["payload"];
export type AutomationRunCancelPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.run.cancel.response" }
>["payload"];
export type AutomationRunListPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.run.list.response" }
>["payload"];
export type AutomationRunGetPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.run.get.response" }
>["payload"];
export type AutomationRunMarkReadPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.run.mark_read.response" }
>["payload"];
export type AutomationRunRetryPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.run.retry.response" }
>["payload"];
export type AutomationCompilePayload = Extract<
  SessionOutboundMessage,
  { type: "automation.compile.response" }
>["payload"];
export type AutomationDraftStartPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.draft.start.response" }
>["payload"];
export type AutomationDraftListPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.draft.list.response" }
>["payload"];
export type AutomationDraftRetryPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.draft.retry.response" }
>["payload"];
export type AutomationDraftDismissPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.draft.dismiss.response" }
>["payload"];
export type AutomationTriggerCheckPayload = Extract<
  SessionOutboundMessage,
  { type: "automation.trigger.check.response" }
>["payload"];
export type HeartbeatCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "heartbeat.create.response" }
>["payload"];
export type HeartbeatUpdatePayload = Extract<
  SessionOutboundMessage,
  { type: "heartbeat.update.response" }
>["payload"];
export type HeartbeatDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "heartbeat.delete.response" }
>["payload"];
export type HeartbeatListPayload = Extract<
  SessionOutboundMessage,
  { type: "heartbeat.list.response" }
>["payload"];
export type VaultGetStatusPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.get_status.response" }
>["payload"];
export type VaultInitializePayload = Extract<
  SessionOutboundMessage,
  { type: "vault.initialize.response" }
>["payload"];
export type VaultUnlockPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.unlock.response" }
>["payload"];
export type VaultLockPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.lock.response" }
>["payload"];
export type VaultAuthorizePayload = Extract<
  SessionOutboundMessage,
  { type: "vault.authorize.response" }
>["payload"];
export type VaultListSecretsPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.list_secrets.response" }
>["payload"];
export type VaultSetSecretPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.set_secret.response" }
>["payload"];
export type VaultDeleteSecretPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.delete_secret.response" }
>["payload"];
export type VaultListGrantsPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.list_grants.response" }
>["payload"];
export type VaultSetGrantPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.set_grant.response" }
>["payload"];
export type VaultDeleteGrantPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.delete_grant.response" }
>["payload"];
export type VaultListRequestsPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.list_requests.response" }
>["payload"];
export type VaultResolveRequestPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.resolve_request.response" }
>["payload"];
export type VaultListAuditPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.list_audit.response" }
>["payload"];
export type VaultEnvListCandidatesPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.env.list_candidates.response" }
>["payload"];
export type VaultEnvImportPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.env.import.response" }
>["payload"];
export type VaultSourceBitwardenGetStatusPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.source.bitwarden.get_status.response" }
>["payload"];
export type VaultSourceBitwardenUnlockPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.source.bitwarden.unlock.response" }
>["payload"];
export type VaultSourceBitwardenLockPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.source.bitwarden.lock.response" }
>["payload"];
export type VaultSourceBitwardenRefreshPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.source.bitwarden.refresh.response" }
>["payload"];
export type VaultQuickUnlockEnablePayload = Extract<
  SessionOutboundMessage,
  { type: "vault.quick_unlock.enable.response" }
>["payload"];
export type VaultQuickUnlockDisablePayload = Extract<
  SessionOutboundMessage,
  { type: "vault.quick_unlock.disable.response" }
>["payload"];
export type VaultQuickUnlockProvePayload = Extract<
  SessionOutboundMessage,
  { type: "vault.quick_unlock.prove.response" }
>["payload"];
export type VaultSourceBitwardenSearchItemsPayload = Extract<
  SessionOutboundMessage,
  { type: "vault.source.bitwarden.search_items.response" }
>["payload"];
export type FetchAgentTimelinePayload = FetchAgentTimelineResponseMessage["payload"];
export type AgentForkContextPayload = AgentForkContextResponseMessage["payload"];

export type FetchAgentTimelineDirection = FetchAgentTimelinePayload["direction"];
export type FetchAgentTimelineCursor = NonNullable<FetchAgentTimelinePayload["startCursor"]>;
export interface FetchAgentOptions {
  agentId: string;
  requestId?: string;
  timeout?: number;
}
export interface FetchAgentTimelineOptions {
  /** Request whole-turn pages instead of item-based paging. */
  wholeTurns?: boolean;
  direction?: FetchAgentTimelineDirection;
  cursor?: FetchAgentTimelineCursor;
  limit?: number;
  mergeWindow?: boolean;
  compactionSummaryOnly?: boolean;
  /** Preview long tool-call bodies; fetch one whole with `getAgentToolBody`. */
  stripToolBodies?: boolean;
  requestId?: string;
  timeout?: number;
}

export interface AgentTimelineSearchOptions {
  agentId: string;
  query: string;
  cursor?: number;
}

export type AgentTimelineSearchPayload = Extract<
  SessionOutboundMessage,
  { type: "agent.timeline.search.response" }
>["payload"];

export type AgentTimelinePromptIndexPayload = Extract<
  SessionOutboundMessage,
  { type: "agent.timeline.list_prompts.response" }
>["payload"];

export type AgentTimelinePromptPageRequest = NonNullable<
  Extract<SessionInboundMessage, { type: "agent.timeline.list_prompts.request" }>["page"]
>;

export type ProviderSubagentListPayload = Extract<
  SessionOutboundMessage,
  { type: "agent.provider_subagents.list.response" }
>["payload"];
export type ProviderSubagentTimelinePayload = Extract<
  SessionOutboundMessage,
  { type: "agent.provider_subagents.timeline.get.response" }
>["payload"];
export interface FetchProviderSubagentTimelineOptions {
  direction?: ProviderSubagentTimelinePayload["direction"];
  cursor?: FetchAgentTimelineCursor;
  limit?: number;
  requestId?: string;
  timeout?: number;
}

export interface AgentForkContextOptions {
  boundaryCursor?: FetchAgentTimelineCursor;
  boundaryMessageId?: string;
  requestId?: string;
}

type AgentRefreshedStatusPayload = z.infer<typeof AgentRefreshedStatusPayloadSchema>;
type RestartRequestedStatusPayload = z.infer<typeof RestartRequestedStatusPayloadSchema>;
type ShutdownRequestedStatusPayload = z.infer<typeof ShutdownRequestedStatusPayloadSchema>;
export interface ShutdownServerOptions {
  requestId?: string;
  timeout?: number;
  // Leave terminals running for the next daemon.
  keepTerminals?: boolean;
}
export interface DaemonStatusOptions {
  requestId?: string;
  timeout?: number;
}
export interface DaemonPairingOfferOptions {
  requestId?: string;
  timeout?: number;
}
type DaemonUpdateResponse = z.infer<typeof DaemonUpdateResponseSchema>;
type FetchAgentsPayload = Extract<
  SessionOutboundMessage,
  { type: "fetch_agents_response" }
>["payload"];
type FetchAgentsRequest = Extract<SessionInboundMessage, { type: "fetch_agents_request" }>;
export type FetchAgentsOptions = Omit<FetchAgentsRequest, "type" | "requestId"> & {
  signal?: AbortSignal;
  requestId?: string;
  timeout?: number;
};
export type FetchAgentsEntry = FetchAgentsPayload["entries"][number];
export type FetchAgentsPageInfo = FetchAgentsPayload["pageInfo"];
type FetchAgentHistoryPayload = Extract<
  SessionOutboundMessage,
  { type: "fetch_agent_history_response" }
>["payload"];
type FetchAgentHistoryRequest = Extract<
  SessionInboundMessage,
  { type: "fetch_agent_history_request" }
>;
export type FetchAgentHistoryOptions = Omit<FetchAgentHistoryRequest, "type" | "requestId"> & {
  requestId?: string;
};
export type FetchAgentHistoryEntry = FetchAgentHistoryPayload["entries"][number];
export type FetchAgentHistoryPageInfo = FetchAgentHistoryPayload["pageInfo"];
type FetchRecentProviderSessionsPayload = Extract<
  SessionOutboundMessage,
  { type: "fetch_recent_provider_sessions_response" }
>["payload"];
type FetchRecentProviderSessionsRequest = Extract<
  SessionInboundMessage,
  { type: "fetch_recent_provider_sessions_request" }
>;
export type FetchRecentProviderSessionsOptions = Omit<
  FetchRecentProviderSessionsRequest,
  "type" | "requestId"
> & {
  requestId?: string;
};
export type FetchRecentProviderSessionEntry = FetchRecentProviderSessionsPayload["entries"][number];
type FetchWorkspacesPayload = Extract<
  SessionOutboundMessage,
  { type: "fetch_workspaces_response" }
>["payload"];
type FetchWorkspacesRequest = Extract<SessionInboundMessage, { type: "fetch_workspaces_request" }>;
export type FetchWorkspacesOptions = Omit<FetchWorkspacesRequest, "type" | "requestId"> & {
  signal?: AbortSignal;
  requestId?: string;
};
export type FetchWorkspacesEntry = FetchWorkspacesPayload["entries"][number];
export type FetchWorkspacesPageInfo = FetchWorkspacesPayload["pageInfo"];
export type ActionItemsStatePayload = Extract<
  SessionOutboundMessage,
  { type: "agent.action_items.get.response" }
>["payload"];
export type TaskListPayload = Extract<
  SessionOutboundMessage,
  { type: "task.list.response" }
>["payload"];
export type TaskGetPayload = Extract<
  SessionOutboundMessage,
  { type: "task.get.response" }
>["payload"];
export type TaskCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "task.create.response" }
>["payload"];
export type TaskUpdatePayload = Extract<
  SessionOutboundMessage,
  { type: "task.update.response" }
>["payload"];
export type TaskDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "task.delete.response" }
>["payload"];
export type TaskLinkSetPayload = Extract<
  SessionOutboundMessage,
  { type: "task.link.set.response" }
>["payload"];
export type TaskImportPayload = Extract<
  SessionOutboundMessage,
  { type: "task.import.response" }
>["payload"];
export type LabelListPayload = Extract<
  SessionOutboundMessage,
  { type: "label.list.response" }
>["payload"];
export type LabelCreatePayload = Extract<
  SessionOutboundMessage,
  { type: "label.create.response" }
>["payload"];
export type LabelUpdatePayload = Extract<
  SessionOutboundMessage,
  { type: "label.update.response" }
>["payload"];
export type LabelDeletePayload = Extract<
  SessionOutboundMessage,
  { type: "label.delete.response" }
>["payload"];
export type LabelDeleteInspectPayload = Extract<
  SessionOutboundMessage,
  { type: "label.delete.inspect.response" }
>["payload"];
export type LabelAssignmentSetPayload = Extract<
  SessionOutboundMessage,
  { type: "label.assignment.set.response" }
>["payload"];
export type ProjectSuggestionsPayload = Extract<
  SessionOutboundMessage,
  { type: "project.suggestions.response" }
>["payload"];
export type ProjectSuggestionsOptions = Omit<
  Extract<SessionInboundMessage, { type: "project.suggestions.request" }>,
  "type" | "requestId"
> & { requestId?: string };
export type ProjectListPayload = Extract<
  SessionOutboundMessage,
  { type: "project.list.response" }
>["payload"];
type ProjectListRequest = Extract<SessionInboundMessage, { type: "project.list.request" }>;
export type ProjectListOptions = Omit<ProjectListRequest, "type" | "requestId"> & {
  requestId?: string;
};
export type AttackRunPayload = Extract<
  SessionOutboundMessage,
  { type: "attack.run.get.response" }
>["payload"];
export type AttackRunChangedMessage = Extract<
  SessionOutboundMessage,
  { type: "attack.run.changed" }
>;
export type AttackFindingChangedMessage = Extract<
  SessionOutboundMessage,
  { type: "attack.finding.changed" }
>;
type AttackResponsePayload<T extends CorrelatedResponseType> = CorrelatedResponsePayload<T>;
export interface AttackRunIdOptions {
  runId: string;
  requestId?: string;
}
export interface AutomationCreateOptions {
  definition: AutomationDefinition;
  origin?: AutomationOrigin;
  requestId?: string;
}
export interface AutomationIdOptions {
  automationId: string;
  requestId?: string;
}
export interface AutomationRunIdOptions {
  automationId: string;
  runId: string;
  requestId?: string;
}
export interface HeartbeatCreateOptions {
  agentId: string;
  name?: string;
  prompt: string;
  cadence: HeartbeatCadence;
  maxRuns?: number;
  expiresAt?: string;
  runOnCreate?: boolean;
  requestId?: string;
}
export interface RenameBranchInput {
  cwd: string;
  branch: string;
  requestId?: string;
}
export interface RenameTerminalInput {
  terminalId: string;
  title: string;
  requestId?: string;
}
type OpenProjectPayload = OpenProjectResponseMessage["payload"];
type ProjectAddPayload = ProjectAddResponse["payload"];
export type ProjectCreateDirectoryPayload = ProjectCreateDirectoryResponse["payload"];
export type WorkspaceGithubSearchRepositoriesPayload =
  WorkspaceGithubSearchRepositoriesResponse["payload"];
type ProjectGithubClonePayload = ProjectGithubCloneResponse["payload"];
type ArchiveWorkspacePayload = ArchiveWorkspaceResponseMessage["payload"];
type WorkspaceSetupStatusPayload = WorkspaceSetupStatusResponseMessage["payload"];

export interface FetchAgentResult {
  agent: AgentSnapshotPayload;
  project: ProjectPlacementPayload | null;
}

export interface WaitForFinishResult {
  status: "idle" | "error" | "permission" | "timeout";
  final: AgentSnapshotPayload | null;
  error: string | null;
  lastMessage: string | null;
}

interface Waiter<T> {
  predicate: (msg: SessionOutboundMessage) => T | null;
  resolve(value: T): void;
  reject(error: Error): void;
  timeoutHandle: ReturnType<typeof setTimeout> | null;
  requestId?: string;
  submitted: boolean;
}

interface WaitHandle<T> {
  promise: Promise<T>;
  cancel: (error: Error) => void;
}

interface WaitOptions {
  skipQueue?: boolean;
  requestId?: string;
}

interface CorrelatedResponseIdentity {
  requestId: string;
  responseType?: string;
}

interface PendingBinaryFileRead {
  cwd: string;
  path: string;
  /** The reader waits on its own response type, so a finished transfer sends no explorer reply. */
  silent?: boolean;
}

interface BinaryFileTransferState extends PendingBinaryFileRead {
  mime: string;
  size: number;
  encoding: Extract<
    FileTransferFrame,
    { opcode: typeof FileTransferOpcode.FileBegin }
  >["metadata"]["encoding"];
  modifiedAt: string;
  revision?: string;
  chunks: Uint8Array[];
}

type RpcWaitResult<T> = { kind: "ok"; value: T } | { kind: "error"; error: DaemonRpcError };
type GetDaemonConfigResponse = Extract<
  SessionOutboundMessage,
  { type: "get_daemon_config_response" }
>;
type SetDaemonConfigResponse = Extract<
  SessionOutboundMessage,
  { type: "set_daemon_config_response" }
>;
type CorrelatedResponseMessage =
  | Extract<SessionOutboundMessage, { payload: { requestId: string } }>
  | Extract<SessionOutboundMessage, { type: "terminals_changed" }>
  | GetDaemonConfigResponse
  | SetDaemonConfigResponse;
type CorrelatedResponseType = CorrelatedResponseMessage["type"];
type CorrelatedResponsePayloads = {
  [Message in CorrelatedResponseMessage as Message["type"]]: Message["payload"];
};
type CorrelatedResponsePayload<TType extends CorrelatedResponseType> =
  CorrelatedResponsePayloads[TType];
export type AgentBackgroundWorkListPayload =
  CorrelatedResponsePayload<"agent.background_work.list.response">;
export type AgentBackgroundWorkItem = AgentBackgroundWorkListPayload["items"][number];
export type AgentBackgroundWorkOutputPayload = Omit<
  CorrelatedResponsePayload<"agent.background_work.read_output.response">,
  "requestId" | "error"
>;

type PluginCatalogResponseEntry =
  CorrelatedResponsePayload<"plugin.catalog.get.response">["plugins"][number];
export type PluginCatalogEntry = Omit<PluginCatalogResponseEntry, "clientBundle"> & {
  clientBundle: string;
};

export class DaemonConnectionError extends Error {
  readonly serverId?: string;
  readonly outcome?: "unknown";
  constructor(
    message: string,
    readonly code: "DAEMON_CONNECTION_LOST" | "DAEMON_REQUEST_TIMEOUT" = "DAEMON_CONNECTION_LOST",
    context?: { serverId?: string; outcome?: "unknown"; cause?: Error },
  ) {
    super(message, context?.cause ? { cause: context.cause } : undefined);
    this.serverId = context?.serverId;
    this.outcome = context?.outcome;
    this.name = "DaemonConnectionError";
  }
}

class DaemonRpcError extends Error {
  readonly requestId: string;
  readonly requestType?: string;
  readonly code?: string;
  readonly serverId?: string;
  readonly userMessage: string;

  constructor(params: {
    requestId: string;
    error: string;
    requestType?: string;
    code?: string;
    serverId?: string;
  }) {
    const parts = [params.error];
    if (params.requestType) parts.push(`requestType=${params.requestType}`);
    if (params.code) parts.push(`code=${params.code}`);
    super(parts.join(" "));
    this.name = "DaemonRpcError";
    this.requestId = params.requestId;
    this.requestType = params.requestType;
    this.code = params.code;
    this.serverId = params.serverId;
    this.userMessage = params.error;
  }
}

class DaemonProtocolError extends Error {
  readonly requestId: string;
  readonly responseType?: string;
  readonly code = "invalid_response";

  constructor(identity: CorrelatedResponseIdentity) {
    const responseLabel = identity.responseType ?? "unknown response";
    super(`Response validation failed for ${responseLabel}`);
    this.name = "DaemonProtocolError";
    this.requestId = identity.requestId;
    this.responseType = identity.responseType;
  }
}

class PingTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Ping timed out (${timeoutMs}ms)`);
    this.name = "PingTimeoutError";
  }
}

function toTimeoutError(error: unknown, label: string, timeoutMs: number): Error {
  if (error instanceof PingTimeoutError) {
    return new Error(`${label} timed out (${timeoutMs}ms)`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

const DEFAULT_RECONNECT_BASE_DELAY_MS = 1500;
const DEFAULT_RECONNECT_MAX_DELAY_MS = 30000;
const DEFAULT_SESSION_RPC_TIMEOUT_MS = 60_000;
const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const DEFAULT_LIVENESS_TIMEOUT_MS = 5000;
const LIVENESS_HEARTBEAT_INTERVAL_MS = 10_000;
const LIVENESS_HEARTBEAT_TIMEOUT_MS = 15_000;
const LIVENESS_FAILURE_RECONNECT_THRESHOLD = 2;

/** Default timeout for waiting for connection before sending queued messages */
const DEFAULT_SEND_QUEUE_TIMEOUT_MS = DEFAULT_SESSION_RPC_TIMEOUT_MS;
const DEFAULT_DICTATION_FINISH_ACCEPT_TIMEOUT_MS = DEFAULT_SESSION_RPC_TIMEOUT_MS;
const DEFAULT_DICTATION_FINISH_FALLBACK_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_DICTATION_FINISH_TIMEOUT_GRACE_MS = 5000;

function isWaiterTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("Timeout waiting for message");
}

function normalizeClientId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = globalThis.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function legacyExplorerFileToBytes(file: LegacyFileExplorerFilePayload): FileReadResult {
  let bytes: Uint8Array;
  if (file.encoding === "base64" && file.content) {
    bytes = decodeBase64ToBytes(file.content);
  } else if (file.encoding === "utf-8" && file.content) {
    bytes = new TextEncoder().encode(file.content);
  } else {
    bytes = new Uint8Array();
  }

  return {
    bytes,
    mime: file.mimeType ?? "application/octet-stream",
    size: file.size,
    path: file.path,
    kind: file.kind,
    modifiedAt: file.modifiedAt,
    revision: file.revision,
  };
}

function binaryFileKind(mime: string, encoding: string): FileReadResult["kind"] {
  if (mime.startsWith("image/")) {
    return "image";
  }
  if (encoding === "utf-8" || mime.startsWith("text/") || mime === "application/json") {
    return "text";
  }
  return "binary";
}

function concatByteChunks(chunks: Uint8Array[], size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function getTransportFrameSize(frame: string | Uint8Array | ArrayBuffer): number {
  if (typeof frame === "string") {
    return frame.length;
  }
  return frame.byteLength;
}

function assertTransportFrameFits(frame: string | Uint8Array | ArrayBuffer): void {
  if (typeof frame !== "string") {
    if (frame.byteLength > MAX_WEBSOCKET_MESSAGE_BYTES)
      throw messageTooLargeError(frame.byteLength, MAX_WEBSOCKET_MESSAGE_BYTES);
    return;
  }
  // UTF-8 needs at most three bytes per UTF-16 unit, so only a string near the limit is measured.
  if (frame.length * 3 <= MAX_WEBSOCKET_MESSAGE_BYTES) return;
  const size = new TextEncoder().encode(frame).byteLength;
  if (size > MAX_WEBSOCKET_MESSAGE_BYTES)
    throw messageTooLargeError(size, MAX_WEBSOCKET_MESSAGE_BYTES);
}

function describeInboundTransportFrame(frame: unknown): Record<string, string> {
  if (typeof frame === "string") {
    return { kind: "text", size: String(frame.length), sizeUnit: "utf16-code-units" };
  }
  if (frame instanceof ArrayBuffer || ArrayBuffer.isView(frame)) {
    return { kind: "binary", size: String(frame.byteLength), sizeUnit: "bytes" };
  }
  return { kind: "unknown", size: "0" };
}

function describeRequestIdentity(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const message = "message" in value ? value.message : value;
  if (!message || typeof message !== "object") return {};
  if ("requestId" in message && typeof message.requestId === "string")
    return { requestId: message.requestId };
  if (
    "payload" in message &&
    message.payload &&
    typeof message.payload === "object" &&
    "requestId" in message.payload &&
    typeof message.payload.requestId === "string"
  ) {
    return { requestId: message.payload.requestId };
  }
  return {};
}

function hashForLog(value: string): string {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return `h_${Math.abs(hash).toString(16)}`;
}

function toReasonCode(reason: string | null | undefined): string | null {
  if (!reason) {
    return null;
  }
  const normalized = reason.toLowerCase();
  if (normalized.includes("timed out")) {
    return "connect_timeout";
  }
  if (normalized.includes("disposed")) {
    return "disposed";
  }
  if (normalized.includes("client closed")) {
    return "client_closed";
  }
  if (normalized.includes("transport")) {
    return "transport_error";
  }
  if (normalized.includes("failed to connect")) {
    return "connect_failed";
  }
  return "unknown";
}

interface PendingSend {
  send: () => void | Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
  timeoutHandle: ReturnType<typeof setTimeout>;
}

interface PingProbe {
  promise: Promise<number>;
  resolve: (value: number) => void;
  reject: (error: Error) => void;
  timeoutHandle: ReturnType<typeof setTimeout>;
  startedAt: number;
  receivedActivity: boolean;
  // Whether a timeout on this ping should be recorded as a liveness failure. Only the
  // heartbeat sets this; a latency measurement never drives teardown, even when a
  // heartbeat tick shares (dedupes onto) an in-flight measurement ping.
  drivesLivenessFailure: boolean;
}

function buildFetchAgentsRequest(
  options: FetchAgentsOptions | undefined,
  requestId: string,
): SessionInboundMessage {
  return SessionInboundMessageSchema.parse({
    type: "fetch_agents_request",
    requestId,
    ...(options?.scope ? { scope: options.scope } : {}),
    ...(options?.filter ? { filter: options.filter } : {}),
    ...(options?.sort ? { sort: options.sort } : {}),
    ...(options?.page ? { page: options.page } : {}),
    ...(options?.subscribe ? { subscribe: options.subscribe } : {}),
    ...(options?.sync ? { sync: options.sync } : {}),
    ...(options?.includeBackground !== undefined
      ? { includeBackground: options.includeBackground }
      : {}),
  });
}

// Reads whose response depends only on the request body, so concurrent callers can share one.
const SHARED_READ_REQUESTS: ReadonlySet<string> = new Set([
  "get_providers_snapshot_request",
  "get_daemon_config_request",
  "plugin.list.request",
  "workspace.script.list.request",
  "automation.list.request",
  "automation.draft.list.request",
  "flow.list.request",
  "goal.list.request",
  "prompt.list.request",
  "provider.harness_updates.check.request",
]);

export class DaemonClient {
  private readonly providerSnapshotUpdates = new ProviderSnapshotUpdates({
    active: (message) => this.owned.owns(message),
    fetch: (cwd) => this.requestProvidersSnapshot({ cwd }),
    emit: (message) => this.deliverSessionMessage(message),
    failed: (error) => this.logger.error({ err: error }, "Failed to resolve provider snapshot"),
  });
  private readonly owned = new OwnedSubscriptions({
    release: async (subscriptionId) => {
      if (!this.isConnected) return;
      try {
        await this.sendCorrelatedSessionRequest({
          message: { type: "subscription.release.request", subscriptionId },
          responseType: "subscription.release.response",
        });
      } catch (error) {
        this.disposeTransport(1001, "Subscription release failed");
        this.scheduleReconnect({ reason: "Subscription release failed" });
        throw error;
      }
    },
    failed: (error) => this.logger.error({ err: error }, "Subscription failed"),
  });
  private transport: DaemonTransport | null = null;
  private chunkedTransport: ChunkedTransport | null = null;
  private helloAuth: HelloAuth;
  private transportCleanup: Array<() => void> = [];
  private rawMessageListeners: Set<(message: SessionOutboundMessage) => void> = new Set();
  private messageHandlers: Map<
    SessionOutboundMessage["type"],
    Set<(message: SessionOutboundMessage) => void>
  > = new Map();
  private eventListeners: Set<DaemonEventHandler> = new Set();
  private waiters: Set<Waiter<unknown>> = new Set();
  private checkoutStatusInFlight: Map<string, Promise<CheckoutStatusPayload>> = new Map();
  private connectionListeners: Set<(status: ConnectionState) => void> = new Set();
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;
  private pendingGenericTransportErrorTimeout: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private traceConnectionAttempt = 0;
  private shouldReconnect = true;
  private connectPromise: Promise<void> | null = null;
  private connectResolve: (() => void) | null = null;
  private connectReject: ((error: Error) => void) | null = null;
  private lastErrorValue: string | null = null;
  private destinationServerId: string | undefined;
  private connectionFailure: Error | undefined;
  private authFailureReasonValue: DaemonAuthFailureReason | null = null;
  private connectionState: ConnectionState = { status: "idle" };
  private readonly terminalStreams = new TerminalStreamRouter();
  private pendingBinaryFileReads = new Map<string, PendingBinaryFileRead>();
  private activeBinaryFileTransfers = new Map<string, BinaryFileTransferState>();
  private completedBinaryFileReads = new Map<string, FileReadResult>();
  /** The last catalog's client bundles by plugin id, so later catalogs can leave them out. */
  private pluginClientBundles = new Map<
    string,
    { clientBundleHash: string; clientBundle: string }
  >();
  private pluginClientBundleStore: PluginClientBundleStore | undefined;
  private pluginClientBundlesLoaded: Promise<void> | undefined;
  private pluginClientBundlesWrite: PluginClientBundle[] | undefined;
  private pluginClientBundlesWriting = false;
  private logger: Logger;
  private pendingSendQueue: PendingSend[] = [];
  // Identical `SHARED_READ_REQUESTS` issued while one is in flight share its response. Screens
  // that mount together each ask for the same snapshot, config or list; over a tunnel every copy
  // costs a round trip and the response bytes.
  private readonly inflightReads = new Map<string, Promise<unknown>>();
  private readonly logConnectionPath: "direct" | "relay";
  private readonly logServerId: string | null;
  private readonly logClientIdHash: string;
  private readonly logGeneration: number | null;
  private lastServerInfoMessage: ServerInfoStatusPayload | null = null;
  private runtimeMetricsInterval: ReturnType<typeof setInterval> | null = null;
  private runtimeMetrics: DaemonClientRuntimeMetrics | null = null;
  private pingProbe: PingProbe | null = null;
  private livenessHeartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private lastLivenessRttMs: number | null = null;
  private consecutiveLivenessFailures = 0;
  private consecutiveSubscriptionFailures = 0;

  constructor(private config: DaemonClientConfig) {
    this.logger = config.logger ?? consoleLogger;
    this.logConnectionPath = isRelayClientWebSocketUrl(this.config.url) ? "relay" : "direct";
    let parsedUrlForLog: URL | null = null;
    try {
      parsedUrlForLog = new URL(this.config.url);
    } catch {
      parsedUrlForLog = null;
    }
    const parsedServerIdForLog = normalizeClientId(parsedUrlForLog?.searchParams.get("serverId"));
    this.logServerId = parsedServerIdForLog ?? parsedUrlForLog?.host ?? null;
    const resolvedClientId = normalizeClientId(this.config.clientId);
    if (!resolvedClientId) {
      throw new Error("Daemon client requires a non-empty clientId");
    }
    this.config.clientId = resolvedClientId;
    this.logClientIdHash = hashForLog(resolvedClientId);
    this.logGeneration =
      typeof this.config.runtimeGeneration === "number" &&
      Number.isFinite(this.config.runtimeGeneration)
        ? this.config.runtimeGeneration
        : null;
    const runtimeMetricsIntervalMs =
      typeof config.runtimeMetricsIntervalMs === "number" && config.runtimeMetricsIntervalMs > 0
        ? config.runtimeMetricsIntervalMs
        : 0;
    if (runtimeMetricsIntervalMs > 0) {
      const runtimeMetricsWindowMs =
        typeof config.runtimeMetricsWindowMs === "number" && config.runtimeMetricsWindowMs > 0
          ? Math.max(config.runtimeMetricsWindowMs, runtimeMetricsIntervalMs)
          : undefined;
      this.runtimeMetrics = new DaemonClientRuntimeMetrics(
        this.logger,
        {
          connectionPath: this.logConnectionPath,
          serverId: this.logServerId,
          getConnectionStatus: () => this.connectionState.status,
        },
        runtimeMetricsWindowMs ? { windowMs: runtimeMetricsWindowMs } : undefined,
      );
      this.runtimeMetricsInterval = setInterval(() => {
        this.runtimeMetrics?.flush();
      }, runtimeMetricsIntervalMs);
    }
  }

  // ============================================================================
  // Connection
  // ============================================================================

  async connect(): Promise<void> {
    if (this.connectionState.status === "disposed") {
      throw new Error("Daemon client is disposed");
    }
    if (this.connectionState.status === "connected") {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.shouldReconnect = true;
    this.connectPromise = new Promise((resolve, reject) => {
      this.connectResolve = resolve;
      this.connectReject = reject;
      this.attemptConnect();
    });

    return this.connectPromise;
  }

  private async attemptConnect(): Promise<void> {
    if (this.connectionState.status === "disposed") {
      this.rejectConnect(new Error("Daemon client is disposed"));
      return;
    }
    if (!this.shouldReconnect) {
      this.rejectConnect(new Error("Daemon client is closed"));
      return;
    }

    if (this.connectionState.status === "connecting") {
      return;
    }
    // This attempt supersedes any retry the last disconnect scheduled. Left
    // armed, that retry would tear down the connection this attempt opens.
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    try {
      const resolution = resolveConnectionAuth(this.config);
      const selected = resolution instanceof Promise ? await resolution : resolution;
      if (!this.shouldReconnect) return;
      this.helloAuth = selected.helloAuth;
      // Reconnect can overlap with browser close/error delivery ordering.
      // Always dispose previous transport before constructing the next one.
      this.disposeTransport();
      const baseTransportFactory =
        this.config.transportFactory ??
        createWebSocketTransportFactory(this.config.webSocketFactory ?? defaultWebSocketFactory);
      const isRelayTransport = isRelayClientWebSocketUrl(this.config.url);
      this.assertEncryptedRelayAuth(selected.helloAuth, isRelayTransport);

      // Relay upgrades are routing only: credentials never reach the relay socket.
      let transportFactory = isRelayTransport
        ? createRelayUpgradeTransportFactory(baseTransportFactory)
        : baseTransportFactory;
      // Endpoint security is selected by configuration, never inferred from the URL.
      if (this.config.e2ee?.enabled === true) {
        const daemonPublicKeyB64 = this.config.e2ee.daemonPublicKeyB64;
        if (!daemonPublicKeyB64) {
          throw new Error("daemonPublicKeyB64 is required for relay E2EE");
        }
        transportFactory = createRelayE2eeTransportFactory({
          baseFactory: transportFactory,
          daemonPublicKeyB64,
          logger: this.logger,
        });
      }
      const transportUrl = this.resolveTransportUrlForAttempt();
      const transport = transportFactory({
        url: transportUrl,
        headers: selected.headers,
        ...(selected.protocols ? { protocols: selected.protocols } : {}),
      });
      this.traceConnectionAttempt += 1;
      this.transport = transport;
      this.chunkedTransport = new ChunkedTransport({
        get supportsDrain() {
          return transport.supportsDrain;
        },
        get frameBytes() {
          return transport.maxFrameBytes ?? 32 * 1024 * 1024;
        },
        send: (frame) => transport.send(frame),
        onFailure: () => transport.close(4003, "Transport send failed"),
        deliver: (frame) => this.handleTransportMessage(frame),
        onActivity: () => this.recordTransportActivity(),
      });
      this.lastServerInfoMessage = null;
      this.authFailureReasonValue = null;

      this.updateConnectionState(
        {
          status: "connecting",
          attempt: this.reconnectAttempt,
        },
        { event: "CONNECT_REQUEST" },
      );
      this.resetConnectTimeout();
      const timeoutMs = Math.max(1, this.config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS);
      this.connectTimeout = setTimeout(() => {
        if (this.connectionState.status !== "connecting") {
          return;
        }
        this.lastErrorValue = "Connection timed out";
        this.disposeTransport(1001, "Connection timed out");
        this.scheduleReconnect({
          reason: "Connection timed out",
          event: "CONNECT_TIMEOUT",
          reasonCode: "connect_timeout",
        });
      }, timeoutMs);

      this.transportCleanup = [
        transport.onOpen(() => {
          this.traceInstant("pimi.connection.open");
          if (this.pendingGenericTransportErrorTimeout) {
            clearTimeout(this.pendingGenericTransportErrorTimeout);
            this.pendingGenericTransportErrorTimeout = null;
          }
          this.lastErrorValue = null;
          void this.sendHelloMessage();
        }),
        transport.onClose((event) => {
          this.traceInstant("pimi.connection.close", {
            code: String(
              event && typeof event === "object" && "code" in event ? event.code : "unknown",
            ),
          });
          this.resetConnectTimeout();
          if (this.pendingGenericTransportErrorTimeout) {
            clearTimeout(this.pendingGenericTransportErrorTimeout);
            this.pendingGenericTransportErrorTimeout = null;
          }
          this.authFailureReasonValue ??= authFailureFromLegacyClose(event);
          // An endpoint security policy close cannot be fixed by retrying.
          const securityFailure = describeEndpointSecurityClose(event);
          if (securityFailure) this.setReconnectEnabled(false);
          const reason = this.authFailureReasonValue
            ? new DaemonAuthenticationError(this.authFailureReasonValue).message
            : (securityFailure ?? describeTransportClose(event));
          if (reason) {
            this.lastErrorValue = reason;
          }
          this.scheduleReconnect({
            reason,
            failure: event instanceof Error ? event : undefined,
            event: "TRANSPORT_CLOSE",
            reasonCode: "transport_closed",
          });
        }),
        transport.onError((event) => {
          if (this.transport !== transport) return;
          this.traceInstant("pimi.connection.error");
          this.resetConnectTimeout();
          const reason = describeTransportError(event);
          const isGeneric = reason === "Transport error";
          // Browser WebSocket.onerror often provides no useful details and is followed
          // by a close event (often with code 1006). Prefer surfacing the close details
          // instead of immediately disconnecting with a generic "Transport error".
          if (isGeneric) {
            this.lastErrorValue ??= reason;
            if (!this.pendingGenericTransportErrorTimeout) {
              this.pendingGenericTransportErrorTimeout = setTimeout(() => {
                this.pendingGenericTransportErrorTimeout = null;
                if (
                  this.transport === transport &&
                  (this.connectionState.status === "connected" ||
                    this.connectionState.status === "connecting")
                ) {
                  this.lastErrorValue = reason;
                  this.disposeTransport();
                  this.scheduleReconnect({
                    reason,
                    failure: event instanceof Error ? event : undefined,
                    event: "TRANSPORT_ERROR",
                    reasonCode: "transport_error",
                  });
                }
              }, 250);
            }
            return;
          }

          if (this.pendingGenericTransportErrorTimeout) {
            clearTimeout(this.pendingGenericTransportErrorTimeout);
            this.pendingGenericTransportErrorTimeout = null;
          }
          this.lastErrorValue = reason;
          // Dispose the broken transport before scheduling reconnect so a trailing onClose from
          // the same socket (common on Android OkHttp) never double-increments reconnect backoff.
          this.disposeTransport();
          this.scheduleReconnect({
            reason,
            failure: event instanceof Error ? event : undefined,
            event: "TRANSPORT_ERROR",
            reasonCode: "transport_error",
          });
        }),
        transport.onMessage((data) => {
          if (this.transport !== transport) return;
          const bytes = asUint8Array(data);
          try {
            if (typeof data === "string" || bytes)
              this.chunkedTransport!.receive(typeof data === "string" ? data : bytes!);
            else this.handleTransportMessage(data);
          } catch (error) {
            if (!(error instanceof ChunkedTransportProtocolError)) throw error;
            transport.close(4003, "Invalid chunked transport");
          }
        }),
      ];
    } catch (error) {
      this.resetConnectTimeout();
      const message = error instanceof Error ? error.message : "Failed to connect";
      this.lastErrorValue = message;
      this.scheduleReconnect({
        reason: message,
        event: "CONNECT_FAILED",
        reasonCode: "connect_failed",
      });
      this.rejectConnect(error instanceof Error ? error : new Error(message));
    }
  }

  private assertEncryptedRelayAuth(helloAuth: HelloAuth, isRelayTransport: boolean): void {
    if (!isRelayTransport || !helloAuth || this.config.e2ee?.enabled === true) return;
    this.setReconnectEnabled(false);
    throw new Error("Relay credentials require E2EE");
  }

  private resolveConnect(): void {
    if (this.connectResolve) {
      this.connectResolve();
    }
    this.connectPromise = null;
    this.connectResolve = null;
    this.connectReject = null;
  }

  private rejectConnect(error: Error): void {
    if (this.connectReject) {
      this.connectReject(error);
    }
    this.connectPromise = null;
    this.connectResolve = null;
    this.connectReject = null;
  }

  async close(): Promise<void> {
    if (this.connectionState.status === "disposed") {
      return;
    }
    this.shouldReconnect = false;
    this.rejectConnect(new Error("Daemon client closed"));
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    this.resetConnectTimeout();
    this.disposeTransport(1000, "Client closed");
    this.providerSnapshotUpdates.clear();
    this.clearWaiters(new Error("Daemon client closed"));
    await this.owned.close();
    this.creations.close();
    this.rejectPendingSendQueue(new Error("Daemon client closed"));
    this.rejectPingProbe(new Error("Daemon client closed"));
    this.terminalStreams.clearSlots();
    this.lastServerInfoMessage = null;
    if (this.runtimeMetricsInterval) {
      clearInterval(this.runtimeMetricsInterval);
      this.runtimeMetricsInterval = null;
      this.runtimeMetrics?.flush({ final: true });
      this.runtimeMetrics = null;
    }
    this.updateConnectionState(
      { status: "disposed" },
      { event: "DISPOSE", reason: "Client closed", reasonCode: "disposed" },
    );
  }

  ensureConnected(options?: { verify?: boolean; fastVerify?: boolean }): void {
    if (this.connectionState.status === "disposed") {
      return;
    }
    if (!this.shouldReconnect) {
      this.shouldReconnect = true;
    }
    if (this.connectionState.status === "connected") {
      if (options?.fastVerify) {
        this.reconnectAttempt = 0;
        this.fastVerifyLiveness();
      } else if (options?.verify) {
        this.tickLivenessHeartbeat();
      }
      return;
    }
    if (this.connectionState.status === "connecting") {
      if (options?.fastVerify) {
        // A network bounce (e.g. phone Wi-Fi disconnect/reconnect) can leave a TCP SYN wedged on
        // the dead interface. Tear down the stalled socket and reconnect immediately.
        this.reconnectAttempt = 0;
        this.disposeTransport();
        this.attemptConnect();
      }
      return;
    }
    this.reconnectAttempt = 0;
    if (this.connectPromise) {
      this.attemptConnect();
      return;
    }
    void this.connect().catch((error: unknown) =>
      this.logger.debug({ err: error }, "Connection attempt ended"),
    );
  }

  private fastVerifyLiveness(): void {
    this.stopLivenessHeartbeat();
    const transport = this.transport;
    void this.runFastLivenessCheck(transport);
  }

  private async runFastLivenessCheck(transport: DaemonTransport | null): Promise<void> {
    try {
      const alive = await this.livenessPing({ timeoutMs: 4_000 });
      if (this.transport !== transport) return;
      if (!alive) {
        this.reconnectAttempt = 0;
        this.disposeTransport();
        this.scheduleReconnect({
          reason: "Connection stalled after network change",
          event: "LIVENESS_TIMEOUT",
          reasonCode: "liveness_timeout",
        });
        return;
      }
      this.scheduleNextLivenessHeartbeat();
    } catch {
      if (this.transport === transport) this.scheduleNextLivenessHeartbeat();
    }
  }

  private recordTransportActivity(): void {
    this.consecutiveLivenessFailures = 0;
    if (this.pingProbe) this.pingProbe.receivedActivity = true;
  }

  requireConnectedHosts(): void {
    if (!this.isConnected)
      throw Object.assign(new Error("The managing daemon is offline"), {
        code: "host_offline",
        serverId: this.destinationServerId,
      });
  }
  async listHosts(): Promise<HostDirectory> {
    this.requireConnectedHosts();
    return (
      await this.sendCorrelatedSessionRequest({
        message: { type: "hosts.list.request" },
        responseType: "hosts.list.response",
      })
    ).directory;
  }
  observeHosts(): OwnedSubscription<HostDirectory> {
    this.requireConnectedHosts();
    return this.owned.observe(async (accept) => {
      const result = await this.sendCorrelatedSessionRequest({
        message: { type: "hosts.list.request", observe: true },
        responseType: "hosts.list.response",
      });
      if (!result.subscriptionId) throw new Error("Host omitted subscription identity");
      const snapshot = { ...result.directory, subscriptionId: result.subscriptionId };
      accept(snapshot);
      return snapshot;
    });
  }
  async addHost(input: HostAdd) {
    this.requireConnectedHosts();
    return (
      await this.sendCorrelatedSessionRequest({
        message: { type: "hosts.add.request", input },
        responseType: "hosts.add.response",
      })
    ).host;
  }
  async updateHost(registrationId: string, patch: HostUpdate) {
    this.requireConnectedHosts();
    return (
      await this.sendCorrelatedSessionRequest({
        message: { type: "hosts.update.request", registrationId, patch },
        responseType: "hosts.update.response",
      })
    ).host;
  }
  async removeHost(registrationId: string): Promise<void> {
    this.requireConnectedHosts();
    await this.sendCorrelatedSessionRequest({
      message: { type: "hosts.remove.request", registrationId },
      responseType: "hosts.remove.response",
    });
  }
  async openHostRoute(serverId: string, scopeId: string): Promise<string> {
    this.requireConnectedHosts();
    try {
      return (
        await this.sendCorrelatedSessionRequest({
          message: { type: "hosts.route.open.request", serverId, scopeId },
          responseType: "hosts.route.open.response",
        })
      ).routeId;
    } catch (error) {
      throw Object.assign(error instanceof Error ? error : new Error("Host route failed"), {
        serverId,
      });
    }
  }
  async openHostLink(channelId: string): Promise<string> {
    this.requireConnectedHosts();
    return (
      await this.sendCorrelatedSessionRequest({
        message: { type: "hosts.link.open.request", channelId },
        responseType: "hosts.link.open.response",
      })
    ).routeId;
  }
  sendHostFrame(routeId: string, data: string | Uint8Array): Promise<void> {
    if (typeof data === "string") {
      return this.sendSessionMessageStrict({
        type: "hosts.route.frame.request",
        routeId,
        data,
        binary: false,
      });
    } else {
      if (!this.isConnected || !this.transport) throw this.unavailableError();
      return this.sendTransportFrame(encodeHostRouteFrame(routeId, data));
    }
  }
  private readonly hostFrameListeners = new Set<(frame: HostRouteFrame) => void>();
  subscribeHostFrames(handler: (frame: HostRouteFrame) => void): () => void {
    this.hostFrameListeners.add(handler);
    return () => this.hostFrameListeners.delete(handler);
  }
  cancelHostRoute(scopeId: string): void {
    if (this.isConnected && this.transport)
      this.sendSessionMessageStrict({ type: "hosts.route.close.request", scopeId });
  }
  closeHostRoute(routeId: string): void {
    if (this.isConnected && this.transport)
      this.sendSessionMessageStrict({ type: "hosts.route.close.request", routeId });
  }

  getConnectionState(): ConnectionState {
    return this.connectionState;
  }

  subscribeConnectionStatus(listener: (status: ConnectionState) => void): () => void {
    this.connectionListeners.add(listener);
    listener(this.connectionState);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  get isConnected(): boolean {
    return this.connectionState.status === "connected";
  }

  get isConnecting(): boolean {
    return this.connectionState.status === "connecting";
  }

  get lastError(): string | null {
    return this.lastErrorValue;
  }

  get authFailureReason(): DaemonAuthFailureReason | null {
    return this.authFailureReasonValue;
  }

  getLastLivenessRttMs(): number | null {
    return this.lastLivenessRttMs;
  }

  // ============================================================================
  // Message Subscription
  // ============================================================================

  /** Drain capability inherited by transports routed through this connection. */
  get supportsDrain(): boolean {
    return this.transport?.supportsDrain !== false;
  }

  subscribe(handler: DaemonEventHandler): () => void {
    this.eventListeners.add(handler);
    return () => {
      this.eventListeners.delete(handler);
    };
  }

  subscribeRawMessages(handler: (message: SessionOutboundMessage) => void): () => void {
    this.rawMessageListeners.add(handler);
    return () => {
      this.rawMessageListeners.delete(handler);
    };
  }

  on<TType extends SessionOutboundMessage["type"]>(
    type: TType,
    handler: (message: Extract<SessionOutboundMessage, { type: TType }>) => void,
  ): () => void;
  on(handler: DaemonEventHandler): () => void;
  on(
    arg1: SessionOutboundMessage["type"] | DaemonEventHandler,
    arg2?: (message: SessionOutboundMessage) => void,
  ): () => void {
    if (typeof arg1 === "function") {
      return this.subscribe(arg1);
    }

    const type = arg1;
    const handler = arg2!;

    if (!this.messageHandlers.has(type)) {
      this.messageHandlers.set(type, new Set());
    }
    this.messageHandlers.get(type)!.add(handler);

    return () => {
      const handlers = this.messageHandlers.get(type);
      if (!handlers) {
        return;
      }
      handlers.delete(handler);
      if (handlers.size === 0) {
        this.messageHandlers.delete(type);
      }
    };
  }

  onAgentAttentionRequired(
    handler: (notification: AgentAttentionRequiredNotification) => void,
  ): () => void {
    return this.on("agent_attention_required", (message) => {
      handler(message.payload);
    });
  }

  // ============================================================================
  // Core Send Helpers
  // ============================================================================

  private beginTraceSection(name: string, args?: Record<string, string>): boolean {
    const trace = this.config.trace;
    if (!trace?.isEnabled()) {
      return false;
    }
    trace.beginSection(name, { ...args, connectionAttempt: String(this.traceConnectionAttempt) });
    return true;
  }

  private endTraceSection(isOpen: boolean): void {
    if (isOpen) {
      this.config.trace?.endSection();
    }
  }

  private traceInstant(name: string, args?: Record<string, string>): void {
    const isOpen = this.beginTraceSection(name, args);
    this.endTraceSection(isOpen);
  }

  private beginSessionDispatchTrace(message: SessionOutboundMessage): boolean {
    if (!this.config.trace?.isEnabled()) return false;
    const fields = { messageType: message.type, ...describeRequestIdentity(message) };
    this.traceInstant("pimi.ws.message.inbound", { envelopeType: "session", ...fields });
    return this.beginTraceSection("pimi.ws.dispatch", fields);
  }

  private sendJsonMessage(
    envelopeType: string,
    messageType: string,
    message: unknown,
    submitted?: () => void,
  ): Promise<void> {
    const isOpen =
      this.config.trace?.isEnabled() === true &&
      this.beginTraceSection("pimi.ws.message.outbound", {
        envelopeType,
        messageType,
        ...describeRequestIdentity(message),
      });
    try {
      return this.sendTransportFrame(JSON.stringify(message), submitted);
    } finally {
      this.endTraceSection(isOpen);
    }
  }

  private sendSessionPayload(payload: SessionInboundMessage): Promise<void> {
    return this.sendJsonMessage(
      "session",
      payload.type,
      { type: "session", message: payload },
      () => {
        if (!("requestId" in payload) || typeof payload.requestId !== "string") return;
        for (const waiter of this.waiters) {
          if (waiter.requestId === payload.requestId) waiter.submitted = true;
        }
      },
    );
  }

  private sendTransportFrame(
    frame: string | Uint8Array | ArrayBuffer,
    submitted?: () => void,
  ): Promise<void> {
    if (!this.transport) {
      throw this.unavailableError();
    }
    // The daemon closes the connection on an oversized message, and creations resubmit on reconnect.
    assertTransportFrameFits(frame);
    const isOpen = this.beginTraceSection("pimi.ws.frame.outbound", {
      kind: typeof frame === "string" ? "text" : "binary",
      size: String(getTransportFrameSize(frame)),
      sizeUnit: typeof frame === "string" ? "utf16-code-units" : "bytes",
    });
    try {
      submitted?.();
      const payload = typeof frame === "string" ? frame : asUint8Array(frame)!;
      return this.chunkedTransport!.send(payload);
    } finally {
      this.endTraceSection(isOpen);
    }
  }

  /**
   * Send a session message. For fire-and-forget messages (heartbeats, etc.),
   * failures are suppressed if `suppressSendErrors` is configured.
   * For RPC methods that wait for responses, use `sendSessionMessageOrThrow` instead.
   */
  private sendSessionMessage(message: SessionInboundMessage): void {
    if (!this.transport || this.connectionState.status !== "connected") {
      if (this.config.suppressSendErrors) {
        return;
      }
      throw new Error(`Transport not connected (status: ${this.connectionState.status})`);
    }
    const payload = SessionInboundMessageSchema.parse(message);
    try {
      this.sendSessionPayload(payload);
    } catch (error) {
      if (this.config.suppressSendErrors) {
        return;
      }
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private sendBinaryFrame(frame: Uint8Array): Promise<void> {
    if (!this.transport || this.connectionState.status !== "connected") {
      if (this.config.suppressSendErrors) {
        return Promise.resolve();
      }
      throw new Error(`Transport not connected (status: ${this.connectionState.status})`);
    }
    try {
      this.traceInstant("pimi.ws.message.outbound", {
        envelopeType: "binary",
        messageType: "binary",
      });
      return this.sendTransportFrame(frame);
    } catch (error) {
      if (this.config.suppressSendErrors) {
        return Promise.resolve();
      }
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  /**
   * Send a session message for RPC methods that create waiters.
   * If the connection is still being established ("connecting"), the message
   * is queued and will be sent once connected (or rejected after timeout).
   * This prevents waiters from hanging forever when called during connection.
   */
  private sendSessionMessageOrThrow(message: SessionInboundMessage): Promise<void> {
    return this.sendWhenConnected(() => {
      const payload = SessionInboundMessageSchema.parse(message);
      return this.sendSessionPayload(payload);
    });
  }

  /** Resolves once connected, waiting out a connection that is still being established. */
  private whenConnected(): Promise<void> {
    return this.sendWhenConnected(() => undefined);
  }

  private sendWhenConnected(send: () => void | Promise<void>): Promise<void> {
    const status = this.connectionState.status;

    // If connected, send immediately
    if (this.transport && status === "connected") {
      return Promise.resolve(send());
    }

    // If connecting, queue the message to be sent once connected
    if (status === "connecting") {
      return new Promise((resolve, reject) => {
        const timeoutHandle = setTimeout(() => {
          // Remove from queue
          const idx = this.pendingSendQueue.findIndex((p) => p.resolve === resolve);
          if (idx !== -1) {
            this.pendingSendQueue.splice(idx, 1);
          }
          reject(
            new DaemonConnectionError(
              "Timed out waiting for connection to send message",
              "DAEMON_REQUEST_TIMEOUT",
            ),
          );
        }, DEFAULT_SEND_QUEUE_TIMEOUT_MS);

        this.pendingSendQueue.push({ send, resolve, reject, timeoutHandle });
      });
    }

    // Not connected and not connecting - fail immediately
    return Promise.reject(this.unavailableError());
  }

  /**
   * Flush pending send queue - called when connection is established.
   */
  private flushPendingSendQueue(): void {
    const queue = this.pendingSendQueue;
    this.pendingSendQueue = [];

    for (const pending of queue) {
      clearTimeout(pending.timeoutHandle);
      try {
        if (this.transport && this.connectionState.status === "connected") {
          void Promise.resolve(pending.send()).then(pending.resolve, pending.reject);
        } else {
          pending.reject(new DaemonConnectionError("Connection lost before message could be sent"));
        }
      } catch (error) {
        pending.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  /**
   * Reject all pending sends - called when connection fails or is closed.
   */
  private rejectPendingSendQueue(error: Error): void {
    const queue = this.pendingSendQueue;
    this.pendingSendQueue = [];

    for (const pending of queue) {
      clearTimeout(pending.timeoutHandle);
      pending.reject(error);
    }
  }

  private async sendRequest<T>(params: {
    requestId: string;
    message: SessionInboundMessage;
    timeout?: number;
    select: (msg: SessionOutboundMessage) => T | null;
    options?: { skipQueue?: boolean };
    /** Sends the request in another form, such as a binary frame; defaults to `message`. */
    transmit?: () => Promise<void>;
  }): Promise<T> {
    const timeout = params.timeout ?? DEFAULT_SESSION_RPC_TIMEOUT_MS;
    const { promise, cancel } = this.waitForWithCancel<RpcWaitResult<T>>(
      (msg) => {
        if (msg.type === "rpc_error" && msg.payload.requestId === params.requestId) {
          return {
            kind: "error",
            error: new DaemonRpcError({
              requestId: msg.payload.requestId,
              serverId: this.destinationServerId,
              error: msg.payload.error,
              requestType: msg.payload.requestType,
              code: msg.payload.code,
            }),
          };
        }
        const value = params.select(msg);
        if (value === null) {
          return null;
        }
        return { kind: "ok", value };
      },
      timeout,
      { ...params.options, requestId: params.requestId },
    );

    // The response deadline still applies while the transport waits for drain.
    void promise.catch(() => undefined);
    try {
      const sent = params.transmit
        ? params.transmit()
        : this.sendSessionMessageOrThrow(params.message);
      const result = await Promise.race([promise, sent.then(() => promise)]);
      if (result.kind === "error") throw result.error;
      return result.value;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      cancel(err);
      throw err;
    }
  }

  private async sendCorrelatedRequest<
    TResponseType extends CorrelatedResponseType,
    TResult = CorrelatedResponsePayload<TResponseType>,
  >(params: {
    requestId: string;
    message: SessionInboundMessage;
    timeout?: number;
    responseType: TResponseType;
    options?: { skipQueue?: boolean };
    selectPayload?: (payload: CorrelatedResponsePayload<TResponseType>) => TResult | null;
    transmit?: () => Promise<void>;
  }): Promise<TResult> {
    return this.sendRequest({
      requestId: params.requestId,
      message: params.message,
      timeout: params.timeout,
      options: params.options,
      ...(params.transmit ? { transmit: params.transmit } : {}),
      select: (msg) => {
        const correlated = msg as CorrelatedResponseMessage;
        if (correlated.type !== params.responseType) {
          return null;
        }
        const payload = correlated.payload as unknown as CorrelatedResponsePayload<TResponseType>;
        if (payload.requestId !== params.requestId) {
          return null;
        }
        if (!params.selectPayload) {
          return payload as TResult;
        }
        return params.selectPayload(payload);
      },
    });
  }

  private sendCorrelatedSessionRequest<
    TResponseType extends CorrelatedResponseType,
    TResult = CorrelatedResponsePayload<TResponseType>,
  >(params: {
    requestId?: string;
    message: { type: SessionInboundMessage["type"] } & Record<string, unknown>;
    responseType: TResponseType;
    timeout?: number;
    selectPayload?: (payload: CorrelatedResponsePayload<TResponseType>) => TResult | null;
  }): Promise<TResult> {
    if (params.requestId === undefined && SHARED_READ_REQUESTS.has(params.message.type)) {
      const key = JSON.stringify(params.message);
      const existing = this.inflightReads.get(key);
      if (existing) return existing as Promise<TResult>;
      const pending: Promise<TResult> = this.sendCorrelatedSessionRequest({
        ...params,
        requestId: this.createRequestId(),
      }).finally(() => {
        if (this.inflightReads.get(key) === pending) this.inflightReads.delete(key);
      });
      this.inflightReads.set(key, pending);
      return pending;
    }
    const resolvedRequestId = this.createRequestId(params.requestId);
    const message = SessionInboundMessageSchema.parse({
      ...params.message,
      requestId: resolvedRequestId,
    });
    return this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message,
      responseType: params.responseType,
      timeout: params.timeout,
      options: { skipQueue: true },
      ...(params.selectPayload ? { selectPayload: params.selectPayload } : {}),
    });
  }

  private sendNamespacedCorrelatedSessionRequest<
    TResponseType extends CorrelatedResponseType,
    TResult = CorrelatedResponsePayload<TResponseType>,
  >(params: {
    requestId?: string;
    message: { type: Extract<SessionInboundMessage["type"], `${string}.request`> } & Record<
      string,
      unknown
    >;
    timeout?: number;
    selectPayload?: (payload: CorrelatedResponsePayload<TResponseType>) => TResult | null;
  }): Promise<TResult> {
    const responseType = params.message.type.replace(/\.request$/, ".response") as TResponseType;
    return this.sendCorrelatedSessionRequest({
      ...params,
      responseType,
    });
  }

  private unavailableError(): DaemonConnectionError {
    return new DaemonConnectionError("Transport not connected", "DAEMON_CONNECTION_LOST", {
      serverId: this.destinationServerId,
      cause: this.connectionFailure,
    });
  }

  private sendSessionMessageStrict(message: SessionInboundMessage): Promise<void> {
    if (!this.transport || this.connectionState.status !== "connected") {
      throw this.unavailableError();
    }
    const payload = SessionInboundMessageSchema.parse(message);
    try {
      return this.sendSessionPayload(payload);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  async clearAgentAttention(agentId: string | string[]): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "clear_agent_attention",
      agentId,
      requestId,
    });
    await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "clear_agent_attention_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  async clearWorkspaceAttention(workspaceId: string | string[]): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "workspace.clear_attention.request",
      workspaceId,
      requestId,
    });
    const response = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "workspace.clear_attention.response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!response.success) {
      throw new Error(response.error ?? "Failed to clear workspace attention");
    }
  }

  async markWorkspaceUnread(workspaceId: string, requestId?: string): Promise<void> {
    const response =
      await this.sendNamespacedCorrelatedSessionRequest<"workspace.mark_unread.response">({
        requestId,
        message: {
          type: "workspace.mark_unread.request",
          workspaceId,
        },
      });
    if (!response.success) {
      throw new Error(response.error ?? "Failed to mark workspace unread");
    }
  }

  async registerPushHandle(handle: string, previewKey: string | null): Promise<void> {
    const response =
      await this.sendNamespacedCorrelatedSessionRequest<"push.register_handle.response">({
        message: { type: "push.register_handle.request", handle, previewKey },
      });
    if (!response.success) {
      throw new Error(response.error ?? "Failed to register push handle");
    }
  }

  async unregisterPushHandle(handle: string): Promise<void> {
    const response =
      await this.sendNamespacedCorrelatedSessionRequest<"push.unregister_handle.response">({
        message: { type: "push.unregister_handle.request", handle },
      });
    if (!response.success) {
      throw new Error(response.error ?? "Failed to unregister push handle");
    }
  }

  sendHeartbeat(params: {
    deviceType: "web" | "mobile";
    focusedAgentId: string | null;
    focusedTerminalId?: string | null;
    lastActivityAt: string;
    appVisible: boolean;
    appVisibilityChangedAt?: string;
  }): void {
    this.sendSessionMessage({
      type: "client_heartbeat",
      deviceType: params.deviceType,
      focusedAgentId: params.focusedAgentId,
      focusedTerminalId: params.focusedTerminalId ?? null,
      lastActivityAt: params.lastActivityAt,
      appVisible: params.appVisible,
      appVisibilityChangedAt: params.appVisibilityChangedAt,
    });
  }

  async ping(params?: { requestId?: string; timeoutMs?: number }): Promise<{
    requestId: string;
    clientSentAt: number;
    serverReceivedAt: number;
    serverSentAt: number;
    rttMs: number;
  }> {
    const requestId =
      params?.requestId ?? `ping-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const clientSentAt = Date.now();

    const payload = await this.sendRequest({
      requestId,
      message: { type: "ping", requestId, clientSentAt },
      timeout: params?.timeoutMs ?? 5000,
      select: (msg) => {
        if (msg.type !== "pong") return null;
        if (msg.payload.requestId !== requestId) return null;
        if (typeof msg.payload.serverReceivedAt !== "number") return null;
        if (typeof msg.payload.serverSentAt !== "number") return null;
        return msg.payload;
      },
    });

    return {
      requestId,
      clientSentAt,
      serverReceivedAt: payload.serverReceivedAt,
      serverSentAt: payload.serverSentAt,
      rttMs: Date.now() - clientSentAt,
    };
  }

  measureLatency(params?: { timeoutMs?: number }): Promise<number> {
    const timeoutMs = Math.max(1, params?.timeoutMs ?? DEFAULT_LIVENESS_TIMEOUT_MS);
    let deadline: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_resolve, reject) => {
      deadline = setTimeout(() => reject(new PingTimeoutError(timeoutMs)), timeoutMs);
    });
    return Promise.race([
      this.sendPingAwaitRtt({ timeoutMs, drivesLivenessFailure: false }),
      timeout,
    ])
      .catch((error) => {
        throw toTimeoutError(error, "Latency measurement", timeoutMs);
      })
      .finally(() => clearTimeout(deadline));
  }

  private async livenessPing(params?: { timeoutMs?: number }): Promise<number> {
    const timeoutMs = Math.max(1, params?.timeoutMs ?? DEFAULT_LIVENESS_TIMEOUT_MS);
    try {
      const rttMs = await this.sendPingAwaitRtt({ timeoutMs, drivesLivenessFailure: true });
      this.lastLivenessRttMs = rttMs;
      return rttMs;
    } catch (error) {
      throw toTimeoutError(error, "Liveness check", timeoutMs);
    }
  }

  private sendPingAwaitRtt(params: {
    timeoutMs: number;
    drivesLivenessFailure: boolean;
  }): Promise<number> {
    if (this.connectionState.status !== "connected" || !this.transport) {
      return Promise.reject(
        new Error(`Transport not connected (status: ${this.connectionState.status})`),
      );
    }

    if (this.pingProbe) {
      return this.pingProbe.promise;
    }

    const startedAt = perfNow();
    const timeoutMs = params.timeoutMs;
    let resolveProbe: ((value: number) => void) | null = null;
    let rejectProbe: ((error: Error) => void) | null = null;
    const promise = new Promise<number>((resolve, reject) => {
      resolveProbe = resolve;
      rejectProbe = reject;
    });
    const expire = () => {
      if (this.pingProbe !== probe) return;
      this.pingProbe = null;
      const error = new PingTimeoutError(timeoutMs);
      probe.reject(error);
      // Keep the deadline fixed so subsequent pings renew the daemon socket lease
      // during a long download. Progress proves life even when its pong is queued.
      if (probe.drivesLivenessFailure && !probe.receivedActivity) {
        this.recordLivenessFailure(toTimeoutError(error, "Liveness check", timeoutMs));
      }
    };
    const probe: PingProbe = {
      promise,
      resolve: (value) => resolveProbe?.(value),
      reject: (error) => rejectProbe?.(error),
      timeoutHandle: setTimeout(expire, timeoutMs),
      receivedActivity: false,
      startedAt,
      drivesLivenessFailure: params.drivesLivenessFailure,
    };
    this.pingProbe = probe;

    const rejectSend = (error: unknown) => {
      if (this.pingProbe !== probe) return;
      const sendError = error instanceof Error ? error : new Error(String(error));
      this.rejectPingProbe(sendError);
      if (probe.drivesLivenessFailure) this.recordLivenessFailure(sendError);
    };
    try {
      void this.sendJsonMessage("ping", "ping", { type: "ping" }).catch(rejectSend);
    } catch (error) {
      rejectSend(error);
    }

    return promise;
  }

  private startLivenessHeartbeat(): void {
    this.stopLivenessHeartbeat();
    this.lastLivenessRttMs = null;
    this.scheduleNextLivenessHeartbeat();
  }

  private stopLivenessHeartbeat(): void {
    if (!this.livenessHeartbeatTimer) {
      return;
    }
    clearTimeout(this.livenessHeartbeatTimer);
    this.livenessHeartbeatTimer = null;
  }

  private scheduleNextLivenessHeartbeat(): void {
    if (this.connectionState.status !== "connected" || this.livenessHeartbeatTimer) {
      return;
    }
    this.livenessHeartbeatTimer = setTimeout(() => {
      this.livenessHeartbeatTimer = null;
      this.tickLivenessHeartbeat();
    }, LIVENESS_HEARTBEAT_INTERVAL_MS);
  }

  private tickLivenessHeartbeat(): void {
    this.stopLivenessHeartbeat();
    const transport = this.transport;
    const tick = this.livenessPing({ timeoutMs: LIVENESS_HEARTBEAT_TIMEOUT_MS });
    void tick
      .catch(() => {})
      .finally(() => {
        if (this.transport === transport) this.scheduleNextLivenessHeartbeat();
      });
  }

  // ============================================================================
  // Agent RPCs (requestId-correlated)
  // ============================================================================

  private observe<T extends CorrelatedResponseType>(
    responseType: T,
    message: { type: SessionInboundMessage["type"] } & Record<string, unknown>,
    options?: {
      requestId?: string;
      timeout?: number;
      signal?: AbortSignal;
      expectedFailure?: (error: unknown) => boolean;
    },
  ): OwnedSubscription<CorrelatedResponsePayload<T>> {
    let resetSource = false;
    return this.owned.observe<CorrelatedResponsePayload<T>>(
      async (accept) => {
        resetSource = false;
        const requestId = this.createRequestId(options?.requestId);
        const request = SessionInboundMessageSchema.parse({ ...message, requestId });
        try {
          return await this.sendCorrelatedRequest<T, CorrelatedResponsePayload<T>>({
            message: request,
            responseType,
            requestId,
            timeout: options?.timeout,
            options: { skipQueue: true },
            selectPayload: (payload): CorrelatedResponsePayload<T> | null => {
              if ("error" in payload && typeof payload.error === "string")
                throw new DaemonRpcError({
                  requestId: payload.requestId,
                  requestType: message.type,
                  error: payload.error,
                  code:
                    "code" in payload && typeof payload.code === "string"
                      ? payload.code
                      : undefined,
                });
              accept(payload);
              this.consecutiveSubscriptionFailures = 0;
              this.reconnectAttempt = 0;
              return payload;
            },
          });
        } catch (error) {
          // A DaemonProtocolError means the transport is alive but a response failed schema
          // validation; tearing down the WebSocket and immediately reconnecting cannot fix it
          // and would trap the client in a reconnect storm.
          resetSource =
            !(error instanceof DaemonRpcError) &&
            !(error instanceof DaemonProtocolError) &&
            this.isConnected;
          if (resetSource) {
            this.consecutiveSubscriptionFailures += 1;
          }
          throw error;
        }
      },
      options?.signal,
      () => {
        // Reject and release this handle before closing a source with an unknown bootstrap outcome.
        // Closing first would classify the failure as a reconnect and replay the failed request.
        if (resetSource) {
          this.disposeTransport(1001, "Subscription request failed");
          this.scheduleReconnect({ reason: "Subscription request failed" });
        }
      },
      options?.expectedFailure,
    );
  }

  registerBrowserHost(
    registration: Omit<
      Extract<SessionInboundMessage, { type: "browser.host.register.request" }>,
      "type" | "requestId"
    >,
    options?: { signal?: AbortSignal },
  ): OwnedSubscription<CorrelatedResponsePayload<"browser.host.register.response">> {
    return this.observe(
      "browser.host.register.response",
      { type: "browser.host.register.request", ...registration },
      options,
    );
  }

  registerDesktopHost(
    registration: Omit<
      Extract<SessionInboundMessage, { type: "desktop.host.register.request" }>,
      "type" | "requestId"
    >,
    options?: { signal?: AbortSignal },
  ): OwnedSubscription<CorrelatedResponsePayload<"desktop.host.register.response">> {
    return this.observe(
      "desktop.host.register.response",
      { type: "desktop.host.register.request", ...registration },
      options,
    );
  }

  observeEvents(
    events: SessionEventSubscription[],
    options?: { signal?: AbortSignal; notifications?: boolean },
  ): OwnedSubscription<CorrelatedResponsePayload<"session.events.set_subscription.response">> {
    return this.observe(
      "session.events.set_subscription.response",
      {
        type: "session.events.set_subscription.request",
        events,
        notifications: options?.notifications,
      },
      options,
    );
  }

  observeAgents(
    options: Omit<FetchAgentsOptions, "subscribe"> = {},
  ): OwnedSubscription<FetchAgentsPayload> {
    const { signal, requestId, timeout, ...query } = options;
    return this.observe(
      "fetch_agents_response",
      { ...query, type: "fetch_agents_request", subscribe: {} },
      { signal, requestId, timeout },
    );
  }

  observeWorkspaces(
    options: Omit<FetchWorkspacesOptions, "subscribe"> = {},
  ): OwnedSubscription<FetchWorkspacesPayload> {
    const { signal, requestId, ...query } = options;
    return this.observe(
      "fetch_workspaces_response",
      { ...query, type: "fetch_workspaces_request", subscribe: {} },
      { signal, requestId },
    );
  }

  fetchAgents(
    options: FetchAgentsOptions & { subscribe: {} },
  ): Promise<FetchAgentsPayload & { subscription: OwnedSubscription<FetchAgentsPayload> }>;
  fetchAgents(options?: FetchAgentsOptions): Promise<FetchAgentsPayload>;
  async fetchAgents(
    options?: FetchAgentsOptions,
  ): Promise<FetchAgentsPayload & { subscription?: OwnedSubscription<FetchAgentsPayload> }> {
    if (options?.subscribe) {
      if (options.subscribe.subscriptionId !== undefined)
        throw new Error("Subscription IDs are assigned by the host");
      const subscription = this.observeAgents(options);
      return { ...(await subscription.ready), subscription };
    }
    const resolvedRequestId = this.createRequestId(options?.requestId);
    const message = buildFetchAgentsRequest(options, resolvedRequestId);
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: options?.timeout,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "fetch_agents_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  async fetchAgentHistory(options?: FetchAgentHistoryOptions): Promise<FetchAgentHistoryPayload> {
    const resolvedRequestId = this.createRequestId(options?.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "fetch_agent_history_request",
      requestId: resolvedRequestId,
      ...(options?.filter ? { filter: options.filter } : {}),
      ...(options?.search ? { search: options.search } : {}),
      ...(options?.sort ? { sort: options.sort } : {}),
      ...(options?.page ? { page: options.page } : {}),
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "fetch_agent_history_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  async fetchRecentProviderSessions(
    options?: FetchRecentProviderSessionsOptions,
  ): Promise<FetchRecentProviderSessionsPayload> {
    const resolvedRequestId = this.createRequestId(options?.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "fetch_recent_provider_sessions_request",
      requestId: resolvedRequestId,
      ...(options?.cwd ? { cwd: options.cwd } : {}),
      ...(options?.providers ? { providers: options.providers } : {}),
      ...(options?.since ? { since: options.since } : {}),
      ...(options?.limit ? { limit: options.limit } : {}),
      ...(options?.query !== undefined ? { query: options.query } : {}),
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "fetch_recent_provider_sessions_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  fetchWorkspaces(
    options: FetchWorkspacesOptions & { subscribe: {} },
  ): Promise<FetchWorkspacesPayload & { subscription: OwnedSubscription<FetchWorkspacesPayload> }>;
  fetchWorkspaces(options?: FetchWorkspacesOptions): Promise<FetchWorkspacesPayload>;
  async fetchWorkspaces(
    options?: FetchWorkspacesOptions,
  ): Promise<
    FetchWorkspacesPayload & { subscription?: OwnedSubscription<FetchWorkspacesPayload> }
  > {
    if (options?.subscribe) {
      if (options.subscribe.subscriptionId !== undefined)
        throw new Error("Subscription IDs are assigned by the host");
      const subscription = this.observeWorkspaces(options);
      return { ...(await subscription.ready), subscription };
    }
    const resolvedRequestId = this.createRequestId(options?.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "fetch_workspaces_request",
      ...options,
      requestId: resolvedRequestId,
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "fetch_workspaces_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  /** Finds one workspace by id across pages, background ones included. */
  async findWorkspace(
    workspaceId: string,
    options?: { requestId?: string },
  ): Promise<FetchWorkspacesEntry | null> {
    const filter = { includeBackground: true };
    let cursor: string | undefined;
    let requestId = options?.requestId;
    do {
      const result = await this.fetchWorkspaces({
        requestId,
        filter,
        page: { limit: 200, ...(cursor ? { cursor } : {}) },
      });
      const match = result.entries.find((entry) => entry.id === workspaceId);
      if (match) return match;
      cursor = result.pageInfo.nextCursor ?? undefined;
      requestId = undefined;
    } while (cursor);
    return null;
  }

  async listProjects(options?: string | ProjectListOptions): Promise<ProjectListPayload> {
    const requestId = typeof options === "string" ? options : options?.requestId;
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "project.list.request",
      requestId: resolvedRequestId,
      ...(typeof options === "object" && options.sync ? { sync: options.sync } : {}),
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "project.list.response") return null;
        if (msg.payload.requestId !== resolvedRequestId) return null;
        return msg.payload;
      },
    });
  }

  /** Repositories the user ran agent sessions in recently, grouped by main checkout. */
  listProjectSuggestions(options?: ProjectSuggestionsOptions): Promise<ProjectSuggestionsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"project.suggestions.response">({
      requestId: options?.requestId,
      message: {
        type: "project.suggestions.request",
        ...(options?.providers ? { providers: options.providers } : {}),
        ...(options?.since ? { since: options.since } : {}),
        ...(options?.limit ? { limit: options.limit } : {}),
      },
    });
  }

  async openProject(cwd: string, requestId?: string): Promise<OpenProjectPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "open_project_request",
        cwd,
      },
      responseType: "open_project_response",
    });
  }

  async addProject(cwd: string, requestId?: string): Promise<ProjectAddPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "project.add.request",
        cwd,
      },
      responseType: "project.add.response",
    });
  }

  async createProjectDirectory(
    input: { parentPath: string; name: string },
    requestId?: string,
  ): Promise<ProjectCreateDirectoryPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"project.create_directory.response">({
      requestId,
      message: {
        type: "project.create_directory.request",
        parentPath: input.parentPath,
        name: input.name,
      },
    });
  }

  async searchGithubRepositories(
    input: { query: string; limit?: number },
    requestId?: string,
  ): Promise<WorkspaceGithubSearchRepositoriesPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"workspace.github.search_repositories.response">(
      {
        requestId,
        message: {
          type: "workspace.github.search_repositories.request",
          query: input.query,
          limit: input.limit,
        },
      },
    );
  }

  async cloneGithubProject(
    input: { repo: string; targetDirectory: string; cloneProtocol?: ProjectGithubCloneProtocol },
    requestId?: string,
  ): Promise<ProjectGithubClonePayload> {
    const message = {
      type: "project.github.clone.request",
      repo: input.repo,
      targetDirectory: input.targetDirectory,
      ...(input.cloneProtocol ? { cloneProtocol: input.cloneProtocol } : {}),
    } as const;
    return this.sendNamespacedCorrelatedSessionRequest<"project.github.clone.response">({
      requestId,
      message,
      timeout: PROJECT_GITHUB_CLONE_TIMEOUT_MS,
    });
  }

  async startWorkspaceScript(
    workspaceId: string,
    scriptName: string,
    requestId?: string,
  ): Promise<
    Extract<SessionOutboundMessage, { type: "start_workspace_script_response" }>["payload"]
  > {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "start_workspace_script_request",
        workspaceId,
        scriptName,
      },
      responseType: "start_workspace_script_response",
    });
  }

  async listWorkspaceScripts(
    workspaceId: string,
    requestId?: string,
  ): Promise<
    Extract<SessionOutboundMessage, { type: "workspace.script.list.response" }>["payload"]
  > {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "workspace.script.list.request", workspaceId },
      responseType: "workspace.script.list.response",
    });
  }

  async startWorkspaceScriptWithStatus(
    workspaceId: string,
    scriptName: string,
    requestId?: string,
  ): Promise<
    Extract<SessionOutboundMessage, { type: "workspace.script.start.response" }>["payload"]
  > {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "workspace.script.start.request", workspaceId, scriptName },
      responseType: "workspace.script.start.response",
    });
  }

  async stopWorkspaceScript(
    workspaceId: string,
    scriptName: string,
    requestId?: string,
  ): Promise<
    Extract<SessionOutboundMessage, { type: "workspace.script.stop.response" }>["payload"]
  > {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "workspace.script.stop.request", workspaceId, scriptName },
      responseType: "workspace.script.stop.response",
    });
  }

  async archiveWorkspace(
    workspaceId: string,
    requestId?: string,
  ): Promise<ArchiveWorkspacePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "archive_workspace_request",
        workspaceId,
      },
      responseType: "archive_workspace_response",
    });
  }

  observeWorkspaceSetup(
    workspaceId: string,
    options?: { signal?: AbortSignal },
  ): OwnedSubscription<CorrelatedResponsePayload<"workspace.setup.subscribe.response">> {
    return this.observe(
      "workspace.setup.subscribe.response",
      { type: "workspace.setup.subscribe.request", workspaceId },
      options,
    );
  }

  async fetchWorkspaceSetupStatus(
    workspaceId: string,
    requestId?: string,
  ): Promise<WorkspaceSetupStatusPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "workspace_setup_status_request",
        workspaceId,
      },
      responseType: "workspace_setup_status_response",
    });
  }

  async runWorkspaceSetup(
    workspaceId: string,
    requestId?: string,
  ): Promise<Extract<SessionOutboundMessage, { type: "workspace.setup.run.response" }>["payload"]> {
    return this.sendNamespacedCorrelatedSessionRequest<"workspace.setup.run.response">({
      requestId,
      message: { type: "workspace.setup.run.request", workspaceId },
    });
  }

  async fetchAgent(options: FetchAgentOptions): Promise<FetchAgentResult | null> {
    const resolvedRequestId = this.createRequestId(options.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "fetch_agent_request",
      requestId: resolvedRequestId,
      agentId: options.agentId,
    });
    const payload = await this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: options.timeout,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "fetch_agent_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
    if (!payload.agent) {
      return null;
    }
    return { agent: payload.agent, project: payload.project ?? null };
  }

  // ============================================================================
  // Agent Lifecycle
  // ============================================================================

  private readonly creations = new CreationClient({
    requestId: () => this.createRequestId(),
    request: (kind, input) =>
      kind === "workspace"
        ? this.sendCorrelatedSessionRequest({
            requestId: input.requestId as string | undefined,
            message: { ...input, type: "workspace.create.request" },
            responseType: "workspace.create.response",
            timeout: 0,
          })
        : this.sendCorrelatedSessionRequest({
            requestId: input.requestId as string | undefined,
            message: { ...input, type: "agent.create.request" },
            responseType: "agent.create.response",
            timeout: 0,
          }),
    observe: (kind, idempotencyKey, next, error) => {
      const observation = this.observe("creation.subscribe.response", {
        type: "creation.subscribe.request",
        kind,
        idempotencyKey,
      });
      observation.subscribe({
        snapshot: (result) => next(result.snapshot),
        update: (message) => {
          if (message.type === "workspace.create.update" || message.type === "agent.create.update")
            next(message.payload);
        },
        error,
      });
      return () => {
        void observation.release().catch(error);
      };
    },
  });

  async createAgent(options: CreateAgentRequestOptions): Promise<AgentSnapshotPayload> {
    if (options.git !== undefined || options.worktreeName !== undefined) {
      throw new Error(
        "Legacy git/worktreeName agent placement was removed. Use createWorkspace({ source, agent, idempotencyKey }) or create a workspace first and pass workspaceId.",
      );
    }
    const result = await this.creations.createAgent({
      ...options,
      config: resolveAgentConfig(options),
    });
    if (result.error || !result.agent) throw new Error(result.error ?? "Agent creation failed");
    return result.agent;
  }

  async deleteAgent(agentId: string): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "delete_agent_request",
      agentId,
      requestId,
    });
    await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent_deleted") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  async archiveAgent(agentId: string): Promise<{ archivedAt: string }> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "archive_agent_request",
      agentId,
      requestId,
    });
    const result = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent_archived") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    return { archivedAt: result.archivedAt };
  }

  async detachAgent(agentId: string): Promise<void> {
    const payload = await this.sendNamespacedCorrelatedSessionRequest<"agent.detach.response">({
      message: {
        type: "agent.detach.request",
        agentId,
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "detachAgent rejected");
    }
  }

  async resumeStoppedSubagents(agentId: string): Promise<void> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"agent.subagents.resume.response">({
        message: {
          type: "agent.subagents.resume.request",
          agentId,
        },
      });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "resumeStoppedSubagents rejected");
    }
  }

  async updateAgent(
    agentId: string,
    updates: { name?: string; labels?: Record<string, string> },
  ): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "update_agent_request",
      agentId,
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.labels && Object.keys(updates.labels).length > 0
        ? { labels: updates.labels }
        : {}),
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "update_agent_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "updateAgent rejected");
    }
  }

  async renameProject(
    projectId: string,
    customName: string | null,
    requestId?: string,
  ): Promise<{ customName: string | null }> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "project.rename.request",
        projectId,
        customName,
      },
      responseType: "project.rename.response",
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "renameProject rejected");
    }
    return { customName: payload.customName };
  }

  async setProjectIcon(
    projectId: string,
    source: ProjectIconSource,
    requestId?: string,
  ): Promise<void> {
    const payload = await this.sendNamespacedCorrelatedSessionRequest<"project.icon.set.response">({
      requestId,
      message: { type: "project.icon.set.request", projectId, source },
    });
    if (!payload.accepted) throw new Error(payload.error ?? "setProjectIcon rejected");
  }

  async removeProject(
    projectId: string,
    requestId?: string,
  ): Promise<{ removedWorkspaceIds: string[] }> {
    const payload = await this.sendNamespacedCorrelatedSessionRequest<"project.remove.response">({
      requestId,
      message: {
        type: "project.remove.request",
        projectId,
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "removeProject rejected");
    }
    return { removedWorkspaceIds: payload.removedWorkspaceIds };
  }

  async setWorkspaceTitle(
    workspaceId: string,
    title: string | null,
    requestId?: string,
  ): Promise<{ title: string | null }> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "workspace.title.set.request",
        workspaceId,
        title,
      },
      responseType: "workspace.title.set.response",
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "setWorkspaceTitle rejected");
    }
    return { title: payload.title };
  }

  async setWorkspacePinned(
    workspaceId: string,
    pinned: boolean,
    requestId?: string,
  ): Promise<{ pinnedAt: string | null }> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "workspace.pin.set.request",
        workspaceId,
        pinned,
      },
      responseType: "workspace.pin.set.response",
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "setWorkspacePinned rejected");
    }
    return { pinnedAt: payload.pinnedAt };
  }

  async setWorkspaceBaseBranch(options: {
    workspaceId: string;
    baseRef: string;
    requestId?: string;
  }): Promise<{ baseRef: string | null }> {
    const { requestId, workspaceId, baseRef } = options;
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"workspace.base_branch.set.response">({
        requestId,
        message: { type: "workspace.base_branch.set.request", workspaceId, baseRef },
      });
    if (!payload.accepted)
      throw new Error(payload.error ?? "Changing the workspace base branch failed");
    return { baseRef: payload.baseRef };
  }

  async inspectWorkspaceRecovery(
    workspaceId: string,
    requestId?: string,
  ): Promise<WorkspaceRecoveryState> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"workspace.recovery.inspect.response">({
        requestId,
        message: {
          type: "workspace.recovery.inspect.request",
          workspaceId,
        },
      });
    return payload.state;
  }

  async restoreWorkspace(workspaceId: string, requestId?: string): Promise<void> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"workspace.recovery.restore.response">({
        requestId,
        message: {
          type: "workspace.recovery.restore.request",
          workspaceId,
        },
        timeout: 150_000,
      });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "Workspace recovery was rejected by the host");
    }
  }

  /** Rejects when the host could not put the workspace back; an old host has no such RPC. */
  async undoWorkspaceArchive(workspaceId: string, requestId?: string): Promise<void> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"workspace.archive.undo.response">({
        requestId,
        message: {
          type: "workspace.archive.undo.request",
          workspaceId,
        },
        // Undoing a finished worktree archive recreates the worktree, like recovery does.
        timeout: 150_000,
      });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "The host could not undo the workspace archive");
    }
  }

  async resumeAgent(
    handle: AgentPersistenceHandle,
    overrides?: Partial<AgentSessionConfig>,
  ): Promise<AgentSnapshotPayload> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "resume_agent_request",
      requestId,
      handle,
      ...(overrides ? { overrides } : {}),
    });

    const status = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "status") {
          return null;
        }
        const resumed = AgentResumedStatusPayloadSchema.safeParse(msg.payload);
        if (resumed.success && resumed.data.requestId === requestId) {
          return resumed.data;
        }
        return null;
      },
    });

    return status.agent;
  }

  async importAgent(input: ImportAgentInput): Promise<AgentSnapshotPayload> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "import_agent_request",
      requestId,
      providerId: input.providerId,
      providerHandleId: input.providerHandleId,
      ...(input.cwd ? { cwd: input.cwd } : {}),
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      ...(input.labels && Object.keys(input.labels).length > 0 ? { labels: input.labels } : {}),
    });

    const status = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "status") {
          return null;
        }
        const resumed = AgentResumedStatusPayloadSchema.safeParse(msg.payload);
        if (resumed.success && resumed.data.requestId === requestId) {
          return resumed.data;
        }

        const failed = AgentCreateFailedStatusPayloadSchema.safeParse(msg.payload);
        if (failed.success && failed.data.requestId === requestId) {
          return failed.data;
        }

        return null;
      },
    });

    if (status.status === "agent_create_failed") {
      throw new Error(status.error);
    }

    return status.agent;
  }

  async refreshAgent(agentId: string, requestId?: string): Promise<AgentRefreshedStatusPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "refresh_agent_request",
      agentId,
      requestId: resolvedRequestId,
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "status") {
          return null;
        }
        const refreshed = AgentRefreshedStatusPayloadSchema.safeParse(msg.payload);
        if (refreshed.success && refreshed.data.requestId === resolvedRequestId) {
          return refreshed.data;
        }
        return null;
      },
    });
  }

  async fetchAgentTimeline(
    agentId: string,
    options: FetchAgentTimelineOptions = {},
  ): Promise<FetchAgentTimelinePayload> {
    const compactionSummaryOnly = options.compactionSummaryOnly === true;
    const resolvedRequestId = this.createRequestId(options.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "fetch_agent_timeline_request",
      ...(!compactionSummaryOnly && options.wholeTurns !== undefined
        ? { wholeTurns: options.wholeTurns }
        : {}),
      agentId,
      requestId: resolvedRequestId,
      ...(options.direction ? { direction: options.direction } : {}),
      ...(options.cursor ? { cursor: options.cursor } : {}),
      ...(typeof options.limit === "number" ? { limit: options.limit } : {}),
      ...(options.mergeWindow === true ? { mergeWindow: true } : {}),
      ...(options.stripToolBodies === true ? { stripToolBodies: true } : {}),
      ...(compactionSummaryOnly ? { compactionSummaryOnly: true, limit: 1 } : {}),
    });

    const payload = await this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: options.timeout,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "fetch_agent_timeline_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });

    if (payload.error) {
      throw new Error(payload.error);
    }

    return payload;
  }

  async appendAgentTimelineItem(
    agentId: string,
    item: Omit<import("@pimi/protocol/agent-types").PluginTimelineItem, "pluginId">,
  ): Promise<{ seq: number; epoch: string }> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "agent.timeline.append.request", requestId, agentId, item },
      responseType: "agent.timeline.append.response",
    });
    return { seq: payload.seq, epoch: payload.epoch };
  }

  async getAgentToolBody(input: {
    agentId: string;
    callId: string;
    turnId?: string;
  }): Promise<ToolCallDetail> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "agent.timeline.get_tool_body.request",
        requestId,
        agentId: input.agentId,
        callId: input.callId,
        ...(input.turnId ? { turnId: input.turnId } : {}),
      },
      responseType: "agent.timeline.get_tool_body.response",
    });
    if (payload.error || !payload.detail) {
      throw new Error(payload.error ?? "Tool call body unavailable");
    }
    return payload.detail;
  }

  async requestAgentImage(input: {
    agentId: string;
    imageId: string;
  }): Promise<{ mimeType: string; bytes: Uint8Array }> {
    const requestId = this.createRequestId();
    this.pendingBinaryFileReads.set(requestId, { cwd: "", path: input.imageId, silent: true });
    try {
      const payload = await this.sendCorrelatedSessionRequest({
        requestId,
        message: {
          type: "agent.image.request",
          requestId,
          agentId: input.agentId,
          imageId: input.imageId,
          acceptBinary: true,
        },
        responseType: "agent.image.response",
      });
      if (payload.error) {
        throw new Error(payload.error);
      }
      const binary = this.completedBinaryFileReads.get(requestId);
      if (binary) {
        return { mimeType: binary.mime, bytes: binary.bytes };
      }
      if (!payload.data || !payload.mimeType) {
        throw new Error("Image unavailable");
      }
      return { mimeType: payload.mimeType, bytes: decodeBase64ToBytes(payload.data) };
    } finally {
      this.pendingBinaryFileReads.delete(requestId);
      this.activeBinaryFileTransfers.delete(requestId);
      this.completedBinaryFileReads.delete(requestId);
    }
  }

  async searchAgentTimeline({
    agentId,
    query,
    cursor,
  }: AgentTimelineSearchOptions): Promise<AgentTimelineSearchPayload> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "agent.timeline.search.request", requestId, agentId, query, cursor },
      responseType: "agent.timeline.search.response",
    });
    if (payload.error) throw new Error(payload.error);
    return payload;
  }

  /**
   * Without `page`, the preview index of every prompt. With `page`, that many prompts
   * with their full text.
   */
  async listAgentTimelinePrompts(
    agentId: string,
    options: { requestId?: string; timeout?: number; page?: AgentTimelinePromptPageRequest } = {},
  ): Promise<AgentTimelinePromptIndexPayload> {
    const requestId = this.createRequestId(options.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "agent.timeline.list_prompts.request",
      agentId,
      requestId,
      ...(options.page ? { page: options.page } : {}),
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      timeout: options.timeout,
      options: { skipQueue: true },
      select: (response) =>
        response.type === "agent.timeline.list_prompts.response" &&
        response.payload.requestId === requestId
          ? response.payload
          : null,
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
    return payload;
  }

  async listProviderSubagents(
    parentAgentId: string,
    options: { requestId?: string; timeout?: number } = {},
  ): Promise<ProviderSubagentListPayload> {
    const requestId = this.createRequestId(options.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "agent.provider_subagents.list.request",
      parentAgentId,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      timeout: options.timeout,
      options: { skipQueue: true },
      select: (response) =>
        response.type === "agent.provider_subagents.list.response" &&
        response.payload.requestId === requestId
          ? response.payload
          : null,
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
    return payload;
  }

  async listAgentBackgroundWork(
    agentId: string,
    options: { requestId?: string; timeout?: number } = {},
  ): Promise<AgentBackgroundWorkItem[]> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"agent.background_work.list.response">({
        requestId: options.requestId,
        timeout: options.timeout,
        message: { type: "agent.background_work.list.request", agentId },
      });
    if (payload.error) throw new Error(payload.error);
    return payload.items;
  }

  async stopAgentBackgroundWork(
    agentId: string,
    item: AgentBackgroundWorkItem,
    options: { requestId?: string; timeout?: number } = {},
  ): Promise<void> {
    if (!item.canStop || !item.stopToken) throw new Error("Background work cannot be stopped.");
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"agent.background_work.stop.response">({
        requestId: options.requestId,
        timeout: options.timeout ?? 30000,
        message: {
          type: "agent.background_work.stop.request",
          agentId,
          itemId: item.id,
          stopToken: item.stopToken,
        },
      });
    if (payload.error) throw new Error(payload.error);
  }

  async readAgentBackgroundWorkOutput(
    agentId: string,
    itemId: string,
    cursor: number | null,
    options: { requestId?: string; timeout?: number } = {},
  ): Promise<AgentBackgroundWorkOutputPayload> {
    const {
      requestId: _requestId,
      error,
      ...page
    } = await this.sendNamespacedCorrelatedSessionRequest<"agent.background_work.read_output.response">(
      {
        requestId: options.requestId,
        timeout: options.timeout,
        message: {
          type: "agent.background_work.read_output.request",
          agentId,
          itemId,
          cursor,
        },
      },
    );
    if (error) throw new Error(error);
    return page;
  }

  async sendProviderSubagentMessage(
    parentAgentId: string,
    subagentId: string,
    text: string,
    options: { messageId?: string; requestId?: string; timeout?: number } = {},
  ): Promise<void> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"agent.provider_subagents.send_message.response">(
        {
          requestId: options.requestId,
          timeout: options.timeout ?? 30000,
          message: {
            type: "agent.provider_subagents.send_message.request",
            parentAgentId,
            subagentId,
            text,
            messageId: options.messageId,
          },
        },
      );
    if (payload.error) throw new Error(payload.error);
  }

  observeAgentBackgroundWork(
    options: { signal?: AbortSignal } = {},
  ): OwnedSubscription<CorrelatedResponsePayload<"session.events.set_subscription.response">> {
    return this.observeEvents(["agent.background_work.update"], options);
  }

  async fetchProviderSubagentTimeline(
    parentAgentId: string,
    subagentId: string,
    options: FetchProviderSubagentTimelineOptions = {},
  ): Promise<ProviderSubagentTimelinePayload> {
    const requestId = this.createRequestId(options.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "agent.provider_subagents.timeline.get.request",
      parentAgentId,
      subagentId,
      requestId,
      ...(options.direction ? { direction: options.direction } : {}),
      ...(options.cursor ? { cursor: options.cursor } : {}),
      ...(typeof options.limit === "number" ? { limit: options.limit } : {}),
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      timeout: options.timeout,
      options: { skipQueue: true },
      select: (response) =>
        response.type === "agent.provider_subagents.timeline.get.response" &&
        response.payload.requestId === requestId
          ? response.payload
          : null,
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
    return payload;
  }

  observeTimeline(
    agentIds: string[],
    options?: { signal?: AbortSignal },
  ): OwnedSubscription<CorrelatedResponsePayload<"agent.timeline.set_subscription.response">> {
    return this.observe(
      "agent.timeline.set_subscription.response",
      { type: "agent.timeline.set_subscription.request", agentIds },
      options,
    );
  }

  subscribeAgentTimeline(
    agentId: string,
    handler: (message: TimelineMessage) => void,
  ): TimelineSubscription {
    return subscribeTimeline(agentId, this.observeTimeline([agentId]), handler, (error) =>
      this.logger.error({ err: error }, "Timeline observation failed"),
    );
  }

  async buildAgentForkContext(
    agentId: string,
    options: AgentForkContextOptions = {},
  ): Promise<AgentForkContextPayload> {
    const resolvedRequestId = this.createRequestId(options.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "agent.fork_context.request",
      agentId,
      requestId: resolvedRequestId,
      ...(options.boundaryCursor ? { boundaryCursor: options.boundaryCursor } : {}),
      ...(options.boundaryMessageId ? { boundaryMessageId: options.boundaryMessageId } : {}),
    });

    const payload = await this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: 15000,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent.fork_context.response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });

    if (payload.error) {
      throw new Error(payload.error);
    }

    return payload;
  }

  // ============================================================================
  // Agent Interaction
  // ============================================================================

  async sendAgentMessage(
    agentId: string,
    text: string,
    options: SendMessageOptions = {},
  ): Promise<{ deliveryStatus?: "queued" }> {
    const requestId = this.createRequestId();
    const messageId = options.messageId ?? crypto.randomUUID();
    const message = SessionInboundMessageSchema.parse({
      type: "send_agent_message_request",
      requestId,
      agentId,
      text,
      sourceAgentId: options.sourceAgentId,
      sourceAgentServerId: options.sourceAgentServerId,
      sessionMode: options.sessionMode,
      ...(messageId ? { messageId } : {}),
      activeTurnBehavior: options.activeTurnBehavior,
      images: options.images,
      attachments: options.attachments,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "send_agent_message_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "sendAgentMessage rejected");
    }
    return payload.deliveryStatus ? { deliveryStatus: payload.deliveryStatus } : {};
  }

  async sendMessage(
    agentId: string,
    text: string,
    options?: SendMessageOptions,
  ): Promise<{ deliveryStatus?: "queued" }> {
    return this.sendAgentMessage(agentId, text, options);
  }

  async queueAgentMessage(
    agentId: string,
    text: string,
    options: Pick<SendMessageOptions, "messageId" | "images" | "attachments"> = {},
  ): Promise<{ queuedMessage: QueuedAgentMessage | null; dispatched: boolean }> {
    const requestId = this.createRequestId();
    const messageId = options.messageId ?? crypto.randomUUID();
    const message = SessionInboundMessageSchema.parse({
      type: "queue_agent_message_request",
      requestId,
      agentId,
      text,
      messageId,
      images: options.images,
      attachments: options.attachments,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "queue_agent_message_response") return null;
        if (msg.payload.requestId !== requestId) return null;
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "queueAgentMessage rejected");
    }
    return {
      queuedMessage: payload.queuedMessage ?? null,
      dispatched: payload.dispatched === true,
    };
  }

  async removeQueuedAgentMessage(
    agentId: string,
    queuedMessageId: string,
  ): Promise<{ removed: boolean }> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "remove_queued_agent_message_request",
      requestId,
      agentId,
      queuedMessageId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "remove_queued_agent_message_response") return null;
        if (msg.payload.requestId !== requestId) return null;
        return msg.payload;
      },
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
    return { removed: payload.removed };
  }

  async sendQueuedAgentMessageNow(
    agentId: string,
    queuedMessageId: string,
    options: { activeTurnBehavior?: ActiveTurnBehavior } = {},
  ): Promise<{ status: "submitted" | "missing" | "failed"; error: string | null }> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "send_queued_agent_message_now_request",
      requestId,
      agentId,
      queuedMessageId,
      ...(options.activeTurnBehavior ? { activeTurnBehavior: options.activeTurnBehavior } : {}),
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "send_queued_agent_message_now_response") return null;
        if (msg.payload.requestId !== requestId) return null;
        return msg.payload;
      },
    });
    return {
      status: payload.status,
      error: payload.error,
    };
  }

  async reorderQueuedAgentMessages(
    agentId: string,
    messageIds: readonly string[],
  ): Promise<{ queuedMessages: QueuedAgentMessage[] }> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "reorder_queued_agent_messages_request",
      requestId,
      agentId,
      messageIds: [...messageIds],
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "reorder_queued_agent_messages_response") return null;
        if (msg.payload.requestId !== requestId) return null;
        return msg.payload;
      },
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
    return { queuedMessages: payload.queuedMessages };
  }

  async rewindAgent(
    agentId: string,
    messageId: string,
    mode: "conversation" | "files" | "both",
  ): Promise<AgentRewindResponseMessage["payload"]> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "agent.rewind.request",
      requestId,
      agentId,
      messageId,
      mode,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent.rewind.response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.ok) {
      throw new Error(payload.error ?? "Agent rewind failed");
    }
    return payload;
  }

  async cancelAgent(agentId: string): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "cancel_agent_request",
      agentId,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "cancel_agent_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (payload.error) {
      throw new Error(payload.error);
    }
  }

  async setAgentMode(agentId: string, modeId: string): Promise<AgentProviderNotice | null> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "set_agent_mode_request",
      agentId,
      modeId,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "set_agent_mode_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "setAgentMode rejected");
    }
    return payload.notice ?? null;
  }

  async setAgentModel(agentId: string, modelId: string | null): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "set_agent_model_request",
      agentId,
      modelId,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "set_agent_model_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "setAgentModel rejected");
    }
  }

  async setAgentFeature(agentId: string, featureId: string, value: unknown): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "set_agent_feature_request",
      agentId,
      featureId,
      value,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "set_agent_feature_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "setAgentFeature rejected");
    }
  }

  async setAgentThinkingOption(
    agentId: string,
    thinkingOptionId: string | null,
  ): Promise<AgentProviderNotice | null> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "set_agent_thinking_request",
      agentId,
      thinkingOptionId,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "set_agent_thinking_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "setAgentThinkingOption rejected");
    }
    return payload.notice ?? null;
  }

  /**
   * Applies a whole agent-config bundle in one request. Use this instead of
   * chaining the single-field setters when the values belong together so client
   * interruption and other mutations cannot interleave between steps. A
   * provider rejection can still leave earlier steps applied.
   */
  async applyAgentConfig(
    agentId: string,
    config: AgentConfigApply,
  ): Promise<AgentProviderNotice | null> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "agent.config.apply.request",
      agentId,
      config,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent.config.apply.response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "applyAgentConfig rejected");
    }
    return payload.notice ?? null;
  }

  /**
   * Moves a chat to another provider in place: the agent id and timeline stay,
   * and the host hands the conversation so far to the new provider with the next
   * prompt.
   */
  async switchAgentProvider(
    agentId: string,
    target: { provider: string; model?: string },
  ): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "agent.provider.switch.request",
      agentId,
      provider: target.provider,
      ...(target.model ? { model: target.model } : {}),
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      // The host stops the running turn, closes one provider process and starts another.
      timeout: 150_000,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent.provider.switch.response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      const error = new Error(
        payload.error ?? "The host could not switch this chat to another provider",
      ) as Error & { code?: string };
      if (payload.errorCode) error.code = payload.errorCode;
      throw error;
    }
  }

  /** Opts one chat out of (or back into) the host's auto-switch on limit. */
  async setAgentLimitFallbackDisabled(agentId: string, disabled: boolean): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "agent.limit_fallback.set.request",
      agentId,
      disabled,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      timeout: 15_000,
      select: (msg) => {
        if (msg.type !== "agent.limit_fallback.set.response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "The host could not update this chat's limit setting");
    }
  }

  /** Turns Crew mode on or off for one chat. It takes effect on the chat's next turn. */
  async setAgentCrew(agentId: string, enabled: boolean): Promise<void> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "agent.crew.set.request",
      agentId,
      enabled,
      requestId,
    });
    const payload = await this.sendRequest({
      requestId,
      message,
      timeout: 15_000,
      select: (msg) => {
        if (msg.type !== "agent.crew.set.response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!payload.accepted) {
      throw new Error(payload.error ?? "The host could not change Crew mode for this chat");
    }
  }

  async restartServer(
    reason?: string,
    requestId?: string,
    options?: { timeout?: number; killTerminals?: boolean },
  ): Promise<RestartRequestedStatusPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "restart_server_request",
      ...(reason && reason.trim().length > 0 ? { reason } : {}),
      requestId: resolvedRequestId,
      ...(options?.killTerminals ? { killTerminals: true } : {}),
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: options?.timeout,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "status") {
          return null;
        }
        const restarted = RestartRequestedStatusPayloadSchema.safeParse(msg.payload);
        if (!restarted.success) {
          return null;
        }
        if (restarted.data.requestId !== resolvedRequestId) {
          return null;
        }
        return restarted.data;
      },
    });
  }

  async shutdownServer(options?: ShutdownServerOptions): Promise<ShutdownRequestedStatusPayload> {
    const resolvedRequestId = this.createRequestId(options?.requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "shutdown_server_request",
      requestId: resolvedRequestId,
      ...(options?.keepTerminals ? { keepTerminals: true } : {}),
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: options?.timeout,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "status") {
          return null;
        }
        const shutdown = ShutdownRequestedStatusPayloadSchema.safeParse(msg.payload);
        if (!shutdown.success) {
          return null;
        }
        if (shutdown.data.requestId !== resolvedRequestId) {
          return null;
        }
        return shutdown.data;
      },
    });
  }

  async updateDaemon(requestId?: string): Promise<DaemonUpdateResponse["payload"]> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "daemon.update.request",
      requestId: resolvedRequestId,
    });
    return this.sendRequest({
      requestId: resolvedRequestId,
      message,
      timeout: 300_000, // 5 minutes — npm update can be slow on remote machines
      options: { skipQueue: true },
      select: (msg) => {
        const parsed = DaemonUpdateResponseSchema.safeParse(msg);
        if (!parsed.success) {
          return null;
        }
        if (parsed.data.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return parsed.data.payload;
      },
    });
  }

  // ============================================================================
  // Audio / Voice
  // ============================================================================

  async setVoiceMode(enabled: boolean, agentId?: string): Promise<SetVoiceModePayload> {
    const requestId = this.createRequestId();
    const message = SessionInboundMessageSchema.parse({
      type: "set_voice_mode",
      enabled,
      ...(agentId ? { agentId } : {}),
      requestId,
    });
    const response = await this.sendRequest({
      requestId,
      message,
      select: (msg) => {
        if (msg.type !== "set_voice_mode_response") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        return msg.payload;
      },
    });
    if (!response.accepted) {
      const codeSuffix =
        typeof response.reasonCode === "string" && response.reasonCode.trim().length > 0
          ? ` (${response.reasonCode})`
          : "";
      throw new Error((response.error ?? "Failed to set voice mode") + codeSuffix);
    }
    return response;
  }

  async sendVoiceAudioChunk(audio: string, format: string, isLast = false): Promise<void> {
    return this.sendSessionMessageStrict({ type: "voice_audio_chunk", audio, format, isLast });
  }

  async startDictationStream(dictationId: string, format: string): Promise<void> {
    const ack = this.waitForWithCancel(
      (msg) => {
        if (msg.type !== "dictation_stream_ack") {
          return null;
        }
        if (msg.payload.dictationId !== dictationId) {
          return null;
        }
        if (msg.payload.ackSeq !== -1) {
          return null;
        }
        return msg.payload;
      },
      30000,
      { skipQueue: true },
    );
    const ackPromise = ack.promise.then(() => undefined);

    const streamError = this.waitForWithCancel(
      (msg) => {
        if (msg.type !== "dictation_stream_error") {
          return null;
        }
        if (msg.payload.dictationId !== dictationId) {
          return null;
        }
        return msg.payload;
      },
      30000,
      { skipQueue: true },
    );
    const errorPromise = streamError.promise.then((payload) => {
      throw new Error(payload.error);
    });

    const cleanupError = new Error("Cancelled dictation start waiter");
    try {
      const sent = this.sendSessionMessageStrict({
        type: "dictation_stream_start",
        dictationId,
        format,
      });
      const response = Promise.race([ackPromise, errorPromise]);
      await Promise.race([response, sent.then(() => response)]);
    } finally {
      ack.cancel(cleanupError);
      streamError.cancel(cleanupError);
      void ackPromise.catch(() => undefined);
      void errorPromise.catch(() => undefined);
    }
  }

  sendDictationStreamChunk(dictationId: string, seq: number, audio: string, format: string): void {
    this.sendSessionMessageStrict({
      type: "dictation_stream_chunk",
      dictationId,
      seq,
      audio,
      format,
    });
  }

  async finishDictationStream(
    dictationId: string,
    finalSeq: number,
  ): Promise<{ dictationId: string; text: string }> {
    const final = this.waitForWithCancel(
      (msg) => {
        if (msg.type !== "dictation_stream_final") {
          return null;
        }
        if (msg.payload.dictationId !== dictationId) {
          return null;
        }
        return msg.payload;
      },
      0,
      { skipQueue: true },
    );

    const streamError = this.waitForWithCancel(
      (msg) => {
        if (msg.type !== "dictation_stream_error") {
          return null;
        }
        if (msg.payload.dictationId !== dictationId) {
          return null;
        }
        return msg.payload;
      },
      0,
      { skipQueue: true },
    );

    const finishAccepted = this.waitForWithCancel<DictationFinishAcceptedPayload>(
      (msg) => {
        if (msg.type !== "dictation_stream_finish_accepted") {
          return null;
        }
        if (msg.payload.dictationId !== dictationId) {
          return null;
        }
        return msg.payload;
      },
      DEFAULT_DICTATION_FINISH_ACCEPT_TIMEOUT_MS,
      { skipQueue: true },
    );

    const finalPromise = final.promise;
    const errorPromise = streamError.promise.then((payload) => {
      throw new Error(payload.error);
    });
    const finishAcceptedPromise = finishAccepted.promise;

    const finalOutcomePromise = finalPromise.then((payload) => ({
      kind: "final" as const,
      payload,
    }));
    const errorOutcomePromise = errorPromise.then(
      () => ({
        kind: "error" as const,
        error: new Error("Unexpected dictation stream error state"),
      }),
      (error) => ({
        kind: "error" as const,
        error: error instanceof Error ? error : new Error(String(error)),
      }),
    );
    const finishAcceptedOutcomePromise = finishAcceptedPromise.then(
      (payload) => ({ kind: "accepted" as const, payload }),
      (error) => {
        if (isWaiterTimeoutError(error)) {
          return { kind: "accepted_timeout" as const };
        }
        return {
          kind: "accepted_error" as const,
          error: error instanceof Error ? error : new Error(String(error)),
        };
      },
    );

    const waitForFinalResult = async (
      timeoutMs: number,
    ): Promise<{ dictationId: string; text: string }> => {
      if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        const outcome = await Promise.race([finalOutcomePromise, errorOutcomePromise]);
        if (outcome.kind === "error") {
          throw outcome.error;
        }
        return outcome.payload;
      }

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<{ kind: "timeout" }>((resolve) => {
        timeoutHandle = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
      });

      const outcome = await Promise.race([
        finalOutcomePromise,
        errorOutcomePromise,
        timeoutPromise,
      ]);

      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }

      if (outcome.kind === "timeout") {
        throw new Error(`Timeout waiting for dictation finalization (${timeoutMs}ms)`);
      }
      if (outcome.kind === "error") {
        throw outcome.error;
      }
      return outcome.payload;
    };

    const cleanupError = new Error("Cancelled dictation finish waiter");
    try {
      const sent = this.sendSessionMessageStrict({
        type: "dictation_stream_finish",
        dictationId,
        finalSeq,
      });
      const response = Promise.race([
        finalOutcomePromise,
        errorOutcomePromise,
        finishAcceptedOutcomePromise,
      ]);
      const firstOutcome = await Promise.race([response, sent.then(() => response)]);

      if (firstOutcome.kind === "final") {
        return firstOutcome.payload;
      }
      if (firstOutcome.kind === "error") {
        throw firstOutcome.error;
      }

      if (firstOutcome.kind === "accepted") {
        return await waitForFinalResult(
          firstOutcome.payload.timeoutMs + DEFAULT_DICTATION_FINISH_TIMEOUT_GRACE_MS,
        );
      }

      return await waitForFinalResult(DEFAULT_DICTATION_FINISH_FALLBACK_TIMEOUT_MS);
    } finally {
      final.cancel(cleanupError);
      streamError.cancel(cleanupError);
      finishAccepted.cancel(cleanupError);
      void finalPromise.catch(() => undefined);
      void errorPromise.catch(() => undefined);
      void finishAcceptedPromise.catch(() => undefined);
    }
  }

  cancelDictationStream(dictationId: string): void {
    this.sendSessionMessageStrict({ type: "dictation_stream_cancel", dictationId });
  }

  async abortRequest(): Promise<void> {
    this.sendSessionMessage({ type: "abort_request" });
  }

  async audioPlayed(id: string): Promise<void> {
    this.sendSessionMessage({ type: "audio_played", id });
  }

  // ============================================================================
  // Git Operations
  // ============================================================================

  async getCheckoutStatus(
    cwd: string,
    options?: { requestId?: string },
  ): Promise<CheckoutStatusPayload> {
    const requestId = options?.requestId;

    if (!requestId) {
      const existing = this.checkoutStatusInFlight.get(cwd);
      if (existing) {
        return existing;
      }
    }

    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "checkout_status_request",
      cwd,
      requestId: resolvedRequestId,
    });

    const responsePromise = this.sendRequest({
      requestId: resolvedRequestId,
      message,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "checkout_status_response") {
          return null;
        }
        if (msg.payload.requestId !== resolvedRequestId) {
          return null;
        }
        return msg.payload;
      },
    });

    if (!requestId) {
      this.checkoutStatusInFlight.set(cwd, responsePromise);
      void responsePromise
        .finally(() => {
          if (this.checkoutStatusInFlight.get(cwd) === responsePromise) {
            this.checkoutStatusInFlight.delete(cwd);
          }
        })
        .catch(() => undefined);
    }

    return responsePromise;
  }

  private normalizeCheckoutDiffCompare(compare: {
    mode: "uncommitted" | "base" | "all";
    baseRef?: string;
    ignoreWhitespace?: boolean;
  }): { mode: "uncommitted" | "base" | "all"; baseRef?: string; ignoreWhitespace?: boolean } {
    if (compare.mode === "uncommitted") {
      return compare.ignoreWhitespace === true
        ? { mode: "uncommitted", ignoreWhitespace: true }
        : { mode: "uncommitted" };
    }
    const trimmedBaseRef = compare.baseRef?.trim();
    if (!trimmedBaseRef) {
      return compare.ignoreWhitespace === true
        ? { mode: compare.mode, ignoreWhitespace: true }
        : { mode: compare.mode };
    }
    return compare.ignoreWhitespace === true
      ? { mode: compare.mode, baseRef: trimmedBaseRef, ignoreWhitespace: true }
      : { mode: compare.mode, baseRef: trimmedBaseRef };
  }

  async getCheckoutDiff(
    cwd: string,
    compare: { mode: "uncommitted" | "base" | "all"; baseRef?: string; ignoreWhitespace?: boolean },
    requestId?: string,
  ): Promise<CheckoutDiffPayload> {
    return this.sendCorrelatedSessionRequest({
      message: {
        type: "checkout.diff.get.request",
        cwd,
        compare: this.normalizeCheckoutDiffCompare(compare),
      },
      responseType: "checkout.diff.get.response",
      requestId,
    });
  }

  async listNestedCheckouts(
    cwd: string,
    depth: number,
    requestId?: string,
  ): Promise<CorrelatedResponsePayload<"checkout.nested.list.response">> {
    return this.sendCorrelatedSessionRequest({
      message: { type: "checkout.nested.list.request", cwd, depth },
      responseType: "checkout.nested.list.response",
      requestId,
    });
  }

  /**
   * Changes of every Git repository inside a folder. The snapshot lists the repositories; each
   * status then arrives as a `checkout.nested.changes.update` to the subscription's observers.
   */
  observeNestedChanges(input: {
    cwd: string;
    depth: number;
    signal?: AbortSignal;
  }): OwnedSubscription<CorrelatedResponsePayload<"checkout.nested.subscribe_changes.response">> {
    return this.observe(
      "checkout.nested.subscribe_changes.response",
      { type: "checkout.nested.subscribe_changes.request", cwd: input.cwd, depth: input.depth },
      {
        signal: input.signal,
        // A folder that is gone or unreadable shows as the panel's error state, not a host failure.
        expectedFailure: () => true,
      },
    );
  }

  async getCheckoutFileBase(input: {
    cwd: string;
    path: string;
  }): Promise<CorrelatedResponsePayload<"checkout.file.get_base.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"checkout.file.get_base.response">({
      message: { type: "checkout.file.get_base.request", ...input },
    });
  }

  async refreshNestedChanges(input: {
    subscriptionId: string;
    root: string | null;
  }): Promise<CorrelatedResponsePayload<"checkout.nested.refresh.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"checkout.nested.refresh.response">({
      message: { type: "checkout.nested.refresh.request", ...input },
    });
  }

  async setNestedChangesWatchedRoots(input: {
    subscriptionId: string;
    roots: string[];
  }): Promise<CorrelatedResponsePayload<"checkout.nested.set_watched_roots.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"checkout.nested.set_watched_roots.response">(
      { message: { type: "checkout.nested.set_watched_roots.request", ...input } },
    );
  }

  observeCheckoutDiff(
    cwd: string,
    compare: { mode: "uncommitted" | "base" | "all"; baseRef?: string; ignoreWhitespace?: boolean },
    options?: { requestId?: string; signal?: AbortSignal },
  ): OwnedSubscription<SubscribeCheckoutDiffPayload> {
    return this.observe(
      "subscribe_checkout_diff_response",
      {
        type: "subscribe_checkout_diff_request",
        cwd,
        compare: this.normalizeCheckoutDiffCompare(compare),
      },
      options,
    );
  }

  async checkoutCommit(
    cwd: string,
    input: { message?: string; addAll?: boolean },
    requestId?: string,
  ): Promise<CheckoutCommitPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_commit_request",
        cwd,
        message: input.message,
        addAll: input.addAll,
      },
      responseType: "checkout_commit_response",
    });
  }

  async checkoutMerge(
    cwd: string,
    input: { baseRef?: string; strategy?: "merge" | "squash"; requireCleanTarget?: boolean },
    requestId?: string,
  ): Promise<CheckoutMergePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_merge_request",
        cwd,
        baseRef: input.baseRef,
        strategy: input.strategy,
        requireCleanTarget: input.requireCleanTarget,
      },
      responseType: "checkout_merge_response",
    });
  }

  async checkoutMergeFromBase(
    cwd: string,
    input: { baseRef?: string; requireCleanTarget?: boolean },
    requestId?: string,
  ): Promise<CheckoutMergeFromBasePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_merge_from_base_request",
        cwd,
        baseRef: input.baseRef,
        requireCleanTarget: input.requireCleanTarget,
      },
      responseType: "checkout_merge_from_base_response",
    });
  }

  async checkoutPull(cwd: string, requestId?: string): Promise<CheckoutPullPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_pull_request",
        cwd,
      },
      responseType: "checkout_pull_response",
    });
  }

  async checkoutPush(cwd: string, requestId?: string): Promise<CheckoutPushPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_push_request",
        cwd,
      },
      responseType: "checkout_push_response",
    });
  }

  async checkoutRefresh(cwd: string, requestId?: string): Promise<CheckoutRefreshPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout.refresh.request",
        cwd,
      },
      responseType: "checkout.refresh.response",
    });
  }

  async listCheckoutCommits(
    cwd: string,
    requestId?: string,
  ): Promise<{ baseRef: string | null; commits: CheckoutCommit[] }> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"checkout.commits.list.response">({
        requestId,
        message: {
          type: "checkout.commits.list.request",
          cwd,
        },
        timeout: 60000,
      });
    if (payload.error) {
      throw new Error(payload.error.message);
    }
    return { baseRef: payload.baseRef, commits: payload.commits };
  }

  async searchPimiCodebase(workspaceId: string, query: string, limit = 12) {
    const response =
      await this.sendNamespacedCorrelatedSessionRequest<"pimi.codebase.search.response">({
        message: { type: "pimi.codebase.search.request", workspaceId, query, limit },
        timeout: 45_000,
      });
    if (!response.result) throw new Error(response.error ?? "Code search is unavailable.");
    return response.result;
  }

  async queryCodeNavigation(input: Omit<CodeNavigationQueryRequest, "type" | "requestId">) {
    const response =
      await this.sendNamespacedCorrelatedSessionRequest<"code.navigation.query.response">({
        message: { type: "code.navigation.query.request", ...input },
        timeout: 15_000,
      });
    if (!response.result) throw new Error(response.error ?? "Code navigation is unavailable.");
    return response.result;
  }

  /**
   * Streams project-search matches to `onFiles` and resolves with the stats when the search ends.
   * Pass `requestId` to cancel the search with `cancelWorkspaceSearch` while it runs.
   */
  async searchWorkspace(
    input: Omit<WorkspaceSearchRunRequest, "type" | "requestId">,
    onFiles: (files: WorkspaceSearchFileMatches[]) => void,
    requestId?: string,
  ): Promise<WorkspaceSearchRunResponse> {
    const resolvedRequestId = this.createRequestId(requestId);
    const unsubscribe = this.subscribeRawMessages((message) => {
      if (
        message.type === "workspace.search.run.update" &&
        message.payload.requestId === resolvedRequestId
      ) {
        onFiles(message.payload.files);
      }
    });
    try {
      return await this.sendNamespacedCorrelatedSessionRequest<"workspace.search.run.response">({
        requestId: resolvedRequestId,
        message: { type: "workspace.search.run.request", ...input },
        timeout: 90_000,
      });
    } finally {
      unsubscribe();
    }
  }

  /** Full-text search over what was said in every chat. Errors come back in `error`. */
  async searchChats(
    input: Omit<ChatSearchRequest, "type" | "requestId">,
    requestId?: string,
  ): Promise<ChatSearchResponse> {
    return await this.sendNamespacedCorrelatedSessionRequest<"chat.search.response">({
      requestId: this.createRequestId(requestId),
      message: { type: "chat.search.request", ...input },
      timeout: 30_000,
    });
  }

  /** Starts ("start") or reads ("status") the run that stores and indexes chats nobody opened yet. */
  async indexOlderChats(action: "start" | "status"): Promise<ChatSearchIndexResponse> {
    return await this.sendNamespacedCorrelatedSessionRequest<"chat.search.index.response">({
      message: { type: "chat.search.index.request", action },
      timeout: 30_000,
    });
  }

  async cancelWorkspaceSearch(targetRequestId: string): Promise<boolean> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"workspace.search.cancel.response">({
        message: { type: "workspace.search.cancel.request", targetRequestId },
        timeout: 10_000,
      });
    return payload.cancelled;
  }

  async replaceInWorkspace(
    input: Omit<WorkspaceSearchReplaceRequest, "type" | "requestId">,
    onFile: (result: WorkspaceSearchReplaceFileResult) => void,
  ): Promise<WorkspaceSearchReplaceResponse> {
    const requestId = this.createRequestId();
    const unsubscribe = this.subscribeRawMessages((message) => {
      if (
        message.type === "workspace.search.replace.update" &&
        message.payload.requestId === requestId
      ) {
        onFile(message.payload.result);
      }
    });
    try {
      return await this.sendNamespacedCorrelatedSessionRequest<"workspace.search.replace.response">(
        {
          requestId,
          message: { type: "workspace.search.replace.request", ...input },
          timeout: 120_000,
        },
      );
    } finally {
      unsubscribe();
    }
  }

  async listCodeNavigationServers() {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"code.navigation.servers.list.response">({
        message: { type: "code.navigation.servers.list.request" },
        timeout: 45_000,
      });
    if (payload.error) throw new Error(payload.error);
    return payload.servers;
  }

  async testCodeNavigationServer(input: { language: string; command?: string; args?: string[] }) {
    return this.sendNamespacedCorrelatedSessionRequest<"code.navigation.servers.test.response">({
      message: { type: "code.navigation.servers.test.request", ...input },
      timeout: 30_000,
    });
  }

  async getLineBlame(input: {
    cwd: string;
    path: string;
    line: number;
    contentHash: string;
    signal?: AbortSignal;
  }) {
    const { signal, ...query } = input;
    signal?.throwIfAborted();
    const response = await this.sendNamespacedCorrelatedSessionRequest<"checkout.blame.response">({
      message: { type: "checkout.blame.request", ...query },
      timeout: 10_000,
    });
    signal?.throwIfAborted();
    return response.result;
  }

  async getCommitFileDiff(
    cwd: string,
    sha: string,
    path: string,
    requestId?: string,
  ): Promise<{ file: ParsedDiffFile | null }> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"checkout.commits.file_diff.response">({
        requestId,
        message: {
          type: "checkout.commits.file_diff.request",
          cwd,
          sha,
          path,
        },
        timeout: 60000,
      });
    if (payload.error) {
      throw new Error(payload.error.message);
    }
    return { file: payload.file };
  }

  async checkoutPrCreate(
    cwd: string,
    input: { title?: string; body?: string; baseRef?: string },
    requestId?: string,
  ): Promise<CheckoutPrCreatePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_pr_create_request",
        cwd,
        title: input.title,
        body: input.body,
        baseRef: input.baseRef,
      },
      responseType: "checkout_pr_create_response",
    });
  }

  async checkoutPrMerge(
    cwd: string,
    input: { method: CheckoutPrMergeMethod },
    requestId?: string,
  ): Promise<CheckoutPrMergePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_pr_merge_request",
        cwd,
        mergeMethod: input.method,
      },
      responseType: "checkout_pr_merge_response",
    });
  }

  async checkoutForgeSetAutoMerge(
    cwd: string,
    input: { enabled: true; method: CheckoutPrMergeMethod } | { enabled: false },
    requestId?: string,
  ): Promise<CheckoutForgeSetAutoMergePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"checkout.forge.set_auto_merge.response">({
      requestId,
      message: {
        type: "checkout.forge.set_auto_merge.request",
        cwd,
        enabled: input.enabled,
        ...(input.enabled ? { mergeMethod: input.method } : {}),
      },
      timeout: 60000,
    });
  }

  async checkoutForgeGetCheckDetails(
    input: {
      cwd: string;
      repoOwner?: string;
      repoName?: string;
      checkRunId?: number;
      workflowRunId?: number;
      changeRequestNumber?: number;
    },
    requestId?: string,
  ): Promise<CheckoutForgeGetCheckDetailsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"checkout.forge.get_check_details.response">(
      {
        requestId,
        message: {
          type: "checkout.forge.get_check_details.request",
          cwd: input.cwd,
          repoOwner: input.repoOwner,
          repoName: input.repoName,
          checkRunId: input.checkRunId,
          workflowRunId: input.workflowRunId,
          changeRequestNumber: input.changeRequestNumber,
        },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestListInbox(
    input: Pick<
      ForgeChangeRequestListInboxRequest,
      "forgeHost" | "scopes" | "repositories" | "limit" | "refresh"
    >,
    requestId?: string,
  ): Promise<ForgeChangeRequestListInboxPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.list_inbox.response">({
      requestId,
      message: { type: "forge.change_request.list_inbox.request", ...input },
      timeout: 60000,
    });
  }

  async forgeChangeRequestGetOverview(
    input: ChangeRequestRefInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestGetOverviewPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.get_overview.response">(
      {
        requestId,
        message: { type: "forge.change_request.get_overview.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestGetStatus(
    input: ChangeRequestRefInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestGetStatusPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.get_status.response">({
      requestId,
      message: { type: "forge.change_request.get_status.request", ...input },
      timeout: 60000,
    });
  }

  // Writes. The caller makes one `mutationId` per user action and reuses it on retry; the daemon
  // runs a repeated id once.
  async forgeChangeRequestCreateComment(
    input: ForgeChangeRequestCreateCommentInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestCreateCommentPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.create_comment.response">(
      {
        requestId,
        message: { type: "forge.change_request.create_comment.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestReplyToThread(
    input: ForgeChangeRequestReplyToThreadInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestReplyToThreadPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.reply_to_thread.response">(
      {
        requestId,
        message: { type: "forge.change_request.reply_to_thread.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestSetThreadResolved(
    input: ForgeChangeRequestSetThreadResolvedInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestSetThreadResolvedPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.set_thread_resolved.response">(
      {
        requestId,
        message: { type: "forge.change_request.set_thread_resolved.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestSubmitReview(
    input: ForgeChangeRequestSubmitReviewInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestSubmitReviewPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.submit_review.response">(
      {
        requestId,
        message: { type: "forge.change_request.submit_review.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestListCommits(
    input: ChangeRequestRefInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestListCommitsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.list_commits.response">(
      {
        requestId,
        message: { type: "forge.change_request.list_commits.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestListFiles(
    input: ChangeRequestRefInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestListFilesPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.list_files.response">({
      requestId,
      message: { type: "forge.change_request.list_files.request", ...input },
      timeout: 60000,
    });
  }

  async forgeChangeRequestGetFileDiffs(
    input: ChangeRequestRefInput & Pick<ForgeChangeRequestGetFileDiffsRequest, "headSha" | "paths">,
    requestId?: string,
  ): Promise<ForgeChangeRequestGetFileDiffsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.get_file_diffs.response">(
      {
        requestId,
        message: { type: "forge.change_request.get_file_diffs.request", ...input },
        timeout: 60000,
      },
    );
  }

  async forgeChangeRequestGetTimeline(
    input: ChangeRequestRefInput,
    requestId?: string,
  ): Promise<ForgeChangeRequestGetTimelinePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.get_timeline.response">(
      {
        requestId,
        message: { type: "forge.change_request.get_timeline.request", ...input },
        timeout: 60000,
      },
    );
  }

  async getReviewWalkthrough(
    input: { source: ReviewWalkthroughSource; refresh?: boolean },
    requestId?: string,
  ): Promise<ReviewWalkthroughPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"review.walkthrough.get.response">({
      requestId,
      message: {
        type: "review.walkthrough.get.request",
        source: input.source,
        ...(input.refresh ? { refresh: true } : {}),
      },
      timeout: 90000,
    });
  }

  async getScmGitHubStatus(requestId?: string): Promise<ScmGitHubStatusResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.status.response">({
      requestId,
      message: { type: "scm.github.status.request" },
      timeout: 15000,
    });
  }

  async connectScmGitHubPat(
    input: { host?: string; token: string; owners?: string[]; setAsDefault?: boolean },
    requestId?: string,
  ): Promise<ScmGitHubConnectPatResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.connect_pat.response">({
      requestId,
      message: {
        type: "scm.github.connect_pat.request",
        token: input.token,
        ...(input.host ? { host: input.host } : {}),
        ...(input.owners ? { owners: input.owners } : {}),
        ...(input.setAsDefault !== undefined ? { setAsDefault: input.setAsDefault } : {}),
      },
      timeout: 20000,
    });
  }

  async updateScmGitHubAccount(
    input: {
      accountId?: string;
      owners?: string[];
      setAsDefault?: boolean;
      cloneProtocol?: "https" | "ssh";
    },
    requestId?: string,
  ): Promise<ScmGitHubUpdateAccountResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.update_account.response">({
      requestId,
      message: {
        type: "scm.github.update_account.request",
        ...(input.accountId ? { accountId: input.accountId } : {}),
        ...(input.owners !== undefined ? { owners: input.owners } : {}),
        ...(input.setAsDefault !== undefined ? { setAsDefault: input.setAsDefault } : {}),
        ...(input.cloneProtocol ? { cloneProtocol: input.cloneProtocol } : {}),
      },
      timeout: 15000,
    });
  }

  async removeScmGitHubAccount(
    input: { accountId: string },
    requestId?: string,
  ): Promise<ScmGitHubRemoveAccountResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.remove_account.response">({
      requestId,
      message: {
        type: "scm.github.remove_account.request",
        accountId: input.accountId,
      },
      timeout: 15000,
    });
  }

  async importScmGitHubLocal(requestId?: string): Promise<ScmGitHubImportLocalResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.import_local.response">({
      requestId,
      message: { type: "scm.github.import_local.request" },
      timeout: 25000,
    });
  }

  async testScmGitHubAccount(
    input: { accountId: string },
    requestId?: string,
  ): Promise<ScmGitHubTestAccountResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.test_account.response">({
      requestId,
      message: {
        type: "scm.github.test_account.request",
        accountId: input.accountId,
      },
      timeout: 20000,
    });
  }

  async startScmGitHubOAuthDevice(
    input: { host?: string; clientId?: string } = {},
    requestId?: string,
  ): Promise<ScmGitHubOAuthDeviceStartResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.oauth_device.start.response">({
      requestId,
      message: {
        type: "scm.github.oauth_device.start.request",
        ...(input.host ? { host: input.host } : {}),
        ...(input.clientId ? { clientId: input.clientId } : {}),
      },
      timeout: 20000,
    });
  }

  async pollScmGitHubOAuthDevice(
    input: { flowId: string; owners?: string[]; setAsDefault?: boolean },
    requestId?: string,
  ): Promise<ScmGitHubOAuthDevicePollResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.oauth_device.poll.response">({
      requestId,
      message: {
        type: "scm.github.oauth_device.poll.request",
        flowId: input.flowId,
        ...(input.owners ? { owners: input.owners } : {}),
        ...(input.setAsDefault !== undefined ? { setAsDefault: input.setAsDefault } : {}),
      },
      timeout: 20000,
    });
  }

  async cancelScmGitHubOAuthDevice(
    input: { flowId: string },
    requestId?: string,
  ): Promise<ScmGitHubOAuthDeviceCancelResponsePayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"scm.github.oauth_device.cancel.response">({
      requestId,
      message: {
        type: "scm.github.oauth_device.cancel.request",
        flowId: input.flowId,
      },
      timeout: 10000,
    });
  }

  async askAgentBtw(
    input: {
      turnId: string;
      agentId: string;
      question: string;
      history?: Array<{ role: "user" | "assistant"; text: string }>;
    },
    requestId?: string,
  ) {
    return this.sendNamespacedCorrelatedSessionRequest<"agent.btw.ask.response">({
      requestId,
      message: {
        type: "agent.btw.ask.request",
        turnId: input.turnId,
        agentId: input.agentId,
        question: input.question,
        ...(input.history && input.history.length > 0 ? { history: input.history } : {}),
      },
      timeout: 15000,
    });
  }

  async cancelAgentBtw(turnId: string, requestId?: string) {
    return this.sendNamespacedCorrelatedSessionRequest<"agent.btw.cancel.response">({
      requestId,
      message: {
        type: "agent.btw.cancel.request",
        turnId,
      },
      timeout: 10000,
    });
  }

  async forgeChangeRequestGetCheckDetails(
    input: ChangeRequestRefInput &
      Pick<ForgeChangeRequestGetCheckDetailsRequest, "checkRunId" | "workflowRunId">,
    requestId?: string,
  ): Promise<ForgeChangeRequestGetCheckDetailsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest<"forge.change_request.get_check_details.response">(
      {
        requestId,
        message: { type: "forge.change_request.get_check_details.request", ...input },
        timeout: 60000,
      },
    );
  }

  async checkoutPrStatus(cwd: string, requestId?: string): Promise<CheckoutPrStatusPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_pr_status_request",
        cwd,
      },
      responseType: "checkout_pr_status_response",
    });
  }

  async pullRequestTimeline(
    input: { cwd: string; prNumber: number; repoOwner: string; repoName: string },
    requestId?: string,
  ): Promise<PullRequestTimelinePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "pull_request_timeline_request",
        cwd: input.cwd,
        prNumber: input.prNumber,
        repoOwner: input.repoOwner,
        repoName: input.repoName,
      },
      responseType: "pull_request_timeline_response",
    });
  }

  async checkoutSwitchBranch(
    cwd: string,
    branch: string,
    requestId?: string,
  ): Promise<CheckoutSwitchBranchPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "checkout_switch_branch_request",
        cwd,
        branch,
      },
      responseType: "checkout_switch_branch_response",
    });
  }

  async renameBranch(input: RenameBranchInput): Promise<RenameBranchResult> {
    return this.sendCorrelatedSessionRequest({
      requestId: input.requestId,
      message: {
        type: "checkout.rename_branch.request",
        cwd: input.cwd,
        branch: input.branch,
      },
      responseType: "checkout.rename_branch.response",
    });
  }

  async stashSave(
    cwd: string,
    options?: { branch?: string },
    requestId?: string,
  ): Promise<StashSavePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "stash_save_request",
        cwd,
        branch: options?.branch,
      },
      responseType: "stash_save_response",
    });
  }

  async stashPop(cwd: string, stashIndex: number, requestId?: string): Promise<StashPopPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "stash_pop_request",
        cwd,
        stashIndex,
      },
      responseType: "stash_pop_response",
    });
  }

  async stashList(
    cwd: string,
    options?: { pimiOnly?: boolean },
    requestId?: string,
  ): Promise<StashListPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "stash_list_request",
        cwd,
        pimiOnly: options?.pimiOnly,
      },
      responseType: "stash_list_response",
    });
  }

  async getPimiWorktreeList(
    input: { cwd?: string; repoRoot?: string },
    requestId?: string,
  ): Promise<PimiWorktreeListPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "pimi_worktree_list_request",
        cwd: input.cwd,
        repoRoot: input.repoRoot,
      },
      responseType: "pimi_worktree_list_response",
    });
  }

  async archivePimiWorktree(
    input: {
      worktreePath?: string;
      repoRoot?: string;
      branchName?: string;
      workspaceId?: string;
      scope?: "workspace" | "worktree";
    },
    requestId?: string,
  ): Promise<PimiWorktreeArchivePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "pimi_worktree_archive_request",
        worktreePath: input.worktreePath,
        repoRoot: input.repoRoot,
        branchName: input.branchName,
        ...(input.workspaceId !== undefined ? { workspaceId: input.workspaceId } : {}),
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
      },
      responseType: "pimi_worktree_archive_response",
    });
  }

  async createPimiWorktree(
    input: CreatePimiWorktreeInput,
    requestId?: string,
  ): Promise<CreatePimiWorktreePayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "create_pimi_worktree_request",
        cwd: input.cwd,
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        worktreeSlug: input.worktreeSlug,
        ...(input.firstAgentContext !== undefined
          ? { firstAgentContext: input.firstAgentContext }
          : {}),
        ...(input.refName !== undefined ? { refName: input.refName } : {}),
        ...(input.action !== undefined ? { action: input.action } : {}),
        ...(input.checkoutSource !== undefined ? { checkoutSource: input.checkoutSource } : {}),
      },
      responseType: "create_pimi_worktree_response",
    });
  }

  async createWorkspace(
    input: CreateWorkspaceRequestOptions,
    requestId?: string,
  ): Promise<WorkspaceCreatePayload> {
    const resolvedRequestId = this.createRequestId(requestId ?? input.requestId);
    if (input.agent?.background !== undefined)
      throw new Error("Configure background on the workspace, not its initial agent.");
    const result = await this.creations.createWorkspace({
      ...input,
      requestId: resolvedRequestId,
      ...(input.agent
        ? { agent: { ...input.agent, config: resolveAgentConfig(input.agent) } }
        : {}),
    });
    return {
      ...result,
      workspace: result.workspace ?? null,
      agent: result.agent ?? undefined,
      setupTerminalId: result.setupTerminalId ?? null,
      requestId: result.requestId ?? resolvedRequestId,
    };
  }

  async validateBranch(
    options: { cwd: string; branchName: string },
    requestId?: string,
  ): Promise<ValidateBranchPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "validate_branch_request",
        cwd: options.cwd,
        branchName: options.branchName,
      },
      responseType: "validate_branch_response",
    });
  }

  async getBranchSuggestions(
    options: { cwd: string; query?: string; limit?: number; refMode?: "exact" },
    requestId?: string,
  ): Promise<BranchSuggestionsPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "branch_suggestions_request",
        cwd: options.cwd,
        query: options.query,
        limit: options.limit,
        refMode: options.refMode,
      },
      responseType: "branch_suggestions_response",
    });
  }

  async searchForge(
    options: { cwd: string; query: string; limit?: number; kinds?: ForgeSearchRequest["kinds"] },
    requestId?: string,
  ): Promise<ForgeSearchPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "forge.search.request",
        cwd: options.cwd,
        query: options.query,
        limit: options.limit,
        kinds: options.kinds,
      },
      responseType: "forge.search.response",
      timeout: 15000,
    });
  }

  async getDirectorySuggestions(
    options: {
      query: string;
      limit?: number;
      cwd?: string;
      includeFiles?: boolean;
      includeDirectories?: boolean;
      matchMode?: "fuzzy" | "suffix";
    },
    requestId?: string,
  ): Promise<DirectorySuggestionsPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "directory_suggestions_request",
        query: options.query,
        cwd: options.cwd,
        includeFiles: options.includeFiles,
        includeDirectories: options.includeDirectories,
        matchMode: options.matchMode,
        limit: options.limit,
      },
      responseType: "directory_suggestions_response",
      // Home-tree scans on large home dirs can take several seconds; don't cut
      // the suggestion request off early (it would surface as an empty list).
    });
  }

  // ============================================================================
  // File Explorer
  // ============================================================================

  private async requestFileExplorer(
    cwd: string,
    path: string,
    mode: "list" | "file",
    requestId?: string,
    acceptBinary = false,
    maxBytes?: number,
    timeout?: number,
  ): Promise<FileExplorerPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "file_explorer_request",
        cwd,
        path,
        mode,
        ...(acceptBinary ? { acceptBinary: true } : {}),
        ...(maxBytes ? { maxBytes } : {}),
      },
      responseType: "file_explorer_response",
      timeout,
    });
  }

  async listDirectory(
    cwd: string,
    path: string,
    requestId?: string,
  ): Promise<FileExplorerDirectoryPayload> {
    const payload = await this.requestFileExplorer(cwd, path, "list", requestId);
    if (payload.error) {
      throw new Error(payload.error);
    }
    if (!payload.directory) {
      throw new Error("Directory listing unavailable.");
    }
    return payload.directory;
  }

  /**
   * `timeout` bounds the whole transfer, not each frame. `0` disables the timer (as
   * `workspace.create` does) for files that legitimately take longer than the default over a
   * slow link; a dead connection still rejects on disconnect.
   */
  async readFile(
    cwd: string,
    path: string,
    requestId?: string,
    maxBytes?: number,
    timeout?: number,
  ): Promise<FileReadResult> {
    const resolvedRequestId = this.createRequestId(requestId);
    this.pendingBinaryFileReads.set(resolvedRequestId, { cwd, path });
    try {
      const payload = await this.requestFileExplorer(
        cwd,
        path,
        "file",
        resolvedRequestId,
        true,
        maxBytes,
        timeout,
      );
      if (payload.error) {
        throw new Error(payload.error);
      }
      const binaryResult = this.completedBinaryFileReads.get(resolvedRequestId);
      if (binaryResult) {
        this.completedBinaryFileReads.delete(resolvedRequestId);
        return binaryResult;
      }
      if (!payload.file) {
        throw new Error("File unavailable.");
      }
      return legacyExplorerFileToBytes(payload.file);
    } finally {
      this.pendingBinaryFileReads.delete(resolvedRequestId);
      this.activeBinaryFileTransfers.delete(resolvedRequestId);
    }
  }

  observeFile(input: {
    cwd: string;
    path: string;
    signal?: AbortSignal;
  }): OwnedSubscription<CorrelatedResponsePayload<"fs.file.subscribe.response">> {
    return this.observe(
      "fs.file.subscribe.response",
      { type: "fs.file.subscribe.request", cwd: input.cwd, path: input.path },
      { signal: input.signal },
    );
  }

  async subscribeFile(
    input: { cwd: string; path: string; signal?: AbortSignal },
    onUpdate: (version: FileVersion) => void,
  ): Promise<{
    initial: FileVersion;
    subscription: OwnedSubscription<CorrelatedResponsePayload<"fs.file.subscribe.response">>;
    unsubscribe: () => Promise<void>;
  }> {
    const subscription = this.observeFile(input);
    let initial = true;
    subscription.subscribe({
      snapshot: (snapshot) => {
        // The initial version is returned below. Subsequent snapshots repair reconnects.
        if (!initial) onUpdate(snapshot.initial);
        initial = false;
      },
      update: (message) => {
        if (message.type === "fs.file.update") onUpdate(message.payload.version);
      },
    });
    const snapshot = await subscription.ready;
    return { initial: snapshot.initial, subscription, unsubscribe: subscription.release };
  }

  async writeFile(input: {
    cwd: string;
    path: string;
    content: string;
    contentEncoding?: "utf-8" | "base64";
    expectedModifiedAt: string;
    expectedRevision?: string;
  }): Promise<FileWriteResult> {
    const payload = await this.sendCorrelatedSessionRequest({
      message: { type: "fs.file.write.request", ...input },
      responseType: "fs.file.write.response",
    });
    return payload.result;
  }

  async createFileEntry(input: {
    cwd: string;
    parentPath: string;
    name: string;
    kind: "file" | "directory";
  }): Promise<CorrelatedResponsePayload<"fs.entry.create.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"fs.entry.create.response">({
      message: { type: "fs.entry.create.request", ...input },
    });
  }

  async renameFileEntry(input: {
    cwd: string;
    path: string;
    name: string;
  }): Promise<CorrelatedResponsePayload<"fs.entry.rename.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"fs.entry.rename.response">({
      message: { type: "fs.entry.rename.request", ...input },
    });
  }

  async duplicateFileEntry(input: {
    cwd: string;
    path: string;
  }): Promise<CorrelatedResponsePayload<"fs.entry.duplicate.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"fs.entry.duplicate.response">({
      message: { type: "fs.entry.duplicate.request", ...input },
    });
  }

  async deleteFileEntry(input: {
    cwd: string;
    path: string;
    permanent?: boolean;
  }): Promise<CorrelatedResponsePayload<"fs.entry.delete.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"fs.entry.delete.response">({
      message: { type: "fs.entry.delete.request", ...input },
    });
  }

  async checkoutDiscardChanges(
    cwd: string,
    input: { paths: string[] },
  ): Promise<CorrelatedResponsePayload<"checkout.discard_changes.response">> {
    return this.sendNamespacedCorrelatedSessionRequest<"checkout.discard_changes.response">({
      message: { type: "checkout.discard_changes.request", cwd, paths: input.paths },
    });
  }

  async uploadFile(input: FileUploadInput): Promise<FileUploadResult> {
    const bytes = asUint8Array(input.bytes);
    if (!bytes) {
      throw new Error("File bytes are required.");
    }
    // The file frames bypass the send queue, so start only on an open connection.
    await this.whenConnected();
    const uploadTransport = this.transport;
    const resolvedRequestId = this.createRequestId(input.requestId);
    const modifiedAt = input.modifiedAt ?? new Date().toISOString();
    const responsePromise = this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message: {
        type: "file.upload.request",
        fileName: input.fileName,
        mimeType: input.mimeType,
        size: bytes.byteLength,
        modifiedAt,
        requestId: resolvedRequestId,
      },
      responseType: "file.upload.response",
      options: { skipQueue: true },
    });

    let settled = false;
    void responsePromise.then(
      () => {
        settled = true;
        return undefined;
      },
      () => {
        settled = true;
        return undefined;
      },
    );
    const sendFrame = (frame: Uint8Array) =>
      Promise.race([this.sendBinaryFrame(frame), responsePromise]);
    try {
      await sendFrame(
        encodeFileTransferFrame({
          opcode: FileTransferOpcode.FileBegin,
          requestId: resolvedRequestId,
          metadata: {
            mime: input.mimeType,
            size: bytes.byteLength,
            encoding: "binary",
            modifiedAt,
            fileName: input.fileName,
          },
        }),
      );

      if (settled) return await responsePromise;
      const chunkSize = input.chunkSize ?? 128 * 1024;
      for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
        // Native WebSocket.send encodes binary synchronously. Let rendering and
        // incoming messages run between bounded pieces on every platform.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (settled) return await responsePromise;
        if (this.transport !== uploadTransport || this.connectionState.status !== "connected") {
          throw new DaemonConnectionError("Connection changed during file upload");
        }
        await sendFrame(
          encodeFileTransferFrame({
            opcode: FileTransferOpcode.FileChunk,
            requestId: resolvedRequestId,
            payload: bytes.subarray(offset, Math.min(offset + chunkSize, bytes.byteLength)),
          }),
        );
      }

      await sendFrame(
        encodeFileTransferFrame({
          opcode: FileTransferOpcode.FileEnd,
          requestId: resolvedRequestId,
        }),
      );
    } catch (error) {
      this.rejectWaitersForRequestId(
        resolvedRequestId,
        error instanceof Error ? error : new Error(String(error)),
      );
      throw error;
    }

    return responsePromise;
  }

  async requestDownloadToken(
    cwd: string,
    path: string,
    requestId?: string,
  ): Promise<FileDownloadTokenPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "file_download_token_request",
        cwd,
        path,
      },
      responseType: "file_download_token_response",
    });
  }

  async requestProjectIcon(
    cwd: string,
    requestId?: string,
  ): Promise<ProjectIconResponse["payload"]> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "project_icon_request",
        cwd,
      },
      responseType: "project_icon_response",
    });
  }

  async getProjectIcon(
    projectId: string,
    requestId?: string,
  ): Promise<ProjectIconGetResponse["payload"]> {
    return this.sendNamespacedCorrelatedSessionRequest<"project.icon.get.response">({
      requestId,
      message: { type: "project.icon.get.request", projectId },
    });
  }

  // ============================================================================
  // Provider Models / Commands
  // ============================================================================

  async listProviderModels(
    provider: AgentProvider,
    options?: { cwd?: string; requestId?: string },
  ): Promise<ListProviderModelsPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "list_provider_models_request",
        provider,
        cwd: options?.cwd,
      },
      responseType: "list_provider_models_response",
      // Provider SDK cold starts (especially model discovery) can exceed 60s.
      timeout: 90000,
    });
  }

  async listProviderModes(
    provider: AgentProvider,
    options?: { cwd?: string; requestId?: string },
  ): Promise<ListProviderModesPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "list_provider_modes_request",
        provider,
        cwd: options?.cwd,
      },
      responseType: "list_provider_modes_response",
      timeout: 90000,
    });
  }

  async listProviderFeatures(
    draftConfig: ListCommandsDraftConfig,
    options?: { requestId?: string },
  ): Promise<ListProviderFeaturesPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "list_provider_features_request",
        draftConfig,
      },
      responseType: "list_provider_features_response",
      timeout: 90000,
    });
  }

  async listAvailableProviders(options?: {
    requestId?: string;
  }): Promise<ListAvailableProvidersPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "list_available_providers_request",
      },
      responseType: "list_available_providers_response",
    });
  }

  async getProvidersSnapshot(options?: {
    cwd?: string;
    ifNoneMatch?: string;
    requestId?: string;
  }): Promise<GetProvidersSnapshotPayload> {
    const payload = await this.requestProvidersSnapshot(options);
    return normalizeProvidersSnapshotPayload(payload, this.config.providerSnapshots !== "wire");
  }

  private requestProvidersSnapshot(options?: {
    cwd?: string;
    ifNoneMatch?: string;
    requestId?: string;
  }): Promise<GetProvidersSnapshotPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "get_providers_snapshot_request",
        cwd: options?.cwd,
        ifNoneMatch: options?.ifNoneMatch,
      },
      responseType: "get_providers_snapshot_response",
    });
  }

  /** The full config with its hash; pass the hash to `getDaemonConfigIfChanged` later. */
  async getDaemonConfig(
    requestId?: string,
  ): Promise<{ requestId: string; configHash: string; config: MutableDaemonConfig }> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "get_daemon_config_request" },
      responseType: "get_daemon_config_response",
    });
    if (!payload.config) throw new Error("Daemon returned no config body");
    return { requestId: payload.requestId, configHash: payload.configHash, config: payload.config };
  }

  /** Resolves `notModified` when the daemon's config still hashes to `ifNoneMatch`. */
  async getDaemonConfigIfChanged(
    ifNoneMatch: string,
  ): Promise<
    | { notModified: true; configHash: string }
    | { notModified: false; configHash: string; config: MutableDaemonConfig }
  > {
    const payload = await this.sendCorrelatedSessionRequest({
      message: { type: "get_daemon_config_request", ifNoneMatch },
      responseType: "get_daemon_config_response",
    });
    if (payload.notModified) return { notModified: true, configHash: payload.configHash };
    if (!payload.config) throw new Error("Daemon returned no config body");
    return { notModified: false, configHash: payload.configHash, config: payload.config };
  }

  async getDaemonStatus(options?: DaemonStatusOptions): Promise<DaemonStatusPayload> {
    if (!this.lastServerInfoMessage) throw new DaemonConnectionError("Transport not connected");
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "daemon.get_status.request",
      },
      responseType: "daemon.get_status.response",
      timeout: options?.timeout,
    });
  }

  async reloadDaemonConfig(requestId?: string): Promise<DaemonConfigReloadResponse["payload"]> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId,
      message: { type: "daemon.config.reload.request" },
    });
  }

  async getDaemonPairingOffer(
    options?: DaemonPairingOfferOptions,
  ): Promise<DaemonPairingOfferPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "daemon.get_pairing_offer.request",
      },
      responseType: "daemon.get_pairing_offer.response",
      timeout: options?.timeout,
    });
  }

  /** Rotates the host's relay key: every existing pairing link stops working. */
  async resetDaemonPairing(options?: { timeout?: number }): Promise<void> {
    await this.sendCorrelatedSessionRequest({
      message: { type: "daemon.pairing.reset.request" },
      responseType: "daemon.pairing.reset.response",
      timeout: options?.timeout,
    });
  }

  /** Process tree, sampled connections and recent requests of this host. */
  async getResourcesSnapshot(options?: {
    includeLocal?: boolean;
    limit?: number;
    appRootPid?: number;
    resolveNames?: boolean;
  }): Promise<ResourcesSnapshot> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"diagnostics.resources.snapshot.response">({
        message: {
          type: "diagnostics.resources.snapshot.request",
          includeLocal: options?.includeLocal,
          limit: options?.limit,
          appRootPid: options?.appRootPid,
          resolveNames: options?.resolveNames,
        },
      });
    return payload.snapshot;
  }

  /** Every package this host runs through a package runner, with the policy applied. */
  async getPackageRuns(): Promise<PackageRunEntry[]> {
    const payload =
      await this.sendNamespacedCorrelatedSessionRequest<"diagnostics.package_runs.response">({
        message: { type: "diagnostics.package_runs.request" },
      });
    return payload.entries;
  }

  async updateResourcesBaseline(input: {
    action: "trust" | "untrust" | "reset";
    key?: string;
  }): Promise<void> {
    await this.sendNamespacedCorrelatedSessionRequest<"diagnostics.resources.baseline.update.response">(
      {
        message: {
          type: "diagnostics.resources.baseline.update.request",
          action: input.action,
          key: input.key,
        },
      },
    );
  }

  async collectDiagnostics(requestId?: string): Promise<DiagnosticsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId,
      message: {
        type: "diagnostics.request",
      },
    });
  }

  async patchDaemonConfig(
    config: MutableDaemonConfigPatch,
    requestId?: string,
  ): Promise<{ requestId: string; config: MutableDaemonConfig }> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "set_daemon_config_request",
        config,
      },
      responseType: "set_daemon_config_response",
    });
  }

  async listLocalSpeechModels(requestId?: string): Promise<LocalSpeechModel[]> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "speech.local_models.list.request" },
      responseType: "speech.local_models.list.response",
    });
    if (payload.error) throw new Error(payload.error);
    return payload.models;
  }

  async downloadLocalSpeechModel(modelId: string, requestId?: string): Promise<void> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "speech.local_models.download.request", modelId },
      responseType: "speech.local_models.download.response",
    });
    if (payload.error) throw new Error(payload.error);
  }

  async deleteLocalSpeechModel(modelId: string, requestId?: string): Promise<void> {
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "speech.local_models.delete.request", modelId },
      responseType: "speech.local_models.delete.response",
    });
    if (payload.error) throw new Error(payload.error);
  }

  sendBrowserAutomationExecuteResponse(response: BrowserAutomationExecuteResponse): void {
    this.sendSessionMessageStrict(response);
  }

  sendDesktopTargetExecuteResponse(
    response: Extract<SessionInboundMessage, { type: "desktop.target.execute.response" }>,
  ): void {
    this.sendSessionMessageStrict(response);
  }

  async readProjectConfig(repoRoot: string, requestId?: string): Promise<ReadProjectConfigPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "read_project_config_request",
        repoRoot,
      },
      responseType: "read_project_config_response",
    });
  }

  async writeProjectConfig(input: WriteProjectConfigInput): Promise<WriteProjectConfigPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: input.requestId,
      message: {
        type: "write_project_config_request",
        repoRoot: input.repoRoot,
        config: input.config,
        expectedRevision: input.expectedRevision,
      },
      responseType: "write_project_config_response",
    });
  }

  async refreshProvidersSnapshot(options?: {
    cwd?: string;
    providers?: AgentProvider[];
    requestId?: string;
  }): Promise<RefreshProvidersSnapshotPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "refresh_providers_snapshot_request",
        cwd: options?.cwd,
        providers: options?.providers,
      },
      responseType: "refresh_providers_snapshot_response",
      timeout: 120000,
    });
  }

  async getProviderDiagnostic(
    provider: AgentProvider,
    options?: { requestId?: string },
  ): Promise<ProviderDiagnosticPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options?.requestId,
      message: {
        type: "provider_diagnostic_request",
        provider,
      },
      responseType: "provider_diagnostic_response",
      timeout: 180000,
    });
  }

  async checkProviderHarnessUpdates(options?: { force?: boolean }) {
    return this.sendNamespacedCorrelatedSessionRequest<"provider.harness_updates.check.response">({
      message: { type: "provider.harness_updates.check.request", force: options?.force },
      timeout: 30_000,
    });
  }

  /** Updates one provider's CLI on the host, passing its output to `onOutput` as it runs. */
  async runProviderHarnessUpdate(provider: string, onOutput: (chunk: string) => void) {
    const requestId = this.createRequestId();
    const unsubscribe = this.on("provider.harness_update.run.progress", (message) => {
      if (message.payload.requestId === requestId) onOutput(message.payload.chunk);
    });
    try {
      return await this.sendNamespacedCorrelatedSessionRequest<"provider.harness_update.run.response">(
        {
          requestId,
          message: { type: "provider.harness_update.run.request", provider },
          timeout: 11 * 60_000,
        },
      );
    } finally {
      unsubscribe();
    }
  }

  /** The instruction files and prompts that reach an agent or a new chat, in load order. */
  async listProviderInstructions(target: InstructionsTarget) {
    return this.sendNamespacedCorrelatedSessionRequest<"provider.instructions.list.response">({
      message: { type: "provider.instructions.list.request", target },
      timeout: 30_000,
    });
  }

  async listUsageReports(
    options?: {
      agentId?: string;
      requestId?: string;
      forceRefresh?: boolean;
      reportIds?: string[];
    },
    onReport?: (report: UsageReportEntry) => void,
  ): Promise<UsageListReportsPayload> {
    if (options?.agentId !== undefined && options.reportIds !== undefined)
      throw new Error("agentId and reportIds cannot be combined");
    const requestId = this.createRequestId(options?.requestId);
    const reports: UsageReportEntry[] = [];
    let active = true;
    const unsubscribe = this.subscribeRawMessages((message) => {
      if (
        !active ||
        !("payload" in message) ||
        !("requestId" in message.payload) ||
        message.payload.requestId !== requestId
      )
        return;
      if (message.type === "usage.list_reports.response" || message.type === "rpc_error") {
        active = false;
        return;
      }
      if (message.type !== "usage.list_reports.update") return;
      reports.push(message.payload.report);
      onReport?.(message.payload.report);
    });
    try {
      const response = await this.sendRequest({
        requestId,
        message: {
          type: "usage.list_reports.request",
          requestId,
          forceRefresh: options?.forceRefresh,
          reportIds: options?.reportIds,
          agentId: options?.agentId,
        },
        select: (message) =>
          message.type === "usage.list_reports.response" && message.payload.requestId === requestId
            ? message.payload
            : null,
      });
      if (response.error !== null) throw new Error(response.error);
      return { requestId, reports };
    } finally {
      active = false;
      unsubscribe();
    }
  }

  async getUsageSummary(options: { timezoneOffsetMinutes: number; requestId?: string }) {
    return this.sendNamespacedCorrelatedSessionRequest<"usage.get_summary.response">({
      requestId: options.requestId,
      message: {
        type: "usage.get_summary.request",
        timezoneOffsetMinutes: options.timezoneOffsetMinutes,
      },
      timeout: 30_000,
    });
  }

  async listUsageProviderAccounts(options?: { requestId?: string }) {
    return this.sendNamespacedCorrelatedSessionRequest<"usage.provider_accounts.list.response">({
      requestId: options?.requestId,
      message: { type: "usage.provider_accounts.list.request" },
      timeout: 30_000,
    });
  }

  async getUsageBreakdown(options: {
    range: UsageRange;
    groupBy: UsageGroupBy;
    provider: string | null;
    timezoneOffsetMinutes: number;
    requestId?: string;
  }) {
    return this.sendNamespacedCorrelatedSessionRequest<"usage.get_breakdown.response">({
      requestId: options.requestId,
      message: {
        type: "usage.get_breakdown.request",
        range: options.range,
        groupBy: options.groupBy,
        provider: options.provider,
        timezoneOffsetMinutes: options.timezoneOffsetMinutes,
      },
      timeout: 30_000,
    });
  }

  async getUsageAgentTree(options: {
    range: UsageRange;
    provider: string | null;
    timezoneOffsetMinutes: number;
    requestId?: string;
  }) {
    return this.sendNamespacedCorrelatedSessionRequest<"usage.get_agent_tree.response">({
      requestId: options.requestId,
      message: {
        type: "usage.get_agent_tree.request",
        range: options.range,
        provider: options.provider,
        timezoneOffsetMinutes: options.timezoneOffsetMinutes,
      },
      timeout: 30_000,
    });
  }

  // Waits for a full incremental scan of provider transcripts; the first one is the backfill.
  async rescanUsage(options?: { requestId?: string }) {
    return this.sendNamespacedCorrelatedSessionRequest<"usage.rescan.response">({
      requestId: options?.requestId,
      message: { type: "usage.rescan.request" },
      timeout: 300_000,
    });
  }

  async getRecap(options: RecapPeriodOptions) {
    return this.sendNamespacedCorrelatedSessionRequest<"recap.get.response">({
      requestId: options.requestId,
      message: {
        type: "recap.get.request",
        startMs: options.startMs,
        endMs: options.endMs,
        timezoneOffsetMinutes: options.timezoneOffsetMinutes,
      },
      timeout: 60_000,
    });
  }

  // The daemon runs a model over the period's chats; a slow provider takes minutes.
  async generateRecapNarrative(options: RecapPeriodOptions) {
    return this.sendNamespacedCorrelatedSessionRequest<"recap.narrative.generate.response">({
      requestId: options.requestId,
      message: {
        type: "recap.narrative.generate.request",
        startMs: options.startMs,
        endMs: options.endMs,
        timezoneOffsetMinutes: options.timezoneOffsetMinutes,
      },
      timeout: 300_000,
    });
  }

  async listCommands(options: ListCommandsOptions): Promise<ListCommandsPayload> {
    return this.sendCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "list_commands_request",
        agentId: options.agentId,
        ...(options.draftConfig ? { draftConfig: options.draftConfig } : {}),
      },
      responseType: "list_commands_response",
    });
  }

  // ============================================================================
  // Permissions
  // ============================================================================

  async respondToPermission(
    agentId: string,
    requestId: string,
    response: AgentPermissionResponse,
  ): Promise<void> {
    this.sendSessionMessage({
      type: "agent_permission_response",
      agentId,
      requestId,
      response,
    });
  }

  async getPluginCatalog(): Promise<PluginCatalogEntry[]> {
    if (this.config.createPluginClientBundleStore && !this.pluginClientBundleStore) {
      const serverInfo = this.getLastServerInfoMessage();
      if (!serverInfo) throw new Error("Plugin catalog requires a connected host");
      this.pluginClientBundleStore = this.config.createPluginClientBundleStore(serverInfo.serverId);
    }
    const store = this.pluginClientBundleStore;
    if (store) {
      this.pluginClientBundlesLoaded ??= store.load().then(
        (bundles) => {
          for (const { id, ...bundle } of bundles) this.pluginClientBundles.set(id, bundle);
          return undefined;
        },
        (error) => this.logger.warn({ err: error }, "Failed to load plugin client bundles"),
      );
      await this.pluginClientBundlesLoaded;
    }
    const requestId = this.createRequestId();
    const cached = this.pluginClientBundles;
    const cachedClientBundles = [...cached].map(([id, { clientBundleHash }]) => ({
      id,
      clientBundleHash,
    }));
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "plugin.catalog.get.request",
        requestId,
        ...(cachedClientBundles.length > 0 ? { cachedClientBundles } : {}),
      },
      responseType: "plugin.catalog.get.response",
    });
    const retained = new Map<string, { clientBundleHash: string; clientBundle: string }>();
    const plugins = payload.plugins.map(({ clientBundle: sent, ...plugin }): PluginCatalogEntry => {
      const previous = cached.get(plugin.id);
      const clientBundle =
        sent ??
        (previous?.clientBundleHash === plugin.clientBundleHash
          ? previous?.clientBundle
          : undefined);
      if (clientBundle === undefined) {
        throw new Error(`Plugin catalog left out the client bundle for ${plugin.id}`);
      }
      retained.set(plugin.id, { clientBundleHash: plugin.clientBundleHash, clientBundle });
      return Object.assign(plugin, { clientBundle });
    });
    this.pluginClientBundles = retained;
    if (store) {
      this.pluginClientBundlesWrite = [...retained].map(([id, bundle]) =>
        Object.assign({ id }, bundle),
      );
      void this.persistPluginClientBundles(store);
    }
    return plugins;
  }

  private async persistPluginClientBundles(store: PluginClientBundleStore): Promise<void> {
    if (this.pluginClientBundlesWriting) return;
    this.pluginClientBundlesWriting = true;
    try {
      while (this.pluginClientBundlesWrite) {
        const bundles = this.pluginClientBundlesWrite;
        this.pluginClientBundlesWrite = undefined;
        try {
          await store.replace(bundles);
        } catch (error) {
          this.logger.warn({ err: error }, "Failed to persist plugin client bundles");
        }
      }
    } finally {
      this.pluginClientBundlesWriting = false;
    }
  }

  async listPlugins(): Promise<PluginListItem[]> {
    const payload = await this.sendCorrelatedSessionRequest({
      message: { type: "plugin.list.request" },
      responseType: "plugin.list.response",
    });
    return payload.plugins;
  }

  async getPluginLogs(pluginId: string): Promise<PluginLogEntry[]> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.logs.get.request", requestId, pluginId },
      responseType: "plugin.logs.get.response",
    });
    return payload.entries;
  }

  async getTerminalHooksStatus() {
    return this.sendNamespacedCorrelatedSessionRequest<"terminal.hooks.get_status.response">({
      message: { type: "terminal.hooks.get_status.request" },
    });
  }

  async reconcileTerminalHooks() {
    return this.sendNamespacedCorrelatedSessionRequest<"terminal.hooks.reconcile.response">({
      message: { type: "terminal.hooks.reconcile.request" },
    });
  }

  async getAgentSkillsStatus(): Promise<AgentSkillsStatus> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: { type: "agent.skills.get_status.request", requestId },
      responseType: "agent.skills.get_status.response",
    });
  }

  async reconcileAgentSkills(): Promise<AgentSkillsStatus> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: { type: "agent.skills.reconcile.request", requestId },
      responseType: "agent.skills.reconcile.response",
    });
  }

  async uninstallAgentSkills(): Promise<AgentSkillsStatus> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: { type: "agent.skills.uninstall.request", requestId },
      responseType: "agent.skills.uninstall.response",
    });
  }

  async saveAgentSkillsSelection(
    selection: AgentSkillSelection,
    confirmedRemovals?: readonly string[],
  ): Promise<AgentSkillsSaveResult> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: {
        type: "agent.skills.save_selection.request",
        requestId,
        selection,
        ...(confirmedRemovals ? { confirmedRemovals: [...confirmedRemovals] } : {}),
      },
      responseType: "agent.skills.save_selection.response",
    });
  }

  async readHostSkill(
    name: string,
  ): Promise<{ name: string; markdown: string; homes: SkillHome[] }> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: { type: "agent.skills.read.request", requestId, name },
      responseType: "agent.skills.read.response",
    });
  }

  /** Saves a skill into `homes` and removes it from the rest; empty `homes` deletes it. */
  async writeHostSkill(input: {
    name: string | null;
    markdown: string;
    homes: SkillHome[];
  }): Promise<AgentSkillsStatus> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: { type: "agent.skills.write.request", requestId, ...input },
      responseType: "agent.skills.write.response",
    });
  }

  async importLegacyAgentSkillsSelection(selection: AgentSkillSelection): Promise<{
    imported: boolean;
    selection: AgentSkillSelection;
  }> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      message: {
        type: "agent.skills.import_legacy_selection.request",
        requestId,
        selection,
      },
      responseType: "agent.skills.import_legacy_selection.response",
    });
  }

  async installDirectoryPlugin(path: string, id?: string): Promise<PluginListItem> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.directory.install.request", requestId, path, ...(id ? { id } : {}) },
      responseType: "plugin.directory.install.response",
    });
    return payload.plugin;
  }

  async installPluginSource(input: {
    source: string;
    id?: string;
    ref?: string;
  }): Promise<PluginListItem> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "plugin.source.install.request",
        requestId,
        source: input.source,
        ...(input.id ? { id: input.id } : {}),
        ...(input.ref ? { ref: input.ref } : {}),
      },
      responseType: "plugin.source.install.response",
      timeout: 5 * 60 * 1000,
    });
    return payload.plugin;
  }

  async getPluginSourceStatus(pluginId?: string): Promise<PluginSourceStatusItem[]> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: {
        type: "plugin.source.status.request",
        requestId,
        ...(pluginId ? { pluginId } : {}),
      },
      responseType: "plugin.source.status.response",
    });
    return payload.plugins;
  }

  async previewPluginUpdates(
    input: { pluginId?: string; target?: PluginUpdateSelection } = {},
  ): Promise<PluginUpdatePreview[]> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.source.update.preview.request", requestId, ...input },
      responseType: "plugin.source.update.preview.response",
      timeout: 300_000,
    });
    return payload.plugins;
  }

  async applyPluginUpdates(proposals: PluginUpdateProposal[]): Promise<PluginUpdateResult[]> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.source.update.apply.request", requestId, proposals },
      responseType: "plugin.source.update.apply.response",
      timeout: 300_000,
    });
    return payload.plugins;
  }

  async inspectDirectoryPlugin(path: string): Promise<{ id: string }> {
    const requestId = this.createRequestId();
    return this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.directory.inspect.request", requestId, path },
      responseType: "plugin.directory.inspect.response",
    });
  }

  async reloadPlugin(pluginId: string): Promise<PluginListItem> {
    return this.managePlugin("reload", pluginId);
  }

  async enablePlugin(pluginId: string): Promise<PluginListItem> {
    return this.managePlugin("enable", pluginId);
  }

  async disablePlugin(pluginId: string): Promise<PluginListItem> {
    return this.managePlugin("disable", pluginId);
  }

  /** Replaces the vault secret names a plugin may read. The connection must be a vault operator. */
  async setPluginSecrets(pluginId: string, names: string[]): Promise<PluginListItem> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.secrets.set.request", requestId, pluginId, names },
      responseType: "plugin.secrets.set.response",
    });
    return payload.plugin;
  }

  async removePlugin(pluginId: string): Promise<void> {
    const requestId = this.createRequestId();
    await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: "plugin.remove.request", requestId, pluginId },
      responseType: "plugin.remove.response",
    });
  }

  private async managePlugin(
    action: "reload" | "enable" | "disable",
    pluginId: string,
  ): Promise<PluginListItem> {
    const requestId = this.createRequestId();
    const payload = await this.sendCorrelatedSessionRequest({
      requestId,
      message: { type: `plugin.${action}.request`, requestId, pluginId },
      responseType: `plugin.${action}.response`,
      // Reload tears the plugin down and starts it again before the daemon answers, and it queues
      // behind other plugin lifecycle work. Wait for that answer instead of failing the reload at
      // the request deadline while the daemon keeps loading it.
      ...(action === "reload" ? { timeout: 0 } : {}),
    });
    return payload.plugin;
  }

  /**
   * A `Uint8Array` input or output crosses the wire as a binary frame. Any other value is JSON and
   * must not contain a `Uint8Array`.
   */
  async invokePluginRpc(pluginId: string, method: string, input: unknown): Promise<unknown> {
    assertPluginWireValue(input, "input");
    const requestId = this.createRequestId();
    if (!(input instanceof Uint8Array)) {
      const payload = await this.sendCorrelatedSessionRequest({
        requestId,
        message: {
          type: "plugin.rpc.invoke.request",
          requestId,
          pluginId,
          method,
          input,
        },
        responseType: "plugin.rpc.invoke.response",
      });
      return payload.output;
    }
    const frame = encodePluginInputFrame({ requestId, pluginId, method, payload: input });
    const payload = await this.sendCorrelatedRequest({
      requestId,
      message: { type: "plugin.rpc.invoke.request", requestId, pluginId, method, input: null },
      responseType: "plugin.rpc.invoke.response",
      options: { skipQueue: true },
      transmit: () => this.sendBinaryFrame(frame),
    });
    return payload.output;
  }

  /** One subscription to a plugin subscription handler; events arrive as updates and binary. */
  observePluginRpc(
    pluginId: string,
    method: string,
    input: unknown,
    options?: { signal?: AbortSignal },
  ): OwnedSubscription<CorrelatedResponsePayload<"plugin.rpc.subscribe.response">> {
    assertPluginWireValue(input, "input");
    return this.observe(
      "plugin.rpc.subscribe.response",
      { type: "plugin.rpc.subscribe.request", pluginId, method, input },
      options,
    );
  }

  async respondToPermissionAndWait(
    agentId: string,
    requestId: string,
    response: AgentPermissionResponse,
    timeout = 15000,
  ): Promise<AgentPermissionResolvedPayload> {
    const message = SessionInboundMessageSchema.parse({
      type: "agent_permission_response",
      agentId,
      requestId,
      response,
    });
    return this.sendRequest({
      requestId,
      message,
      timeout,
      options: { skipQueue: true },
      select: (msg) => {
        if (msg.type !== "agent_permission_resolved") {
          return null;
        }
        if (msg.payload.requestId !== requestId) {
          return null;
        }
        if (msg.payload.agentId !== agentId) {
          return null;
        }
        return msg.payload;
      },
    });
  }

  // ============================================================================
  // Waiting / Streaming Helpers
  // ============================================================================

  async waitForAgentUpsert(
    agentId: string,
    predicate: (snapshot: AgentSnapshotPayload) => boolean,
    timeout = 60000,
  ): Promise<AgentSnapshotPayload> {
    const deadline = Date.now() + timeout;
    const remainingTimeoutMs = () => Math.max(1, deadline - Date.now());
    const timeoutError = () => new Error(`Timed out waiting for agent ${agentId}`);
    const fetchAgentWithinDeadline = () =>
      this.fetchAgent({ agentId, timeout: remainingTimeoutMs() }).catch(() => null);

    const initialResult = await fetchAgentWithinDeadline();
    if (initialResult && predicate(initialResult.agent)) {
      return initialResult.agent;
    }
    if (Date.now() >= deadline) {
      throw timeoutError();
    }

    return await new Promise<AgentSnapshotPayload>((resolve, reject) => {
      let settled = false;
      let pollInFlight = false;
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
      let unsubscribe: (() => void) | null = null;

      const finish = (
        result: { kind: "ok"; snapshot: AgentSnapshotPayload } | { kind: "error"; error: Error },
      ) => {
        if (settled) {
          return;
        }
        settled = true;
        if (timeoutTimer) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
        if (result.kind === "ok") {
          resolve(result.snapshot);
          return;
        }
        reject(result.error);
      };

      const maybeResolve = (snapshot: AgentSnapshotPayload | null) => {
        if (!snapshot) {
          return false;
        }
        if (!predicate(snapshot)) {
          return false;
        }
        finish({ kind: "ok", snapshot });
        return true;
      };

      const poll = async () => {
        if (settled || pollInFlight) {
          return;
        }
        pollInFlight = true;
        try {
          const result = await fetchAgentWithinDeadline();
          maybeResolve(result?.agent ?? null);
        } finally {
          pollInFlight = false;
        }
      };

      unsubscribe = this.on("agent_update", (message) => {
        if (settled) {
          return;
        }
        if (message.payload.kind !== "upsert") {
          return;
        }
        const snapshot = message.payload.agent;
        if (snapshot.id !== agentId) {
          return;
        }
        maybeResolve(snapshot);
      });

      const remaining = Math.max(1, deadline - Date.now());
      timeoutTimer = setTimeout(() => {
        finish({
          kind: "error",
          error: timeoutError(),
        });
      }, remaining);

      pollTimer = setInterval(() => {
        void poll();
      }, 250);
      void poll();
    });
  }

  async waitForFinish(agentId: string, timeout = 60000): Promise<WaitForFinishResult> {
    const requestId = this.createRequestId();
    const hasTimeout = Number.isFinite(timeout) && timeout > 0;
    const message = SessionInboundMessageSchema.parse({
      type: "wait_for_finish_request",
      requestId,
      agentId,
      ...(hasTimeout ? { timeoutMs: timeout } : {}),
    });
    const payload = await this.sendCorrelatedRequest({
      requestId,
      message,
      responseType: "wait_for_finish_response",
      timeout: hasTimeout ? timeout + 5000 : 0,
      options: { skipQueue: true },
    });
    return {
      status: payload.status,
      final: payload.final,
      error: payload.error,
      lastMessage: payload.lastMessage,
    };
  }

  // ============================================================================
  // Terminals
  // ============================================================================

  observeTerminals(input: {
    cwd: string;
    workspaceId?: string;
    signal?: AbortSignal;
  }): OwnedSubscription<CorrelatedResponsePayload<"terminals_changed">> {
    const { signal, ...query } = input;
    return this.observe(
      "terminals_changed",
      { type: "subscribe_terminals_request", ...query },
      { signal },
    );
  }

  async listTerminals(
    cwd?: string,
    requestId?: string,
    options?: { workspaceId?: string },
  ): Promise<ListTerminalsPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "list_terminals_request",
      ...(cwd === undefined ? {} : { cwd }),
      ...(options?.workspaceId !== undefined ? { workspaceId: options.workspaceId } : {}),
      requestId: resolvedRequestId,
    });
    return this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message,
      responseType: "list_terminals_response",
      options: { skipQueue: true },
    });
  }

  async createTerminal(
    cwd: string,
    name: string | undefined,
    requestId: string | undefined,
    options: {
      agentId?: string;
      command?: string;
      args?: string[];
      workspaceId: string;
      size?: { rows: number; cols: number };
    },
  ): Promise<CreateTerminalPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "create_terminal_request",
      cwd,
      name,
      agentId: options.agentId,
      command: options.command,
      args: options.args,
      workspaceId: options.workspaceId,
      ...(options.size !== undefined ? { size: options.size } : {}),
      requestId: resolvedRequestId,
    });
    return this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message,
      responseType: "create_terminal_response",
      options: { skipQueue: true },
    });
  }

  async renameTerminal(input: RenameTerminalInput): Promise<RenameTerminalResult> {
    return this.sendCorrelatedSessionRequest({
      requestId: input.requestId,
      message: {
        type: "terminal.rename.request",
        terminalId: input.terminalId,
        title: input.title,
      },
      responseType: "terminal.rename.response",
    });
  }

  /**
   * Defaults to a full ANSI replay. Replay begin/data/end and live output arrive in receive.
   * Subscribe to the returned handle
   * for terminal_stream_exit: payload.error means observation failure, not PTY exit.
   * Either outcome detaches this slot and releases the handle automatically.
   */
  observeTerminal(
    terminalId: string,
    receive: (event: TerminalStreamEvent) => void,
    options?: {
      restore?: SubscribeTerminalRequest["restore"];
      signal?: AbortSignal;
      requestId?: string;
    },
  ): OwnedSubscription<SubscribeTerminalPayload> {
    options?.signal?.throwIfAborted();
    const observation = this.observe(
      "subscribe_terminal_response",
      {
        type: "subscribe_terminal_request",
        terminalId,
        restore: options?.restore ?? { mode: "full-snapshot" },
      },
      {
        ...options,
        // A terminal the host no longer has is an ended terminal, not a failure to report.
        expectedFailure: (error) =>
          error instanceof DaemonRpcError && error.code === "terminal_not_found",
      },
    );
    let detach = () => {};
    let released = false;
    const release = () => {
      released = true;
      detach();
      options?.signal?.removeEventListener("abort", abort);
      return observation.release();
    };
    const abort = () => {
      void release().catch((error) => this.logger.error({ err: error }, "Terminal release failed"));
    };
    options?.signal?.addEventListener("abort", abort, { once: true });
    observation.subscribe({
      snapshot: (payload) => {
        detach();
        if (released || options?.signal?.aborted || payload.error !== null) return;
        const subscriptionId = payload.subscriptionId;
        detach = this.terminalStreams.attach(subscriptionId, terminalId, payload.slot, (event) => {
          if (released || observation.subscriptionId !== subscriptionId) return;
          try {
            receive(event);
          } catch (error) {
            this.logger.error({ err: error }, "Terminal observer failed");
          }
        });
      },
      update: (message) => {
        if (message.type === "terminal_stream_exit") {
          detach();
          queueMicrotask(abort);
        }
      },
      error: () => {
        detach();
      },
    });
    return {
      get subscriptionId() {
        return observation.subscriptionId;
      },
      ready: observation.ready,
      subscribe: observation.subscribe,
      release,
    };
  }

  async subscribeTerminal(
    terminalId: string,
    options?: {
      restore?: SubscribeTerminalRequest["restore"];
      signal?: AbortSignal;
      requestId?: string;
    },
  ): Promise<
    SubscribeTerminalPayload & { subscription: OwnedSubscription<SubscribeTerminalPayload> }
  > {
    const subscription = this.observeTerminal(terminalId, () => {}, options);
    return { ...(await subscription.ready), subscription };
  }

  sendTerminalInput(terminalId: string, message: TerminalInput["message"]): void {
    this.sendSessionMessage({ type: "terminal_input", terminalId, message });
  }

  async killTerminal(terminalId: string, requestId?: string): Promise<KillTerminalPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "kill_terminal_request",
      terminalId,
      requestId: resolvedRequestId,
    });
    return this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message,
      responseType: "kill_terminal_response",
      options: { skipQueue: true },
    });
  }

  async closeItems(
    input: { terminalIds: string[] },
    requestId?: string,
  ): Promise<CloseItemsPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "close_items_request",
      terminalIds: input.terminalIds,
      requestId: resolvedRequestId,
    });
    return this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message,
      responseType: "close_items_response",
      options: { skipQueue: true },
    });
  }

  async captureTerminal(
    terminalId: string,
    options?: { start?: number; end?: number; stripAnsi?: boolean },
    requestId?: string,
  ): Promise<CaptureTerminalPayload> {
    const resolvedRequestId = this.createRequestId(requestId);
    const message = SessionInboundMessageSchema.parse({
      type: "capture_terminal_request",
      terminalId,
      ...(options?.start === undefined ? {} : { start: options.start }),
      ...(options?.end === undefined ? {} : { end: options.end }),
      ...(options?.stripAnsi === undefined ? {} : { stripAnsi: options.stripAnsi }),
      requestId: resolvedRequestId,
    });
    return this.sendCorrelatedRequest({
      requestId: resolvedRequestId,
      message,
      responseType: "capture_terminal_response",
      options: { skipQueue: true },
    });
  }

  async attackRunStart(options: {
    definition: AttackRunDefinition;
    requestId?: string;
  }): Promise<AttackResponsePayload<"attack.run.start.response">> {
    // Starting waits for the lead agent to be created.
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.run.start.request", definition: options.definition },
      timeout: 120_000,
    });
  }

  async attackRunPause(options: AttackRunIdOptions) {
    return this.sendNamespacedCorrelatedSessionRequest<"attack.run.pause.response">({
      requestId: options.requestId,
      message: { type: "attack.run.pause.request", runId: options.runId },
      timeout: 60_000,
    });
  }

  async attackRunDesktopInputSet(options: AttackRunIdOptions & { allow: boolean }) {
    return this.sendNamespacedCorrelatedSessionRequest<"attack.run.desktop_input.set.response">({
      requestId: options.requestId,
      message: {
        type: "attack.run.desktop_input.set.request",
        runId: options.runId,
        allow: options.allow,
      },
      timeout: 60_000,
    });
  }

  async attackRunResume(options: AttackRunIdOptions & { limits?: AttackLimits }) {
    return this.sendNamespacedCorrelatedSessionRequest<"attack.run.resume.response">({
      requestId: options.requestId,
      message: {
        type: "attack.run.resume.request",
        runId: options.runId,
        ...(options.limits ? { limits: options.limits } : {}),
      },
      timeout: 60_000,
    });
  }

  async attackRunCancel(options: AttackRunIdOptions) {
    return this.sendNamespacedCorrelatedSessionRequest<"attack.run.cancel.response">({
      requestId: options.requestId,
      message: { type: "attack.run.cancel.request", runId: options.runId },
      timeout: 60_000,
    });
  }

  async attackRunGet(options: AttackRunIdOptions): Promise<AttackRunPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.run.get.request", runId: options.runId },
    });
  }

  async attackRunList(
    options: { workspaceId?: string; requestId?: string } = {},
  ): Promise<AttackResponsePayload<"attack.run.list.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.run.list.request",
        ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
      },
    });
  }

  async attackFindingList(
    options: AttackRunIdOptions,
  ): Promise<AttackResponsePayload<"attack.finding.list.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.finding.list.request", runId: options.runId },
    });
  }

  async attackFindingGet(
    options: AttackRunIdOptions & { findingId: string },
  ): Promise<AttackResponsePayload<"attack.finding.get.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.finding.get.request",
        runId: options.runId,
        findingId: options.findingId,
      },
    });
  }

  async attackFindingUpdate(
    options: AttackRunIdOptions & {
      findingId: string;
      status?: FindingStatus;
      fixAgentId?: string;
    },
  ): Promise<AttackResponsePayload<"attack.finding.update.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.finding.update.request",
        runId: options.runId,
        findingId: options.findingId,
        ...(options.status ? { status: options.status } : {}),
        ...(options.fixAgentId ? { fixAgentId: options.fixAgentId } : {}),
      },
    });
  }

  async attackCoverageRecord(
    options: AttackRunIdOptions & { agentId: string; route: string },
  ): Promise<AttackResponsePayload<"attack.coverage.record.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.coverage.record.request",
        runId: options.runId,
        agentId: options.agentId,
        route: options.route,
      },
    });
  }

  async attackCoverageGet(
    options: AttackRunIdOptions,
  ): Promise<AttackResponsePayload<"attack.coverage.get.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.coverage.get.request", runId: options.runId },
    });
  }

  async attackFindingMerge(
    options: AttackRunIdOptions & { duplicateId: string; intoId: string },
  ): Promise<AttackResponsePayload<"attack.finding.merge.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.finding.merge.request",
        runId: options.runId,
        duplicateId: options.duplicateId,
        intoId: options.intoId,
      },
    });
  }

  async attackScheduleList(
    options: { workspaceId?: string; requestId?: string } = {},
  ): Promise<AttackResponsePayload<"attack.schedule.list.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.schedule.list.request",
        ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
      },
    });
  }

  async attackScheduleSave(options: {
    schedule: AttackScheduleInput;
    requestId?: string;
  }): Promise<AttackResponsePayload<"attack.schedule.save.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.schedule.save.request", schedule: options.schedule },
    });
  }

  async attackScheduleDelete(options: {
    scheduleId: string;
    requestId?: string;
  }): Promise<AttackResponsePayload<"attack.schedule.delete.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.schedule.delete.request", scheduleId: options.scheduleId },
    });
  }

  async attackScheduleRunNow(options: {
    scheduleId: string;
    requestId?: string;
  }): Promise<AttackResponsePayload<"attack.schedule.run_now.response">> {
    // A fire waits up to a minute for the target's health URL.
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "attack.schedule.run_now.request", scheduleId: options.scheduleId },
      timeout: 120_000,
    });
  }

  async attackAuditRecord(
    options: AttackRunIdOptions & { agentId?: string; detail: string },
  ): Promise<AttackResponsePayload<"attack.audit.record.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "attack.audit.record.request",
        runId: options.runId,
        action: "navigation_refused",
        detail: options.detail,
        ...(options.agentId ? { agentId: options.agentId } : {}),
      },
    });
  }

  taskList(options: { requestId?: string } = {}): Promise<TaskListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "task.list.request" },
    });
  }

  taskGet(options: { taskId: string; requestId?: string }): Promise<TaskGetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "task.get.request", taskId: options.taskId },
    });
  }

  taskCreate(options: {
    task: Extract<SessionInboundMessage, { type: "task.create.request" }>["task"];
    requestId?: string;
  }): Promise<TaskCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "task.create.request", task: options.task },
    });
  }

  taskUpdate(options: {
    taskId: string;
    update: Extract<SessionInboundMessage, { type: "task.update.request" }>["update"];
    requestId?: string;
  }): Promise<TaskUpdatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "task.update.request", taskId: options.taskId, update: options.update },
    });
  }

  taskDelete(options: { taskId: string; requestId?: string }): Promise<TaskDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "task.delete.request", taskId: options.taskId },
    });
  }

  taskLinkSet(options: {
    taskId: string;
    target: Extract<SessionInboundMessage, { type: "task.link.set.request" }>["target"];
    linked: boolean;
    requestId?: string;
  }): Promise<TaskLinkSetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "task.link.set.request",
        taskId: options.taskId,
        target: options.target,
        linked: options.linked,
      },
    });
  }

  taskImport(options: {
    tasks: Extract<SessionInboundMessage, { type: "task.import.request" }>["tasks"];
    requestId?: string;
  }): Promise<TaskImportPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "task.import.request", tasks: options.tasks },
    });
  }

  getAgentActionItems(options: {
    agentId: string;
    requestId?: string;
  }): Promise<ActionItemsStatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "agent.action_items.get.request", agentId: options.agentId },
    });
  }

  editAgentActionItems(options: {
    agentId: string;
    edit: Extract<SessionInboundMessage, { type: "agent.action_items.edit.request" }>["edit"];
    requestId?: string;
  }): Promise<ActionItemsStatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "agent.action_items.edit.request",
        agentId: options.agentId,
        edit: options.edit,
      },
    });
  }

  /** `agent.action_items.update` pushes for every chat on this host. */
  observeAgentActionItems(
    options: { signal?: AbortSignal } = {},
  ): OwnedSubscription<CorrelatedResponsePayload<"session.events.set_subscription.response">> {
    return this.observeEvents(["agent.action_items.update"], options);
  }

  labelList(options: { requestId?: string } = {}): Promise<LabelListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "label.list.request" },
    });
  }

  /** Snapshot first, then `label.update` pushes through the `update` handler of the subscription owner. */
  observeLabels(options?: { signal?: AbortSignal }): OwnedSubscription<LabelListPayload> {
    return this.observe(
      "label.list.response",
      { type: "label.list.request", subscribe: {} },
      options,
    );
  }

  labelCreate(options: {
    name: string;
    color: Extract<SessionInboundMessage, { type: "label.create.request" }>["color"];
    requestId?: string;
  }): Promise<LabelCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "label.create.request", name: options.name, color: options.color },
    });
  }

  labelUpdate(options: {
    labelId: string;
    name?: string;
    color?: Extract<SessionInboundMessage, { type: "label.update.request" }>["color"];
    requestId?: string;
  }): Promise<LabelUpdatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "label.update.request",
        labelId: options.labelId,
        ...(options.name === undefined ? {} : { name: options.name }),
        ...(options.color === undefined ? {} : { color: options.color }),
      },
    });
  }

  labelDelete(options: { labelId: string; requestId?: string }): Promise<LabelDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "label.delete.request", labelId: options.labelId },
    });
  }

  labelDeleteInspect(options: {
    labelId: string;
    requestId?: string;
  }): Promise<LabelDeleteInspectPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "label.delete.inspect.request", labelId: options.labelId },
    });
  }

  labelAssignmentSet(options: {
    target: Extract<SessionInboundMessage, { type: "label.assignment.set.request" }>["target"];
    labelId: string;
    assigned: boolean;
    requestId?: string;
  }): Promise<LabelAssignmentSetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "label.assignment.set.request",
        target: options.target,
        labelId: options.labelId,
        assigned: options.assigned,
      },
    });
  }

  async flowList(options: { requestId?: string } = {}): Promise<FlowListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "flow.list.request" },
    });
  }

  async flowGet(options: { requestId?: string; flowId: string }): Promise<FlowGetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "flow.get.request", flowId: options.flowId },
    });
  }

  async flowCreate(options: {
    requestId?: string;
    definition: FlowDefinition;
    origin?: FlowOrigin;
  }): Promise<FlowCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "flow.create.request",
        definition: options.definition,
        ...(options.origin ? { origin: options.origin } : {}),
      },
    });
  }

  async flowUpdate(options: {
    requestId?: string;
    flowId: string;
    definition: FlowDefinition;
  }): Promise<FlowUpdatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "flow.update.request",
        flowId: options.flowId,
        definition: options.definition,
      },
    });
  }

  async flowDelete(options: { requestId?: string; flowId: string }): Promise<FlowDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "flow.delete.request", flowId: options.flowId },
    });
  }

  async flowApprove(options: { requestId?: string; flowId: string }): Promise<FlowApprovePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "flow.approve.request", flowId: options.flowId },
    });
  }

  async flowRunGet(options: { requestId?: string; runId: string }): Promise<FlowRunGetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "flow.run.get.request", runId: options.runId },
    });
  }

  async flowRunCancel(options: {
    requestId?: string;
    runId: string;
  }): Promise<FlowRunCancelPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "flow.run.cancel.request", runId: options.runId },
    });
  }

  async flowRunRetry(options: {
    requestId?: string;
    runId: string;
    input?: string;
  }): Promise<FlowRunRetryPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "flow.run.retry.request",
        runId: options.runId,
        ...(options.input === undefined ? {} : { input: options.input }),
      },
    });
  }

  async flowRunPrepare(options: {
    requestId?: string;
    name: string;
    input: string;
    agentId: string;
  }): Promise<FlowRunPreparePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "flow.run.prepare.request",
        name: options.name,
        input: options.input,
        agentId: options.agentId,
      },
    });
  }

  async goalList(options: { requestId?: string } = {}): Promise<GoalListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.list.request" },
    });
  }

  async goalGet(options: { requestId?: string; goalId: string }): Promise<GoalGetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.get.request", goalId: options.goalId },
    });
  }

  async goalCreate(options: {
    requestId?: string;
    input: GoalCreateInput;
  }): Promise<GoalCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.create.request", input: options.input },
    });
  }

  async goalPause(options: { requestId?: string; goalId: string }): Promise<GoalPausePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.pause.request", goalId: options.goalId },
    });
  }

  async goalResume(options: { requestId?: string; goalId: string }): Promise<GoalResumePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.resume.request", goalId: options.goalId },
    });
  }

  async goalStop(options: { requestId?: string; goalId: string }): Promise<GoalStopPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.stop.request", goalId: options.goalId },
    });
  }

  async goalSteer(options: {
    requestId?: string;
    goalId: string;
    patch: GoalSteerPatch;
  }): Promise<GoalSteerPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.steer.request", goalId: options.goalId, patch: options.patch },
    });
  }

  async goalFinalize(options: {
    requestId?: string;
    goalId: string;
    branchName?: string;
  }): Promise<GoalFinalizePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "goal.finalize.request",
        goalId: options.goalId,
        ...(options.branchName ? { branchName: options.branchName } : {}),
      },
    });
  }

  async goalDelete(options: { requestId?: string; goalId: string }): Promise<GoalDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "goal.delete.request", goalId: options.goalId },
    });
  }

  async promptList(options: { requestId?: string } = {}): Promise<PromptListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.list.request" },
    });
  }

  async promptCreate(options: {
    requestId?: string;
    definition: SavedPromptDefinition;
  }): Promise<PromptCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.create.request", definition: options.definition },
    });
  }

  async promptUpdate(options: {
    requestId?: string;
    promptId: string;
    definition: SavedPromptDefinition;
  }): Promise<PromptUpdatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "prompt.update.request",
        promptId: options.promptId,
        definition: options.definition,
      },
    });
  }

  async promptDelete(options: {
    requestId?: string;
    promptId: string;
  }): Promise<PromptDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.delete.request", promptId: options.promptId },
    });
  }

  async promptSuggestionsList(options: {
    requestId?: string;
    projectId: string;
    position: PromptSuggestionPosition;
    limit?: number;
  }): Promise<PromptSuggestionsListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "prompt.suggestions.list.request",
        projectId: options.projectId,
        position: options.position,
        ...(options.limit ? { limit: options.limit } : {}),
      },
    });
  }

  /**
   * Tells the host this chat's composer is on screen and returns the chat's suggested next prompt.
   * The host writes suggestions only for watched chats. Safe to send again after a reconnect.
   */
  promptNextWatch(options: {
    agentId: string;
    requestId?: string;
  }): Promise<CorrelatedResponsePayload<"prompt.next.watch.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.next.watch.request", agentId: options.agentId },
    });
  }

  /** The chat's composer left the screen. */
  promptNextUnwatch(options: {
    agentId: string;
    requestId?: string;
  }): Promise<CorrelatedResponsePayload<"prompt.next.unwatch.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.next.unwatch.request", agentId: options.agentId },
    });
  }

  /**
   * The user has text in the chat's composer: drops the chat's suggestion, stops the model call
   * writing one, and none is written until the next turn starts.
   */
  promptNextDismiss(options: {
    agentId: string;
    requestId?: string;
  }): Promise<CorrelatedResponsePayload<"prompt.next.dismiss.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.next.dismiss.request", agentId: options.agentId },
    });
  }

  /** `prompt.next.update` pushes for the chats this client watches. */
  observePromptNext(
    options: { signal?: AbortSignal } = {},
  ): OwnedSubscription<CorrelatedResponsePayload<"session.events.set_subscription.response">> {
    return this.observeEvents(["prompt.next.update"], options);
  }

  /** Ready providers whose chats get no prompt suggestions because they have no small model. */
  promptNextModels(
    options: { requestId?: string } = {},
  ): Promise<CorrelatedResponsePayload<"prompt.next.models.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "prompt.next.models.request" },
    });
  }

  /** What the user usually opens a chat with on this provider in this project. */
  promptStartersList(options: {
    projectId: string;
    provider: string;
    requestId?: string;
  }): Promise<CorrelatedResponsePayload<"prompt.starters.list.response">> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "prompt.starters.list.request",
        projectId: options.projectId,
        provider: options.provider,
      },
    });
  }

  async promptSuggestionsDismiss(options: {
    requestId?: string;
    projectId: string;
    key: string;
  }): Promise<PromptSuggestionsDismissPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "prompt.suggestions.dismiss.request",
        projectId: options.projectId,
        key: options.key,
      },
    });
  }

  async automationCreate(options: AutomationCreateOptions): Promise<AutomationCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.create.request",
        definition: options.definition,
        ...(options.origin ? { origin: options.origin } : {}),
      },
    });
  }

  async automationList(options: { requestId?: string } = {}): Promise<AutomationListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.list.request" },
    });
  }

  async automationGet(options: AutomationIdOptions): Promise<AutomationGetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.get.request", automationId: options.automationId },
    });
  }

  async automationDelete(options: AutomationIdOptions): Promise<AutomationDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.delete.request", automationId: options.automationId },
    });
  }

  async automationEnable(options: AutomationIdOptions): Promise<AutomationEnablePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.enable.request", automationId: options.automationId },
    });
  }

  async automationPause(options: AutomationIdOptions): Promise<AutomationPausePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.pause.request", automationId: options.automationId },
    });
  }

  async automationApprove(options: AutomationIdOptions): Promise<AutomationApprovePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.approve.request", automationId: options.automationId },
    });
  }

  async automationRunStart(options: AutomationIdOptions): Promise<AutomationRunStartPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.run.start.request", automationId: options.automationId },
    });
  }

  async automationUpdate(
    options: AutomationIdOptions & { definition: AutomationDefinition; origin?: AutomationOrigin },
  ): Promise<AutomationUpdatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.update.request",
        automationId: options.automationId,
        definition: options.definition,
        ...(options.origin ? { origin: options.origin } : {}),
      },
    });
  }

  async automationRunRetry(options: AutomationRunIdOptions): Promise<AutomationRunRetryPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.run.retry.request",
        automationId: options.automationId,
        runId: options.runId,
      },
    });
  }

  // Compiling waits on an LLM turn, which can take a minute.
  async automationCompile(options: {
    description: string;
    cwd: string;
    requestId?: string;
  }): Promise<AutomationCompilePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.compile.request",
        description: options.description,
        cwd: options.cwd,
      },
      timeout: 240_000,
    });
  }

  // Returns at once; the compile runs on the daemon and lands as a pending automation.
  async automationDraftStart(options: {
    description: string;
    cwd: string;
    requestId?: string;
  }): Promise<AutomationDraftStartPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.draft.start.request",
        description: options.description,
        cwd: options.cwd,
      },
    });
  }

  async automationDraftList(
    options: { requestId?: string } = {},
  ): Promise<AutomationDraftListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.draft.list.request" },
    });
  }

  async automationDraftRetry(options: {
    draftId: string;
    requestId?: string;
  }): Promise<AutomationDraftRetryPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.draft.retry.request", draftId: options.draftId },
    });
  }

  async automationDraftDismiss(options: {
    draftId: string;
    requestId?: string;
  }): Promise<AutomationDraftDismissPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.draft.dismiss.request", draftId: options.draftId },
    });
  }

  async automationTriggerCheck(
    options: AutomationIdOptions,
  ): Promise<AutomationTriggerCheckPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "automation.trigger.check.request", automationId: options.automationId },
      timeout: 90_000,
    });
  }

  async automationRunCancel(options: AutomationRunIdOptions): Promise<AutomationRunCancelPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.run.cancel.request",
        automationId: options.automationId,
        runId: options.runId,
      },
    });
  }

  async automationRunGet(options: AutomationRunIdOptions): Promise<AutomationRunGetPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.run.get.request",
        automationId: options.automationId,
        runId: options.runId,
      },
    });
  }

  async automationRunMarkRead(
    options: AutomationRunIdOptions,
  ): Promise<AutomationRunMarkReadPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.run.mark_read.request",
        automationId: options.automationId,
        runId: options.runId,
      },
    });
  }

  async automationRunList(
    options: { automationId?: string; limit?: number; requestId?: string } = {},
  ): Promise<AutomationRunListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "automation.run.list.request",
        ...(options.automationId ? { automationId: options.automationId } : {}),
        ...(options.limit ? { limit: options.limit } : {}),
      },
    });
  }

  async heartbeatCreate(options: HeartbeatCreateOptions): Promise<HeartbeatCreatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "heartbeat.create.request",
        agentId: options.agentId,
        prompt: options.prompt,
        cadence: options.cadence,
        ...(options.name ? { name: options.name } : {}),
        ...(options.maxRuns ? { maxRuns: options.maxRuns } : {}),
        ...(options.expiresAt ? { expiresAt: options.expiresAt } : {}),
        ...(options.runOnCreate !== undefined ? { runOnCreate: options.runOnCreate } : {}),
      },
    });
  }

  async heartbeatUpdate(options: {
    heartbeatId: string;
    cadence: HeartbeatCadence;
    requestId?: string;
  }): Promise<HeartbeatUpdatePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "heartbeat.update.request",
        heartbeatId: options.heartbeatId,
        cadence: options.cadence,
      },
    });
  }

  async heartbeatDelete(options: {
    heartbeatId: string;
    requestId?: string;
  }): Promise<HeartbeatDeletePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: { type: "heartbeat.delete.request", heartbeatId: options.heartbeatId },
    });
  }

  async heartbeatList(
    options: { agentId?: string; requestId?: string } = {},
  ): Promise<HeartbeatListPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      requestId: options.requestId,
      message: {
        type: "heartbeat.list.request",
        ...(options.agentId ? { agentId: options.agentId } : {}),
      },
    });
  }

  // The vault. Secret values and passphrases only travel to the daemon; no response carries one.
  async vaultGetStatus(): Promise<VaultGetStatusPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.get_status.request" },
    });
  }

  async vaultInitialize(options: { passphrase: string }): Promise<VaultInitializePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.initialize.request", passphrase: options.passphrase },
    });
  }

  async vaultUnlock(options: { passphrase: string }): Promise<VaultUnlockPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.unlock.request", passphrase: options.passphrase },
    });
  }

  async vaultLock(): Promise<VaultLockPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.lock.request" },
    });
  }

  async vaultAuthorize(options: { passphrase: string }): Promise<VaultAuthorizePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.authorize.request", passphrase: options.passphrase },
    });
  }

  async vaultListSecrets(): Promise<VaultListSecretsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.list_secrets.request" },
    });
  }

  async vaultSetSecret(options: {
    name: string;
    envName: string;
    description: string | null;
    source: VaultSecretSource;
    value: string | null;
  }): Promise<VaultSetSecretPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: {
        type: "vault.set_secret.request",
        name: options.name,
        envName: options.envName,
        description: options.description,
        source: options.source,
        value: options.value,
      },
    });
  }

  async vaultDeleteSecret(options: { name: string }): Promise<VaultDeleteSecretPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.delete_secret.request", name: options.name },
    });
  }

  async vaultListGrants(): Promise<VaultListGrantsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.list_grants.request" },
    });
  }

  async vaultSetGrant(options: {
    grantId: string | null;
    executable: string;
    argvPrefix: string[];
    bindings: VaultGrantBinding[];
    projectId: string | null;
  }): Promise<VaultSetGrantPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: {
        type: "vault.set_grant.request",
        grantId: options.grantId,
        executable: options.executable,
        argvPrefix: options.argvPrefix,
        bindings: options.bindings,
        projectId: options.projectId,
      },
    });
  }

  async vaultDeleteGrant(options: { grantId: string }): Promise<VaultDeleteGrantPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.delete_grant.request", grantId: options.grantId },
    });
  }

  async vaultListRequests(): Promise<VaultListRequestsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.list_requests.request" },
    });
  }

  async vaultResolveRequest(options: {
    vaultRequestId: string;
    decision: VaultRequestDecision;
    argvPrefixLength: number;
    scopeToProject: boolean;
  }): Promise<VaultResolveRequestPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: {
        type: "vault.resolve_request.request",
        vaultRequestId: options.vaultRequestId,
        decision: options.decision,
        argvPrefixLength: options.argvPrefixLength,
        scopeToProject: options.scopeToProject,
      },
    });
  }

  async vaultListAudit(options: { limit: number }): Promise<VaultListAuditPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.list_audit.request", limit: options.limit },
    });
  }

  async vaultEnvListCandidates(): Promise<VaultEnvListCandidatesPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.env.list_candidates.request" },
    });
  }

  async vaultEnvImport(options: {
    names: string[];
    action: VaultEnvImportAction;
  }): Promise<VaultEnvImportPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.env.import.request", names: options.names, action: options.action },
    });
  }

  async vaultBitwardenGetStatus(): Promise<VaultSourceBitwardenGetStatusPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.source.bitwarden.get_status.request" },
    });
  }

  async vaultBitwardenUnlock(options: {
    masterPassword: string;
  }): Promise<VaultSourceBitwardenUnlockPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: {
        type: "vault.source.bitwarden.unlock.request",
        masterPassword: options.masterPassword,
      },
    });
  }

  async vaultBitwardenLock(): Promise<VaultSourceBitwardenLockPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.source.bitwarden.lock.request" },
    });
  }

  async vaultBitwardenSearchItems(options: {
    query: string;
  }): Promise<VaultSourceBitwardenSearchItemsPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.source.bitwarden.search_items.request", query: options.query },
    });
  }

  async vaultBitwardenRefresh(): Promise<VaultSourceBitwardenRefreshPayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.source.bitwarden.refresh.request" },
    });
  }

  async vaultQuickUnlockEnable(): Promise<VaultQuickUnlockEnablePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.quick_unlock.enable.request" },
    });
  }

  async vaultQuickUnlockDisable(): Promise<VaultQuickUnlockDisablePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.quick_unlock.disable.request" },
    });
  }

  async vaultQuickUnlockProve(options: {
    purpose: VaultQuickUnlockPurpose;
  }): Promise<VaultQuickUnlockProvePayload> {
    return this.sendNamespacedCorrelatedSessionRequest({
      message: { type: "vault.quick_unlock.prove.request", purpose: options.purpose },
    });
  }

  onTerminalStreamEvent(handler: (event: TerminalStreamEvent) => void): () => void {
    return this.terminalStreams.onEvent(handler);
  }

  async waitForTerminalStreamEvent(
    predicate: (event: TerminalStreamEvent) => boolean,
    timeout = 5000,
  ): Promise<TerminalStreamEvent> {
    return new Promise<TerminalStreamEvent>((resolve, reject) => {
      const timeoutHandle = setTimeout(() => {
        unsubscribe();
        reject(new Error(`Timeout waiting for terminal stream event (${timeout}ms)`));
      }, timeout);

      const unsubscribe = this.onTerminalStreamEvent((event) => {
        if (!predicate(event)) {
          return;
        }
        clearTimeout(timeoutHandle);
        unsubscribe();
        resolve(event);
      });
    });
  }

  // ============================================================================
  // Internals
  // ============================================================================

  private createRequestId(requestId?: string): string {
    return requestId ?? crypto.randomUUID();
  }

  getLastServerInfoMessage(): ServerInfoStatusPayload | null {
    return this.lastServerInfoMessage;
  }

  private resolveTransportUrlForAttempt(): string {
    return this.config.url;
  }

  private async sendHelloMessage(): Promise<void> {
    const transport = this.transport;
    if (!transport) {
      this.scheduleReconnect({
        reason: "Transport unavailable before hello",
        event: "HELLO_TRANSPORT_MISSING",
        reasonCode: "transport_error",
      });
      return;
    }

    try {
      if (this.transport !== transport) return;
      const auth = this.helloAuth;
      this.sendJsonMessage("hello", "hello", {
        type: "hello",
        clientId: this.config.clientId,
        clientType: this.config.clientType ?? "cli",
        protocolVersion: 1,
        ...(auth ? { auth } : {}),
        capabilities: DEFAULT_CLIENT_CAPABILITIES,
        ...(this.config.appVersion ? { appVersion: this.config.appVersion } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to send hello message";
      this.lastErrorValue = message;
      this.scheduleReconnect({
        reason: message,
        event: "HELLO_SEND_FAILED",
        reasonCode: "transport_error",
      });
    }
  }

  private disposeTransport(code = 1001, reason = "Reconnecting"): void {
    this.chunkedTransport?.close();
    this.chunkedTransport = null;
    this.owned.disconnected();
    this.providerSnapshotUpdates.clear();
    this.stopLivenessHeartbeat();
    this.cleanupTransport();
    if (this.transport) {
      try {
        this.transport.close(code, reason);
      } catch {
        // no-op
      }
      this.transport = null;
    }
  }

  private cleanupTransport(): void {
    this.resetConnectTimeout();
    if (this.pendingGenericTransportErrorTimeout) {
      clearTimeout(this.pendingGenericTransportErrorTimeout);
      this.pendingGenericTransportErrorTimeout = null;
    }
    for (const cleanup of this.transportCleanup) {
      try {
        cleanup();
      } catch {
        // no-op
      }
    }
    this.transportCleanup = [];
  }

  private resetConnectTimeout(): void {
    if (!this.connectTimeout) {
      return;
    }
    clearTimeout(this.connectTimeout);
    this.connectTimeout = null;
  }

  private handleTransportMessage(data: unknown): void {
    const rawData =
      data && typeof data === "object" && "data" in data ? (data as { data: unknown }).data : data;

    if (
      typeof Blob !== "undefined" &&
      rawData instanceof Blob &&
      typeof rawData.arrayBuffer === "function"
    ) {
      const transport = this.transport;
      void rawData
        .arrayBuffer()
        .then((buffer) => {
          if (this.transport === transport) this.handleTransportMessage(buffer);
          return;
        })
        .catch(() => {
          // Ignore failed blob decoding and allow reconnect logic to recover.
        });
      return;
    }

    const isOpen = this.beginTraceSection(
      "pimi.ws.frame.inbound",
      describeInboundTransportFrame(rawData),
    );
    try {
      // Record arrival before conversion: encoding a large text frame is JS work too.
      const rawBytes = asUint8Array(rawData);
      if (rawBytes && this.tryHandleBinaryFrame(rawBytes)) {
        return;
      }
      const payload = decodeMessageData(rawData);
      if (!payload) {
        return;
      }
      this.handleJsonPayload(payload, rawBytes?.byteLength);
    } finally {
      this.endTraceSection(isOpen);
    }
  }

  private handleJsonPayload(payload: string, rawBytesLength: number | undefined): void {
    const bytes = rawBytesLength ?? payload.length;
    const startMs = perfNow();
    let parsedJson: unknown;
    const parseTraceOpen = this.beginTraceSection("pimi.ws.json.parse", {
      size: String(bytes),
      sizeUnit: rawBytesLength === undefined ? "utf16-code-units" : "bytes",
    });
    try {
      parsedJson = JSON.parse(payload);
    } catch {
      this.traceInstant("pimi.ws.json.invalid");
      return;
    } finally {
      this.endTraceSection(parseTraceOpen);
    }

    const validationTrace = this.beginTraceSection("pimi.ws.validate");
    let parsed: ReturnType<typeof validateWSOutboundMessage>;
    try {
      parsed = validateWSOutboundMessage(parsedJson);
    } finally {
      this.endTraceSection(validationTrace);
    }
    if (!parsed.success) {
      this.traceInstant("pimi.ws.validation.failed");
      const responseIdentity = extractCorrelatedResponseIdentity(parsedJson);
      const envelopeType =
        parsedJson != null &&
        typeof parsedJson === "object" &&
        "type" in parsedJson &&
        typeof parsedJson.type === "string"
          ? parsedJson.type
          : "unknown";
      const msgType = responseIdentity?.responseType ?? envelopeType;
      this.logger.warn({ msgType, error: parsed.error.message }, "Message validation failed");
      if (responseIdentity) {
        this.rejectWaitersForRequestId(
          responseIdentity.requestId,
          new DaemonProtocolError(responseIdentity),
        );
      }
      return;
    }

    this.consecutiveLivenessFailures = 0;

    if (parsed.data.type === "pong") {
      this.traceInstant("pimi.ws.message.inbound", {
        envelopeType: "pong",
        messageType: "pong",
      });
      this.resolvePingProbe();
      this.runtimeMetrics?.recordMessage("pong", bytes, perfNow() - startMs);
      return;
    }

    if (parsed.data.type === "hello.rejected") {
      this.traceInstant("pimi.connection.rejected", { reason: parsed.data.reason });
      const reasonMessage = {
        password_required: "Password required",
        incorrect_password: "Incorrect password",
        incompatible_protocol: "Incompatible protocol version",
      };
      this.lastErrorValue = reasonMessage[parsed.data.reason];
      this.authFailureReasonValue =
        parsed.data.reason === "incompatible_protocol" ? null : parsed.data.reason;
      return;
    }

    const dispatchTrace = this.beginSessionDispatchTrace(parsed.data.message);
    try {
      this.handleSessionMessage(parsed.data.message);
    } finally {
      this.endTraceSection(dispatchTrace);
    }
    const msgType = parsed.data.message.type;
    this.runtimeMetrics?.recordMessage(msgType, bytes, perfNow() - startMs);
    if (parsed.data.message.type === "agent_stream") {
      this.runtimeMetrics?.recordAgentStream(parsed.data.message.payload);
    }
  }

  private handlePluginFrame(rawBytes: Uint8Array): void {
    const frame = decodePluginFrame(rawBytes);
    this.consecutiveLivenessFailures = 0;
    this.runtimeMetrics?.recordBinaryFrame("plugin", rawBytes.byteLength, 0);
    if (frame?.opcode === PluginFrameOpcode.Event) {
      this.owned.receiveBinary(frame.subscriptionId, frame.payload);
      return;
    }
    if (frame?.opcode === PluginFrameOpcode.Output) {
      // The binary form of plugin.rpc.invoke.response.
      this.resolveWaiters({
        type: "plugin.rpc.invoke.response",
        payload: { requestId: frame.requestId, output: frame.payload },
      });
    }
  }

  private tryHandleBinaryFrame(rawBytes: Uint8Array): boolean {
    const hostFrame = decodeHostRouteFrame(rawBytes);
    if (rawBytes[0] === HOST_ROUTE_OPCODE && !hostFrame) {
      this.disposeTransport(1008, "Invalid host routing frame");
      this.scheduleReconnect({ reason: "Invalid host routing frame", event: "INVALID_HOST_FRAME" });
      return true;
    }
    if (hostFrame) {
      for (const handler of this.hostFrameListeners) handler(hostFrame);
      return true;
    }
    if (isPluginFrameOpcode(rawBytes[0])) {
      this.handlePluginFrame(rawBytes);
      return true;
    }
    const fileFrame = decodeFileTransferFrame(rawBytes);
    if (fileFrame) {
      this.traceInstant("pimi.ws.message.inbound", {
        envelopeType: "binary",
        messageType: "file",
        opcode: String(fileFrame.opcode),
        requestId: fileFrame.requestId,
      });
      this.consecutiveLivenessFailures = 0;
      this.handleFileTransferFrame(fileFrame);
      this.runtimeMetrics?.recordBinaryFrame("other", rawBytes.byteLength, 0);
      return true;
    }

    const frame = decodeTerminalStreamFrame(rawBytes);
    if (!frame) {
      return false;
    }
    this.traceInstant("pimi.ws.message.inbound", {
      envelopeType: "binary",
      messageType: "terminal",
      opcode: String(frame.opcode),
      slot: String(frame.slot),
    });
    this.consecutiveLivenessFailures = 0;
    const binaryStartMs = perfNow();
    this.terminalStreams.handleFrame(frame);
    let frameKind: "output" | "snapshot" | "other" = "other";
    if (frame.opcode === TerminalStreamOpcode.Output) {
      frameKind = "output";
    } else if (frame.opcode === TerminalStreamOpcode.Snapshot) {
      frameKind = "snapshot";
    }
    this.runtimeMetrics?.recordBinaryFrame(
      frameKind,
      rawBytes.byteLength,
      perfNow() - binaryStartMs,
    );
    return true;
  }

  private handleFileTransferFrame(frame: FileTransferFrame): void {
    if (frame.opcode === FileTransferOpcode.FileBegin) {
      const pending = this.pendingBinaryFileReads.get(frame.requestId);
      if (!pending) {
        return;
      }
      this.activeBinaryFileTransfers.set(frame.requestId, {
        ...pending,
        mime: frame.metadata.mime,
        size: frame.metadata.size,
        encoding: frame.metadata.encoding,
        modifiedAt: frame.metadata.modifiedAt,
        revision: frame.metadata.revision,
        chunks: [],
      });
      return;
    }

    const transfer = this.activeBinaryFileTransfers.get(frame.requestId);
    if (!transfer) {
      return;
    }

    if (frame.opcode === FileTransferOpcode.FileChunk) {
      transfer.chunks.push(frame.payload);
      return;
    }

    const received = transfer.chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
    if (received !== transfer.size) {
      this.activeBinaryFileTransfers.delete(frame.requestId);
      this.rejectWaitersForRequestId(
        frame.requestId,
        new Error(
          `File transfer incomplete: expected ${transfer.size} bytes, received ${received}.`,
        ),
      );
      return;
    }

    const bytes = concatByteChunks(transfer.chunks, transfer.size);
    this.activeBinaryFileTransfers.delete(frame.requestId);
    this.completedBinaryFileReads.set(frame.requestId, {
      bytes,
      mime: transfer.mime,
      size: transfer.size,
      path: transfer.path,
      kind: binaryFileKind(transfer.mime, transfer.encoding),
      modifiedAt: transfer.modifiedAt,
      revision: transfer.revision,
    });
    if (transfer.silent) return;
    this.handleSessionMessage({
      type: "file_explorer_response",
      payload: {
        cwd: transfer.cwd,
        path: transfer.path,
        mode: "file",
        directory: null,
        file: null,
        error: null,
        requestId: frame.requestId,
      },
    });
  }

  private updateConnectionState(
    next: ConnectionState,
    metadata?: { event: string; reason?: string; reasonCode?: string },
  ): void {
    const previous = this.connectionState;
    this.connectionState = next;
    const reasonFromNext =
      next.status === "disconnected" && typeof next.reason === "string" ? next.reason : null;
    const reason = metadata?.reason ?? reasonFromNext;
    const reasonCode = metadata?.reasonCode ?? toReasonCode(reason);
    this.traceInstant("pimi.connection.state", {
      from: previous.status,
      to: next.status,
      event: metadata?.event ?? "STATE_UPDATE",
      reasonCode: reasonCode ?? "none",
    });
    this.logger.debug(
      {
        serverId: this.logServerId,
        clientIdHash: this.logClientIdHash,
        from: previous.status,
        to: next.status,
        event: metadata?.event ?? "STATE_UPDATE",
        connectionPath: this.logConnectionPath,
        generation: this.logGeneration,
        reasonCode,
        reason,
      },
      "DaemonClientTransition",
    );
    for (const listener of this.connectionListeners) {
      try {
        listener(next);
      } catch {
        // no-op
      }
    }
  }

  setReconnectEnabled(enabled: boolean): void {
    this.config = { ...this.config, reconnect: { ...this.config.reconnect, enabled } };
    if (!enabled && this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  private scheduleReconnect(input?: {
    failure?: Error;
    reason?: string;
    event?: string;
    reasonCode?: string;
  }): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    const wasDisposed = this.connectionState.status === "disposed";
    const reason = input?.reason;

    if (typeof reason === "string" && reason.trim().length > 0) {
      this.lastErrorValue = reason.trim();
    }

    this.owned.disconnected();
    this.providerSnapshotUpdates.clear();

    // Clear all pending waiters and queued sends since the connection was lost
    // and responses from the previous connection will never arrive.
    const connectionError = new DaemonConnectionError(
      reason ?? "Connection lost",
      "DAEMON_CONNECTION_LOST",
      {
        serverId: this.destinationServerId,
        cause: input?.failure,
      },
    );
    this.connectionFailure = input?.failure;
    this.clearWaiters(connectionError, true);
    this.rejectPendingSendQueue(connectionError);
    this.rejectPingProbe(connectionError);
    this.terminalStreams.clearSlots();
    this.lastServerInfoMessage = null;

    if (this.authFailureReasonValue) this.setReconnectEnabled(false);

    if (wasDisposed) {
      this.rejectConnect(new Error(reason ?? "Daemon client is disposed"));
      return;
    }
    this.emitDisconnectedStateForReconnect(reason, input);
    if (!this.shouldReconnect || this.config.reconnect?.enabled === false) {
      this.rejectConnect(
        this.authFailureReasonValue
          ? new DaemonAuthenticationError(this.authFailureReasonValue)
          : (input?.failure ?? new Error(reason ?? "Transport disconnected before connect")),
      );
      return;
    }

    this.armReconnectTimer();
  }

  private emitDisconnectedStateForReconnect(
    reason: string | undefined,
    input: { reason?: string; event?: string; reasonCode?: string; failure?: Error } | undefined,
  ): void {
    this.updateConnectionState(
      {
        status: "disconnected",
        ...(input?.failure && "code" in input.failure && typeof input.failure.code === "string"
          ? { failureCode: input.failure.code }
          : {}),
        ...(this.shouldReconnect && this.config.reconnect?.enabled !== false
          ? {
              nextRetryAt: new Date(
                Date.now() +
                  Math.min(
                    (this.config.reconnect?.baseDelayMs ?? DEFAULT_RECONNECT_BASE_DELAY_MS) *
                      2 ** this.reconnectAttempt,
                    this.config.reconnect?.maxDelayMs ?? DEFAULT_RECONNECT_MAX_DELAY_MS,
                  ),
              ).toISOString(),
            }
          : {}),
        ...(reason ? { reason } : {}),
      },
      {
        event: input?.event ?? "TRANSPORT_CLOSE",
        ...(reason ? { reason } : {}),
        ...(input?.reasonCode ? { reasonCode: input.reasonCode } : {}),
      },
    );
  }

  private armReconnectTimer(): void {
    const attempt = this.reconnectAttempt;
    const baseDelay = this.config.reconnect?.baseDelayMs ?? DEFAULT_RECONNECT_BASE_DELAY_MS;
    const maxDelay = this.config.reconnect?.maxDelayMs ?? DEFAULT_RECONNECT_MAX_DELAY_MS;
    const delay = Math.min(baseDelay * 2 ** attempt, maxDelay);
    this.traceInstant("pimi.connection.reconnect", {
      attempt: String(attempt),
      delayMs: String(delay),
    });
    this.reconnectAttempt = attempt + 1;
    this.reconnectTimeout = setTimeout(() => {
      this.reconnectTimeout = null;
      if (!this.shouldReconnect) {
        return;
      }
      this.attemptConnect();
    }, delay);
  }

  private resolvePingProbe(): void {
    const probe = this.pingProbe;
    if (!probe) {
      return;
    }
    this.pingProbe = null;
    clearTimeout(probe.timeoutHandle);
    probe.resolve(perfNow() - probe.startedAt);
  }

  private rejectPingProbe(error: Error): void {
    const probe = this.pingProbe;
    if (!probe) {
      return;
    }
    this.pingProbe = null;
    clearTimeout(probe.timeoutHandle);
    probe.reject(error);
  }

  private recordLivenessFailure(error: Error): void {
    this.consecutiveLivenessFailures += 1;
    if (this.consecutiveLivenessFailures < LIVENESS_FAILURE_RECONNECT_THRESHOLD) {
      return;
    }
    this.consecutiveLivenessFailures = 0;
    this.lastErrorValue = error.message;
    this.disposeTransport(1001, "Liveness check timed out");
    this.scheduleReconnect({
      reason: error.message,
      event: "LIVENESS_TIMEOUT",
      reasonCode: "liveness_timeout",
    });
  }

  private handleSessionMessage(msg: SessionOutboundMessage): void {
    if (
      msg.type === "providers_snapshot_update" &&
      this.config.providerSnapshots !== "wire" &&
      msg.payload.snapshotHash &&
      !msg.payload.compactSnapshot
    ) {
      if (this.owned.owns(msg)) this.providerSnapshotUpdates.receive(msg);
      return;
    }
    this.deliverSessionMessage(msg);
  }

  private deliverSessionMessage(msg: SessionOutboundMessage): void {
    const consumerMessage = normalizeProviderSnapshotUpdateMessage(
      msg,
      this.config.providerSnapshots !== "wire",
    );

    if (consumerMessage.type === "status") {
      const serverInfo = parseServerInfoStatusPayload(consumerMessage.payload);
      if (serverInfo) {
        if (this.chunkedTransport)
          this.chunkedTransport.enabled = serverInfo.features?.binaryChunkingV1 === true;
        this.lastServerInfoMessage = serverInfo;
        this.destinationServerId = serverInfo.serverId;
        this.connectionFailure = undefined;
        if (this.connectionState.status === "connecting") {
          this.resetConnectTimeout();
          if (this.consecutiveSubscriptionFailures === 0) {
            this.reconnectAttempt = 0;
          }
          this.updateConnectionState({ status: "connected" }, { event: "HELLO_SERVER_INFO" });
          this.startLivenessHeartbeat();
          this.owned.restore();
          this.creations.reconnect();
          this.flushPendingSendQueue();
          this.resolveConnect();
        }
      }
    }

    if (this.rawMessageListeners.size > 0) {
      for (const handler of this.rawMessageListeners) {
        try {
          handler(consumerMessage);
        } catch {
          // no-op
        }
      }
    }

    const handlers = this.messageHandlers.get(consumerMessage.type);
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(consumerMessage);
        } catch {
          // no-op
        }
      }
    }

    const event = this.toEvent(consumerMessage);
    if (event) {
      for (const handler of this.eventListeners) {
        handler(event);
      }
    }

    if (
      consumerMessage.type === "workspace.create.update" ||
      consumerMessage.type === "agent.create.update"
    ) {
      if (!consumerMessage.payload.subscriptionId) this.creations.receive(consumerMessage.payload);
    }
    this.resolveWaiters(consumerMessage);
    this.owned.receive(consumerMessage);
  }

  private resolveWaiters(msg: SessionOutboundMessage): void {
    for (const waiter of Array.from(this.waiters)) {
      try {
        const result = waiter.predicate(msg);
        if (result === null) continue;
        this.waiters.delete(waiter);
        if (waiter.timeoutHandle) clearTimeout(waiter.timeoutHandle);
        waiter.resolve(result);
      } catch (error) {
        this.waiters.delete(waiter);
        if (waiter.timeoutHandle) clearTimeout(waiter.timeoutHandle);
        waiter.reject(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private rejectWaitersForRequestId(requestId: string, error: Error): void {
    for (const waiter of Array.from(this.waiters)) {
      if (waiter.requestId !== requestId) {
        continue;
      }
      this.waiters.delete(waiter);
      if (waiter.timeoutHandle) {
        clearTimeout(waiter.timeoutHandle);
      }
      waiter.reject(error);
    }
  }

  private clearWaiters(error: Error, connectionLost = false): void {
    for (const waiter of Array.from(this.waiters)) {
      if (waiter.timeoutHandle) {
        clearTimeout(waiter.timeoutHandle);
      }
      waiter.reject(
        connectionLost && waiter.submitted && error instanceof DaemonConnectionError
          ? new DaemonConnectionError(error.message, error.code, {
              serverId: error.serverId,
              outcome: "unknown",
              cause: error.cause instanceof Error ? error.cause : undefined,
            })
          : error,
      );
    }
    this.waiters.clear();
  }

  private toEvent(msg: SessionOutboundMessage): DaemonEvent | null {
    switch (msg.type) {
      case "agent_update":
        return {
          type: "agent_update",
          agentId: msg.payload.kind === "upsert" ? msg.payload.agent.id : msg.payload.agentId,
          payload: msg.payload,
        };
      case "workspace_update":
        return {
          type: "workspace_update",
          workspaceId: msg.payload.kind === "upsert" ? msg.payload.workspace.id : msg.payload.id,
          payload: msg.payload,
        };
      case "project.update":
        return { type: "project.update", payload: msg.payload };
      case "workspace_setup_progress":
        return {
          type: "workspace_setup_progress",
          workspaceId: msg.payload.workspaceId,
          payload: msg.payload,
        };
      case "agent_stream":
        return {
          type: "agent_stream",
          agentId: msg.payload.agentId,
          event: msg.payload.event,
          timestamp: msg.payload.timestamp,
          ...(typeof msg.payload.seq === "number" ? { seq: msg.payload.seq } : {}),
          ...(typeof msg.payload.epoch === "string" ? { epoch: msg.payload.epoch } : {}),
        };
      case "status":
        return { type: "status", payload: msg.payload };
      case "agent_deleted":
        return { type: "agent_deleted", agentId: msg.payload.agentId };
      case "agent_permission_request":
        return {
          type: "agent_permission_request",
          agentId: msg.payload.agentId,
          request: msg.payload.request,
        };
      case "agent_permission_resolved":
        return {
          type: "agent_permission_resolved",
          agentId: msg.payload.agentId,
          requestId: msg.payload.requestId,
          resolution: msg.payload.resolution,
        };
      case "providers_snapshot_update":
        return {
          type: "providers_snapshot_update",
          payload: msg.payload,
        };
      default:
        return null;
    }
  }

  private waitForWithCancel<T>(
    predicate: (msg: SessionOutboundMessage) => T | null,
    timeout = 30000,
    options?: WaitOptions,
  ): WaitHandle<T> {
    // Capture stack trace at call site, not inside setTimeout
    const timeoutError = new DaemonConnectionError(
      `Timeout waiting for message (${timeout}ms)`,
      "DAEMON_REQUEST_TIMEOUT",
    );

    let waiter: Waiter<T> | null = null;
    let settled = false;
    let rejectFn: ((error: Error) => void) | null = null;

    const promise = new Promise<T>((resolve, reject) => {
      const wrappedResolve = (value: T) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const wrappedReject = (error: Error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      rejectFn = wrappedReject;

      const timeoutHandle =
        timeout > 0
          ? setTimeout(() => {
              if (waiter) {
                this.waiters.delete(waiter);
              }
              wrappedReject(timeoutError);
            }, timeout)
          : null;

      waiter = {
        predicate,
        resolve: wrappedResolve,
        reject: wrappedReject,
        timeoutHandle,
        requestId: options?.requestId,
        submitted: false,
      };
      this.waiters.add(waiter);
    });

    const cancel = (error: Error) => {
      if (settled) {
        return;
      }

      if (waiter) {
        this.waiters.delete(waiter);
        if (waiter.timeoutHandle) {
          clearTimeout(waiter.timeoutHandle);
        }
      }

      if (rejectFn) {
        rejectFn(error);
        return;
      }

      // Extremely unlikely: cancel called before the Promise executor ran.
      queueMicrotask(() => {
        if (!settled && rejectFn) {
          rejectFn(error);
        }
      });
    };

    return { promise, cancel };
  }
}

function resolveAgentConfig(options: CreateAgentRequestOptions): AgentSessionConfig {
  const {
    config,
    provider,
    cwd,
    agentId: _agentId,
    onEvent: _onEvent,
    idempotencyKey: _idempotencyKey,
    clientMessageId: _clientMessageId,
    callerAgentId: _callerAgentId,
    outputSchema: _outputSchema,
    attachments: _attachments,
    worktree: _worktree,
    autoArchive: _autoArchive,
    background: _background,
    env: _env,
    workspaceId: _workspaceId,
    initialPrompt: _initialPrompt,
    images: _images,
    git: _git,
    worktreeName: _worktreeName,
    requestId: _requestId,
    labels: _labels,
    ...overrides
  } = options;

  const baseConfig: Partial<AgentSessionConfig> = {
    ...(provider ? { provider } : {}),
    ...(cwd ? { cwd } : {}),
    ...overrides,
  };

  const merged = config ? { ...baseConfig, ...config } : baseConfig;

  if (!merged.provider || !merged.cwd) {
    throw new Error("createAgent requires provider and cwd");
  }

  return {
    ...merged,
    provider: merged.provider,
    cwd: merged.cwd,
  };
}
