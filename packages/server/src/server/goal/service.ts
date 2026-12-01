import { randomBytes } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { Logger } from "pino";
import type {
  GoalCheckpoint,
  GoalConfig,
  GoalCreateInput,
  GoalState,
  GoalSteerPatch,
  GoalSummary,
  GoalVerificationVerdict,
} from "@pimi/protocol/goal/types";
import type { BoundCreateAgentCommand } from "../agent/create-agent/create.js";
import type { PersistedWorkspaceRecord } from "../workspace-registry.js";
import { GoalBoard, type GoalSlotOutcome } from "./boards.js";
import {
  createFinalBranch,
  createGoalWorktree,
  currentBranch,
  headSha,
  isGitRepo,
  removeGoalWorktree,
} from "./git.js";
import { GoalRunner, type GoalAgentManager } from "./runner.js";
import { GoalStore, toGoalSummary } from "./store.js";

export class GoalNotFoundError extends Error {
  constructor(goalId: string) {
    super(`Goal not found: ${goalId}`);
    this.name = "GoalNotFoundError";
  }
}

export class GoalStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoalStateError";
  }
}

export interface GoalServiceOptions {
  rootDir: string;
  logger: Logger;
  agentManager: GoalAgentManager;
  createAgent: BoundCreateAgentCommand;
  createDirectoryWorkspace: (input: {
    cwd: string;
    title: string;
  }) => Promise<PersistedWorkspaceRecord>;
  resolveDefaultProvider: () => string;
  emitChanged?: (event: { goalId: string; deleted?: boolean; summary?: GoalSummary }) => void;
  notifyUser?: (input: { title: string; body: string; goalId: string }) => void;
}

function deriveTitle(input: GoalCreateInput): string {
  const explicit = input.title?.trim();
  if (explicit) return explicit;
  const firstLine = input.objective.trim().split("\n")[0] ?? "Goal";
  return firstLine.length > 72 ? `${firstLine.slice(0, 69)}...` : firstLine;
}

function slugifyBranch(title: string, id: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return `goal/${slug || "run"}-${id}`;
}

function trimmedOrUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed || undefined;
}

function cleanStringList(values: readonly string[] | undefined): string[] {
  return (values ?? []).map((item) => item.trim()).filter(Boolean);
}

function normalizeConfig(input: GoalCreateInput, id: string, title: string): GoalConfig {
  const workspaceMode = input.workspaceMode ?? "worktree";
  const baseBranch = trimmedOrUndefined(input.baseBranch);
  const explicitBranch = trimmedOrUndefined(input.branchName);
  const branchName =
    workspaceMode === "worktree" ? (explicitBranch ?? slugifyBranch(title, id)) : explicitBranch;
  const workerAgent = trimmedOrUndefined(input.workerAgent);
  const verifierAgent = trimmedOrUndefined(input.verifierAgent);
  const contextNotes = trimmedOrUndefined(input.contextNotes);

  return {
    title,
    objective: input.objective.trim(),
    cwd: path.resolve(input.cwd.trim()),
    acceptanceCriteria: cleanStringList(input.acceptanceCriteria),
    verifyCommands: cleanStringList(input.verifyCommands),
    workspaceMode,
    ...(baseBranch ? { baseBranch } : {}),
    ...(branchName ? { branchName } : {}),
    ...(workerAgent ? { workerAgent } : {}),
    ...(verifierAgent ? { verifierAgent } : {}),
    independentVerifier: input.independentVerifier ?? true,
    maxIterations: input.maxIterations ?? 12,
    maxWallClockMin: input.maxWallClockMin ?? 120,
    iterationTimeoutSec: input.iterationTimeoutSec ?? 900,
    verifyCommandTimeoutSec: input.verifyCommandTimeoutSec ?? 300,
    maxStallIterations: input.maxStallIterations ?? 3,
    ...(contextNotes ? { contextNotes } : {}),
  };
}

async function assertDirectory(cwd: string): Promise<void> {
  try {
    const info = await stat(cwd);
    if (!info.isDirectory()) {
      throw new GoalStateError(`Path is not a directory: ${cwd}`);
    }
  } catch (error) {
    if (error instanceof GoalStateError) throw error;
    throw new GoalStateError(`Directory does not exist: ${cwd}`);
  }
}

