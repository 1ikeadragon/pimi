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
  inspectCandidateTool,
  planTool,
  reportTool,
  statusTool,
  steerTool,
} from "./server/tools.js";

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
  server.handle(steerRun, async ({ runId, guidance, promoteCandidateId, config }) => {
    await ready;
    await manager.steer(runId, { guidance, promoteCandidateId, config });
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

  server.addHook("agent.open.before", async ({ request }) => {
    const runId = request.labels["autoresearch/run"];
    if (!runId) return;
    const role = request.labels["autoresearch/role"];
    if (role === "researcher") {
      const generation = Number(request.labels["autoresearch/generation"]);
      return {
        ...request,
        tools: [
          ...request.tools,
          planTool(manager, runId, generation),
          inspectCandidateTool(manager, ready, runId),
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
  });

  server.registerAgentTool(
    defineAgentTool({
      name: "autoresearch_start",
      description:
        "Start an autoresearch run: agents propose and test changes against a frozen evaluator command and keep what beats the baseline. Omit name, directory, researcher, or executor to auto-derive from the goal and your current workspace/provider. Use sharedPaths to symlink large datasets, model weights, or venvs without copying; use evalParallelism (default 1) + $PIMI_SLOT for GPU pinning; use constraints for hard metric guardrails. The evaluator receives $PIMI_OUTPUT, $PIMI_PROGRESS, $PIMI_ARTIFACTS, $PIMI_PARENT_ARTIFACTS, $PIMI_REPO, $PIMI_SLOT, and $PIMI_REPEAT. See docs/autoresearch.md.",
      input: RunConfigSchema.partial({
        name: true,
        directory: true,
        researcher: true,
        executor: true,
      }),
      async execute(input, { agent, pimi }) {
        try {
          await ready;
          let fallbackAgent: { provider: string } | null = null;
          if (!input.researcher || !input.executor) {
            const handle = pimi.agents.ref(agent.id);
            await handle.refresh().catch(() => null);
            const current = handle.current();
            const callerModel = current?.runtimeInfo?.model ?? current?.model ?? null;
            fallbackAgent = {
              provider: callerModel ? `${agent.provider}/${callerModel}` : agent.provider,
            };
          }
          const derivedName =
            input.name?.trim() || input.goal.trim().split("\n")[0]!.slice(0, 72) || "Autoresearch";
          const runId = await manager.create(pimi, {
            ...input,
            name: derivedName,
            directory: input.directory ?? agent.cwd,
            researcher: input.researcher ?? fallbackAgent!,
            executor: input.executor ?? fallbackAgent!,
          });
          return {
            text: `Started run ${runId}. Tell the person to open the Autoresearch screen (or type /autoresearch) to follow it.`,
            structuredContent: { runId },
          };
        } catch (error) {
          return { text: error instanceof Error ? error.message : String(error), isError: true };
        }
      },
    }),
  );

  server.registerAgentTool(statusTool(manager, live, ready));
  server.registerAgentTool(inspectCandidateTool(manager, ready));
  server.registerAgentTool(steerTool(manager, ready));
  server.registerAgentTool(controlTool(manager, ready));

  return async () => {
    await ready;
    await manager.shutdown();
  };
}
