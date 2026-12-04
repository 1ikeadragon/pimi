import type { PimiApi } from "@pimi/plugin/server";
import { git } from "./git.js";

type Handle = Awaited<ReturnType<PimiApi["workspaces"]["create"]>>;
type AgentHandle = Awaited<ReturnType<Handle["agents"]["create"]>>;
type RunResult = Awaited<ReturnType<AgentHandle["run"]>>;

export interface SpawnedAgent {
  workspace: Handle;
  agent: AgentHandle | null;
  /** The directory of the new worktree. */
  directory: string;
  /** The branch the worktree actually got; the daemon may rename it to stay unique. */
  branch: string;
}

export interface SpawnOptions {
  pimi: PimiApi;
  repoRoot: string;
  /** Commit the worktree is cut from. */
  baseSha: string;
  branchName: string;
  title: string;
  /** Omit to get a worktree with no agent, for evaluating the baseline. */
  agent?: { provider: string; modeId?: string; labels: Record<string, string> };
}

/**
 * A background worktree off `baseSha`. The daemon takes the base from `refName`, and a raw commit
 * sha resolves there; `baseBranch` would only be a fallback default-branch hint.
 */
export async function spawnWorktree(options: SpawnOptions): Promise<SpawnedAgent> {
  const workspace = await options.pimi.workspaces.create({
    source: {
      kind: "worktree",
      cwd: options.repoRoot,
      action: "branch-off",
      refName: options.baseSha,
      branchName: options.branchName,
    },
    background: true,
    title: options.title,
  });
  try {
    const directory = workspace.directory;
    if (!directory) throw new Error(`Workspace ${workspace.id} has no directory`);
    const branch = await git(directory, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const head = await git(directory, ["rev-parse", "HEAD"]);
    if (head !== options.baseSha) {
      throw new Error(`Worktree ${directory} starts at ${head}, expected ${options.baseSha}`);
    }
    if (!options.agent) return { workspace, agent: null, directory, branch };
    const agent = await workspace.agents.create({
      config: {
        provider: options.agent.provider,
        ...(options.agent.modeId ? { modeId: options.agent.modeId } : {}),
      },
      labels: options.agent.labels,
      title: options.title,
      background: true,
    });
    return { workspace, agent, directory, branch };
  } catch (error) {
    await workspace.archive().catch(() => undefined);
    throw error;
  }
}

/** Rejects when `signal` aborts. The pending promise is left to finish on its own. */
export async function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new Error("Run stopped");
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error("Run stopped"));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export type TurnOutcome =
  | { ok: true; usd: number; lastMessage: string | null }
  | { ok: false; reason: string; usd: number };

/**
 * Tracks cost per agent. A session-scoped usage report is a running total, so only its growth
 * counts; a turn or request report is that turn's own cost.
 */
export class UsageMeter {
  private readonly sessionTotals = new Map<string, number>();

  cost(agentId: string, result: RunResult, fallback: AgentHandle["lastUsage"]): number {
    const usage = result.final?.lastUsage ?? fallback;
    if (!usage) return 0;
    const reported =
      usage.totalCostUsd ??
      (usage.modelCosts ? usage.modelCosts.reduce((sum, entry) => sum + entry.usd, 0) : 0);
    if (usage.reportScope !== "session") return reported;
    const previous = this.sessionTotals.get(agentId) ?? 0;
    this.sessionTotals.set(agentId, reported);
    return Math.max(0, reported - previous);
  }
}

/** One agent turn. A permission request, an error, or a timeout is a failed turn. */
function failureReason(result: { status: string; error?: string | null }): string {
  if (result.status === "permission") return "The agent asked for a permission nobody can answer";
  if (result.status === "timeout") return "The agent turn timed out";
  return `The agent failed: ${result.error ?? "unknown error"}`;
}

export async function runTurn(options: {
  agent: AgentHandle;
  prompt: string;
  timeoutMs: number;
  signal: AbortSignal;
  meter: UsageMeter;
}): Promise<TurnOutcome> {
  let result: RunResult;
  try {
    result = await raceAbort(
      options.agent.run(options.prompt, { timeoutMs: options.timeoutMs }),
      options.signal,
    );
  } catch (error) {
    await options.agent.reload().catch(() => undefined);
    throw error;
  }
  const usd = options.meter.cost(options.agent.id, result, options.agent.lastUsage);
  if (result.status === "idle") return { ok: true, usd, lastMessage: result.lastMessage };
  if (result.status === "timeout" || result.status === "permission") {
    await options.agent.reload().catch(() => undefined);
  }
  return { ok: false, reason: failureReason(result), usd };
}
