import { z } from "zod";
import { PIMI_VISUALIZATION_GUIDE_TOOL } from "@pimi/protocol/chat-visualization";

import type { PimiToolCatalog, PimiToolDefinition, PimiToolResult } from "./types.js";

/**
 * Every agent session lists only these tools. Everything else sits behind `pimi_tools` and
 * `call_pimi_tool`, so a chat that never touches automations pays for neither their schemas (a
 * provider that sends every schema each turn) nor their names (a provider that defers schemas).
 */
const DEFAULT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "create_agent",
  "delegate",
  "send_agent_prompt",
  "list_agents",
  "get_agent_status",
  "cancel_agent",
  "list_providers",
  "list_chats",
  "create_chat",
  "list_projects",
  "recall_project_memory",
  "recall_global_memory",
  "create_pimi_task",
  "suggest_pimi_review",
  "browser_show",
  PIMI_VISUALIZATION_GUIDE_TOOL,
]);

const LOADER_TOOL_NAME = "pimi_tools";
const CALL_TOOL_NAME = "call_pimi_tool";

const GROUP_BY_TOOL: Readonly<Record<string, string>> = {
  get_agent_activity: "agents",
  update_agent: "agents",
  set_agent_mode: "agents",
  archive_agent: "agents",
  kill_agent: "agents",
  list_profiles: "profiles",
  inspect_provider: "profiles",
  list_models: "profiles",
  list_hosts: "chats",
  archive_chat: "chats",
  rename_chat: "chats",
  list_scripts: "scripts",
  start_script: "scripts",
  stop_script: "scripts",
  list_terminals: "terminals",
  create_terminal: "terminals",
  kill_terminal: "terminals",
  capture_terminal: "terminals",
  send_terminal_keys: "terminals",
  list_pending_permissions: "permissions",
  respond_to_permission: "permissions",
  search_pimi_codebase: "search",
  list_pimi_spaces: "spaces",
  search_pimi_spaces: "spaces",
  read_pimi_space_item: "spaces",
  list_pimi_space_icons: "spaces",
  create_pimi_space_diagram: "spaces",
  edit_pimi_space_diagram: "spaces",
  create_pimi_space_note: "spaces",
  edit_pimi_space_note: "spaces",
  add_pimi_space_image: "spaces",
  arrange_pimi_spaces: "spaces",
  delete_pimi_space_item: "spaces",
  list_pimi_tasks: "tasks",
  get_pimi_task: "tasks",
  update_pimi_task: "tasks",
  list_pimi_labels: "tasks",
  create_pimi_label: "tasks",
  set_pimi_label: "tasks",
  remember_project_note: "memory",
  forget_project_note: "memory",
  remember_global_note: "memory",
  forget_global_note: "memory",
  vault_list: "vault",
  vault_run: "vault",
  list_flows: "flows",
  run_flow: "flows",
  save_flow: "flows",
  submit_verdict: "flows",
  goal_start: "goals",
  goal_status: "goals",
  goal_steer: "goals",
  goal_control: "goals",
  goal_configure: "goals",
  goal_checkpoint: "goals",
  goal_submit_verification: "goals",
  submit_finding: "attack",
  finish_attack_run: "attack",
  get_annotation: "attack",
  report_annotation_result: "attack",
};

/** The groups that exist only for an agent of an Attack run, plus the browser it drives. */
const ATTACK_RUN_GROUPS: ReadonlySet<string> = new Set(["attack", "desktop", "browser"]);

/** Group names a loader-fed agent can ask for, for the prompt. Attack groups are left out: an Attack run's own prompt names its tools. */
export const LAZY_TOOL_GROUP_NAMES: readonly string[] = [
  ...new Set([...Object.values(GROUP_BY_TOOL), "automations", "heartbeats", "browser"]),
]
  .filter((group) => group !== "attack")
  .sort();

export function toolGroupOf(name: string): string {
  const mapped = GROUP_BY_TOOL[name];
  if (mapped) return mapped;
  if (name.startsWith("browser_")) return "browser";
  if (name.startsWith("desktop_")) return "desktop";
  if (name.includes("automation")) return "automations";
  if (name.includes("heartbeat")) return "heartbeats";
  return "other";
}

export interface LazyListing {
  /** List an Attack run's tools directly: for a provider that defers schemas, a name costs little and the run's prompt calls them by name. */
  listAttackRunTools?: boolean;
}

