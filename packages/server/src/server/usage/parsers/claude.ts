import { basename } from "node:path";
import { requestCostUsd, type UsageSpeed } from "../prices.js";
import {
  isRecord,
  parseTimestamp,
  toNumber,
  type UsageEventRow,
  type UsageLineParser,
  type UsageParseDiagnostics,
  type UsageSink,
} from "../types.js";
import { promptRow, promptText } from "../prompt-text.js";

function emitToolCalls(input: {
  message: Record<string, unknown>;
  ts: number;
  sessionId: string;
  sink: UsageSink;
}): void {
  const { message, ts, sessionId, sink } = input;
  if (!Array.isArray(message.content)) return;
  for (const block of message.content) {
    if (!isRecord(block) || block.type !== "tool_use") continue;
    const callId = typeof block.id === "string" ? block.id : null;
    const name = typeof block.name === "string" ? block.name : null;
    if (callId && name) sink.toolCall({ callId, ts, provider: "claude", sessionId, name });
  }
}

function userText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (isRecord(block) && block.type === "text" && typeof block.text === "string")
      parts.push(block.text);
  }
  return parts.join("\n");
}

// A user line is a prompt when a person or a parent agent wrote it. Claude Code also writes user
// lines for tool results (filtered before parsing, see `rejects`), injected context (`isMeta`:
// skill bodies, image captions, peer and system notes), compaction summaries, and background task
// notifications; none of those count. A subagent transcript's prompt is its parent's task.
function emitPrompt(line: Record<string, unknown>, fileId: string | null, sink: UsageSink): void {
  if (line.isMeta === true || line.isCompactSummary === true) return;
  if (line.isVisibleInTranscriptOnly === true || line.promptSource === "system") return;
  const origin = isRecord(line.origin) ? line.origin.kind : null;
  if (origin === "task-notification" || origin === "peer") return;
  const message = line.message;
  if (!isRecord(message) || message.role !== "user") return;
  const ts = parseTimestamp(line.timestamp);
  const sessionId = typeof line.sessionId === "string" ? line.sessionId : null;
  if (ts === null || sessionId === null) return;
  const text = promptText(userText(message.content));
  if (text === null) return;
  const subagentId = subagentIdOf(line, fileId);
  sink.prompt(
    promptRow({
      provider: "claude",
      ts,
      sessionId,
      subagentId,
      parentSessionId: subagentId === null ? null : sessionId,
      byAgent: subagentId !== null || line.isSidechain === true,
      cwd: typeof line.cwd === "string" ? line.cwd : null,
      text,
      key: typeof line.uuid === "string" ? line.uuid : null,
    }),
  );
}

function subagentIdOf(line: Record<string, unknown>, fileId: string | null): string | null {
  if (fileId === null) return null;
  return typeof line.agentId === "string" ? `agent-${line.agentId}` : fileId;
}

function buildEvent(
  line: Record<string, unknown>,
  message: Record<string, unknown>,
  usage: Record<string, unknown>,
  fileId: string | null,
): UsageEventRow | null {
  const ts = parseTimestamp(line.timestamp);
  const sessionId = typeof line.sessionId === "string" ? line.sessionId : null;
  const messageId = typeof message.id === "string" ? message.id : null;
  const key = messageId ?? (typeof line.uuid === "string" ? line.uuid : null);
  if (ts === null || sessionId === null || key === null) return null;
  const model = typeof message.model === "string" ? message.model : null;
  const input = toNumber(usage.input_tokens);
  const cacheRead = toNumber(usage.cache_read_input_tokens);
  const cacheWrite = toNumber(usage.cache_creation_input_tokens);
  const output = toNumber(usage.output_tokens);
  const total = input + cacheRead + cacheWrite + output;
  if (total === 0) return null;
  const cacheCreation = isRecord(usage.cache_creation) ? usage.cache_creation : null;
  const cacheWrite1h = cacheCreation
    ? Math.min(cacheWrite, toNumber(cacheCreation.ephemeral_1h_input_tokens))
    : 0;
  const speed: UsageSpeed = usage.speed === "fast" ? "fast" : "standard";
  const usGeo = usage.inference_geo === "us";
  const details = isRecord(usage.output_tokens_details) ? usage.output_tokens_details : null;
  const subagentId = subagentIdOf(line, fileId);
  const requestId = typeof line.requestId === "string" ? line.requestId : "";
  return {
    ts,
    provider: "claude",
    model,
    sessionId,
    subagentId,
    parentSessionId: subagentId === null ? null : sessionId,
    cwd: typeof line.cwd === "string" ? line.cwd : null,
    input,
    cacheRead,
    cacheWrite,
    cacheWrite1h,
    output,
    reasoning: details ? toNumber(details.thinking_tokens) : 0,
    total,
    speed,
    usGeo,
    costUsd: requestCostUsd({
      provider: "claude",
      model,
      input,
      cacheRead,
      cacheWrite,
      cacheWrite1h,
      output,
      speed,
      usGeo,
    }),
    dedupeKey: `claude:${key}:${requestId}`,
  };
}

// Claude Code writes one JSONL line per content block of a response, and every line of one
// response repeats the same `message.usage`. The response is identified by message id plus
// request id; the store keeps one row per key (and the larger total if a streamed partial was
// written first). Subagent transcripts live in <session>/subagents/agent-*.jsonl and carry the
// parent's sessionId. Sidechain requests are separate API calls, so they are counted once here and
// never again in the parent.
export function createClaudeParser(path: string): UsageLineParser {
  const fileId = path.includes("/subagents/") ? basename(path, ".jsonl") : null;
  const diagnostics: UsageParseDiagnostics = { malformedLines: 0, forkCopiesSuppressed: 0 };
  return {
    needles: [Buffer.from('"type":"assistant"'), Buffer.from('"type":"user"')],
    rejects: [Buffer.from('"type":"tool_result"')],
    state: () => null,
    diagnostics: () => diagnostics,
    handle(raw: string, sink: UsageSink): void {
      let line: unknown;
      try {
        line = JSON.parse(raw);
      } catch {
        diagnostics.malformedLines += 1;
        return;
      }
      if (!isRecord(line)) return;
      if (line.type === "user") {
        emitPrompt(line, fileId, sink);
        return;
      }
      if (line.type !== "assistant") return;
      const message = line.message;
      if (!isRecord(message) || !isRecord(message.usage) || message.model === "<synthetic>") return;
      const ts = parseTimestamp(line.timestamp);
      if (ts !== null && typeof line.sessionId === "string")
        emitToolCalls({ message, ts, sessionId: line.sessionId, sink });
      const event = buildEvent(line, message, message.usage, fileId);
      if (event) sink.event(event);
    },
  };
}
