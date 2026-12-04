import { defineAgentTool, type PluginServerContext } from "@pimi/plugin/server";
import {
  RunConfigSchema,
  createRun,
  deleteRun,
  finalizeRun,
  getCandidate,
  getNotes,
  getRun,
  getSamples,
  getSeries,
  liveTopic,
  pauseRun,
  resumeRun,
  runsTopic,
  steerRun,
  stopRun,
} from "./shared/contracts.js";
import { LiveHub } from "./server/progress.js";
import { RunManager } from "./server/manager.js";
import { RunStore } from "./server/store.js";
import {
  controlTool,
  enqueueTool,
  inspectCandidateTool,
  notesTool,
  planTool,
  reportTool,
  scoreTool,
  statusTool,
  steerTool,
} from "./server/tools.js";

const BUDGET_DRIVEN_DEFAULT_GENERATIONS = 100;

async function resolveCallerFallbackAgent(
  pimi: import("@pimi/plugin/server").PimiApi,
  agent: { id: string; provider: string },
): Promise<{ provider: string }> {
  const handle = pimi.agents.ref(agent.id);
  await handle.refresh().catch(() => null);
  const current = handle.current();
  const callerModel = current?.runtimeInfo?.model ?? current?.model ?? null;
  return { provider: callerModel ? `${agent.provider}/${callerModel}` : agent.provider };
}

function resolveStartGenerations(
  requested: number | undefined,
  budget: { maxCostUsd?: number; maxMinutes?: number; maxAgentTurns?: number } | undefined,
): number {
  if (requested !== undefined) return requested;
  const hasBudget =
    budget?.maxCostUsd !== undefined ||
    budget?.maxMinutes !== undefined ||
    budget?.maxAgentTurns !== undefined;
  return hasBudget ? BUDGET_DRIVEN_DEFAULT_GENERATIONS : 5;
}

