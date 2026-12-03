import { z } from "zod";
import { defineAgentTool } from "@pimi/plugin/server";
import {
  SteerConfigSchema,
  type CandidateNode,
  type EvalRecord,
  type LiveEval,
  type RunState,
  type SeriesFile,
} from "../shared/contracts.js";
import type { CommitDiff } from "./git.js";
import type { RunManager } from "./manager.js";
import { clip, summarizeCurves, type LiveHub } from "./progress.js";
import { displayNumber } from "../shared/number.js";

const PlanInputSchema = z.object({
  reasoning: z
    .string()
    .min(1)
    .describe(
      "What the results, curves, and samples so far show, and why you chose these hypotheses. The person running this reads it to follow your thinking.",
    ),
  hypotheses: z.array(
    z.object({
      title: z.string().min(1).describe("Short name of the idea"),
      rationale: z.string().min(1).describe("Why this should improve the objective"),
      parent: z
        .string()
        .min(1)
        .describe(
          '"baseline", "best" (the current best), or the id of an evaluated candidate to build on',
        ),
      instructions: z.string().min(1).describe("What the executor should change, concretely"),
      evidence: z
        .array(
          z.object({
            kind: z.enum(["path", "candidate", "note"]),
            ref: z
              .string()
              .describe("A file path in the parent commit, a candidate id, or the note text"),
            why: z.string().describe("What this evidence shows"),
          }),
        )
        .optional()
        .default([])
        .describe("Optional items grounding this hypothesis in files, candidates, or notes"),
    }),
  ),
});

/** Researcher only. Bound to one run and one generation when the agent opens. */
export function planTool(manager: RunManager, runId: string, generation: number) {
  return defineAgentTool({
    name: "autoresearch_submit_plan",
    description:
      "Submit this generation's hypotheses. Invalid plans come back with the problems to fix; resubmit the whole plan.",
    input: PlanInputSchema,
    async execute(input) {
      const controller = manager.controllerOf(runId);
      if (!controller) {
        return { text: "This run is not active.", isError: true };
      }
      const result = await controller.submitPlan(generation, input);
      if (result.ok) {
        return { text: "Plan accepted. End your turn.", structuredContent: { ok: true } };
      }
      return {
        text: `The plan was not accepted:\n- ${result.problems.join("\n- ")}`,
        structuredContent: { ok: false, problems: result.problems },
        isError: true,
      };
    },
  });
}

/** Executor only. Optional; the summary shows in the candidate's attempt log and the run notes. */
export function reportTool(manager: RunManager, runId: string, candidateId: string) {
  return defineAgentTool({
    name: "autoresearch_report",
    description:
      "Say what you changed, what sanity checks you ran, and why. Set abandon: true if the hypothesis is impossible, already implemented, or cleanly refuted with no fix left.",
    input: z.object({
      summary: z.string().min(1),
      abandon: z
        .boolean()
        .optional()
        .describe("Stop further attempts on this candidate without scoring or retrying"),
    }),
    execute({ summary, abandon }) {
      const controller = manager.controllerOf(runId);
      if (!controller) return { text: "This run is not active.", isError: true };
      controller.recordReport(candidateId, summary, abandon ?? false);
      return { text: "Report saved.", structuredContent: { ok: true } };
    },
  });
}

function formatScore(node: CandidateNode): string {
  if (!node.score) return "no score";
  const { mean, stdev, values } = node.score;
  return values.length > 1
    ? `${displayNumber(mean, 4)} ± ${displayNumber(stdev, 2)}`
    : displayNumber(mean, 4);
}

function formatValues(values: Record<string, number | string | boolean>): string {
  return Object.entries(values)
    .map(
      ([name, value]) => `${name}=${typeof value === "number" ? displayNumber(value, 4) : value}`,
    )
    .join(", ");
}

function describeLive(live: LiveEval): string {
  const parts = [
    `${live.candidateId} attempt ${live.attempt}, repeat ${live.repeat}/${live.repeats}`,
  ];
  if (live.step !== null) {
    parts.push(
      live.totalSteps === null ? `step ${live.step}` : `step ${live.step}/${live.totalSteps}`,
    );
  }
  if (live.etaMs !== null) parts.push(`about ${Math.ceil(live.etaMs / 1000)}s left`);
  if (Object.keys(live.metrics).length > 0) parts.push(`metrics: ${formatValues(live.metrics)}`);
  if (Object.keys(live.resources).length > 0)
    parts.push(`resources: ${formatValues(live.resources)}`);
  const line = live.message ?? live.lastLine;
  if (line) parts.push(`last line: ${line}`);
  return parts.join("; ");
}

