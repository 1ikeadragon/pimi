import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { PimiApi } from "@pimi/client";
import {
  BASELINE_ID,
  type Attempt,
  type CandidateNode,
  type CandidatePhase,
  type Generation,
  type Hypothesis,
  type Note,
  type RunState,
  type Scalar,
  type Score,
  type Spend,
} from "../shared/contracts.js";
import { archiveSummary } from "./archive.js";
import {
  runTurn,
  spawnWorktree,
  UsageMeter,
  type SpawnedAgent,
  type TurnOutcome,
} from "./agents.js";
import { assertEvaluatorIntact, evaluateOnce, EvaluatorDriftError } from "./evaluator.js";
import { changedPaths, firstUnderPrefix, git, gitSucceeds, headOf } from "./git.js";
import {
  executorFeedback,
  executorPrompt,
  formatArchive,
  researcherPrompt,
  researcherReminder,
  type PromptContext,
} from "./prompts.js";
import type { LiveHub } from "./progress.js";
import { runShell } from "./shell.js";
import { compare, scoreOf, signedGain, type Comparison } from "./stats.js";
import type { RunStore } from "./store.js";
import { confidenceText, displayNumber } from "../shared/number.js";

/** One agent turn may run this long, or less when the minutes budget is nearly spent. */
const TURN_TIMEOUT_MS = 30 * 60_000;
const NOTE_PROMPT_LIMIT = 30;
const PLAN_RETRIES = 1;

class BudgetStop extends Error {}
class RunStopped extends Error {
  constructor() {
    super("Run stopped");
  }
}

export interface ControllerDeps {
  pimi: PimiApi;
  store: RunStore;
  live: LiveHub;
  /** Called after every state change so the list topic can be published. */
  changed(state: RunState): void;
}

export interface PlanInput {
  reasoning: string;
  hypotheses: {
    title: string;
    rationale: string;
    parent: string;
    instructions: string;
    evidence: { kind: "path" | "candidate" | "note"; ref: string; why: string }[];
  }[];
}

export type PlanResult = { ok: true } | { ok: false; problems: string[] };

/** A fresh candidate node. `status` is pending and `phase` queued until the controller moves it. */
export function newNode(
  init: Pick<CandidateNode, "id" | "parentId" | "parentSha" | "generation" | "sha" | "hypothesis">,
  status: CandidateNode["status"] = "pending",
): CandidateNode {
  return {
    ...init,
    branch: null,
    status,
    attempts: [],
    score: null,
    gain: null,
    confidence: null,
    agentId: null,
    spawns: 0,
    failure: null,
    phase: status === "pending" ? "queued" : null,
    phaseAt: status === "pending" ? Date.now() : null,
    attempt: null,
    startedAt: null,
    finishedAt: null,
    spent: { turns: 0, usd: 0 },
    params: {},
    noise: null,
    verdict: null,
    evalMs: null,
  };
}

function metricsLine(metrics: Record<string, number>, start: Record<string, number>): string {
  return Object.entries(metrics)
    .slice(0, 12)
    .map(([name, value]) => {
      const before = start[name];
      return `${name} ${num(value)}${before === undefined ? "" : ` (start ${num(before)})`}`;
    })
    .join(", ");
}

function num(value: number): string {
  return displayNumber(value, 4);
}

interface AttemptOutcome {
  attempt: Attempt;
  /** Mean milliseconds per evaluation repeat; null when the attempt was not evaluated. */
  repeatMs: number | null;
  /** Text fed back to the executor when the attempt did not win. */
  tail: string;
  gain: number | null;
}

type Evaluation =
  | {
      ok: true;
      score: Score;
      summary: string | null;
      params: Record<string, Scalar>;
      repeatMs: number;
    }
  | { ok: false; reason: string; tail: string };

export class RunController {
  readonly abort = new AbortController();
  readonly done: Promise<void>;
  private readonly meter = new UsageMeter();
  private readonly reports = new Map<string, string>();
  private interruptTo: "paused" | "stopped" | null = null;
  private resolveDone: () => void = () => {};
  private segmentStart = Date.now();
  private lastNoteAt = 0;
  private readonly baseActiveMs: number;

  constructor(
    readonly state: RunState,
    private readonly deps: ControllerDeps,
    private readonly release: (controller: RunController) => void,
  ) {
    this.baseActiveMs = state.spent.activeMs;
    this.done = new Promise((resolve) => {
      this.resolveDone = resolve;
    });
  }

  private get config() {
    return this.state.config;
  }

  /** Marks the run running, resets work a restart left half done, and starts the loop. */
  async start(): Promise<void> {
    const stale = this.resetUnfinishedWork();
    await this.releaseStale(stale);
    this.state.status = "running";
    this.state.reason = null;
    await this.persist();
    void this.loop();
  }

