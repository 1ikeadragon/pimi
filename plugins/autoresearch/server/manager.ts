import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { PimiApi } from "@pimi/client";
import {
  BASELINE_ID,
  MAX_LISTED_RUNS,
  type CandidateNode,
  type EvalTail,
  type Note,
  type RunConfig,
  type RunState,
  type RunSummary,
} from "../shared/contracts.js";
import { RunController } from "./controller.js";
import { exportFromCommit, git, gitSucceeds, repoRootOf, resolveCommit } from "./git.js";
import { fingerprintDirectory } from "./evaluator.js";
import type { RunStore } from "./store.js";

const COMMIT_IDENTITY = [
  "-c",
  "user.name=Pimi autoresearch",
  "-c",
  "user.email=autoresearch@pimi.local",
];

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

async function unattendedMode(
  pimi: PimiApi,
  repoRoot: string,
  selection: RunConfig["researcher"],
  role: string,
): Promise<string> {
  if (selection.modeId) return selection.modeId;
  const providerId = selection.provider.split("/")[0]!;
  const result = await pimi.providers.listModes(providerId, { cwd: repoRoot });
  if (result.error) throw new Error(`Could not list modes of ${providerId}: ${result.error}`);
  const mode = (result.modes ?? []).find((entry) => entry.isUnattended === true);
  if (!mode) {
    throw new Error(
      `${providerId} has no unattended mode, so the ${role} would stop at the first permission prompt. Set modeId for the ${role}.`,
    );
  }
  return mode.id;
}

/** Owns every run's state and the one controller allowed per run. */
export class RunManager {
  private readonly states = new Map<string, RunState>();
  /** The lease map: a run with an entry here has a live controller. */
  private readonly controllers = new Map<string, RunController>();

  constructor(
    private readonly store: RunStore,
    private readonly publish: (runs: RunSummary[]) => void,
  ) {}

  /** Loads saved runs. A run that was running when the plugin stopped has no agents left, so it is paused. */
  async init(): Promise<void> {
    for (const state of await this.store.loadAll()) {
      if (state.status === "running") {
        state.status = "paused";
        state.reason = "paused when the plugin restarted";
        await this.store.save(state);
      }
      this.states.set(state.id, state);
    }
    this.emit();
  }

  controllerOf(runId: string): RunController | undefined {
    return this.controllers.get(runId);
  }

  activeCount(): number {
    return this.controllers.size;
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
    for (const input of config.inputs) {
      try {
        await stat(path.join(repoRoot, input));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw new Error(`Input "${input}" does not exist in ${repoRoot}`, { cause: error });
        }
        throw error;
      }
    }
    const resolved: RunConfig = {
      ...config,
      researcher: {
        ...config.researcher,
        modeId: await unattendedMode(pimi, repoRoot, config.researcher, "researcher"),
      },
      executor: {
        ...config.executor,
        modeId: await unattendedMode(pimi, repoRoot, config.executor, "executor"),
      },
    };
    const id = randomUUID().slice(0, 8);
    const evaluatorDir = this.store.evaluatorDir(id);
    await exportFromCommit(repoRoot, baselineSha, resolved.evaluator.files, evaluatorDir);
    const now = Date.now();
    const baseline: CandidateNode = {
      id: BASELINE_ID,
      parentId: null,
      parentSha: baselineSha,
      generation: 0,
      sha: baselineSha,
      branch: null,
      status: "pending",
      hypothesis: null,
      attempts: [],
      score: null,
      gain: null,
      confidence: null,
      agentId: null,
      spawns: 0,
      failure: null,
    };
    const state: RunState = {
      id,
      config: resolved,
      repoRoot,
      baselineSha,
      evaluatorFingerprint: await fingerprintDirectory(evaluatorDir),
      status: "paused",
      reason: null,
      incumbentId: BASELINE_ID,
      nodes: { [BASELINE_ID]: baseline },
      generations: [],
      spent: { turns: 0, usd: 0, activeMs: 0 },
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
    if (state.status !== "paused" && state.status !== "failed") {
      throw new Error(`Run ${runId} is ${state.status}; only a paused or failed run resumes`);
    }
    await this.activate(pimi, state);
  }

  private async activate(pimi: PimiApi, state: RunState): Promise<void> {
    if (this.controllers.has(state.id)) throw new Error(`Run ${state.id} already has a controller`);
    const controller = new RunController(
      state,
      { pimi, store: this.store, changed: () => this.emit() },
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

  /** One commit with the incumbent's tree on top of the baseline, on a new branch. Nothing is checked out. */
  async finalize(runId: string, requested?: string): Promise<{ branch: string; sha: string }> {
    const state = this.stateOf(runId);
    if (this.controllers.has(runId)) throw new Error(`Run ${runId} is still running`);
    const incumbent = state.nodes[state.incumbentId]!;
    const baseline = state.nodes[BASELINE_ID]!;
    if (state.incumbentId === BASELINE_ID || !incumbent.sha) {
      throw new Error("No candidate beat the baseline, so there is nothing to finalize");
    }
    const branch = requested ?? `autoresearch/${slugOf(state.config.name)}-final`;
    if (!(await gitSucceeds(state.repoRoot, ["check-ref-format", `refs/heads/${branch}`]))) {
      throw new Error(`"${branch}" is not a valid branch name`);
    }
    if (
      await gitSucceeds(state.repoRoot, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])
    ) {
      throw new Error(`Branch ${branch} already exists. Pick another name.`);
    }
    const confidence = incumbent.confidence === null ? "n/a" : incumbent.confidence.toFixed(2);
    const message = `${state.config.goal}\n\nobjective: ${baseline.score!.mean} -> ${incumbent.score!.mean} (confidence ${confidence})`;
    const sha = await git(state.repoRoot, [
      ...COMMIT_IDENTITY,
      "commit-tree",
      `${incumbent.sha}^{tree}`,
      "-p",
      state.baselineSha,
      "-m",
      message,
    ]);
    await git(state.repoRoot, ["branch", branch, sha]);
    return { branch, sha };
  }

  async detail(
    runId: string,
    candidateId: string | undefined,
  ): Promise<{ state: RunState; notes: Note[]; evals: EvalTail[] }> {
    const state = this.stateOf(runId);
    return {
      state,
      notes: await this.store.readNotes(runId),
      evals: candidateId ? await this.store.readEvals(runId, candidateId) : [],
    };
  }

  /** Pauses every active run and waits for the controllers to settle. */
  async shutdown(): Promise<void> {
    await Promise.all(
      [...this.controllers.values()].map((controller) => controller.interrupt("paused")),
    );
  }
}