function describeRun(state: RunState, live: LiveEval[]): string {
  const { config } = state;
  const incumbent = state.nodes[state.incumbentId];
  const lines = [
    `Run ${state.id} "${config.name}": ${state.status}${state.reason ? ` (${state.reason})` : ""}`,
    `Generation ${state.generations.length} of ${config.generations}; ${config.evaluator.direction} the objective; spent $${state.spent.usd.toFixed(2)} in ${state.spent.turns} agent turns`,
    `Current best: ${state.incumbentId}${incumbent ? `, ${formatScore(incumbent)}` : ""}`,
    "Candidates:",
  ];
  for (const node of Object.values(state.nodes)) {
    const title = node.hypothesis?.title ?? "baseline";
    const doing = node.phase ? `, ${node.phase}` : "";
    const why = node.verdict ?? node.failure;
    lines.push(
      `- ${node.id} [${node.status}${doing}] ${formatScore(node)}: ${title}${why ? `. ${why}` : ""}`,
    );
  }
  if (live.length > 0) {
    lines.push("Running evaluations:");
    for (const entry of live) lines.push(`- ${describeLive(entry)}`);
  }
  return lines.join("\n");
}

const PATCH_TOOL_LIMIT = 12 * 1024;
const TAIL_TOOL_LIMIT = 3 * 1024;
const MAX_INSPECT_SAMPLES = 6;
const SAMPLE_TOOL_LIMIT = 1200;

function formatSamplesSection(samples: EvalRecord["samples"]): string[] {
  if (samples.length === 0) return [];
  const steps = samples.flatMap((s) => (s.step === undefined ? [] : [s.step]));
  const latestStep = steps.length > 0 ? Math.max(...steps) : null;
  const latest = latestStep === null ? samples : samples.filter((s) => s.step === latestStep);
  const stepLabel = latestStep !== null ? ` (step ${latestStep})` : "";
  const lines = [
    `Samples${stepLabel} (${Math.min(latest.length, MAX_INSPECT_SAMPLES)} of ${latest.length}):`,
  ];
  for (const sample of latest.slice(0, MAX_INSPECT_SAMPLES)) {
    const header = sample.name ?? sample.prompt ?? "sample";
    lines.push(`- [${clip(header, 120)}]`);
    if (sample.prompt && sample.prompt !== header) {
      lines.push(`  prompt: ${clip(sample.prompt, 400)}`);
    }
    lines.push(`  output: ${clip(sample.text, SAMPLE_TOOL_LIMIT)}`);
  }
  return lines;
}

function formatEvalDiagnostics(node: CandidateNode, evals: EvalRecord[]): string[] {
  const kept = node.attempts.find((a) => a.sha === node.sha)?.n;
  const primary = evals.find((e) => e.attempt === kept && e.repeat === 1) ?? evals.at(-1);
  if (!primary) return [];
  const lines: string[] = [];
  if (!node.score && Object.keys(primary.metrics).length > 0) {
    lines.push(`Last logged metrics: ${formatValues(primary.metrics)}`);
  }
  if (primary.checkpoints.length > 0) {
    lines.push("Checkpoints:");
    for (const cp of primary.checkpoints.slice(-6)) {
      const extra = cp.metrics ? ` (${formatValues(cp.metrics)})` : "";
      const at = cp.step !== undefined ? ` @step ${cp.step}` : "";
      lines.push(`- ${cp.name ?? "ckpt"}${at}: ${cp.path}${extra}`);
    }
  }
  lines.push(`Artifacts dir: ${primary.artifactsDir}`);
  lines.push(...formatSamplesSection(primary.samples));
  if (primary.stderrTail.trim()) {
    lines.push("Stderr tail:", primary.stderrTail.slice(-TAIL_TOOL_LIMIT).trim());
  }
  if (primary.stdoutTail.trim()) {
    lines.push("Stdout tail:", primary.stdoutTail.slice(-TAIL_TOOL_LIMIT).trim());
  }
  return lines;
}

