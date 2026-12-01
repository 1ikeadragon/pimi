import { z } from "zod";
import type { ProviderPimiToolsPolicy } from "@pimi/protocol/provider-config";
import {
  ProjectNoteKeySchema,
  ProjectNoteTextSchema,
  type ProjectMemory,
} from "../../project-memory.js";
import type { PimiToolConfig, PimiToolResult } from "./types.js";
import { isPimiToolEnabled } from "../pimi-tool-policy.js";

export const RECALL_PROJECT_MEMORY_TOOL = "recall_project_memory";
export const RECALL_GLOBAL_MEMORY_TOOL = "recall_global_memory";

export function memoryRecallInstructions(policy: ProviderPimiToolsPolicy | undefined): string[] {
  const instructions = [];
  if (isPimiToolEnabled(policy, RECALL_PROJECT_MEMORY_TOOL)) {
    instructions.push(
      `When the task depends on a decision or rule of this project that you were not told (for example which package manager or test command to use), call ${RECALL_PROJECT_MEMORY_TOOL} before you guess.`,
    );
  }
  if (isPimiToolEnabled(policy, RECALL_GLOBAL_MEMORY_TOOL)) {
    instructions.push(
      `When the task depends on a preference of the user that you were not told (for example how they write commit messages), call ${RECALL_GLOBAL_MEMORY_TOOL}.`,
    );
  }
  return instructions.length ? [instructions.join(" ")] : [];
}

interface RegisterProjectMemoryToolsOptions {
  registerTool: <Input>(
    name: string,
    config: PimiToolConfig,
    handler: (input: Input) => Promise<PimiToolResult>,
  ) => void;
  memory: ProjectMemory;
  resolveProjectId: () => Promise<string>;
  assertGlobalAllowed?: () => void;
}

export function registerProjectMemoryTools({
  registerTool,
  memory,
  resolveProjectId,
  assertGlobalAllowed,
}: RegisterProjectMemoryToolsOptions): void {
  for (const scope of ["project", "global"] as const) {
    const global = scope === "global";
    const recall = global ? RECALL_GLOBAL_MEMORY_TOOL : RECALL_PROJECT_MEMORY_TOOL;
    const audience = global ? "all projects on this host" : "this project and its worktrees";
    const resolveScope = async () => {
      if (global) {
        if (assertGlobalAllowed) {
          assertGlobalAllowed();
        } else {
          await resolveProjectId();
        }
        return null;
      }
      return resolveProjectId();
    };
    registerTool(
      recall,
      {
        title: global ? "Recall memory across projects" : "Recall project memory",
        description: `Recall notes shared with ${audience}. Omit key to list the note keys, then call again with the key you need. When a note and the user's current request disagree, do what the user asks.${global ? " Where a project note disagrees, the project note wins." : ""}`,
        inputSchema: z.strictObject({ key: ProjectNoteKeySchema.optional() }),
      },
      async ({ key }: { key?: string }) => {
        const scopeId = await resolveScope();
        return {
          content: [],
          structuredContent: key
            ? { note: await memory.recall(scopeId, key) }
            : { notes: await memory.list(scopeId) },
        };
      },
    );
    registerTool(
      `remember_${scope}_note`,
      {
        title: global ? "Remember across projects" : "Remember project note",
        description: global
          ? "Save a preference of the user for every project. Call it only when the user asks you to remember something across projects. Never save project details, passwords, tokens, keys, or copies of chat messages."
          : "Save or replace a named note that later agents in this project can read. Call it only when the user asks you to remember something. Write one fact or rule per note in a sentence or two. Never save passwords, tokens, keys, or copies of chat messages.",
        inputSchema: z.strictObject({ key: ProjectNoteKeySchema, text: ProjectNoteTextSchema }),
      },
      async ({ key, text }: { key: string; text: string }) => {
        await memory.remember(await resolveScope(), key, text);
        return { content: [], structuredContent: { key, saved: true } };
      },
    );
    registerTool(
      `forget_${scope}_note`,
      {
        title: global ? "Forget across projects" : "Forget project note",
        description: `Delete a named note shared with ${audience} when the user asks to forget it. If you do not know the key, call ${recall} without a key to list them.`,
        inputSchema: z.strictObject({ key: ProjectNoteKeySchema }),
      },
      async ({ key }: { key: string }) => {
        const removed = await memory.forget(await resolveScope(), key);
        return { content: [], structuredContent: { key, removed } };
      },
    );
  }
}