export class GoalService {
  private readonly logger: Logger;
  private readonly store: GoalStore;
  private readonly board = new GoalBoard();
  private readonly runners = new Map<string, GoalRunner>();
  private readonly summaryCache = new Map<string, GoalSummary>();
  private summaryCacheLoaded = false;
  private readonly agentManager: GoalAgentManager;
  private readonly createAgent: BoundCreateAgentCommand;
  private readonly createDirectoryWorkspace: GoalServiceOptions["createDirectoryWorkspace"];
  private readonly resolveDefaultProvider: () => string;
  private readonly emitChanged?: GoalServiceOptions["emitChanged"];
  private readonly notifyUser?: GoalServiceOptions["notifyUser"];

  constructor(options: GoalServiceOptions) {
    this.logger = options.logger.child({ module: "goal-service" });
    this.store = new GoalStore(options.rootDir);
    this.agentManager = options.agentManager;
    this.createAgent = options.createAgent;
    this.createDirectoryWorkspace = options.createDirectoryWorkspace;
    this.resolveDefaultProvider = options.resolveDefaultProvider;
    this.emitChanged = options.emitChanged;
    this.notifyUser = options.notifyUser;
  }

  async start(): Promise<void> {
    const goals = await this.store.list();
    this.summaryCache.clear();
    for (const goal of goals) {
      if (goal.status === "running" || goal.status === "verifying") {
        goal.status = "paused";
        goal.statusReason = "Daemon restarted while goal was running — resume to continue.";
        goal.updatedAt = new Date().toISOString();
        await this.store.save(goal);
      }
      this.summaryCache.set(goal.id, toGoalSummary(goal));
    }
    this.summaryCacheLoaded = true;
  }

  async stop(): Promise<void> {
    await Promise.all([...this.runners.values()].map((runner) => runner.requestStop()));
    this.runners.clear();
  }

  submitCheckpoint(agentId: string, checkpoint: GoalCheckpoint): GoalSlotOutcome {
    return this.board.submitCheckpoint(agentId, checkpoint);
  }

  submitVerification(agentId: string, verdict: GoalVerificationVerdict): GoalSlotOutcome {
    return this.board.submitVerification(agentId, verdict);
  }

  async configureFromWorker(
    agentId: string,
    patch: {
      title?: string;
      acceptanceCriteria?: string[];
      verifyCommands?: string[];
      maxIterations?: number;
    },
  ): Promise<GoalState> {
    const goalId = this.board.workerGoalId(agentId);
    if (!goalId) {
      throw new GoalStateError("Only an active Goal Mode worker agent can call goal_configure");
    }
    const runner = this.runners.get(goalId);
    const goal = runner ? runner.currentGoal : await this.store.load(goalId);
    if (!goal) throw new GoalNotFoundError(goalId);

    const nextTitle = trimmedOrUndefined(patch.title);
    if (nextTitle) {
      goal.title = nextTitle;
      goal.config.title = nextTitle;
    }
    if (patch.acceptanceCriteria && patch.acceptanceCriteria.length > 0) {
      const cleaned = cleanStringList(patch.acceptanceCriteria);
      const existingByKey = new Map(
        goal.criteria.map((c) => [c.text.trim().toLowerCase(), c] as const),
      );
      goal.criteria = cleaned.map((text, index) => {
        const prev = existingByKey.get(text.toLowerCase());
        if (prev) return prev;
        return { id: `c${index + 1}`, text, status: "pending" };
      });
      goal.config.acceptanceCriteria = cleaned;
    }
    if (patch.verifyCommands) {
      goal.config.verifyCommands = cleanStringList(patch.verifyCommands);
    }
    if (patch.maxIterations !== undefined) {
      goal.config.maxIterations = Math.min(
        100,
        Math.max(goal.iterations.length, patch.maxIterations),
      );
    }

    await this.saveAndEmit(goal);
    return structuredClone(goal);
  }