function formatDiffSection(node: CandidateNode, diff: CommitDiff | null): string[] {
  if (!diff || diff.files.length === 0) return [];
  const fileSummary = diff.files.map((f) => `${f.path} (+${f.added}/-${f.removed})`).join(", ");
  const lines = [
    `Diff files (${diff.files.length}): ${fileSummary}`,
    "Patch:",
    diff.patch.slice(0, PATCH_TOOL_LIMIT),
  ];
  if (diff.truncated || diff.patch.length > PATCH_TOOL_LIMIT) {
    const target = node.sha?.slice(0, 10) ?? node.branch ?? "";
    lines.push(
      `[Patch truncated. Run \`git diff ${node.parentSha.slice(0, 10)}..${target}\` for the full diff.]`,
    );
  }
  return lines;
}

function formatAttemptsSection(node: CandidateNode): string[] {
  if (node.attempts.length === 0) return [];
  const lines = ["Attempts:"];
  for (const attempt of node.attempts) {
    const parts = [`- attempt ${attempt.n} [${attempt.outcome}]`];
    if (attempt.score) parts.push(`score=${displayNumber(attempt.score.mean, 4)}`);
    if (attempt.reason) parts.push(`reason=${attempt.reason}`);
    if (attempt.summary) parts.push(`summary="${clip(attempt.summary, 200)}"`);
    if (attempt.report) parts.push(`report="${clip(attempt.report, 300)}"`);
    lines.push(parts.join(" "));
  }
  return lines;
}

function formatCandidateInspection(detail: {
  state: RunState;
  node: CandidateNode;
  evals: EvalRecord[];
  diff: CommitDiff | null;
  series: SeriesFile["metrics"];
  live: LiveEval | null;
}): string {
  const { node, evals, diff, series, live } = detail;
  const lines: string[] = [
    `Candidate ${node.id} [${node.status}] (gen ${node.generation}, parent ${node.parentId ?? "-"})`,
  ];
  if (node.branch) {
    lines.push(`Branch: ${node.branch}${node.sha ? ` (${node.sha.slice(0, 12)})` : ""}`);
  }
  if (node.hypothesis) {
    lines.push(`Title: ${node.hypothesis.title}`, `Rationale: ${node.hypothesis.rationale}`);
  }
  if (node.score) {
    const repeats = node.score.values.map((v) => displayNumber(v, 4)).join(", ");
    lines.push(`Score: ${formatScore(node)} (repeats: ${repeats})`);
    if (Object.keys(node.score.metrics).length > 0) {
      lines.push(`Metrics: ${formatValues(node.score.metrics)}`);
    }
  }
  if (Object.keys(node.params).length > 0) lines.push(`Params: ${formatValues(node.params)}`);
  if (node.verdict) lines.push(`Verdict: ${node.verdict}`);
  if (node.failure) lines.push(`Failure: ${node.failure}`);
  if (live) lines.push(`Live: ${describeLive(live)}`);
  lines.push(...formatAttemptsSection(node));
  const curveText = summarizeCurves(series, 16);
  if (curveText) lines.push("Metric curves:", curveText);
  lines.push(...formatEvalDiagnostics(node, evals));
  lines.push(...formatDiffSection(node, diff));
  return lines.join("\n");
}

