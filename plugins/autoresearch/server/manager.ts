import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { PimiApi } from "@pimi/plugin/server";
import {
  BASELINE_ID,
  MAX_LISTED_RUNS,
  type CandidateNode,
  type EvalRecord,
  type Hypothesis,
  type LiveEval,
  type Note,
  type RunConfig,
  type SeriesFile,
  type RunState,
  type RunSummary,
  type SteerConfig,
} from "../shared/contracts.js";
import { newNode, RunController } from "./controller.js";
import {
  diffBetween,
  exportFromCommit,
  git,
  gitSucceeds,
  repoRootOf,
  resolveCommit,
  type CommitDiff,
} from "./git.js";
import {
  fingerprintDirectory,
  INLINE_EVALUATOR_FILENAME,
  writeInlineEvaluatorScript,
} from "./evaluator.js";
import type { LiveHub } from "./progress.js";
import type { RunStore } from "./store.js";
import { confidenceText } from "../shared/number.js";

const COMMIT_IDENTITY = [
  "-c",
  "user.name=Pimi autoresearch",
  "-c",
  "user.email=autoresearch@pimi.local",
];

function applySteerLimits(config: RunConfig, patch: SteerConfig): void {
  if (patch.generations !== undefined) config.generations = patch.generations;
  if (patch.candidatesPerGeneration !== undefined) {
    config.candidatesPerGeneration = patch.candidatesPerGeneration;
  }
  if (patch.parallelism !== undefined) config.parallelism = patch.parallelism;
  if (patch.evalParallelism !== undefined) config.evalParallelism = patch.evalParallelism;
  if (patch.attemptsPerCandidate !== undefined) {
    config.attemptsPerCandidate = patch.attemptsPerCandidate;
  }
  if (patch.retryScored !== undefined) config.retryScored = patch.retryScored;
  if (patch.minGain !== undefined) config.minGain = patch.minGain;
  if (patch.noiseFactor !== undefined) config.noiseFactor = patch.noiseFactor;
}

function applySteerConfig(config: RunConfig, patch: SteerConfig): void {
  applySteerLimits(config, patch);
  if (patch.goal !== undefined) config.goal = patch.goal;
  if (patch.repeats !== undefined) config.evaluator.repeats = patch.repeats;
  if (patch.timeoutSec !== undefined) config.evaluator.timeoutSec = patch.timeoutSec;
  if (patch.constraints !== undefined) config.constraints = patch.constraints;
  if (patch.checks !== undefined) config.checks = patch.checks;
  if (patch.sharedPaths !== undefined) config.sharedPaths = patch.sharedPaths;
  if (patch.protectedPaths !== undefined) config.protectedPaths = patch.protectedPaths;
  if (patch.budget) applyBudgetPatch(config.budget, patch.budget);
}

function applyBudgetPatch(
  budget: RunConfig["budget"],
  patch: NonNullable<SteerConfig["budget"]>,
): void {
  if (patch.maxAgentTurns === null) delete budget.maxAgentTurns;
  else if (patch.maxAgentTurns !== undefined) budget.maxAgentTurns = patch.maxAgentTurns;
  if (patch.maxCostUsd === null) delete budget.maxCostUsd;
  else if (patch.maxCostUsd !== undefined) budget.maxCostUsd = patch.maxCostUsd;
  if (patch.maxMinutes === null) delete budget.maxMinutes;
  else if (patch.maxMinutes !== undefined) budget.maxMinutes = patch.maxMinutes;
  if (patch.maxCandidateCostUsd === null) delete budget.maxCandidateCostUsd;
  else if (patch.maxCandidateCostUsd !== undefined) {
    budget.maxCandidateCostUsd = patch.maxCandidateCostUsd;
  }
}

function slugOf(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "run";
}

function summarize(state: RunState): RunSummary {
  const baseline = state.nodes[BASELINE_ID];
  const incumbent = state.nodes[state.incumbentId];
  return {
    id: state.id,
    name: state.config.name,
    status: state.status,
    reason: state.reason,
    generation: state.generations.length,
    generations: state.config.generations,
    direction: state.config.evaluator.direction,
    baselineObjective: baseline?.score?.mean ?? null,
    incumbentObjective: incumbent?.score?.mean ?? null,
    confidence: incumbent?.confidence ?? null,
    updatedAt: state.updatedAt,
  };
}

