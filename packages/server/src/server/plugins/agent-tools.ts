import { z } from "zod";
import type {
  AgentToolDefinition,
  AgentToolResult,
  PluginHookContext,
  PluginSessionOpenRequest,
  PluginHookAgent,
} from "@pimi/plugin/server";
import { toJsonSchemaCompat } from "@modelcontextprotocol/sdk/server/zod-json-schema-compat.js";

export const agentToolMetadataSchema = z
  .object({
    name: z
      .string()
      .regex(/^[a-z][a-z0-9_]*$/)
      .max(64),
    title: z.string().optional(),
    description: z.string(),
    inputSchema: z.record(z.string(), z.unknown()),
    pluginId: z.string().optional(),
    pluginInstanceId: z.string().optional(),
  })
  .strict();
export type AgentToolMetadata = z.infer<typeof agentToolMetadataSchema>;
export type AttachedAgentTool = AgentToolMetadata & { pluginId: string; pluginInstanceId: string };
export type SessionOpenWireRequest = Omit<PluginSessionOpenRequest, "tools"> & {
  tools: AgentToolMetadata[];
};

export interface PluginAgentToolsRuntime {
  isToolPluginAvailable(pluginId: string, pluginInstanceId: string): boolean;
  detachTools(agentId: string): void;
  callTool(
    pluginId: string,
    pluginInstanceId: string,
    agent: PluginHookAgent,
    name: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<AgentToolResult>;
}

// Go's RE2 regex engine (used by Antigravity ACP and other Go MCP clients when validating
// Draft-07 tool schemas) rejects PCRE lookarounds and backreferences. Drop incompatible
// `pattern` annotations from advertised JSON Schema; Zod still validates the full schema at call time.
const NON_RE2_PATTERN = /\(\?(?:[=!]|<[=!])|\\[1-9]/;

function sanitizeJsonSchemaForRe2(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeJsonSchemaForRe2);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === "pattern" && typeof entry === "string" && NON_RE2_PATTERN.test(entry)) {
      continue;
    }
    out[key] = sanitizeJsonSchemaForRe2(entry);
  }
  return out;
}

export function serializeAgentTool(tool: AgentToolDefinition): AgentToolMetadata {
  const inputSchema = sanitizeJsonSchemaForRe2(
    toJsonSchemaCompat(tool.input, { strictUnions: true, pipeStrategy: "input" }),
  ) as Record<string, unknown>;
  return agentToolMetadataSchema.parse({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema,
  });
}

// This store lives only in the plugin process. Definitions and parsed values never cross IPC.
export class PluginAgentTools {
  private readonly agents = new Map<string, AgentToolDefinition[]>();
  private readonly calls = new Map<string, { agentId: string; controller: AbortController }>();
  private readonly staticTools: AgentToolDefinition[] = [];

  /** A tool every agent gets while the plugin runs. Registered before the plugin reports ready. */
  registerStatic(tool: AgentToolDefinition): void {
    serializeAgentTool(tool);
    if (this.staticTools.some((existing) => existing.name === tool.name)) {
      throw new Error(`Duplicate agent tool: ${tool.name}`);
    }
    this.staticTools.push(tool);
  }

  staticCatalog(): AgentToolMetadata[] {
    return this.staticTools.map(serializeAgentTool);
  }

  attach(agentId: string, tools: AgentToolDefinition[]): AgentToolMetadata[] {
    const names = new Set<string>();
    const metadata = tools.map((tool) => {
      const serialized = serializeAgentTool(tool);
      if (names.has(tool.name)) throw new Error(`Duplicate agent tool: ${tool.name}`);
      names.add(tool.name);
      return serialized;
    });
    this.agents.set(agentId, tools);
    return metadata;
  }

  detach(agentId: string): void {
    this.agents.delete(agentId);
    for (const call of this.calls.values()) {
      if (call.agentId === agentId) call.controller.abort();
    }
  }

  cancel(requestId: string): void {
    this.calls.get(requestId)?.controller.abort();
  }

  close(): void {
    for (const call of this.calls.values()) call.controller.abort();
    this.agents.clear();
  }

  async call(
    requestId: string,
    agent: PluginHookAgent,
    name: string,
    input: unknown,
    pimi: PluginHookContext["pimi"],
  ): Promise<AgentToolResult> {
    const controller = new AbortController();
    this.calls.set(requestId, { agentId: agent.id, controller });
    try {
      const matches = (definition: AgentToolDefinition) => definition.name === name;
      const tool = this.agents.get(agent.id)?.find(matches) ?? this.staticTools.find(matches);
      if (!tool) throw new Error(`Agent tool not attached: ${name}`);
      const parsed = await tool.input.parseAsync(input);
      controller.signal.throwIfAborted();
      const result = await tool.execute(parsed, {
        agent,
        pimi,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      return result;
    } catch (error) {
      return { isError: true, text: error instanceof Error ? error.message : String(error) };
    } finally {
      this.calls.delete(requestId);
    }
  }
}
