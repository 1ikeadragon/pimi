import { setTimeout as delay } from "node:timers/promises";
import type { Logger } from "pino";
import type {
  GoalCheckpoint,
  GoalCommandCheck,
  GoalIteration,
  GoalState,
  GoalVerificationVerdict,
} from "@pimi/protocol/goal/types";
import type { AgentManager } from "../agent/agent-manager.js";
import { curateAgentActivity } from "../agent/activity-curator.js";
import type { BoundCreateAgentCommand } from "../agent/create-agent/create.js";
import type { GoalBoard } from "./boards.js";
import {
  commitSnapshot,
  diffExcerpt,
  diffStatBetween,
  diffWorkingStat,
  headSha,
  isGitRepo,
} from "./git.js";
import { buildVerifierPrompt, buildWorkerPrompt } from "./prompts.js";
import { runShell, tailLines } from "./shell.js";

const PERMISSION_POLL_MS = 1000;

export type GoalAgentManager = Pick<
  AgentManager,
  "runAgent" | "waitForAgentEvent" | "cancelAgentRun"
>;

export interface GoalRunnerDeps {
  logger: Logger;
  agentManager: GoalAgentManager;
  createAgent: BoundCreateAgentCommand;
  board: GoalBoard;
  resolveDefaultProvider: () => string;
  saveGoal: (goal: GoalState) => Promise<void>;
  notifyUser?: (input: { title: string; body: string; goalId: string }) => void;
}