  async list(): Promise<GoalSummary[]> {
    if (!this.summaryCacheLoaded) {
      const goals = await this.store.list();
      this.summaryCache.clear();
      for (const goal of goals) {
        this.summaryCache.set(goal.id, toGoalSummary(goal));
      }
      this.summaryCacheLoaded = true;
    }
    return [...this.summaryCache.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(goalId: string): Promise<GoalState> {
    const active = this.runners.get(goalId);
    if (active) return structuredClone(active.currentGoal);
    const stored = await this.store.load(goalId);
    if (!stored) throw new GoalNotFoundError(goalId);
    return stored;
  }

  private async saveAndEmit(goal: GoalState): Promise<void> {
    await this.store.save(goal);
    const summary = toGoalSummary(goal);
    if (this.summaryCacheLoaded) this.summaryCache.set(goal.id, summary);
    this.emitChanged?.({ goalId: goal.id, summary });
  }

  private launchRunner(goal: GoalState): void {
    const runner = new GoalRunner(
      {
        logger: this.logger.child({ goalId: goal.id }),
        agentManager: this.agentManager,
        createAgent: this.createAgent,
        board: this.board,
        resolveDefaultProvider: this.resolveDefaultProvider,
        saveGoal: (updated) => this.saveAndEmit(updated),
        notifyUser: this.notifyUser,
      },
      goal,
    );
    this.runners.set(goal.id, runner);
    void runner.start().finally(() => {
      if (this.runners.get(goal.id) === runner) {
        this.runners.delete(goal.id);
      }
    });
  }

  async create(input: GoalCreateInput): Promise<GoalState> {
    if (!input.objective.trim()) {
      throw new GoalStateError("Objective is required");
    }
    const id = randomBytes(4).toString("hex");
    const title = deriveTitle(input);
    const config = normalizeConfig(input, id, title);
    await assertDirectory(config.cwd);

    let workDir = config.cwd;
    let baseSha: string | undefined;
    const repo = await isGitRepo(config.cwd);

    if (config.workspaceMode === "worktree") {
      if (!repo) {
        config.workspaceMode = "local";
      } else {
        const worktreeDir = this.store.worktreeDir(id);
        const branchName = config.branchName ?? slugifyBranch(title, id);
        config.branchName = branchName;
        if (!config.baseBranch) {
          config.baseBranch = await currentBranch(config.cwd);
        }
        const created = await createGoalWorktree({
          repoCwd: config.cwd,
          worktreeDir,
          branchName,
          baseRef: config.baseBranch,
        });
        workDir = worktreeDir;
        baseSha = created.baseSha;
      }
    } else if (repo) {
      baseSha = await headSha(config.cwd);
    }

    let workspaceId: string | undefined;
    try {
      const ws = await this.createDirectoryWorkspace({
        cwd: workDir,
        title: `Goal: ${title}`,
      });
      workspaceId = ws.workspaceId;
    } catch (error) {
      this.logger.warn({ err: error, goalId: id }, "Could not register workspace record for goal");
    }

    const now = new Date().toISOString();
    const goal: GoalState = {
      id,
      title,
      status: "running",
      createdAt: now,
      updatedAt: now,
      config,
      workDir,
      ...(workspaceId ? { workspaceId } : {}),
      ...(baseSha ? { baseSha, headSha: baseSha } : {}),
      criteria: config.acceptanceCriteria.map((text, index) => ({
        id: `c${index + 1}`,
        text,
        status: "pending",
      })),
      iterations: [],
      steering: [],
      consecutiveStalls: 0,
    };

    await this.saveAndEmit(goal);
    this.launchRunner(goal);
    return structuredClone(goal);
  }

  async pause(goalId: string): Promise<GoalState> {
    const runner = this.runners.get(goalId);
    if (runner) {
      runner.requestPause();
      const goal = runner.currentGoal;
      goal.statusReason = "Pausing after current iteration finishes...";
      await this.saveAndEmit(goal);
      return structuredClone(goal);
    }
    const goal = await this.get(goalId);
    if (goal.status === "paused") return goal;
    throw new GoalStateError(`Goal "${goal.title}" is not running (status: ${goal.status})`);
  }

  async resume(goalId: string): Promise<GoalState> {
    if (this.runners.has(goalId)) {
      return this.get(goalId);
    }
    const goal = await this.store.load(goalId);
    if (!goal) throw new GoalNotFoundError(goalId);
    if (goal.status === "achieved") {
      throw new GoalStateError("Goal is already achieved. Steer it to reopen with new criteria.");
    }
    if (goal.iterations.length >= goal.config.maxIterations) {
      goal.config.maxIterations = goal.iterations.length + 5;
    }
    goal.status = "running";
    goal.statusReason = undefined;
    goal.endedAt = undefined;
    goal.consecutiveStalls = 0;
    await this.saveAndEmit(goal);
    this.launchRunner(goal);
    return structuredClone(goal);
  }

  async stopGoal(goalId: string): Promise<GoalState> {
    const runner = this.runners.get(goalId);
    if (runner) {
      await runner.requestStop();
      return this.get(goalId);
    }
    const goal = await this.store.load(goalId);
    if (!goal) throw new GoalNotFoundError(goalId);
    if (goal.status !== "achieved" && goal.status !== "stopped") {
      goal.status = "stopped";
      goal.statusReason = "Stopped by user.";
      goal.endedAt = new Date().toISOString();
      await this.saveAndEmit(goal);
    }
    return goal;
  }

  async steer(goalId: string, patch: GoalSteerPatch): Promise<GoalState> {
    const runner = this.runners.get(goalId);
    const goal = runner ? runner.currentGoal : await this.store.load(goalId);
    if (!goal) throw new GoalNotFoundError(goalId);

    const noteText = patch.note?.trim();
    if (noteText) {
      goal.steering.push({
        id: randomBytes(3).toString("hex"),
        createdAt: new Date().toISOString(),
        text: noteText,
      });
    }
    if (patch.addCriteria) {
      for (const raw of patch.addCriteria) {
        const text = raw.trim();
        if (!text) continue;
        goal.criteria.push({
          id: `c${goal.criteria.length + 1}`,
          text,
          status: "pending",
        });
        goal.config.acceptanceCriteria.push(text);
      }
    }
    if (patch.removeCriteria && patch.removeCriteria.length > 0) {
      const removals = new Set(patch.removeCriteria.map((v) => v.trim().toLowerCase()));
      goal.criteria = goal.criteria.filter(
        (c) => !removals.has(c.id.toLowerCase()) && !removals.has(c.text.toLowerCase()),
      );
      goal.config.acceptanceCriteria = goal.criteria.map((c) => c.text);
    }
    if (patch.verifyCommands) {
      goal.config.verifyCommands = patch.verifyCommands.map((c) => c.trim()).filter(Boolean);
    }
    if (patch.maxIterations !== undefined) {
      goal.config.maxIterations = patch.maxIterations;
    }
    if (patch.maxWallClockMin !== undefined) {
      goal.config.maxWallClockMin = patch.maxWallClockMin;
    }

    goal.consecutiveStalls = 0;
    await this.saveAndEmit(goal);

    if (patch.resume && !runner) {
      if (goal.iterations.length >= goal.config.maxIterations) {
        goal.config.maxIterations = goal.iterations.length + 5;
      }
      goal.status = "running";
      goal.statusReason = undefined;
      goal.endedAt = undefined;
      await this.saveAndEmit(goal);
      this.launchRunner(goal);
    }

    return structuredClone(goal);
  }

  async finalize(goalId: string, branchName?: string): Promise<GoalState> {
    if (this.runners.has(goalId)) {
      throw new GoalStateError("Pause or stop the goal before finalizing its branch.");
    }
    const goal = await this.store.load(goalId);
    if (!goal) throw new GoalNotFoundError(goalId);
    if (!(await isGitRepo(goal.config.cwd))) {
      throw new GoalStateError("Cannot finalize: project directory is not a git repository.");
    }
    const targetBranch =
      branchName?.trim() || goal.config.branchName || slugifyBranch(goal.title, goal.id);
    const finalized = await createFinalBranch({
      repoCwd: goal.config.cwd,
      workDir: goal.workDir,
      branchName: targetBranch,
    });
    goal.finalization = {
      branch: finalized.branch,
      commitSha: finalized.commitSha,
      finishedAt: new Date().toISOString(),
    };
    goal.headSha = finalized.commitSha;
    await this.saveAndEmit(goal);
    return goal;
  }

  async delete(goalId: string): Promise<void> {
    const runner = this.runners.get(goalId);
    if (runner) {
      await runner.requestStop();
      this.runners.delete(goalId);
    }
    const goal = await this.store.load(goalId);
    if (goal && goal.config.workspaceMode === "worktree" && goal.workDir !== goal.config.cwd) {
      await removeGoalWorktree(goal.config.cwd, goal.workDir);
    }
    await this.store.remove(goalId);
    this.summaryCache.delete(goalId);
    this.emitChanged?.({ goalId, deleted: true });
  }
}