export default function contribute(server: PluginServerContext) {
  const live = new LiveHub((evals) => server.publish(liveTopic, { evals }));
  const manager = new RunManager(new RunStore(server.dataDirectory), live, (runs) =>
    server.publish(runsTopic, { runs }),
  );
  // Contributions return synchronously; every entry point waits for saved runs to load.
  const ready = manager.init();

  server.handle(createRun, async ({ config }, { pimi }) => {
    await ready;
    return { runId: await manager.create(pimi, config) };
  });
  server.handle(resumeRun, async ({ runId }, { pimi }) => {
    await ready;
    await manager.resume(pimi, runId);
    return { ok: true as const };
  });
  server.handle(pauseRun, async ({ runId }) => {
    await ready;
    await manager.pause(runId);
    return { ok: true as const };
  });
  server.handle(stopRun, async ({ runId }) => {
    await ready;
    await manager.stop(runId);
    return { ok: true as const };
  });
  server.handle(steerRun, async ({ runId, guidance, promoteCandidateId, config }, { pimi }) => {
    await ready;
    await manager.steer(runId, { guidance, promoteCandidateId, config }, pimi);
    return { ok: true as const };
  });
  server.handle(deleteRun, async ({ runId }) => {
    await ready;
    await manager.remove(runId);
    return { ok: true as const };
  });
  server.handle(finalizeRun, async ({ runId, branchName, candidateId }) => {
    await ready;
    return manager.finalize(runId, branchName, candidateId);
  });
  server.handle(getRun, async ({ runId }) => {
    await ready;
    return manager.detail(runId);
  });
  server.handle(getCandidate, async ({ runId, candidateId }) => {
    await ready;
    return manager.candidate(runId, candidateId);
  });
  server.handle(getSeries, async ({ runId, candidateIds, metrics }) => {
    await ready;
    return manager.series(runId, candidateIds, metrics);
  });
  server.handle(getSamples, async ({ runId, candidateIds }) => {
    await ready;
    return manager.samples(runId, candidateIds);
  });
  server.handle(getNotes, async ({ runId, before, limit }) => {
    await ready;
    return manager.notes(runId, before, limit);
  });

  const startTool = defineAgentTool({
    name: "autoresearch_start",
    description:
      'Start an autoresearch run: researcher agents plan hypotheses, executors implement them in isolated git worktrees, and a frozen evaluator scores each candidate. Supports three evaluator modes: kind="command" (shell command or inline evaluator.script writing JSON to $PIMI_OUTPUT — no need to commit eval scripts to the user\'s branch), kind="agent" (read-only Pimi judge agent scoring against evaluator.rubric/goal — zero external API keys needed), or kind="hybrid" (runs command then judge agent). Pass baseRef="WORKTREE" to snapshot uncommitted edits without touching the user\'s branch. Omit name, directory, researcher, or executor to inherit your workspace/provider. When budget (maxCostUsd, maxMinutes, maxAgentTurns) is set and generations is omitted, defaults to 100 generations so the budget governs stopping. Evaluator env: $PIMI_OUTPUT, $PIMI_PROGRESS, $PIMI_ARTIFACTS, $PIMI_PARENT_ARTIFACTS, $PIMI_EVALUATOR, $PIMI_REPO, $PIMI_CANDIDATE, $PIMI_SLOT, $PIMI_REPEAT, $PIMI_BUDGET_REMAINING_USD. $PIMI_OUTPUT JSON: { objective, metrics?, params?, samples?, checkpoints?, summary?, valid?, failure?, costUsd? }.',
    input: RunConfigSchema.partial({
      name: true,
      directory: true,
      researcher: true,
      executor: true,
      generations: true,
    }),
    async execute(input, { agent, pimi }) {
      try {
        await ready;
        const fallbackAgent =
          !input.researcher || !input.executor
            ? await resolveCallerFallbackAgent(pimi, agent)
            : null;
        const derivedName =
          input.name?.trim() || input.goal.trim().split("\n")[0]!.slice(0, 72) || "Autoresearch";
        const generations = resolveStartGenerations(input.generations, input.budget);
        const runId = await manager.create(pimi, {
          ...input,
          name: derivedName,
          directory: input.directory ?? agent.cwd,
          researcher: input.researcher ?? fallbackAgent!,
          executor: input.executor ?? fallbackAgent!,
          generations,
        });
        const budgetSuffix = input.budget?.maxCostUsd ? `, budget $${input.budget.maxCostUsd}` : "";
        return {
          text: `Started run ${runId} (up to ${generations} generations${budgetSuffix}). Tell the user to open the Autoresearch screen (or type /autoresearch) to follow it.`,
          structuredContent: { runId },
        };
      } catch (error) {
        return { text: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });

  const chatTools = [
    startTool,
    statusTool(manager, live, ready),
    inspectCandidateTool(manager, ready),
    steerTool(manager, ready),
    controlTool(manager, ready),
    notesTool(manager, ready),
    enqueueTool(manager, ready),
  ];

  server.addHook("agent.open.before", async ({ request }) => {
    const runId = request.labels["autoresearch/run"];
    if (!runId) {
      return {
        ...request,
        tools: [...request.tools, ...chatTools],
      };
    }
    const role = request.labels["autoresearch/role"];
    if (role === "researcher") {
      const generation = Number(request.labels["autoresearch/generation"]);
      return {
        ...request,
        tools: [
          ...request.tools,
          planTool(manager, runId, generation),
          inspectCandidateTool(manager, ready, runId),
          notesTool(manager, ready, runId),
          steerTool(manager, ready, runId),
        ],
      };
    }
    const candidateId = request.labels["autoresearch/candidate"];
    if (role === "executor" && candidateId) {
      return {
        ...request,
        tools: [
          ...request.tools,
          reportTool(manager, runId, candidateId),
          inspectCandidateTool(manager, ready, runId),
        ],
      };
    }
    if (role === "judge" && candidateId) {
      const attempt = Number(request.labels["autoresearch/attempt"]);
      const repeat = Number(request.labels["autoresearch/repeat"]);
      return {
        ...request,
        tools: [
          ...request.tools,
          scoreTool(manager, runId, candidateId, attempt, repeat),
          inspectCandidateTool(manager, ready, runId),
        ],
      };
    }
  });

  return async () => {
    await ready;
    await manager.shutdown();
  };
}