  /** Stops agents and evaluations, then settles the run as paused or stopped. */
  interrupt(to: "paused" | "stopped"): Promise<void> {
    this.interruptTo = to;
    this.abort.abort();
    return this.done;
  }

  // ---- state helpers ----

  private elapsedMs(): number {
    return this.baseActiveMs + (Date.now() - this.segmentStart);
  }

  private async persist(): Promise<void> {
    this.state.updatedAt = Date.now();
    this.state.spent.activeMs = this.elapsedMs();
    this.state.spent.at = this.state.status === "running" ? Date.now() : null;
    await this.deps.store.save(this.state);
    this.deps.changed(this.state);
  }

  private async note(
    kind: Note["kind"],
    text: string,
    candidateId: string | null = null,
    generation: number | null = null,
  ): Promise<void> {
    // `at` is the log's paging cursor, so it never repeats.
    this.lastNoteAt = Math.max(Date.now(), this.lastNoteAt + 1);
    await this.deps.store.appendNote(this.state.id, {
      at: this.lastNoteAt,
      kind,
      text,
      candidateId,
      generation,
    });
    this.state.updatedAt = Date.now();
    this.deps.changed(this.state);
  }

  private throwIfStopped(): void {
    if (this.abort.signal.aborted) throw new RunStopped();
  }

  private budgetReason(): string | null {
    const { maxAgentTurns, maxCostUsd, maxMinutes } = this.config.budget;
    if (maxAgentTurns !== undefined && this.state.spent.turns >= maxAgentTurns) {
      return `agent turn budget of ${maxAgentTurns} used`;
    }
    if (maxCostUsd !== undefined && this.state.spent.usd >= maxCostUsd) {
      return `cost budget of $${maxCostUsd} used`;
    }
    if (maxMinutes !== undefined && this.elapsedMs() >= maxMinutes * 60_000) {
      return `time budget of ${maxMinutes} minutes used`;
    }
    return null;
  }

  private turnTimeoutMs(): number {
    const { maxMinutes } = this.config.budget;
    if (maxMinutes === undefined) return TURN_TIMEOUT_MS;
    const remaining = maxMinutes * 60_000 - this.elapsedMs();
    return Math.max(60_000, Math.min(TURN_TIMEOUT_MS, remaining));
  }

  /** Resets unfinished work and returns the branches its agents were on, planner branches flagged for deletion. */
  private resetUnfinishedWork(): { branch: string; deleteBranch: boolean }[] {
    const stale: { branch: string; deleteBranch: boolean }[] = [];
    // The baseline branch name is fixed, so a half-done baseline must give its branch back. Its
    // worktree can exist before `branch` was saved, so release the name whether or not it was.
    const baseline = this.state.nodes[BASELINE_ID]!;
    if (!baseline.score) {
      stale.push({ branch: `autoresearch/${this.state.id}/baseline`, deleteBranch: true });
      baseline.branch = null;
    }
    for (const generation of this.state.generations) {
      if (generation.status === "committed") continue;
      if (generation.status === "planning" && !generation.plan && generation.spawns > 0) {
        const base = `autoresearch/${this.state.id}/plan-g${generation.n}`;
        const last = generation.spawns - 1;
        stale.push({ branch: last === 0 ? base : `${base}-r${last}`, deleteBranch: true });
      }
      if (generation.status === "executing") {
        for (const id of generation.candidateIds) {
          const node = this.state.nodes[id]!;
          if (node.status !== "pending" && node.status !== "running") continue;
          // Keep `spawns` and `branch`: the next agent must not reuse a branch name.
          const { spawns, branch } = node;
          if (branch) stale.push({ branch, deleteBranch: false });
          Object.assign(node, newNode(node), { spawns, branch });
        }
      }
    }
    return stale;
  }

  /**
   * Archives worktrees a previous daemon process left on these branches. That process died
   * before its own cleanup ran, and a left worktree blocks deleting the run's branches.
   * After a pause in the same process the cleanup already ran and nothing is checked out.
   */
  private async releaseStale(stale: { branch: string; deleteBranch: boolean }[]): Promise<void> {
    if (stale.length === 0) return;
    const listing = await git(this.state.repoRoot, ["worktree", "list", "--porcelain"]);
    const byBranch = new Map<string, string>();
    for (const block of listing.split("\n\n")) {
      const worktree = /^worktree (.+)$/m.exec(block)?.[1];
      const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
      if (worktree && branch) byBranch.set(branch, worktree);
    }
    for (const { branch, deleteBranch } of stale) {
      const directory = byBranch.get(branch);
      try {
        const workspaceId = directory ? await this.workspaceAt(directory) : null;
        if (workspaceId) {
          const result = await this.deps.pimi.workspaces.archive(workspaceId);
          if (result.error) throw new Error(result.error);
        }
        const exists = await gitSucceeds(this.state.repoRoot, [
          "show-ref",
          "--verify",
          "--quiet",
          `refs/heads/${branch}`,
        ]);
        if (deleteBranch && exists) await git(this.state.repoRoot, ["branch", "-D", branch]);
      } catch (error) {
        await this.note("system", `Cleanup of ${directory ?? branch} failed: ${String(error)}`);
      }
    }
  }