export interface SplitTools {
  listed: PimiToolDefinition[];
  groups: Map<string, PimiToolDefinition[]>;
}

export function splitToolsForLazyLoading(
  tools: Iterable<PimiToolDefinition>,
  listing: LazyListing = {},
): SplitTools {
  const listed: PimiToolDefinition[] = [];
  const groups = new Map<string, PimiToolDefinition[]>();
  for (const tool of tools) {
    const group = toolGroupOf(tool.name);
    if (
      tool.listed ||
      DEFAULT_TOOL_NAMES.has(tool.name) ||
      (listing.listAttackRunTools && ATTACK_RUN_GROUPS.has(group))
    ) {
      listed.push(tool);
      continue;
    }
    const members = groups.get(group) ?? [];
    members.push(tool);
    groups.set(group, members);
  }
  return { listed, groups };
}

function jsonSchemaOf(tool: PimiToolDefinition): unknown {
  const schema = tool.inputSchema;
  if (!schema) return { type: "object", properties: {} };
  const zodSchema = schema instanceof z.ZodType ? schema : z.object(schema);
  return z.toJSONSchema(zodSchema, { io: "input", unrepresentable: "any" });
}

function textResult(value: unknown): PimiToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

function describe(tools: PimiToolDefinition[]): PimiToolResult {
  return textResult(
    tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: jsonSchemaOf(tool),
    })),
  );
}

const LoaderInput = z.object({
  group: z.string().trim().min(1).optional(),
  tools: z.array(z.string().trim().min(1)).optional(),
});

function normalizeToolName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("mcp__pimi__")) return trimmed.slice("mcp__pimi__".length);
  if (trimmed.startsWith("pimi:")) return trimmed.slice("pimi:".length);
  if (trimmed.startsWith("pimi/")) return trimmed.slice("pimi/".length);
  return trimmed;
}

function resolveGroupName(requested: string, groupNames: readonly string[]): string | undefined {
  const lower = requested.trim().toLowerCase();
  const exact = groupNames.find((name) => name.toLowerCase() === lower);
  if (exact) return exact;
  // Tolerate singular/plural mismatches like "goal" -> "goals" or "task" -> "tasks".
  const plural = groupNames.find((name) => name.toLowerCase() === `${lower}s`);
  if (plural) return plural;
  if (lower.endsWith("s")) {
    const singular = groupNames.find((name) => name.toLowerCase() === lower.slice(0, -1));
    if (singular) return singular;
  }
  return undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRawArguments(rawArgs: unknown): Record<string, unknown> {
  if (typeof rawArgs === "string") {
    const trimmed = rawArgs.trim();
    if (!trimmed) return {};
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isPlainRecord(parsed)) return parsed;
    } catch {
      // Fall through to clear error below.
    }
    throw new Error(
      'call_pimi_tool "arguments" must be a JSON object matching the target tool schema.',
    );
  }
  if (!isPlainRecord(rawArgs)) {
    throw new Error(
      'call_pimi_tool "arguments" must be a JSON object matching the target tool schema.',
    );
  }
  return rawArgs;
}

function normalizeCallArguments(input: unknown): { name: string; args: Record<string, unknown> } {
  if (!isPlainRecord(input)) {
    throw new Error("call_pimi_tool expects an object with { name, arguments? }.");
  }
  const rawName = input.name;
  if (typeof rawName !== "string" || !rawName.trim()) {
    throw new Error('call_pimi_tool requires a non-empty string "name".');
  }
  const name = normalizeToolName(rawName);
  const rawArgs = input.arguments !== undefined ? input.arguments : input.args;
  if (rawArgs !== undefined) {
    return { name, args: parseRawArguments(rawArgs) };
  }
  // If the caller placed tool parameters directly at top level alongside `name`, forward them.
  const forwarded: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "name" || key === "arguments" || key === "args") continue;
    forwarded[key] = value;
  }
  return { name, args: forwarded };
}

