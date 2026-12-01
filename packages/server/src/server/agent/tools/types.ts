import type { z } from "zod";
import type { ProviderPimiToolsPolicy } from "@pimi/protocol/provider-config";

export function formatZodError(error: z.ZodError): string {
  const details = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "input";
    return `${path}: ${issue.message}`;
  });
  return `Invalid tool input — ${details.join("; ")}`;
}

export class PimiToolInputError extends Error {
  readonly status = 400;

  readonly issues?: z.ZodError["issues"];

  constructor(message: string, issues?: z.ZodError["issues"]) {
    super(message);
    this.issues = issues;
    this.name = "PimiToolInputError";
  }
}

export interface PimiToolExecutionContext {
  signal?: AbortSignal;
  sendUpdate?: (update: PimiToolResult) => void;
}

export interface PimiToolResult {
  content: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export interface PimiToolConfig {
  title?: string;
  description?: string;
  inputSchema?: z.ZodRawShape | z.ZodType;
  outputSchema?: z.ZodRawShape;
  listed?: true;
}

export interface PimiToolDefinition extends PimiToolConfig {
  name: string;
  description: string;
  /** Listed in every session instead of behind `pimi_tools`. Plugin tools set it: the user installed them for agents to call. */
  listed?: true;
  handler: (input: unknown, context: PimiToolExecutionContext) => Promise<PimiToolResult>;
}

export interface PimiToolCatalog {
  tools: ReadonlyMap<string, PimiToolDefinition>;
  getTool(name: string): PimiToolDefinition | undefined;
  executeTool(
    name: string,
    input: unknown,
    context?: PimiToolExecutionContext,
  ): Promise<PimiToolResult>;
}

export interface PimiToolRuntimeContext {
  callerAgentId?: string;
  pimiToolPolicy?: ProviderPimiToolsPolicy;
  /** The caller carries an Attack run's label, so the Attack and desktop tools exist for it. */
  attackRun?: boolean;
  /** The caller's session leads a crew, so `delegate` exists for it. Unset: read the live agent. */
  crew?: boolean;
  enableVoiceTools?: boolean;
  voiceOnly?: boolean;
}

export type PimiToolCatalogFactory = (
  context: PimiToolRuntimeContext,
) => PimiToolCatalog | Promise<PimiToolCatalog>;
