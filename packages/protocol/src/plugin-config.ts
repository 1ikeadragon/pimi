import { z } from "zod";

export const PluginIdSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);
// Semver validation belongs at the manifest/runtime boundary, not on the wire.
export const PluginRequirementsSchema = z.object({
  pimi: z.string().optional(),
});
export type PluginRequirements = z.infer<typeof PluginRequirementsSchema>;

export const DirectoryPluginSourceSchema = z
  .object({
    source: z.literal("directory"),
    path: z.string().min(1),
    enabled: z.boolean().optional(),
    /** Vault secret names the user granted this plugin. A consent record, not a sandbox. */
    secrets: z.array(z.string()).optional(),
  })
  .strict();

export const PluginSourceSchema = z.discriminatedUnion("source", [DirectoryPluginSourceSchema]);

export type PluginSource = z.infer<typeof PluginSourceSchema>;
