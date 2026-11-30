import { createHash } from "node:crypto";
import { parseAgentMessages } from "../agent/agent-messages/envelope.js";
import type { UsagePromptRow, UsageProvider } from "./types.js";

// The ledger keeps a prompt's first characters only: enough for Recap's go-to and shortest prompt.
export const PROMPT_TEXT_MAX_CHARS = 100;
const THANKS = /\b(thanks|thank you|thank u|thx|ty)\b/i;
// The conversation summary Pimi attaches when a chat switches provider (see agent/provider-switch).
const CARRIED_CONTEXT_BLOCK = /<chat-history-summary>\n[\s\S]*\n<\/chat-history-summary>\n*/;
// Text a CLI writes into the user turn itself: slash-command and shell echoes, background task
// results, interrupt markers. None of it is something the user typed as a prompt.
const NOT_TYPED_PREFIXES = [
  "<command-name>",
  "<command-message>",
  "<local-command-",
  "<bash-input>",
  "<bash-stdout>",
  "<bash-stderr>",
  "<task-notification>",
  "[Request interrupted",
];

/**
 * What the user wrote in one user turn, or null when the turn holds no prompt. Pimi delivers
 * prompts in a `<pimi-system>` envelope; a `user-message` envelope is the user's text, any other
 * kind is one agent messaging another.
 */
export function promptText(raw: string): string | null {
  let text = raw.includes("<chat-history-summary>") ? raw.replace(CARRIED_CONTEXT_BLOCK, "") : raw;
  text = text.trim();
  if (!text) return null;
  if (text.startsWith("<pimi-system ")) {
    const messages = parseAgentMessages(text);
    if (messages === null) return null;
    text = messages
      .filter((message) => message.source === null)
      .map((message) => message.text)
      .join("\n")
      .trim();
    if (!text) return null;
  }
  if (NOT_TYPED_PREFIXES.some((prefix) => text.startsWith(prefix))) return null;
  return text;
}

export interface PromptInput {
  provider: UsageProvider;
  ts: number;
  sessionId: string;
  subagentId: string | null;
  parentSessionId: string | null;
  byAgent: boolean;
  cwd: string | null;
  text: string;
  // The provider's id for the turn; without one the key is built from the time and the text.
  key: string | null;
}

export function promptRow(input: PromptInput): UsagePromptRow {
  const { text } = input;
  const key =
    input.key ??
    `${input.sessionId}:${input.ts}:${createHash("sha256").update(text).digest("hex").slice(0, 16)}`;
  return {
    dedupeKey: `${input.provider}:${key}`,
    ts: input.ts,
    provider: input.provider,
    sessionId: input.sessionId,
    subagentId: input.subagentId,
    parentSessionId: input.parentSessionId,
    byAgent: input.byAgent,
    cwd: input.cwd,
    chars: text.length,
    words: text.split(/\s+/).length,
    thanks: THANKS.test(text),
    text: text.slice(0, PROMPT_TEXT_MAX_CHARS),
  };
}