export function parseAgentSpec(
  spec: string | undefined,
  fallbackProvider: string,
): {
  provider: string;
  model?: string;
} {
  const trimmed = spec?.trim();
  if (!trimmed) return { provider: fallbackProvider };
  const slashIdx = trimmed.indexOf("/");
  const colonIdx = trimmed.indexOf(":");
  const splitIdx =
    slashIdx > 0 && colonIdx > 0 ? Math.min(slashIdx, colonIdx) : Math.max(slashIdx, colonIdx);
  if (splitIdx <= 0) return { provider: trimmed };
  const provider = trimmed.slice(0, splitIdx).trim();
  const model = trimmed.slice(splitIdx + 1).trim();
  return {
    provider: provider || fallbackProvider,
    ...(model ? { model } : {}),
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function normalizeCriterionKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function applyCheckpointToCriteria(goal: GoalState, checkpoint: GoalCheckpoint): boolean {
  let advanced = false;
  const completedKeys = new Set(checkpoint.completedCriteria.map(normalizeCriterionKey));
  for (const criterion of goal.criteria) {
    if (criterion.status === "verified") continue;
    const key = normalizeCriterionKey(criterion.text);
    const matches =
      completedKeys.has(key) ||
      checkpoint.completedCriteria.some((entry) => {
        const entryKey = normalizeCriterionKey(entry);
        return entryKey === criterion.id || key.includes(entryKey) || entryKey.includes(key);
      });
    if (matches && criterion.status !== "claimed_done") {
      criterion.status = "claimed_done";
      advanced = true;
    } else if (!matches && criterion.status === "pending") {
      criterion.status = "in_progress";
    }
  }
  return advanced;
}

function applyVerdictToCriteria(
  goal: GoalState,
  verdict: GoalVerificationVerdict,
  iterationIndex: number,
): void {
  for (const criterion of goal.criteria) {
    const key = normalizeCriterionKey(criterion.text);
    const match = verdict.criteria.find((entry) => {
      const entryKey = normalizeCriterionKey(entry.criterion);
      return (
        entryKey === key ||
        entryKey === criterion.id ||
        key.includes(entryKey) ||
        entryKey.includes(key)
      );
    });
    if (match) {
      criterion.status = match.passed ? "verified" : "failed";
      criterion.note = match.passed ? match.evidence : (match.gap ?? match.evidence);
      if (match.passed) criterion.verifiedAtIteration = iterationIndex;
    } else if (verdict.approved) {
      criterion.status = "verified";
      criterion.verifiedAtIteration = iterationIndex;
    }
  }
}

function shouldVerify(goal: GoalState, iteration: GoalIteration): boolean {
  if (iteration.checkpoint?.status === "ready_for_verification") return true;
  if (
    goal.criteria.length > 0 &&
    goal.criteria.every((c) => c.status === "claimed_done" || c.status === "verified")
  ) {
    return true;
  }
  return iteration.index >= goal.config.maxIterations;
}

async function watchPermissions(
  agentManager: GoalAgentManager,
  agentId: string,
  signal: AbortSignal,
  onPermission: () => Promise<void>,
): Promise<void> {
  try {
    for (;;) {
      const event = await agentManager.waitForAgentEvent(agentId, { waitForActive: true, signal });
      if (event.permission) {
        await onPermission();
        return;
      }
      await delay(PERMISSION_POLL_MS, undefined, { signal });
    }
  } catch {
    // Aborted or agent ended.
  }
}

export class GoalRunner {
  private readonly deps: GoalRunnerDeps;
  private readonly goal: GoalState;
  private pauseRequested = false;
  private stopRequested = false;
  private activeAgentId: string | null = null;
  private activeAbort: AbortController | null = null;
  private runPromise: Promise<void> | null = null;

  constructor(deps: GoalRunnerDeps, goal: GoalState) {
    this.deps = deps;
    this.goal = goal;
  }

  get currentGoal(): GoalState {
    return this.goal;
  }

  isRunning(): boolean {
    return this.runPromise !== null;
  }

  start(): Promise<void> {
    if (this.runPromise) return this.runPromise;
    this.pauseRequested = false;
    this.stopRequested = false;
    this.runPromise = this.loop().finally(() => {
      this.runPromise = null;
      this.activeAgentId = null;
      this.activeAbort = null;
    });
    return this.runPromise;
  }

  requestPause(): void {
    this.pauseRequested = true;
  }

  async requestStop(): Promise<void> {
    this.stopRequested = true;
    this.activeAbort?.abort();
    const agentId = this.activeAgentId;
    if (agentId) {
      await this.deps.agentManager.cancelAgentRun(agentId).catch(() => undefined);
    }
  }

  private async persist(): Promise<void> {
    this.goal.updatedAt = nowIso();
    await this.deps.saveGoal(this.goal);
  }

  private async spawnGoalAgent(options: {
    role: "worker" | "verifier";
    spec: string | undefined;
    title: string;
    iterationIndex: number;
  }): Promise<string> {
    const fallback = this.deps.resolveDefaultProvider();
    const parsed = parseAgentSpec(options.spec, fallback);
    const providerArg = parsed.model ? `${parsed.provider}/${parsed.model}` : parsed.provider;
    const created = await this.deps.createAgent({
      kind: "mcp",
      provider: providerArg,
      config: {
        provider: parsed.provider,
        cwd: this.goal.workDir,
        ...(parsed.model ? { model: parsed.model } : {}),
        title: options.title,
      },
      cwd: this.goal.workDir,
      workspaceId: this.goal.workspaceId,
      title: options.title,
      labels: {
        "pimi:goal-id": this.goal.id,
        "pimi:goal-role": options.role,
        "pimi:goal-iteration": String(options.iterationIndex),
      },
      unattended: true,
      promptFailure: "return-error",
      notifyOnFinish: false,
    });
    if (created.initialPromptError) {
      throw created.initialPromptError;
    }
    return created.snapshot.id;
  }

  private async runAgentTurn(
    agentId: string,
    prompt: string,
    timeoutSec: number,
  ): Promise<{ output: string; timedOut: boolean; permissionBlocked: boolean; canceled: boolean }> {
    this.activeAgentId = agentId;
    const abort = new AbortController();
    this.activeAbort = abort;
    let timedOut = false;
    let permissionBlocked = false;

    const timer = setTimeout(() => {
      timedOut = true;
      abort.abort();
      void this.deps.agentManager.cancelAgentRun(agentId).catch(() => undefined);
    }, timeoutSec * 1000);
    timer.unref();

    void watchPermissions(this.deps.agentManager, agentId, abort.signal, async () => {
      permissionBlocked = true;
      await this.deps.agentManager.cancelAgentRun(agentId).catch(() => undefined);
    });

    try {
      const result = await this.deps.agentManager.runAgent(agentId, prompt);
      const waitResult = await this.deps.agentManager
        .waitForAgentEvent(agentId, { waitForActive: true })
        .catch(() => null);
      const output =
        waitResult?.lastMessage || result.finalText || curateAgentActivity(result.timeline) || "";
      return {
        output: output.trim(),
        timedOut,
        permissionBlocked: permissionBlocked || Boolean(waitResult?.permission),
        canceled: Boolean(result.canceled),
      };
    } finally {
      clearTimeout(timer);
      abort.abort();
      if (this.activeAgentId === agentId) this.activeAgentId = null;
      if (this.activeAbort === abort) this.activeAbort = null;
    }
  }

  private async runCommandChecks(): Promise<GoalCommandCheck[]> {
    const checks: GoalCommandCheck[] = [];
    const timeoutMs = this.goal.config.verifyCommandTimeoutSec * 1000;
    for (const command of this.goal.config.verifyCommands) {
      if (this.stopRequested) break;
      const abort = new AbortController();
      this.activeAbort = abort;
      const res = await runShell(command, {
        cwd: this.goal.workDir,
        timeoutMs,
        signal: abort.signal,
      });
      this.activeAbort = null;
      const combined = [res.stdout, res.stderr].filter(Boolean).join("\n");
      checks.push({
        command,
        passed: !res.timedOut && res.code === 0,
        exitCode: res.timedOut ? null : res.code,
        durationMs: res.durationMs,
        outputTail: tailLines(combined),
      });
    }
    return checks;
  }

  private async runVerificationGate(iteration: GoalIteration): Promise<boolean> {
    this.goal.status = "verifying";
    iteration.phase = "checking";
    await this.persist();

    const checks = await this.runCommandChecks();
    iteration.commandChecks = checks;
    await this.persist();

    if (this.stopRequested) return false;
    if (checks.some((check) => !check.passed)) {
      const failedNames = checks.filter((c) => !c.passed).map((c) => c.command);
      iteration.verdict = {
        approved: false,
        summary: `Automated verification failed (${failedNames.join(", ")}). Fix the failing checks before claiming completion.`,
        criteria: [],
        blockingIssues: failedNames.map((cmd) => `Verification command failed: ${cmd}`),
        suggestedNextStep: "Inspect the failing command output tail and fix the underlying error.",
      };
      return false;
    }

    if (!this.goal.config.independentVerifier) {
      iteration.verdict = {
        approved: true,
        summary:
          checks.length > 0
            ? `All ${checks.length} verification commands passed.`
            : "Worker reported goal complete (independent verifier disabled).",
        criteria: this.goal.criteria.map((c) => ({
          criterion: c.text,
          passed: true,
          evidence: "All verification commands passed.",
        })),
        blockingIssues: [],
      };
      applyVerdictToCriteria(this.goal, iteration.verdict, iteration.index);
      return true;
    }

    iteration.phase = "verifying";
    await this.persist();

    const diffStat = this.goal.baseSha
      ? await diffStatBetween(this.goal.workDir, this.goal.baseSha)
      : await diffWorkingStat(this.goal.workDir);
    const diffBody = await diffExcerpt(this.goal.workDir, this.goal.baseSha);
    const prompt = buildVerifierPrompt({
      goal: this.goal,
      iteration,
      diffStat,
      diffBody,
    });

    let verifierId: string | null = null;
    try {
      verifierId = await this.spawnGoalAgent({
        role: "verifier",
        spec: this.goal.config.verifierAgent ?? this.goal.config.workerAgent,
        title: `Goal Verifier #${iteration.index} · ${this.goal.title}`,
        iterationIndex: iteration.index,
      });
      iteration.verifierAgentId = verifierId;
      await this.persist();
      this.deps.board.openVerifier(verifierId);
      const turn = await this.runAgentTurn(
        verifierId,
        prompt,
        this.goal.config.iterationTimeoutSec,
      );
      if (this.stopRequested) return false;
      const verdict = this.deps.board.takeVerification(verifierId);
      if (!verdict) {
        iteration.verdict = {
          approved: false,
          summary: turn.timedOut
            ? "Independent verifier timed out before submitting a verdict."
            : "Independent verifier finished without calling goal_submit_verification.",
          criteria: [],
          blockingIssues: ["Verifier did not submit a structured verdict."],
        };
        return false;
      }
      iteration.verdict = verdict;
      applyVerdictToCriteria(this.goal, verdict, iteration.index);
      return verdict.approved;
    } catch (error) {
      if (verifierId) this.deps.board.discardVerifier(verifierId);
      const message = error instanceof Error ? error.message : String(error);
      iteration.verdict = {
        approved: false,
        summary: `Verifier failed to run: ${message}`,
        criteria: [],
        blockingIssues: [message],
      };
      return false;
    }
  }

  private async captureWorkspaceProgress(
    iteration: GoalIteration,
    beforeSha: string | undefined,
  ): Promise<boolean> {
    if (!(await isGitRepo(this.goal.workDir))) return false;
    if (this.goal.config.workspaceMode === "worktree") {
      const snap = await commitSnapshot(
        this.goal.workDir,
        `goal(${this.goal.id}): iteration ${iteration.index}`,
      );
      if (snap.sha) {
        iteration.commitSha = snap.sha;
        this.goal.headSha = snap.sha;
      }
      if (beforeSha && snap.sha && beforeSha !== snap.sha) {
        iteration.diffStat = await diffStatBetween(this.goal.workDir, beforeSha, snap.sha);
      }
      return snap.committed || (Boolean(beforeSha) && snap.sha !== beforeSha);
    }
    const stat = await diffWorkingStat(this.goal.workDir);
    iteration.diffStat = stat || undefined;
    return Boolean(stat);
  }

  private async evaluateIterationOutcome(
    iteration: GoalIteration,
    checkpoint: GoalCheckpoint,
    madeRepoChanges: boolean,
    criteriaAdvanced: boolean,
  ): Promise<"continue" | "done"> {
    if (checkpoint.status === "blocked") {
      iteration.phase = "done";
      iteration.endedAt = nowIso();
      this.goal.status = "needs_attention";
      this.goal.statusReason = checkpoint.blockers.join("; ") || "Worker reported a blocker.";
      await this.persist();
      this.notify("Goal blocked", this.goal.statusReason);
      return "done";
    }

    if (shouldVerify(this.goal, iteration)) {
      const approved = await this.runVerificationGate(iteration);
      if (this.stopRequested) {
        iteration.phase = "stopped";
        iteration.endedAt = nowIso();
        return "done";
      }
      if (approved) {
        iteration.phase = "done";
        iteration.endedAt = nowIso();
        this.goal.status = "achieved";
        this.goal.statusReason = iteration.verdict?.summary ?? "Goal achieved and verified.";
        this.goal.endedAt = nowIso();
        await this.persist();
        this.notify("Goal achieved", this.goal.title);
        return "done";
      }
    }

    const stalled =
      !madeRepoChanges && !criteriaAdvanced && checkpoint.status !== "ready_for_verification";
    this.goal.consecutiveStalls = stalled ? this.goal.consecutiveStalls + 1 : 0;
    iteration.phase = "done";
    iteration.endedAt = nowIso();
    await this.persist();

    if (this.goal.consecutiveStalls >= this.goal.config.maxStallIterations) {
      this.goal.status = "needs_attention";
      this.goal.statusReason = `Stalled for ${this.goal.consecutiveStalls} consecutive iterations without progress.`;
      await this.persist();
      this.notify("Goal stalled", this.goal.statusReason);
      return "done";
    }
    return "continue";
  }

  private async runSingleIteration(iterationIndex: number): Promise<"continue" | "done"> {
    const lastIteration = this.goal.iterations[this.goal.iterations.length - 1];
    const pendingSteering = this.goal.steering.filter((n) => n.consumedAtIteration === undefined);
    const cumulativeDiffStat =
      this.goal.baseSha && (await isGitRepo(this.goal.workDir))
        ? await diffStatBetween(this.goal.workDir, this.goal.baseSha)
        : "";

    const iteration: GoalIteration = {
      index: iterationIndex,
      startedAt: nowIso(),
      phase: "working",
      commandChecks: [],
    };
    this.goal.iterations.push(iteration);
    this.goal.status = "running";
    this.goal.statusReason = undefined;
    await this.persist();

    const prompt = buildWorkerPrompt({
      goal: this.goal,
      iterationIndex,
      pendingSteering,
      lastIteration,
      cumulativeDiffStat,
    });

    const beforeSha = await headSha(this.goal.workDir);
    let workerId: string | null = null;
    try {
      workerId = await this.spawnGoalAgent({
        role: "worker",
        spec: this.goal.config.workerAgent,
        title: `Goal Worker #${iterationIndex} · ${this.goal.title}`,
        iterationIndex,
      });
      iteration.workerAgentId = workerId;
      await this.persist();
      this.deps.board.openWorker(workerId, this.goal.id);

      const turn = await this.runAgentTurn(workerId, prompt, this.goal.config.iterationTimeoutSec);
      const checkpoint = this.deps.board.takeCheckpoint(workerId);
      for (const note of pendingSteering) {
        note.consumedAtIteration = iterationIndex;
      }

      if (this.stopRequested) {
        iteration.phase = "stopped";
        iteration.endedAt = nowIso();
        return "done";
      }

      if (turn.permissionBlocked) {
        iteration.phase = "failed";
        iteration.error = "Worker stopped at a permission prompt.";
        iteration.endedAt = nowIso();
        this.goal.status = "needs_attention";
        this.goal.statusReason = "Worker hit a permission prompt — review and resume or steer.";
        await this.persist();
        this.notify("Goal needs attention", this.goal.statusReason);
        return "done";
      }

      const fallbackSummary = turn.timedOut
        ? "Worker hit the iteration timeout before calling goal_checkpoint."
        : turn.output.slice(0, 600) || "Worker finished without calling goal_checkpoint.";
      const effectiveCheckpoint: GoalCheckpoint = checkpoint ?? {
        summary: fallbackSummary,
        status: "continue",
        completedCriteria: [],
        blockers: [],
        nextStep: "Continue from current workspace state and call goal_checkpoint when done.",
        filesTouched: [],
      };
      iteration.checkpoint = effectiveCheckpoint;

      const criteriaAdvanced = applyCheckpointToCriteria(this.goal, effectiveCheckpoint);
      const madeRepoChanges = await this.captureWorkspaceProgress(iteration, beforeSha);
      return await this.evaluateIterationOutcome(
        iteration,
        effectiveCheckpoint,
        madeRepoChanges,
        criteriaAdvanced,
      );
    } catch (error) {
      if (workerId) this.deps.board.discardWorker(workerId);
      iteration.phase = "failed";
      iteration.error = error instanceof Error ? error.message : String(error);
      iteration.endedAt = nowIso();
      this.goal.status = "failed";
      this.goal.statusReason = iteration.error;
      this.goal.endedAt = nowIso();
      await this.persist();
      this.notify("Goal failed", iteration.error);
      return "done";
    }
  }

  private async loop(): Promise<void> {
    if (!this.goal.startedAt) {
      this.goal.startedAt = nowIso();
    }
    const deadlineMs = Date.now() + this.goal.config.maxWallClockMin * 60_000;

    while (!this.stopRequested && !this.pauseRequested) {
      const nextIndex = this.goal.iterations.length + 1;
      if (nextIndex > this.goal.config.maxIterations) {
        this.goal.status = "needs_attention";
        this.goal.statusReason = `Reached max iterations (${this.goal.config.maxIterations}) without verification approval.`;
        await this.persist();
        this.notify("Goal reached iteration budget", this.goal.title);
        return;
      }
      if (Date.now() >= deadlineMs) {
        this.goal.status = "needs_attention";
        this.goal.statusReason = `Reached wall-clock limit (${this.goal.config.maxWallClockMin} min).`;
        await this.persist();
        this.notify("Goal reached time budget", this.goal.title);
        return;
      }

      const outcome = await this.runSingleIteration(nextIndex);
      if (outcome === "done") return;
    }

    if (this.stopRequested) {
      this.goal.status = "stopped";
      this.goal.statusReason = "Stopped by user.";
      this.goal.endedAt = nowIso();
      await this.persist();
    } else if (this.pauseRequested) {
      this.goal.status = "paused";
      this.goal.statusReason = "Paused by user.";
      await this.persist();
    }
  }

  private notify(title: string, body: string): void {
    this.deps.notifyUser?.({ title, body, goalId: this.goal.id });
  }
}
