import { defineAgentTool, type PluginServerContext } from "@pimi/plugin/server";
import { z } from "zod";
import { pollOnce } from "./server/poll";
import { monitorSettings, runHistory, runStatus, type RunState } from "./shared/contracts";

type Status = z.input<typeof runStatus.value>;

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(monitorSettings);
  const series = server.timeSeries<{ metric: number }>("metric", { retentionDays: 14 });
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: Status = {
    state: "idle",
    label: "Run monitor",
    metric: null,
    message: "Set a URL in the plugin settings",
    runningCount: 0,
    updatedAt: Date.now(),
  };

  function setStatus(state: RunState, label: string, metric: number | null, message: string) {
    current = {
      state,
      label,
      metric,
      message,
      runningCount: state === "running" ? 1 : 0,
      updatedAt: Date.now(),
    };
    server.publish(runStatus, current);
  }

  async function check() {
    const state = await settings.read();
    const values = state.status === "ready" ? state.values : monitorSettings.schema.parse({});
    if (!values.url) {
      setStatus("idle", values.label, null, "Set a URL in the plugin settings");
      return values.intervalSeconds;
    }
    try {
      // Rejects when the vault is locked; resolves undefined when the secret is not granted.
      const token = values.secretName ? await server.secrets.get(values.secretName) : undefined;
      if (values.secretName && token === undefined) {
        throw new Error(`Grant "${values.secretName}" to this plugin on the Plugins page`);
      }
      const result = await pollOnce(values, token, stop.signal);
      if (result.metric !== null) await series.append({ metric: result.metric });

      // Notify once per change. The last state lives in storage, so a restart does not repeat it.
      const previous = await server.storage.get<string>("lastState");
      if (previous !== result.state) {
        await server.storage.set("lastState", result.state);
        if (previous === "running" && result.state !== "running") {
          await server.notifications
            .send({
              id: `run-${result.state}-${Date.now()}`,
              title: `${values.label} ${result.state}`,
              body:
                result.metric === null
                  ? "Open the run."
                  : `${values.metricField}: ${result.metric}`,
              open: { screenId: "monitor" },
            })
            .catch((error) => console.error("Notification refused:", String(error)));
        }
      }
      setStatus(
        result.state,
        values.label,
        result.metric,
        `Last check ${new Date().toLocaleTimeString()}`,
      );
    } catch (error) {
      if (stop.signal.aborted) return values.intervalSeconds;
      setStatus(
        "error",
        values.label,
        null,
        error instanceof Error ? error.message : String(error),
      );
    }
    return values.intervalSeconds;
  }

  async function loop() {
    const seconds = await check().catch(() => 30);
    if (!stop.signal.aborted) timer = setTimeout(() => void loop(), seconds * 1000);
  }

  server.handle(runHistory, async ({ limit }) => {
    const samples = await series.range({ limit });
    return { points: samples.map((sample) => ({ x: sample.t, y: sample.v.metric })) };
  });
  // Always on: every agent can ask for the status, with no hook.
  server.registerAgentTool(
    defineAgentTool({
      name: "run_monitor_status",
      description: "Report the state and latest metric of the run watched by the run monitor.",
      input: z.object({}),
      execute() {
        return {
          text: `${current.label}: ${current.state}. ${current.message}`,
          structuredContent: current,
        };
      },
    }),
  );

  server.publish(runStatus, current);
  void loop();
  return () => {
    stop.abort();
    clearTimeout(timer);
  };
}
