import { z } from "zod";
import { defineAgentTool } from "@pimi/plugin/server";
import type { RunManager } from "./manager.js";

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
        .describe('"baseline", "incumbent", or the id of an evaluated candidate to build on'),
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
