/**
 * The instructions Pimi adds to every interactive chat, as named parts. Launch joins them into
 * `daemonAppendSystemPrompt`; the Instructions view lists the same parts, so what the user reads
 * is what the agent got.
 */
import type { InstructionBuiltinPart, InstructionLayer } from "@pimi/protocol/messages";
import type { ProviderPimiToolsPolicy } from "@pimi/protocol/provider-config";
import type { AgentSessionConfig } from "../agent-sdk-types.js";
import { isPimiToolEnabled, isPimiToolPolicyEnabled } from "../pimi-tool-policy.js";
import { LAZY_TOOL_GROUP_NAMES } from "../tools/lazy-tool-groups.js";
import { CREW_LEAD_INSTRUCTIONS } from "../tools/crew-delegate.js";
import { memoryRecallInstructions } from "../tools/project-memory-tools.js";
import { previewText } from "./layer.js";

// ---

/** Scopes Pimi's tools and keeps agents from opening a browser to check their own visuals. */
export const PIMI_SCOPE_INSTRUCTIONS =
  "You do not need Pimi tools to read, edit, or run code. To show a chart or diagram, write its block in your reply: Pimi draws it. Do not open a browser, take a screenshot, load browser tools, or start a server to check or show your own chart or page, unless the user asked for browser work.";

// Without its tools an agent asked to delegate or remember improvises: it runs `claude -p` or
// `codex exec` in a shell, or writes Pimi's memory files by hand. Neither shows up in Pimi.
/** The lead instructions for a chat in Crew mode that can reach the `delegate` tool. */
export function crewLeadInstructions(
  config: AgentSessionConfig,
  hostToolsEnabled: boolean,
  policy: ProviderPimiToolsPolicy | undefined,
): string[] {
  const delegates = config.crew && hostToolsEnabled && isPimiToolEnabled(policy, "delegate");
  return delegates ? [CREW_LEAD_INSTRUCTIONS] : [];
}

function pimiToolsOffInstructions(provider: string, hostToolsEnabled: boolean): string {
  const [where, fix] = hostToolsEnabled
    ? [
        `for this provider (${provider})`,
        `switch this chat to another provider, or remove "pimiTools": { "enabled": false } from agents.providers.${provider} in this host's Pimi config.json`,
      ]
    : [
        "on this host",
        "turn on Enable Pimi tools under Orchestration in this host's settings in Pimi",
      ];
  return `Pimi's agent tools are turned off ${where}, so you cannot start other agents or providers, use shared memory, or track tasks here. If the user asks for one of these, say that Pimi tools are off ${where} and that they can ${fix}. Do not run claude, codex, opencode, or another agent CLI from a shell instead. Do not write Pimi's memory or task files yourself.`;
}

// Only what an agent must know before it picks a tool lives here. How to use a tool is in that
// tool's description, which the agent reads once the tool is listed or loaded.
export function pimiActionInstructions(input: {
  policy: ProviderPimiToolsPolicy | undefined;
  provider: string;
  hostToolsEnabled: boolean;
}): string[] {
  const { policy } = input;
  if (!isPimiToolPolicyEnabled(policy)) {
    return [pimiToolsOffInstructions(input.provider, input.hostToolsEnabled)];
  }
  const instructions = [
    `Pimi lists only its core tools directly. Tools in other groups (${LAZY_TOOL_GROUP_NAMES.join(", ")}) are not directly callable by name until loaded: call pimi_tools with a group (or no arguments to see which groups are available in this session), then invoke a tool with call_pimi_tool.`,
  ];
  if (isPimiToolEnabled(policy, "create_pimi_task")) {
    instructions.push(
      "When the user asks to add, track, or remember a task or to-do, call create_pimi_task.",
    );
  }
  if (isPimiToolEnabled(policy, "create_agent")) {
    instructions.push(
      'When the user asks for another agent, a worker, a second opinion, parallel workers, or another provider or model ("ask another agent", "use opencode to", "split this between two agents"), call create_agent once per worker. Do this even when the worker runs on your own provider. Do not use your built-in subagent tool (Task or Agent) or an agent CLI in a shell (claude, codex, opencode, gemini) for this: the user cannot see what those do. Use them only for your own lookups.',
    );
  }
  if (isPimiToolEnabled(policy, "create_chat")) {
    instructions.push(
      'When the user asks to open or start a new chat, or to do something "in a new chat", call create_chat with initialPrompt (and a short title). That chat belongs to the user: its agent is not your subagent and does not report to you.',
    );
  }
  if (isPimiToolEnabled(policy, "suggest_pimi_review")) {
    instructions.push(
      "When you finish changing files inside a Git repository in an interactive chat, call suggest_pimi_review with a one-line summary of what changed. Skip it when the working folder is not a Git checkout.",
    );
  }
  if (isPimiToolEnabled(policy, "browser_show")) {
    instructions.push(
      "When the user asks to see or open a web page or link, or you want them to look at one (for example a dev server you started), call browser_show with the URL. Also write the link in your reply.",
    );
  }
  return instructions;
}

