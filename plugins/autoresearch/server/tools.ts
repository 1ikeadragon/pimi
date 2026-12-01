import { z } from "zod";
import { defineAgentTool } from "@pimi/plugin/server";
import type { CandidateNode, LiveEval, RunState } from "../shared/contracts.js";
import type { RunManager } from "./manager.js";
import type { LiveHub } from "./progress.js";
import { displayNumber } from "../shared/number.js";

const PlanInputSchema = z.object({
  reasoning: z
    .string()
    .min(1)
    .describe(
      "What the results so far show, and why you chose these hypotheses. Three to six sentences. The person running this reads it to follow your thinking.",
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
        .describe("At least one item per hypothesis"),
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
    description: "Say what you changed and why. Call it once before you finish a turn.",
    input: z.object({ summary: z.string().min(1) }),
    execute({ summary }) {
      const controller = manager.controllerOf(runId);
      if (!controller) return { text: "This run is not active.", isError: true };
      controller.recordReport(candidateId, summary);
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

function formatValues(values: Record<string, number | string>): string {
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

/** Pause, resume, stop, or finalize a run. */
export function controlTool(manager: RunManager, ready: Promise<void>) {
  return defineAgentTool({
    name: "autoresearch_control",
    description:
      "Pause, resume, stop, or finalize an autoresearch run. Finalize commits the best candidate's tree on top of the baseline and creates a branch at that commit in the run's repository.",
    input: z.object({
      runId: z.string(),
      action: z.enum(["pause", "resume", "stop", "finalize"]),
      branchName: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe("Finalize only: name of the branch to create"),
    }),
    async execute({ runId, action, branchName }, { pimi }) {
      try {
        await ready;
        if (action === "pause") await manager.pause(runId);
        if (action === "resume") await manager.resume(pimi, runId);
        if (action === "stop") await manager.stop(runId);
        if (action === "finalize") {
          const { branch, sha } = await manager.finalize(runId, branchName);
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
