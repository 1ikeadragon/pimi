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
  stopRun,
} from "./shared/contracts.js";
import { LiveHub } from "./server/progress.js";
import { RunManager } from "./server/manager.js";
import { RunStore } from "./server/store.js";
import { controlTool, planTool, reportTool, statusTool } from "./server/tools.js";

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
  server.handle(deleteRun, async ({ runId }) => {
    await ready;
    await manager.remove(runId);
    return { ok: true as const };
  });
  server.handle(finalizeRun, async ({ runId, branchName }) => {
    await ready;
    return manager.finalize(runId, branchName);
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
        "Start an autoresearch run: agents propose and test changes against an evaluator command and keep what beats the baseline. The evaluator command should write metrics, and progress lines for anything that runs longer than a minute: step, metrics, samples, checkpoints, and resources such as GPU use or a remote runtime's quota. See docs/autoresearch.md. Returns the run id. Follow it with autoresearch_status; the person follows it on the Autoresearch screen.",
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

  server.registerAgentTool(statusTool(manager, live, ready));
  server.registerAgentTool(controlTool(manager, ready));

  return async () => {
    await ready;
    await manager.shutdown();
  };
}
