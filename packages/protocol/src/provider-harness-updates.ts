import { z } from "zod";

export const ProviderHarnessUpdateChannelSchema = z.enum([
  "antigravity",
  "claude-stable",
  "codex-cli",
  "codex-app",
  "copilot",
  "omp",
  "opencode-v1",
  "opencode-v2",
  "pi",
]);

/** How this host updates the CLI, worked out from where its binary lives. */
export const ProviderHarnessUpdateCommandSchema = z.object({
  method: z.enum(["npm", "brew", "self"]),
  /** The exact command the Update button runs, for display. */
  command: z.string(),
});

export const ProviderHarnessUpdateSchema = z.object({
  provider: z.string(),
  label: z.string(),
  channel: ProviderHarnessUpdateChannelSchema,
  installedVersion: z.string(),
  latestVersion: z.string().nullable(),
  status: z.enum(["current", "update_available", "unavailable", "managed"]),
  /** Null when the install method is not known, so there is nothing safe to run. */
  update: ProviderHarnessUpdateCommandSchema.nullable(),
});

export type ProviderHarnessUpdateCommand = z.infer<typeof ProviderHarnessUpdateCommandSchema>;
export type ProviderHarnessUpdate = z.infer<typeof ProviderHarnessUpdateSchema>;
export type ProviderHarnessUpdateChannel = z.infer<typeof ProviderHarnessUpdateChannelSchema>;
