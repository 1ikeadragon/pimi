import { defineAgentTool, type PluginServerContext } from "@pimi/plugin/server";
import {
  RunConfigSchema,
  createRun,
  deleteRun,
  finalizeRun,
  getRun,
  pauseRun,
  resumeRun,
  runsTopic,
  stopRun,
} from "./shared/contracts.js";
import { RunManager } from "./server/manager.js";
import { RunStore } from "./server/store.js";
import { planTool, reportTool } from "./server/tools.js";

export default function contribute(server: PluginServerContext) {
  const manager = new RunManager(new RunStore(server.dataDirectory), (runs) =>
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
  server.handle(deleteRun, async ({ runId }) => {
    await ready;
    await manager.remove(runId);
    return { ok: true as const };
  });
  server.handle(finalizeRun, async ({ runId, branchName }) => {
    await ready;
    return manager.finalize(runId, branchName);
  });
  server.handle(getRun, async ({ runId, candidateId }) => {
    await ready;
    return manager.detail(runId, candidateId);
  });

  server.addHook("agent.open.before", async ({ request }) => {
    const runId = request.labels["autoresearch/run"];
    if (!runId) return;
    const role = request.labels["autoresearch/role"];
    if (role === "researcher") {
      const generation = Number(request.labels["autoresearch/generation"]);
      return { ...request, tools: [...request.tools, planTool(manager, runId, generation)] };
    }
    const candidateId = request.labels["autoresearch/candidate"];
    if (role === "executor" && candidateId) {
      return { ...request, tools: [...request.tools, reportTool(manager, runId, candidateId)] };
    }
  });

  server.registerAgentTool(
    defineAgentTool({
      name: "autoresearch_start",
      description:
        "Start an autoresearch run: agents propose and test changes against an evaluator command and keep what beats the baseline. Returns the run id; the person follows it on the Autoresearch screen.",
      input: RunConfigSchema.partial({ directory: true }),
      async execute(input, { agent, pimi }) {
        try {
          await ready;
          const runId = await manager.create(pimi, {
            ...input,
            directory: input.directory ?? agent.cwd,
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

  return async () => {
    await ready;
    await manager.shutdown();
  };
}
