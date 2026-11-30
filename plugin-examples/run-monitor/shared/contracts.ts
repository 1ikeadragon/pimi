import { defineRpc, defineSettings, defineTopic } from "@pimi/plugin";
import { z } from "zod";

export const monitorSettings = defineSettings({
  id: "monitor",
  scope: "host",
  version: 1,
  schema: z.object({
    label: z.string().trim().max(40).default("Training run"),
    url: z.string().trim().default(""),
    /** Name of a vault secret granted to this plugin on the Plugins page. Empty sends no token. */
    secretName: z.string().trim().default(""),
    stateField: z.string().trim().min(1).default("state"),
    metricField: z.string().trim().min(1).default("loss"),
    intervalSeconds: z.number().int().min(5).max(3600).default(30),
  }),
});

export const RunStateSchema = z.enum(["idle", "running", "finished", "failed", "error"]);
export type RunState = z.infer<typeof RunStateSchema>;

/** The latest poll result. The server publishes it; every screen and the sidebar read it. */
export const runStatus = defineTopic({
  name: "run.status",
  value: z.object({
    state: RunStateSchema,
    label: z.string(),
    metric: z.number().nullable(),
    message: z.string(),
    runningCount: z.number(),
    updatedAt: z.number(),
  }),
});

export const runHistory = defineRpc({
  name: "run.history",
  input: z.object({ limit: z.number().int().min(1).max(2000).default(500) }),
  output: z.object({ points: z.array(z.object({ x: z.number(), y: z.number() })) }),
});