type ListModelsResult = Awaited<ReturnType<PimiApi["providers"]["listModels"]>>;

async function resolveProviderModel(
  pimi: PimiApi,
  repoRoot: string,
  rawProvider: string,
  role: string,
  modelsCache: Map<string, Promise<ListModelsResult>>,
): Promise<string> {
  const trimmed = rawProvider.trim();
  const slash = trimmed.indexOf("/");
  if (!trimmed || slash === 0 || slash === trimmed.length - 1) {
    throw new Error(
      `Invalid ${role} provider "${rawProvider}". Use "provider/model" format (for example "claude/sonnet" or "opencode/<provider>/<model>").`,
    );
  }
  const listModels = (providerId: string) => {
    let pending = modelsCache.get(providerId);
    if (!pending) {
      pending = pimi.providers.listModels(providerId, { cwd: repoRoot });
      modelsCache.set(providerId, pending);
    }
    return pending;
  };
  if (slash < 0) {
    const result = await listModels(trimmed);
    if (result.error) {
      throw new Error(
        `Could not resolve default model for ${role} provider "${trimmed}": ${result.error}. Pass "${trimmed}/<model>" in "provider/model" format.`,
      );
    }
    const selectable = (result.models ?? []).filter((entry) => entry.isSelectable !== false);
    const chosen = selectable.find((entry) => entry.isDefault) ?? selectable[0];
    if (!chosen) {
      throw new Error(
        `Could not resolve a model for ${role} provider "${trimmed}". Pass "${trimmed}/<model>" in "provider/model" format.`,
      );
    }
    return `${trimmed}/${chosen.id}`;
  }
  const providerId = trimmed.slice(0, slash).trim();
  const modelId = trimmed.slice(slash + 1).trim();
  if (!providerId || !modelId) {
    throw new Error(
      `Invalid ${role} provider "${rawProvider}". Use "provider/model" format (for example "claude/sonnet" or "opencode/<provider>/<model>").`,
    );
  }
  const result = await listModels(providerId);
  if (result.error) {
    throw new Error(`Could not list models of ${providerId} for ${role}: ${result.error}`);
  }
  if (providerId === "opencode" && !modelId.includes("/")) {
    const matches = (result.models ?? []).filter(
      (entry) => entry.isSelectable !== false && entry.id.endsWith(`/${modelId}`),
    );
    if (matches.length === 1) return `opencode/${matches[0]!.id}`;
    const example = result.models?.[0]?.id ?? "opencode/big-pickle";
    throw new Error(
      `Invalid ${role} provider "${rawProvider}". OpenCode requires "opencode/<provider>/<model>" (for example "opencode/${example}").`,
    );
  }
  return `${providerId}/${modelId}`;
}

async function resolveAgentSelection(
  pimi: PimiApi,
  repoRoot: string,
  selection: RunConfig["researcher"],
  role: string,
  modelsCache: Map<string, Promise<ListModelsResult>>,
): Promise<RunConfig["researcher"]> {
  const provider = await resolveProviderModel(
    pimi,
    repoRoot,
    selection.provider,
    role,
    modelsCache,
  );
  const modeId = await unattendedMode(pimi, repoRoot, { ...selection, provider }, role);
  return { ...selection, provider, modeId };
}

async function unattendedMode(
  pimi: PimiApi,
  repoRoot: string,
  selection: RunConfig["researcher"],
  role: string,
): Promise<string | undefined> {
  if (selection.modeId) return selection.modeId;
  const providerId = selection.provider.split("/")[0]!;
  const result = await pimi.providers.listModes(providerId, { cwd: repoRoot });
  if (result.error) throw new Error(`Could not list modes of ${providerId}: ${result.error}`);
  const modes = result.modes ?? [];
  if (modes.length === 0) return undefined;
  const unattended = modes.find((entry) => entry.isUnattended === true);
  if (unattended) return unattended.id;
  // Providers like OpenCode expose edit modes ("build") without marking an isUnattended flag;
  // pick the default non-plan mode instead of blocking the run.
  const fallback = modes.find((entry) => entry.id !== "plan") ?? modes[0];
  if (fallback) return fallback.id;
  throw new Error(
    `${providerId} has no usable mode for the ${role}. Set modeId explicitly for the ${role}.`,
  );
}