export function createLazyLoaderTools(
  groups: Map<string, PimiToolDefinition[]>,
  listedTools: readonly PimiToolDefinition[],
  execute: (name: string, args: unknown, signal?: AbortSignal) => Promise<PimiToolResult>,
): PimiToolDefinition[] {
  if (groups.size === 0) return [];
  const groupNames = [...groups.keys()].sort();
  const byName = new Map<string, PimiToolDefinition>();
  for (const members of groups.values()) {
    for (const tool of members) byName.set(tool.name, tool);
  }
  const allByName = new Map<string, PimiToolDefinition>(byName);
  for (const tool of listedTools) allByName.set(tool.name, tool);
  return [
    {
      name: LOADER_TOOL_NAME,
      title: "Load Pimi tools",
      description: `More Pimi tools exist beyond the ones listed. Call this with a group to get each tool's description and input schema, or with tools to get only the ones you name, then run one with ${CALL_TOOL_NAME}. Available groups in this session: ${groupNames.join(", ")}. Call with no arguments to list the tool names in every group.`,
      inputSchema: {
        group: z
          .string()
          .optional()
          .describe(`Group to inspect. Available in this session: ${groupNames.join(", ")}.`),
        tools: z
          .array(z.string())
          .optional()
          .describe("Specific Pimi tool names to inspect, e.g. ['list_models', 'list_profiles']."),
      },
      handler: async (input) => {
        const parsed = LoaderInput.safeParse(input ?? {});
        if (!parsed.success) {
          return {
            ...textResult(
              `Invalid pimi_tools input: pass optional group (${groupNames.join(", ")}) or tools (array of tool names), or no arguments to list all groups.`,
            ),
            isError: true,
          };
        }
        const { group, tools } = parsed.data;
        if (tools?.length) {
          const resolvedNames = tools.map(normalizeToolName);
          const unknown = resolvedNames.filter((name) => !allByName.has(name));
          if (unknown.length) {
            return {
              ...textResult(
                `Unknown tools: ${unknown.join(", ")}. Call ${LOADER_TOOL_NAME} with no arguments to list every available tool in this session.`,
              ),
              isError: true,
            };
          }
          return describe(resolvedNames.map((name) => allByName.get(name)!));
        }
        if (!group) {
          return textResult(
            Object.fromEntries(
              groupNames.map((name) => [name, groups.get(name)!.map((tool) => tool.name)]),
            ),
          );
        }
        const matchedGroup = resolveGroupName(group, groupNames);
        if (!matchedGroup) {
          return {
            ...textResult(
              `Group "${group}" is not available in this session. Available groups: ${groupNames.join(", ")}.`,
            ),
            isError: true,
          };
        }
        return describe(groups.get(matchedGroup)!);
      },
    },
    {
      name: CALL_TOOL_NAME,
      title: "Call a Pimi tool",
      description: `Run a Pimi tool loaded with ${LOADER_TOOL_NAME}. Pass its bare name (for example "list_models") and arguments as a JSON object matching its schema.`,
      inputSchema: {
        name: z.string().describe("Bare Pimi tool name from pimi_tools, e.g. list_models."),
        arguments: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("JSON object of arguments matching the tool's inputSchema."),
      },
      handler: async (input, context) => {
        let name: string;
        let args: Record<string, unknown>;
        try {
          ({ name, args } = normalizeCallArguments(input));
        } catch (error) {
          return {
            ...textResult(error instanceof Error ? error.message : String(error)),
            isError: true,
          };
        }
        if (!allByName.has(name)) {
          return {
            ...textResult(
              `${name} is not an available Pimi tool in this session. Call ${LOADER_TOOL_NAME} with no arguments to list available tools.`,
            ),
            isError: true,
          };
        }
        return execute(name, args, context.signal);
      },
    },
  ];
}

/**
 * The catalog an agent session sees: the core tools and the loader. A tool outside them stays
 * callable by name, so an agent that already knows it (resumed history, a stale schema) is not
 * refused.
 */
export function lazyPimiToolCatalog(
  catalog: PimiToolCatalog,
  listing: LazyListing = {},
): PimiToolCatalog {
  const { listed, groups } = splitToolsForLazyLoading(catalog.tools.values(), listing);
  const loaderTools = new Map(
    createLazyLoaderTools(groups, listed, (name, args, signal) =>
      catalog.executeTool(name, args, { signal }),
    ).map((tool) => [tool.name, tool]),
  );
  const tools = new Map<string, PimiToolDefinition>([
    ...listed.map((tool): [string, PimiToolDefinition] => [tool.name, tool]),
    ...loaderTools,
  ]);
  return {
    tools,
    getTool: (name) => tools.get(name) ?? catalog.getTool(name),
    executeTool: (name, input, context) => {
      const loaderTool = loaderTools.get(name);
      return loaderTool
        ? loaderTool.handler(input, context ?? {})
        : catalog.executeTool(name, input, context);
    },
  };
}