/** Inspects a candidate's curves, samples, metrics, diff, checkpoints, and evaluator logs. */
export function inspectCandidateTool(
  manager: RunManager,
  ready: Promise<void>,
  fixedRunId?: string,
) {
  if (fixedRunId) {
    return defineAgentTool({
      name: "autoresearch_inspect_candidate",
      description:
        'Inspect any candidate in this run (pass "baseline", "best", or a candidate id like "c1-2"). Returns full metrics, params, step-by-step metric curves, latest samples, checkpoints, git diff, and evaluator stdout/stderr.',
      input: z.object({
        candidateId: z.string().min(1).describe('"baseline", "best", or a candidate id'),
      }),
      async execute({ candidateId }) {
        try {
          await ready;
          const detail = await manager.inspectCandidate(fixedRunId, candidateId);
          return { text: formatCandidateInspection(detail) };
        } catch (error) {
          return { text: error instanceof Error ? error.message : String(error), isError: true };
        }
      },
    });
  }
  return defineAgentTool({
    name: "autoresearch_inspect_candidate",
    description:
      'Inspect a candidate from an autoresearch run ("baseline", "best", or a candidate id like "c2-1"). Returns full metrics, params, step-by-step curves, samples, checkpoints, git diff, and evaluator stdout/stderr.',
    input: z.object({
      runId: z.string().min(1),
      candidateId: z.string().min(1).describe('"baseline", "best", or a candidate id'),
    }),
    async execute({ runId, candidateId }) {
      try {
        await ready;
        const detail = await manager.inspectCandidate(runId, candidateId);
        return { text: formatCandidateInspection(detail) };
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });
}

/** Lists runs, or describes one with its candidates and running evaluations. */
export function statusTool(manager: RunManager, live: LiveHub, ready: Promise<void>) {
  return defineAgentTool({
    name: "autoresearch_status",
    description:
      "Check autoresearch runs. Without runId, lists every run. With runId, returns its status, every candidate with score and verdict, and the running evaluations with step, time left, metrics and resources. Call it again to follow a run.",
    input: z.object({
      runId: z.string().optional().describe("Run to describe; omit to list runs"),
    }),
    async execute({ runId }) {
      await ready;
      if (runId === undefined) {
        const runs = manager.summaries();
        if (runs.length === 0) return { text: "No runs.", structuredContent: { runs } };
        const text = runs
          .map(
            (run) =>
              `${run.id} "${run.name}": ${run.status}, generation ${run.generation} of ${run.generations}, baseline ${run.baselineObjective ?? "-"}, best ${run.incumbentObjective ?? "-"}`,
          )
          .join("\n");
        return { text, structuredContent: { runs } };
      }
      try {
        const { state } = await manager.detail(runId);
        const evals = live.ofRun(runId);
        return { text: describeRun(state, evals), structuredContent: { state, live: evals } };
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });
}

/** Steer a running, paused, or completed run: send pinned guidance, promote a candidate, or tune settings. */
export function steerTool(manager: RunManager, ready: Promise<void>, fixedRunId?: string) {
  const sharedFields = {
    guidance: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe("Pinned instruction shown prominently to the researcher on future generations"),
    promoteCandidateId: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe("Set the current best to this evaluated candidate id (or baseline)"),
    config: SteerConfigSchema.optional().describe("Live-updated run settings or budget limits"),
  };
  if (fixedRunId) {
    return defineAgentTool({
      name: "autoresearch_steer",
      description:
        "Steer this autoresearch run without restarting it: add pinned guidance, override the current best candidate, or update goal, constraints, checks, sharedPaths, protectedPaths, repeats, generations, parallelism, evalParallelism, timeoutSec, noise/gain rules, or budget.",
      input: z.object(sharedFields),
      async execute({ guidance, promoteCandidateId, config }) {
        try {
          await ready;
          await manager.steer(fixedRunId, { guidance, promoteCandidateId, config });
          return { text: `Steered run ${fixedRunId}.`, structuredContent: { ok: true } };
        } catch (error) {
          return { text: error instanceof Error ? error.message : String(error), isError: true };
        }
      },
    });
  }
  return defineAgentTool({
    name: "autoresearch_steer",
    description:
      "Steer an autoresearch run without restarting it: add pinned guidance, override the current best candidate, or update goal, constraints, checks, sharedPaths, protectedPaths, repeats, generations, parallelism, evalParallelism, timeoutSec, noise/gain rules, or budget.",
    input: z.object({
      runId: z.string().min(1),
      ...sharedFields,
    }),
    async execute({ runId, guidance, promoteCandidateId, config }) {
      try {
        await ready;
        await manager.steer(runId, { guidance, promoteCandidateId, config });
        return { text: `Steered run ${runId}.`, structuredContent: { ok: true } };
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });
}

/** Pause, resume, stop, or finalize a run. */
export function controlTool(manager: RunManager, ready: Promise<void>) {
  return defineAgentTool({
    name: "autoresearch_control",
    description:
      "Pause, resume, stop, or finalize an autoresearch run. Finalize commits the chosen candidate's tree (default: current best) on top of the baseline and creates a branch at that commit in the run's repository.",
    input: z.object({
      runId: z.string(),
      action: z.enum(["pause", "resume", "stop", "finalize"]),
      branchName: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe("Finalize only: name of the branch to create"),
      candidateId: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe(
          "Finalize only: specific evaluated candidate id to finalize (defaults to current best)",
        ),
    }),
    async execute({ runId, action, branchName, candidateId }, { pimi }) {
      try {
        await ready;
        if (action === "pause") await manager.pause(runId);
        if (action === "resume") await manager.resume(pimi, runId);
        if (action === "stop") await manager.stop(runId);
        if (action === "finalize") {
          const { branch, sha } = await manager.finalize(runId, branchName, candidateId);
          return {
            text: `Created branch ${branch} at ${sha}.`,
            structuredContent: { branch, sha },
          };
        }
        return { text: `Run ${runId}: ${action} done.`, structuredContent: { ok: true } };
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });
}