/** Owns every run's state and the one controller allowed per run. */
export class RunManager {
  private readonly states = new Map<string, RunState>();
  /** The lease map: a run with an entry here has a live controller. */
  private readonly controllers = new Map<string, RunController>();

  constructor(
    private readonly store: RunStore,
    private readonly live: LiveHub,
    private readonly publish: (runs: RunSummary[]) => void,
  ) {}

  /** Loads saved runs. A run that was running when the plugin stopped has no agents left, so it is paused. */
  async init(): Promise<void> {
    for (const state of await this.store.loadAll()) {
      if (state.status === "running") {
        state.status = "paused";
        state.reason = "paused when the plugin restarted";
        state.spent.at = null;
        await this.store.save(state);
      }
      this.states.set(state.id, state);
    }
    this.emit();
  }

  controllerOf(runId: string): RunController | undefined {
    return this.controllers.get(runId);
  }

  summaries(): RunSummary[] {
    return [...this.states.values()]
      .map(summarize)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_LISTED_RUNS);
  }

  private emit(): void {
    this.publish(this.summaries());
  }

  private stateOf(runId: string): RunState {
    const state = this.states.get(runId);
    if (!state) throw new Error(`Unknown run ${runId}`);
    return state;
  }

  async create(pimi: PimiApi, config: RunConfig): Promise<string> {
    const repoRoot = await repoRootOf(config.directory);
    const baselineSha = await resolveCommit(repoRoot, config.baseRef);
    for (const input of [...config.inputs, ...config.sharedPaths]) {
      try {
        await stat(path.join(repoRoot, input));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new Error(`Path "${input}" does not exist in ${repoRoot}`, { cause: error });
        }
        throw error;
      }
    }
    const modelsCache = new Map<string, Promise<ListModelsResult>>();
    const researcher = await resolveAgentSelection(
      pimi,
      repoRoot,
      config.researcher,
      "researcher",
      modelsCache,
    );
    const executor = await resolveAgentSelection(
      pimi,
      repoRoot,
      config.executor,
      "executor",
      modelsCache,
    );
    const judge = config.evaluator.judge
      ? await resolveAgentSelection(pimi, repoRoot, config.evaluator.judge, "judge", modelsCache)
      : undefined;
    const evaluatorCommand =
      config.evaluator.command?.trim() ||
      (config.evaluator.script ? `"$PIMI_EVALUATOR/${INLINE_EVALUATOR_FILENAME}"` : undefined);
    const resolved: RunConfig = {
      ...config,
      evaluator: {
        ...config.evaluator,
        ...(evaluatorCommand ? { command: evaluatorCommand } : {}),
        ...(judge ? { judge } : {}),
      },
      researcher,
      executor,
    };
    const id = randomUUID().slice(0, 8);
    const evaluatorDir = this.store.evaluatorDir(id);
    await exportFromCommit(repoRoot, baselineSha, resolved.evaluator.files, evaluatorDir);
    if (resolved.evaluator.script) {
      await writeInlineEvaluatorScript(evaluatorDir, resolved.evaluator.script);
    }
    const now = Date.now();
    const baseline = newNode(
      {
        id: BASELINE_ID,
        parentId: null,
        parentSha: baselineSha,
        generation: 0,
        sha: baselineSha,
        hypothesis: null,
      },
      "pending",
    );
    // The baseline has no queue; it is evaluated as soon as the run starts.
    baseline.phase = null;
    baseline.phaseAt = null;
    const state: RunState = {
      id,
      config: resolved,
      repoRoot,
      baselineSha,
      evaluatorFingerprint: await fingerprintDirectory(evaluatorDir),
      evaluatorVersion: 1,
      incumbentNeedsRescore: false,
      queuedHypotheses: [],
      status: "paused",
      reason: null,
      incumbentId: BASELINE_ID,
      nodes: { [BASELINE_ID]: baseline },
      generations: [],
      spent: { turns: 0, usd: 0, evalUsd: 0, activeMs: 0, at: null },
      createdAt: now,
      updatedAt: now,
    };
    this.states.set(id, state);
    await this.store.save(state);
    await this.activate(pimi, state);
    return id;
  }

  async resume(pimi: PimiApi, runId: string): Promise<void> {
    const state = this.stateOf(runId);
    const hasSkippedCandidates = state.generations.some(
      (gen) =>
        gen.status === "executing" &&
        gen.candidateIds.some((id) => state.nodes[id]?.failure?.startsWith("Skipped:")),
    );
    const canContinueCompleted =
      state.status === "completed" &&
      (state.generations.length < state.config.generations || hasSkippedCandidates);
    if (state.status !== "paused" && state.status !== "failed" && !canContinueCompleted) {
      throw new Error(
        `Run ${runId} is ${state.status}; only a paused, failed, or extended completed run resumes`,
      );
    }
    await this.activate(pimi, state);
  }

  /** Queues a concrete hypothesis directly for the next generation. */
  async enqueueHypothesis(runId: string, hypothesis: Hypothesis): Promise<number> {
    const state = this.stateOf(runId);
    const parentId =
      hypothesis.parent === "best" || hypothesis.parent === "incumbent"
        ? state.incumbentId
        : hypothesis.parent;
    const parent = state.nodes[parentId];
    if (!parent || !parent.sha) {
      throw new Error(
        `Parent "${hypothesis.parent}" does not exist or has no commit in run ${runId}`,
      );
    }
    state.queuedHypotheses.push({ ...hypothesis, parent: parentId });
    await this.store.appendNote(runId, {
      at: Date.now(),
      kind: "human",
      text: `Enqueued hypothesis "${hypothesis.title}" (parent ${parentId}): ${hypothesis.rationale}`,
      candidateId: null,
      generation: state.generations.at(-1)?.n ?? null,
    });
    state.updatedAt = Date.now();
    await this.store.save(state);
    this.emit();
    return state.queuedHypotheses.length;
  }

  private async assertPathsExist(repoRoot: string, paths: string[]): Promise<void> {
    for (const entry of paths) {
      try {
        await stat(path.join(repoRoot, entry));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new Error(`Path "${entry}" does not exist in ${repoRoot}`, { cause: error });
        }
        throw error;
      }
    }
  }

  private async applySteerEvaluatorPatch(
    state: RunState,
    ev: NonNullable<SteerConfig["evaluator"]>,
    pimi: PimiApi | undefined,
    modelsCache: Map<string, Promise<ListModelsResult>>,
  ): Promise<void> {
    let evalChanged = false;
    if (ev.kind !== undefined && ev.kind !== state.config.evaluator.kind) {
      state.config.evaluator.kind = ev.kind;
      evalChanged = true;
    }
    if (ev.command !== undefined && ev.command !== state.config.evaluator.command) {
      state.config.evaluator.command = ev.command;
      evalChanged = true;
    }
    if (ev.rubric !== undefined && ev.rubric !== state.config.evaluator.rubric) {
      state.config.evaluator.rubric = ev.rubric;
      evalChanged = true;
    }
    if (ev.judge !== undefined) {
      state.config.evaluator.judge = pimi
        ? await resolveAgentSelection(pimi, state.repoRoot, ev.judge, "judge", modelsCache)
        : ev.judge;
      evalChanged = true;
    }
    if (ev.script !== undefined) {
      state.config.evaluator.script = ev.script;
      const evaluatorDir = this.store.evaluatorDir(state.id);
      await writeInlineEvaluatorScript(evaluatorDir, ev.script);
      if (!ev.command && !state.config.evaluator.command) {
        state.config.evaluator.command = `"$PIMI_EVALUATOR/${INLINE_EVALUATOR_FILENAME}"`;
      }
      state.evaluatorFingerprint = await fingerprintDirectory(evaluatorDir);
      evalChanged = true;
    }
    if (evalChanged) {
      state.evaluatorVersion += 1;
      state.incumbentNeedsRescore = true;
    }
  }

  private async applySteerConfigPatch(
    state: RunState,
    patch: SteerConfig,
    pimi: PimiApi | undefined,
  ): Promise<void> {
    const modelsCache = new Map<string, Promise<ListModelsResult>>();
    applySteerConfig(state.config, patch);
    if (patch.researcher) {
      state.config.researcher = pimi
        ? await resolveAgentSelection(
            pimi,
            state.repoRoot,
            patch.researcher,
            "researcher",
            modelsCache,
          )
        : patch.researcher;
    }
    if (patch.executor) {
      state.config.executor = pimi
        ? await resolveAgentSelection(pimi, state.repoRoot, patch.executor, "executor", modelsCache)
        : patch.executor;
    }
    if (patch.evaluator) {
      await this.applySteerEvaluatorPatch(state, patch.evaluator, pimi, modelsCache);
    }
  }

  /** Appends human guidance, overrides incumbent, or live-tunes mutable run settings. */
  async steer(
    runId: string,
    input: { guidance?: string; promoteCandidateId?: string; config?: SteerConfig },
    pimi?: PimiApi,
  ): Promise<void> {
    const state = this.stateOf(runId);
    const currentGen = state.generations.at(-1)?.n ?? null;
    if (input.config?.sharedPaths) {
      await this.assertPathsExist(state.repoRoot, input.config.sharedPaths);
    }
    if (input.guidance) {
      await this.store.appendNote(runId, {
        at: Date.now(),
        kind: "human",
        text: input.guidance,
        candidateId: null,
        generation: currentGen,
      });
    }
    if (input.promoteCandidateId) {
      const target = this.nodeOf(state, input.promoteCandidateId);
      if (!target.score || !target.sha) {
        throw new Error(`Candidate ${input.promoteCandidateId} has no evaluated commit to promote`);
      }
      const previous = state.incumbentId;
      state.incumbentId = target.id;
      if (target.id !== BASELINE_ID) target.status = "promoted";
      await this.store.appendNote(runId, {
        at: Date.now() + 1,
        kind: "promotion",
        text: `User set current best to ${target.id} (was ${previous})`,
        candidateId: target.id,
        generation: currentGen,
      });
    }
    if (input.config) {
      await this.applySteerConfigPatch(state, input.config, pimi);
      await this.store.appendNote(runId, {
        at: Date.now() + 2,
        kind: "system",
        text: `User updated run settings: ${JSON.stringify(input.config)}`,
        candidateId: null,
        generation: currentGen,
      });
    }
    state.updatedAt = Date.now();
    await this.store.save(state);
    this.controllers.get(runId)?.onSteered();
    this.emit();
  }

  private async activate(pimi: PimiApi, state: RunState): Promise<void> {
    if (this.controllers.has(state.id)) throw new Error(`Run ${state.id} already has a controller`);
    const controller = new RunController(
      state,
      { pimi, store: this.store, live: this.live, changed: () => this.emit() },
      () => {
        this.controllers.delete(state.id);
        this.emit();
      },
    );
    this.controllers.set(state.id, controller);
    await controller.start();
  }

  async pause(runId: string): Promise<void> {
    const controller = this.controllers.get(runId);
    if (!controller) throw new Error(`Run ${runId} is not running`);
    await controller.interrupt("paused");
  }

  async stop(runId: string): Promise<void> {
    const controller = this.controllers.get(runId);
    if (controller) {
      await controller.interrupt("stopped");
      return;
    }
    const state = this.stateOf(runId);
    if (state.status !== "paused")
      throw new Error(`Run ${runId} is ${state.status}, not running or paused`);
    state.status = "stopped";
    state.reason = "stopped by user";
    state.updatedAt = Date.now();
    await this.store.save(state);
    this.emit();
  }

  async remove(runId: string): Promise<void> {
    const state = this.stateOf(runId);
    if (this.controllers.has(runId) || state.status === "running" || state.status === "paused") {
      throw new Error(`Stop run ${runId} before deleting it`);
    }
    const listing = await git(state.repoRoot, [
      "for-each-ref",
      "--format=%(refname:short)",
      `refs/heads/autoresearch/${runId}/`,
    ]);
    const failures: string[] = [];
    for (const branch of listing.split("\n").filter(Boolean)) {
      try {
        await git(state.repoRoot, ["branch", "-D", branch]);
      } catch (error) {
        failures.push(`${branch}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(
        `Could not delete these branches, so the run was kept:\n${failures.join("\n")}`,
      );
    }
    await this.store.remove(runId);
    this.states.delete(runId);
    this.emit();
  }

  /** One commit with the target candidate's tree on top of the baseline, on a new branch. Nothing is checked out. */
  async finalize(
    runId: string,
    requested?: string,
    candidateId?: string,
  ): Promise<{ branch: string; sha: string }> {
    const state = this.stateOf(runId);
    const targetId = candidateId ?? state.incumbentId;
    const target = this.nodeOf(state, targetId);
    const baseline = state.nodes[BASELINE_ID]!;
    if (targetId === BASELINE_ID || !target.sha || !target.score) {
      throw new Error(
        candidateId
          ? `Candidate ${candidateId} has no evaluated commit to finalize`
          : "No candidate beat the baseline, so there is nothing to finalize",
      );
    }
    const defaultSuffix = candidateId ? candidateId : "final";
    const branch = requested ?? `autoresearch/${slugOf(state.config.name)}-${defaultSuffix}`;
    if (!(await gitSucceeds(state.repoRoot, ["check-ref-format", `refs/heads/${branch}`]))) {
      throw new Error(`"${branch}" is not a valid branch name`);
    }
    if (
      await gitSucceeds(state.repoRoot, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])
    ) {
      throw new Error(`Branch ${branch} already exists. Pick another name.`);
    }
    const chain: CandidateNode[] = [];
    for (
      let cursor: CandidateNode | undefined = target;
      cursor && cursor.id !== BASELINE_ID;
      cursor = cursor.parentId ? state.nodes[cursor.parentId] : undefined
    ) {
      chain.push(cursor);
    }
    const lineageLines = chain
      .toReversed()
      .map((node) => `- ${node.id}: ${node.hypothesis?.title ?? "(untitled)"}`);
    const confidence = confidenceText(target.confidence);
    const message = [
      state.config.goal,
      "",
      `candidate: ${target.id}`,
      `objective: ${baseline.score!.mean} -> ${target.score.mean} (confidence ${confidence})`,
      ...(lineageLines.length > 0 ? ["", "Changes:", ...lineageLines] : []),
    ].join("\n");
    const sha = await git(state.repoRoot, [
      ...COMMIT_IDENTITY,
      "commit-tree",
      `${target.sha}^{tree}`,
      "-p",
      state.baselineSha,
      "-m",
      message,
    ]);
    await git(state.repoRoot, ["branch", branch, sha]);
    return { branch, sha };
  }

  /** Full diagnostic snapshot of one candidate for researcher, executor, and chat inspection tools. */
  async inspectCandidate(
    runId: string,
    candidateId: string,
  ): Promise<{
    state: RunState;
    node: CandidateNode;
    evals: EvalRecord[];
    diff: CommitDiff | null;
    series: SeriesFile["metrics"];
    live: LiveEval | null;
  }> {
    const state = this.stateOf(runId);
    const resolvedId =
      candidateId === "best" || candidateId === "incumbent" ? state.incumbentId : candidateId;
    const node = this.nodeOf(state, resolvedId);
    const evals = await this.store.readEvals(runId, resolvedId);
    const diff =
      node.sha && node.sha !== node.parentSha
        ? await diffBetween(state.repoRoot, node.parentSha, node.sha)
        : null;
    const running = this.live.running(runId, resolvedId);
    const liveEval =
      this.live.ofRun(runId).find((entry) => entry.candidateId === resolvedId) ?? null;
    let series: SeriesFile["metrics"] = {};
    if (running) {
      series = running.tailer.series();
    } else {
      const attempt = this.keptAttempt(node) ?? node.attempts.at(-1)?.n ?? null;
      if (attempt !== null) {
        const candidateEvals = evals.filter((e) => e.attempt === attempt);
        const primaryRepeat =
          candidateEvals.find((e) => !e.valid)?.repeat ?? candidateEvals.at(-1)?.repeat ?? 1;
        const file =
          (await this.store.readSeries(runId, resolvedId, attempt, primaryRepeat)) ??
          (primaryRepeat !== 1 ? await this.store.readSeries(runId, resolvedId, attempt, 1) : null);
        series = file?.metrics ?? {};
      }
    }
    return { state, node, evals, diff, series, live: liveEval };
  }

  async detail(runId: string): Promise<{ state: RunState }> {
    return { state: this.stateOf(runId) };
  }

  /** Evaluations and the diff against the parent. The branch outlives the archived worktree. */
  async candidate(runId: string, candidateId: string) {
    const state = this.stateOf(runId);
    const node = this.nodeOf(state, candidateId);
    const evals: EvalRecord[] = await this.store.readEvals(runId, candidateId);
    const diff =
      node.sha && node.sha !== node.parentSha
        ? await diffBetween(state.repoRoot, node.parentSha, node.sha)
        : null;
    return { evals, diff };
  }

  private nodeOf(state: RunState, candidateId: string) {
    const node = state.nodes[candidateId];
    if (!node) throw new Error(`Unknown candidate ${candidateId}`);
    return node;
  }

  /** The kept attempt of a finished candidate; the baseline has only attempt 1. */
  private keptAttempt(node: RunState["nodes"][string]): number | null {
    if (node.id === BASELINE_ID) return node.score ? 1 : null;
    return node.attempts.find((attempt) => attempt.sha === node.sha && attempt.score)?.n ?? null;
  }

  async series(runId: string, candidateIds: string[], metrics: string[] | undefined) {
    const state = this.stateOf(runId);
    const wanted = metrics ? new Set(metrics) : null;
    const pick = (all: SeriesFile["metrics"]) =>
      wanted ? Object.fromEntries(Object.entries(all).filter(([name]) => wanted.has(name))) : all;
    const results = await Promise.all(
      candidateIds.map(async (candidateId) => {
        const node = this.nodeOf(state, candidateId);
        const running = this.live.running(runId, candidateId);
        if (running) {
          return {
            candidateId,
            attempt: running.meta.attempt,
            repeat: running.meta.repeat,
            live: true,
            metrics: pick(running.tailer.series()),
          };
        }
        const attempt = this.keptAttempt(node);
        const file =
          attempt === null ? null : await this.store.readSeries(runId, candidateId, attempt, 1);
        if (attempt !== null && file) {
          return { candidateId, attempt, repeat: 1, live: false, metrics: pick(file.metrics) };
        }
        return null;
      }),
    );
    return { series: results.filter((entry) => entry !== null) };
  }

  /** Samples of the latest step of each candidate's kept attempt, first repeat. */
  async samples(runId: string, candidateIds: string[]) {
    const state = this.stateOf(runId);
    const columns = await Promise.all(
      candidateIds.map(async (candidateId) => {
        const attempt = this.keptAttempt(this.nodeOf(state, candidateId));
        const record =
          attempt === null ? null : await this.store.readEval(runId, candidateId, attempt, 1);
        const all = record?.samples ?? [];
        const steps = all.flatMap((sample) => (sample.step === undefined ? [] : [sample.step]));
        const step = steps.length > 0 ? Math.max(...steps) : null;
        return {
          candidateId,
          step,
          samples: step === null ? all : all.filter((sample) => sample.step === step),
        };
      }),
    );
    return { columns };
  }

  async notes(
    runId: string,
    before: number | undefined,
    limit: number,
  ): Promise<{ notes: Note[]; more: boolean }> {
    this.stateOf(runId);
    return this.store.pageNotes(runId, before, limit);
  }

  /** Pauses every active run and waits for the controllers to settle. */
  async shutdown(): Promise<void> {
    await Promise.all(
      [...this.controllers.values()].map((controller) => controller.interrupt("paused")),
    );
  }
}
