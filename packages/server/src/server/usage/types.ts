import type { UsageSpeed } from "./prices.js";

export type UsageProvider = "claude" | "codex" | "opencode";

export interface UsageEventRow {
  ts: number;
  provider: UsageProvider;
  model: string | null;
  sessionId: string;
  subagentId: string | null;
  parentSessionId: string | null;
  cwd: string | null;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  // The part of `cacheWrite` written with Claude's one-hour TTL.
  cacheWrite1h: number;
  output: number;
  reasoning: number;
  total: number;
  speed: UsageSpeed;
  usGeo: boolean;
  costUsd: number | null;
  dedupeKey: string;
}

export interface UsageToolCallRow {
  callId: string;
  ts: number;
  provider: UsageProvider;
  sessionId: string;
  name: string;
}

// One prompt of a provider session. `text` holds the first PROMPT_TEXT_MAX_CHARS characters and
// stays in the daemon's database.
export interface UsagePromptRow {
  dedupeKey: string;
  ts: number;
  provider: UsageProvider;
  sessionId: string;
  subagentId: string | null;
  parentSessionId: string | null;
  // Written by an agent (a subagent's task, a Codex guardian review), not by the user.
  byAgent: boolean;
  cwd: string | null;
  chars: number;
  words: number;
  thanks: boolean;
  text: string;
}

export interface UsageSink {
  event(row: UsageEventRow): void;
  toolCall(row: UsageToolCallRow): void;
  prompt(row: UsagePromptRow): void;
}

// What a parser could not use during one read. The scanner sums these per scan, so unreadable
// input shows up in the scan summary instead of vanishing.
export interface UsageParseDiagnostics {
  malformedLines: number;
  forkCopiesSuppressed: number;
}

// One parser instance reads one transcript file from a byte offset. `state` is what the next
// incremental read of the same file needs to continue (for example the current model).
export interface UsageLineParser {
  // A line is parsed only when it contains one of these. Transcripts carry multi-megabyte request
  // blobs; the filter keeps them from ever reaching JSON.parse.
  readonly needles: readonly Buffer[];
  // A line containing one of these is skipped even when a needle matched: Claude's user lines are
  // mostly tool results, some of them megabytes long, and none of them is a prompt.
  readonly rejects?: readonly Buffer[];
  handle(line: string, sink: UsageSink): void;
  // Called once after the last line of a read, for output the parser held back.
  finish?(sink: UsageSink): void;
  state(): unknown;
  diagnostics(): UsageParseDiagnostics;
}

export function toNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function parseTimestamp(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