// ---

export interface PimiInstructionPart {
  part: InstructionBuiltinPart;
  /** Each entry is one paragraph of the launch prompt. */
  texts: string[];
}

export interface PimiInstructionInputs {
  /** An interactive chat gets the scope, action, visualization and crew parts. */
  interactiveChat: boolean;
  config: AgentSessionConfig;
  hostToolsEnabled: boolean;
  policy: ProviderPimiToolsPolicy | undefined;
  /** The visualization text the chat gets, already chosen from the skill and guide-tool state. */
  visualizationInstructions: string;
  /** The chat may call the memory tools: not internal, not a history load, caller auth present. */
  canRecallMemory: boolean;
  /** The user's vault prompt lines; empty while the user has no vault. */
  vaultInstructions: string[];
}

/** The parts in launch order. A part with no text is left out. */
export function buildPimiInstructionParts(input: PimiInstructionInputs): PimiInstructionPart[] {
  const parts: PimiInstructionPart[] = [];
  if (input.interactiveChat) {
    parts.push(
      { part: "scope", texts: [PIMI_SCOPE_INSTRUCTIONS] },
      {
        part: "actions",
        texts: pimiActionInstructions({
          policy: input.policy,
          provider: input.config.provider,
          hostToolsEnabled: input.hostToolsEnabled,
        }),
      },
      { part: "visualization", texts: [input.visualizationInstructions] },
      {
        part: "crew_lead",
        texts: crewLeadInstructions(input.config, input.hostToolsEnabled, input.policy),
      },
    );
  }
  parts.push(
    { part: "memory", texts: input.canRecallMemory ? memoryRecallInstructions(input.policy) : [] },
    { part: "vault", texts: input.canRecallMemory ? input.vaultInstructions : [] },
  );
  return parts.filter((entry) => entry.texts.length > 0);
}

/** What launch hands a provider as `daemonAppendSystemPrompt`: the host prompt, then the parts. */
export function composeDaemonAppendPrompt(
  hostPrompt: string,
  parts: readonly PimiInstructionPart[],
): string {
  const additionalPrompt = parts.flatMap((entry) => entry.texts).join("\n\n");
  return [hostPrompt.trim(), additionalPrompt].filter(Boolean).join("\n\n");
}

// ---

function pimiLayer(
  fields: Pick<InstructionLayer, "id" | "kind" | "scope" | "name" | "builtinPart">,
  text: string,
): InstructionLayer {
  const preview = previewText(text);
  return {
    ...fields,
    origin: "pimi",
    path: null,
    displayPath: null,
    status: "loaded",
    reason: null,
    importedBy: null,
    symlinkTarget: null,
    insideWorkspace: false,
    sizeBytes: Buffer.byteLength(text),
    preview: preview.text,
    previewTruncated: preview.truncated,
  };
}

/**
 * The layers Pimi adds on top of the provider's own files, in the order the prompt carries them:
 * the agent profile's instructions (or the chat's own system prompt), the host System prompt,
 * then the built-in parts.
 */
export function pimiInstructionLayers(input: {
  /** The chat's system prompt, as persisted: profile instructions followed by any caller prompt. */
  systemPrompt: string | null;
  profileName: string | null;
  hostPrompt: string;
  parts: readonly PimiInstructionPart[];
}): InstructionLayer[] {
  const layers: InstructionLayer[] = [];
  const systemPrompt = input.systemPrompt?.trim();
  if (systemPrompt) {
    layers.push(
      pimiLayer(
        {
          id: "pimi:profile",
          kind: "profile",
          scope: "chat",
          name: input.profileName,
          builtinPart: null,
        },
        systemPrompt,
      ),
    );
  }
  if (input.hostPrompt.length > 0) {
    layers.push(
      pimiLayer(
        {
          id: "pimi:host-prompt",
          kind: "host_prompt",
          scope: "host",
          name: null,
          builtinPart: null,
        },
        input.hostPrompt,
      ),
    );
  }
  for (const entry of input.parts) {
    layers.push(
      pimiLayer(
        {
          id: `pimi:builtin:${entry.part}`,
          kind: "builtin",
          scope: "host",
          name: null,
          builtinPart: entry.part,
        },
        entry.texts.join("\n\n"),
      ),
    );
  }
  return layers;
}