  // ---- the loop ----

  private async loop(): Promise<void> {
    try {
      await this.ensureBaseline();
      for (;;) {
        this.throwIfStopped();
        let generation = this.state.generations.at(-1);
        if (!generation || generation.status === "committed") {
          if (this.state.generations.length >= this.config.generations) {
            await this.complete("all generations ran");
            return;
          }
          const budget = this.budgetReason();
          if (budget) throw new BudgetStop(budget);
          generation = this.newGeneration();
          this.state.generations.push(generation);
          await this.persist();
        }
        if (generation.status === "planning") await this.plan(generation);
        if (generation.status === "executing") await this.execute(generation);
        if (generation.status === "evaluated") await this.commit(generation);
      }
    } catch (error) {
      await this.settle(error);
    } finally {
      this.release(this);
      this.resolveDone();
    }
  }

  private async settle(error: unknown): Promise<void> {
    if (error instanceof BudgetStop) {
      await this.complete(error.message, "budget");
      return;
    }
    if (this.abort.signal.aborted) {
      this.state.status = this.interruptTo ?? "stopped";
      this.state.reason = this.interruptTo === "paused" ? "paused by user" : "stopped by user";
      await this.persist();
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    this.state.status = "failed";
    this.state.reason = message;
    await this.note("system", `Run failed: ${message}`);
    await this.persist();
  }

  private async complete(reason: string, kind: Note["kind"] = "system"): Promise<void> {
    this.state.status = "completed";
    this.state.reason = reason;
    await this.note(kind, `Run completed: ${reason}`);
    await this.persist();
  }

  private newGeneration(): Generation {
    return {
      n: this.state.generations.length + 1,
      status: "planning",
      plan: null,
      candidateIds: [],
      promotedId: null,
      incumbentMean: null,
      bestMean: null,
      researcherAgentId: null,
      spawns: 0,
      reasoning: null,
      startedAt: Date.now(),
      finishedAt: null,
      spent: { turns: 0, usd: 0 },
    };
  }

  // ---- baseline ----

  private async ensureBaseline(): Promise<void> {
    const baseline = this.state.nodes[BASELINE_ID]!;
    if (baseline.score) return;
    baseline.status = "running";
    baseline.phase = "evaluating";
    baseline.phaseAt = Date.now();
    baseline.attempt = 1;
    baseline.startedAt = Date.now();
    await this.persist();
    const spawned = await spawnWorktree({
      pimi: this.deps.pimi,
      repoRoot: this.state.repoRoot,
      baseSha: this.state.baselineSha,
      branchName: `autoresearch/${this.state.id}/baseline`,
      title: `${this.config.name}: baseline`,
    });
    baseline.branch = spawned.branch;
    try {
      await this.prepareWorktree(spawned.directory);
      const evaluation = await this.evaluate(baseline, spawned.directory, 1);
      if (!evaluation.ok) throw new Error(`The baseline evaluation failed: ${evaluation.reason}`);
      baseline.score = evaluation.score;
      baseline.params = evaluation.params;
      baseline.evalMs = evaluation.repeatMs;
      baseline.status = "evaluated";
      baseline.phase = null;
      baseline.phaseAt = null;
      baseline.attempt = null;
      baseline.finishedAt = Date.now();
      await this.note(
        "system",
        `Baseline: ${evaluation.score.mean} (stdev ${displayNumber(evaluation.score.stdev, 4)}, ${evaluation.score.values.length} repeats)`,
      );
      await this.persist();
    } finally {
      await this.archive(spawned, null);
    }
  }

  // ---- planning ----

  private async plan(generation: Generation): Promise<void> {
    if (!generation.plan) {
      const incumbent = this.state.nodes[this.state.incumbentId]!;
      const branchBase = `autoresearch/${this.state.id}/plan-g${generation.n}`;
      const branchName =
        generation.spawns === 0 ? branchBase : `${branchBase}-r${generation.spawns}`;
      generation.spawns += 1;
      const budget = this.budgetReason();
      if (budget) throw new BudgetStop(budget);
      const spawned = await spawnWorktree({
        pimi: this.deps.pimi,
        repoRoot: this.state.repoRoot,
        baseSha: incumbent.sha!,
        branchName,
        title: `${this.config.name}: plan generation ${generation.n}`,
        agent: {
          provider: this.config.researcher.provider,
          modeId: this.config.researcher.modeId!,
          labels: {
            "autoresearch/run": this.state.id,
            "autoresearch/role": "researcher",
            "autoresearch/generation": String(generation.n),
          },
        },
      });
      generation.researcherAgentId = spawned.agent!.id;
      await this.persist();
      try {
        const context = await this.promptContext();
        let prompt = researcherPrompt({
          goal: context.goal,
          direction: context.direction,
          evaluatorCommand: context.evaluatorCommand,
          repeats: context.repeats,
          protectedPaths: context.protectedPaths,
          generation: generation.n,
          generations: this.config.generations,
          candidatesPerGeneration: this.config.candidatesPerGeneration,
          archive: formatArchive(context.archive),
          notes: context.notes.map((note) => `- ${note}`).join("\n"),
          incumbentId: this.state.incumbentId,
        });
        for (let round = 0; round <= PLAN_RETRIES && !generation.plan; round++) {
          const turn = await this.turn(spawned.agent!, prompt, generation.spent);
          if (!turn.ok)
            throw new Error(`The researcher failed in generation ${generation.n}: ${turn.reason}`);
          prompt = researcherReminder;
        }
        if (!generation.plan) {
          throw new Error(
            `The researcher did not submit a valid plan in generation ${generation.n}`,
          );
        }
      } finally {
        await this.archive(spawned, branchName);
      }
    }
    const plan = generation.plan!;
    generation.candidateIds = plan.map((hypothesis, index) => {
      const parent = this.state.nodes[hypothesis.parent]!;
      const id = `c${generation.n}-${index + 1}`;
      this.state.nodes[id] = newNode({
        id,
        parentId: parent.id,
        parentSha: parent.sha!,
        generation: generation.n,
        sha: null,
        hypothesis,
      });
      return id;
    });
    generation.status = "executing";
    await this.persist();
  }

  /** Validates and stores the researcher's plan. Called by the plan tool while the turn runs. */
  async submitPlan(generationNumber: number, input: PlanInput): Promise<PlanResult> {
    const generation = this.state.generations.find((entry) => entry.n === generationNumber);
    if (!generation || generation.status !== "planning") {
      return { ok: false, problems: ["This generation is no longer planning."] };
    }
    const problems: string[] = [];
    const max = this.config.candidatesPerGeneration;
    if (input.reasoning.trim() === "") problems.push("Give your reasoning for this plan.");
    if (input.hypotheses.length === 0) problems.push("Submit at least one hypothesis.");
    if (input.hypotheses.length > max) {
      problems.push(
        `You submitted ${input.hypotheses.length} hypotheses; at most ${max} are allowed. Resubmit with ${max} or fewer.`,
      );
    }
    const resolved: Hypothesis[] = [];
    for (const [index, hypothesis] of input.hypotheses.entries()) {
      const label = `Hypothesis ${index + 1} ("${hypothesis.title}")`;
      const parentId = hypothesis.parent === "best" ? this.state.incumbentId : hypothesis.parent;
      const parent = this.state.nodes[parentId];
      const usable = parent && parent.score !== null && parent.sha !== null;
      if (!usable) {
        problems.push(
          `${label}: parent "${hypothesis.parent}" is not "baseline", "best", or an evaluated candidate.`,
        );
      }
      if (hypothesis.evidence.length === 0)
        problems.push(`${label}: give at least one evidence item.`);
      for (const item of hypothesis.evidence) {
        if (item.kind === "path") {
          if (!usable) continue;
          const exists = await gitSucceeds(this.state.repoRoot, [
            "cat-file",
            "-e",
            `${parent.sha}:${item.ref}`,
          ]);
          if (!exists)
            problems.push(`${label}: path "${item.ref}" does not exist in parent ${parent.id}.`);
        } else if (item.kind === "candidate") {
          if (!this.state.nodes[item.ref])
            problems.push(`${label}: candidate "${item.ref}" does not exist.`);
        } else if (item.ref.trim() === "") {
          problems.push(`${label}: a note needs text in "ref".`);
        }
      }
      resolved.push({ ...hypothesis, parent: parentId });
    }
    if (problems.length > 0) return { ok: false, problems };
    generation.plan = resolved;
    generation.reasoning = input.reasoning.trim();
    await this.persist();
    await this.note(
      "researcher",
      [
        `Reasoning: ${generation.reasoning}`,
        ...resolved.map((hypothesis) => `${hypothesis.title}: ${hypothesis.rationale}`),
      ].join("\n"),
      null,
      generation.n,
    );
    return { ok: true };
  }

  // ---- executing ----

  private async execute(generation: Generation): Promise<void> {
    const queue = generation.candidateIds.filter(
      (id) => this.state.nodes[id]!.status === "pending",
    );
    let fatal: unknown = null;
    const worker = async () => {
      for (;;) {
        const id = queue.shift();
        if (id === undefined || fatal || this.abort.signal.aborted) return;
        try {
          await this.runCandidate(id);
        } catch (error) {
          fatal ??= error;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(this.config.parallelism, queue.length) }, worker),
    );
    if (fatal) throw fatal;
    this.throwIfStopped();
    const candidates = generation.candidateIds.map((id) => this.state.nodes[id]!);
    if (candidates.every((node) => node.status === "failed")) {
      // Candidates skipped for budget end the run as completed, not failed.
      const budget = this.budgetReason();
      if (budget) throw new BudgetStop(budget);
      const reason = candidates[0]?.failure ?? "unknown";
      throw new Error(`Every candidate of generation ${generation.n} failed. First: ${reason}`);
    }
    generation.status = "evaluated";
    await this.persist();
  }

  private async runCandidate(id: string): Promise<void> {
    const node = this.state.nodes[id]!;
    const budget = this.budgetReason();
    if (budget) {
      node.status = "failed";
      node.failure = `Skipped: ${budget}`;
      node.phase = null;
      node.phaseAt = null;
      node.finishedAt = Date.now();
      await this.note("budget", `${id} skipped: ${budget}`, id, node.generation);
      await this.persist();
      return;
    }
    const hypothesis = node.hypothesis!;
    node.status = "running";
    node.phase = "implementing";
    node.phaseAt = Date.now();
    node.attempt = 1;
    node.startedAt = Date.now();
    node.attempts = [];
    node.failure = null;
    const branchName =
      node.spawns === 0
        ? `autoresearch/${this.state.id}/${id}`
        : `autoresearch/${this.state.id}/${id}-r${node.spawns}`;
    node.spawns += 1;
    await this.persist();
    let spawned: SpawnedAgent | null = null;
    let bestSha: string | null = null;
    try {
      spawned = await spawnWorktree({
        pimi: this.deps.pimi,
        repoRoot: this.state.repoRoot,
        baseSha: node.parentSha,
        branchName,
        title: `${this.config.name}: ${id} ${hypothesis.title}`,
        agent: {
          provider: this.config.executor.provider,
          modeId: this.config.executor.modeId!,
          labels: {
            "autoresearch/run": this.state.id,
            "autoresearch/role": "executor",
            "autoresearch/candidate": id,
          },
        },
      });
      node.agentId = spawned.agent!.id;
      node.branch = spawned.branch;
      await this.persist();
      await this.prepareWorktree(spawned.directory);
      bestSha = await this.attempts(node, spawned);
    } catch (error) {
      if (error instanceof EvaluatorDriftError || this.abort.signal.aborted) throw error;
      node.status = "failed";
      node.failure = error instanceof Error ? error.message : String(error);
      await this.note("system", `${id} failed: ${node.failure}`, id, node.generation);
    } finally {
      if (spawned) await this.archive(spawned, null);
    }
    if (spawned && bestSha && node.branch) {
      // Later attempts may have moved the branch past the best commit; put its tip on the best one.
      try {
        await git(this.state.repoRoot, ["branch", "-f", node.branch, bestSha]);
      } catch (error) {
        await this.note(
          "system",
          `Could not reset ${node.branch} to ${bestSha}: ${String(error)}`,
          id,
        );
      }
    }
    node.phase = null;
    node.phaseAt = null;
    node.attempt = null;
    node.finishedAt = Date.now();
    await this.persist();
  }

  private async setPhase(
    node: CandidateNode,
    phase: CandidatePhase,
    attempt: number,
  ): Promise<void> {
    if (node.phase === phase && node.attempt === attempt) return;
    node.phase = phase;
    node.phaseAt = Date.now();
    node.attempt = attempt;
    await this.persist();
  }

  /** Runs the attempt loop and settles the node. Returns the sha of the kept commit, if any. */
  private async attempts(node: CandidateNode, spawned: SpawnedAgent): Promise<string | null> {
    const parent = this.state.nodes[node.parentId!]!;
    const hypothesis = node.hypothesis!;
    const max = this.config.attemptsPerCandidate;
    const outcomes: AttemptOutcome[] = [];
    let previousSha = node.parentSha;
    const context = await this.promptContext();
    const parentScore = parent.score!;
    const start = parentScore.metrics;
    let prompt = executorPrompt({
      goal: context.goal,
      direction: context.direction,
      evaluatorCommand: context.evaluatorCommand,
      repeats: context.repeats,
      protectedPaths: context.protectedPaths,
      checks: this.config.checks.map((check) => check.command),
      hypothesis: {
        title: hypothesis.title,
        rationale: hypothesis.rationale,
        instructions: hypothesis.instructions,
      },
      parentScore: formatScore(parentScore.mean, parentScore.stdev),
    });
    for (let n = 1; n <= max; n++) {
      const stopped = n > 1 ? this.budgetReason() : null;
      if (stopped) {
        await this.note(
          "budget",
          `${node.id} got no attempt ${n}: ${stopped}`,
          node.id,
          node.generation,
        );
        break;
      }
      const outcome = await this.attempt(node, spawned, n, prompt, previousSha);
      outcomes.push(outcome);
      node.attempts.push(outcome.attempt);
      await this.note("evaluation", attemptNote(node.id, outcome), node.id, node.generation);
      if (outcome.attempt.sha) previousSha = outcome.attempt.sha;
      await this.persist();
      if (outcome.gain !== null && outcome.gain > 0) break;
      const score = outcome.attempt.score;
      prompt = executorFeedback({
        attempt: n,
        attemptsLeft: max - n,
        outcome: score
          ? `Scored ${formatScore(
              score.mean,
              score.stdev,
            )}; the starting point scored ${formatScore(parentScore.mean, parentScore.stdev)}.${
              Object.keys(score.metrics).length > 0
                ? `\nMetrics: ${metricsLine(score.metrics, start)}`
                : ""
            }`
          : `Not scored: ${outcome.attempt.reason ?? "unknown failure"}.`,
        checkOutput: outcome.tail,
        evaluatorSummary: outcome.attempt.summary ?? undefined,
      });
    }
    const evaluated = outcomes.filter((entry) => entry.attempt.outcome === "evaluated");
    if (evaluated.length > 0) {
      const best = evaluated.reduce((a, b) => (b.gain! > a.gain! ? b : a));
      node.sha = best.attempt.sha;
      node.score = best.attempt.score;
      node.params = best.attempt.params;
      node.evalMs = best.repeatMs;
      node.status = "evaluated";
      return node.sha;
    }
    const last = outcomes.at(-1);
    node.status = outcomes.some((entry) => entry.attempt.outcome === "invalid")
      ? "invalid"
      : "failed";
    node.failure = last?.attempt.reason ?? "No attempt ran";
    return null;
  }

  private async attempt(
    node: CandidateNode,
    spawned: SpawnedAgent,
    n: number,
    prompt: string,
    previousSha: string,
  ): Promise<AttemptOutcome> {
    const parent = this.state.nodes[node.parentId!]!;
    const startedAt = Date.now();
    const turnSpent: Spend = { turns: 0, usd: 0 };
    let agentEnd: number | null = null;
    const record = (
      outcome: Attempt["outcome"],
      reason: string | null,
      extra: Partial<Attempt> = {},
      tail = "",
      repeatMs: number | null = null,
    ): AttemptOutcome => {
      const finishedAt = Date.now();
      const attempt: Attempt = {
        n,
        sha: null,
        outcome,
        reason,
        score: null,
        summary: null,
        report: this.reports.get(node.id) ?? null,
        startedAt,
        finishedAt,
        agentMs: (agentEnd ?? finishedAt) - startedAt,
        evalMs: agentEnd === null ? 0 : finishedAt - agentEnd,
        spent: turnSpent,
        params: {},
        ...extra,
      };
      this.reports.delete(node.id);
      const gain = attempt.score
        ? signedGain(this.config.evaluator.direction, attempt.score, parent.score!)
        : null;
      return { attempt, tail, gain, repeatMs };
    };

    await this.setPhase(node, "implementing", n);
    const turn = await this.turn(spawned.agent!, prompt, node.spent, turnSpent);
    agentEnd = Date.now();
    if (!turn.ok) return record("failed", turn.reason);

    const worktree = spawned.directory;
    if (this.config.checks.length > 0) await this.setPhase(node, "checking", n);
    for (const check of this.config.checks) {
      const result = await runShell({
        command: check.command,
        cwd: worktree,
        env: { PIMI_CANDIDATE: worktree },
        timeoutMs: this.config.evaluator.timeoutSec * 1000,
        signal: this.abort.signal,
      });
      this.throwIfStopped();
      if (result.exitCode !== 0 || result.timedOut) {
        const how = result.timedOut ? "timed out" : `exited with code ${result.exitCode}`;
        return record(
          "failed",
          `Check "${check.name}" ${how}`,
          {},
          `${result.stdoutTail}\n${result.stderrTail}`.trim(),
        );
      }
    }

    await git(worktree, ["add", "-A", ...this.commitPathspec()]);
    if ((await git(worktree, ["diff", "--cached", "--name-only"])) !== "") {
      try {
        await git(worktree, [
          "-c",
          "user.name=Pimi autoresearch",
          "-c",
          "user.email=autoresearch@pimi.local",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "-m",
          `autoresearch ${node.id} attempt ${n}`,
        ]);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return record("failed", "The commit failed; a git hook may have rejected it", {}, message);
      }
    }
    const sha = await headOf(worktree);
    if (sha === previousSha) return record("failed", "The attempt changed no files");

    const touched = firstUnderPrefix(await changedPaths(worktree, node.parentSha, sha), [
      ...this.config.protectedPaths,
      ...this.config.evaluator.files,
    ]);
    if (touched) return record("invalid", `Changed protected path ${touched}`, { sha });

    await this.copyInputs(worktree);
    const evaluation = await this.evaluate(node, worktree, n);
    this.throwIfStopped();
    if (!evaluation.ok) {
      return record("invalid", evaluation.reason, { sha }, evaluation.tail);
    }
    return record(
      "evaluated",
      null,
      { sha, score: evaluation.score, summary: evaluation.summary, params: evaluation.params },
      "",
      evaluation.repeatMs,
    );
  }

  /** Evaluates the checked-out commit `repeats` times. The first invalid repeat ends it. */
  private async evaluate(
    node: CandidateNode,
    worktree: string,
    attempt: number,
  ): Promise<Evaluation> {
    await this.setPhase(node, "evaluating", attempt);
    const { repeats } = this.config.evaluator;
    const parentEvalMs = node.parentId ? (this.state.nodes[node.parentId]?.evalMs ?? null) : null;
    const values: number[] = [];
    const metrics: Record<string, number>[] = [];
    let repeatTotal = 0;
    let summary: string | null = null;
    let params: Record<string, Scalar> = {};
    for (let repeat = 1; repeat <= repeats; repeat++) {
      const record = await evaluateOnce({
        command: this.config.evaluator.command,
        timeoutSec: this.config.evaluator.timeoutSec,
        worktree,
        evaluatorDirectory: this.deps.store.evaluatorDir(this.state.id),
        fingerprint: this.state.evaluatorFingerprint,
        scratchDirectory: this.deps.store.scratchDir(this.state.id),
        runId: this.state.id,
        candidateId: node.id,
        attempt,
        repeat,
        repeats,
        parentEvalMs,
        paths: this.deps.store.evalPaths(this.state.id, node.id, attempt, repeat),
        live: this.deps.live,
        signal: this.abort.signal,
      });
      await this.deps.store.writeEval(this.state.id, node.id, record);
      this.throwIfStopped();
      if (!record.valid || record.objective === null) {
        return {
          ok: false,
          reason: record.reason ?? "Evaluation was invalid",
          tail: `${record.stdoutTail}\n${record.stderrTail}`.trim(),
        };
      }
      values.push(record.objective);
      metrics.push(record.metrics);
      repeatTotal += record.finishedAt - record.startedAt;
      summary = record.summary;
      params = record.params;
    }
    return {
      ok: true,
      score: scoreOf(values, metrics),
      summary,
      params,
      repeatMs: repeatTotal / repeats,
    };
  }

  /** Copies declared inputs into the worktree. `commitPathspec` keeps them out of every commit. */
  private async prepareWorktree(worktree: string): Promise<void> {
    await assertEvaluatorIntact(
      this.deps.store.evaluatorDir(this.state.id),
      this.state.evaluatorFingerprint,
    );
    await this.copyInputs(worktree);
  }

  /** Replaces the worktree's inputs with fresh copies, so agent edits to them never reach a score. */
  private async copyInputs(worktree: string): Promise<void> {
    for (const input of this.config.inputs) {
      const target = path.join(worktree, input);
      await rm(target, { recursive: true, force: true });
      await mkdir(path.dirname(target), { recursive: true });
      await cp(path.join(this.state.repoRoot, input), target, { recursive: true });
    }
  }

  // Excluding by pathspec instead of info/exclude: a linked worktree shares info/exclude with
  // the user's main checkout.
  private commitPathspec(): string[] {
    return [
      "--",
      ".",
      ...this.config.inputs.map(
        (input) => `:(exclude,top)${input.replaceAll("\\", "/").replace(/\/+$/, "")}`,
      ),
    ];
  }

  private async turn(
    agent: NonNullable<SpawnedAgent["agent"]>,
    prompt: string,
    ...targets: Spend[]
  ): Promise<TurnOutcome> {
    this.state.spent.turns += 1;
    for (const target of targets) target.turns += 1;
    const outcome = await runTurn({
      agent,
      prompt,
      timeoutMs: this.turnTimeoutMs(),
      signal: this.abort.signal,
      meter: this.meter,
    });
    this.state.spent.usd += outcome.usd;
    for (const target of targets) target.usd += outcome.usd;
    return outcome;
  }

  /** Archives the workspace and optionally deletes its branch. A failure is recorded, not hidden. */
  private async archive(spawned: SpawnedAgent, deleteBranch: string | null): Promise<void> {
    try {
      const result = await spawned.workspace.archive();
      if (result.error) throw new Error(result.error);
      if (deleteBranch) await git(this.state.repoRoot, ["branch", "-D", deleteBranch]);
    } catch (error) {
      await this.note("system", `Cleanup of ${spawned.directory} failed: ${String(error)}`);
    }
  }

  /** The existing workspace record for `directory`. Opening by path would create a second record. */
  private async workspaceAt(directory: string): Promise<string | null> {
    let cursor: string | undefined;
    for (;;) {
      const page = await this.deps.pimi.workspaces.list({
        filter: { includeBackground: true },
        page: { limit: 200, ...(cursor ? { cursor } : {}) },
      });
      const match = page.entries.find((entry) => entry.workspaceDirectory === directory);
      if (match) return match.id;
      if (!page.pageInfo.hasMore || !page.pageInfo.nextCursor) return null;
      cursor = page.pageInfo.nextCursor;
    }
  }

  recordReport(candidateId: string, summary: string): void {
    this.reports.set(candidateId, summary);
    const node = this.state.nodes[candidateId];
    void this.note("executor", summary, candidateId, node?.generation ?? null);
  }

  // ---- committing ----

  private async commit(generation: Generation): Promise<void> {
    const baseline = this.state.nodes[BASELINE_ID]!.score!;
    const incumbent = this.state.nodes[this.state.incumbentId]!;
    const evaluated = generation.candidateIds
      .map((id) => this.state.nodes[id]!)
      .filter((node) => node.status === "evaluated" && node.score);
    let best: { node: CandidateNode; promote: boolean } | null = null;
    for (const node of evaluated) {
      const comparison = compare(this.config, baseline, incumbent.score!, node.score!);
      node.gain = comparison.gain;
      node.confidence = comparison.confidence;
      node.noise = comparison.noise;
      node.verdict = this.verdictOf(comparison);
      if (!best || comparison.gain > best.node.gain!) {
        best = { node, promote: comparison.promote };
      }
    }
    for (const node of evaluated) {
      if (node !== best?.node)
        node.verdict = `Not promoted: ${best!.node.id} gained more this generation.`;
    }
    generation.bestMean = best?.node.score!.mean ?? null;
    if (best?.promote) {
      best.node.status = "promoted";
      this.state.incumbentId = best.node.id;
      generation.promotedId = best.node.id;
      await this.note(
        "promotion",
        `${best.node.id} "${best.node.hypothesis?.title}" promoted: ${incumbent.score!.mean} to ${best.node.score!.mean} (confidence ${confidenceText(best.node.confidence ?? null)})`,
        best.node.id,
        generation.n,
      );
    } else {
      const reason = best
        ? `best candidate ${best.node.id} gained ${displayNumber(best.node.gain!, 4)}, which did not clear the noise rule`
        : "no candidate produced a score";
      await this.note(
        "system",
        `No promotion in generation ${generation.n}: ${reason}`,
        null,
        generation.n,
      );
    }
    generation.incumbentMean = this.state.nodes[this.state.incumbentId]!.score!.mean;
    generation.status = "committed";
    generation.finishedAt = Date.now();
    await this.persist();
  }

  /** One sentence for the candidate that gained most: why it was or was not promoted. */
  private verdictOf(comparison: Comparison): string {
    const { minGain, noiseFactor } = this.config;
    const gain = num(comparison.gain);
    const noiseBar = noiseFactor * comparison.noise;
    if (comparison.promote) {
      return `Promoted: gain ${gain} is above ${noiseFactor} x noise ${num(
        comparison.noise,
      )} and above minGain ${minGain}.`;
    }
    if (minGain > noiseBar) {
      return `Not promoted: gain ${gain} is not above minGain ${minGain}.`;
    }
    return `Not promoted: gain ${gain} is not above ${noiseFactor} x noise ${num(
      comparison.noise,
    )} (needs more than ${num(noiseBar)}).`;
  }

  // ---- prompts ----

  private async promptContext(): Promise<PromptContext> {
    const notes = await this.deps.store.readNotes(this.state.id, NOTE_PROMPT_LIMIT);
    return {
      goal: this.config.goal,
      evaluatorCommand: this.config.evaluator.command,
      repeats: this.config.evaluator.repeats,
      direction: this.config.evaluator.direction,
      protectedPaths: [...this.config.protectedPaths, ...this.config.evaluator.files],
      archive: archiveSummary(this.state),
      notes: notes.map(
        (entry) =>
          `${entry.kind}${entry.candidateId ? ` ${entry.candidateId}` : ""}: ${entry.text}`,
      ),
    };
  }
}

function attemptNote(id: string, outcome: AttemptOutcome): string {
  const { attempt } = outcome;
  const head = `${id} attempt ${attempt.n}`;
  if (!attempt.score) return `${head} ${attempt.outcome}: ${attempt.reason ?? "unknown reason"}`;
  const gain =
    outcome.gain === null
      ? ""
      : `, gain ${outcome.gain >= 0 ? "+" : ""}${num(outcome.gain)} over parent`;
  return `${head}: ${formatScore(attempt.score.mean, attempt.score.stdev)}${gain}`;
}

function formatScore(mean: number, stdev: number): string {
  return stdev > 0 ? `${mean} ± ${displayNumber(stdev, 3)}` : String(mean);
}
