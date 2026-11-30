import type { PimiDatabase } from "../db/pimi-db.js";
import type { OwnerInfo } from "../usage/aggregate.js";

// Recap's view of the usage ledger: every Claude Code, Codex and OpenCode session on the host,
// run in Pimi or not. A unit is one agent: a provider session, or a Claude subagent inside one.

// A turn runs from a prompt to the unit's last request before the next prompt. A unit with no
// prompt in view (a subagent whose task was cut by the period, a Codex guardian) has only requests,
// so a quiet gap this long also ends a turn. It is a heuristic: a single tool call that runs longer
// without a request between splits its turn in two, and two prompts' work closer than this with
// the prompt missing from the ledger merges.
const TURN_IDLE_MS = 30 * 60_000;

export interface Turn {
  start: number;
  end: number;
}

export interface LedgerPrompt {
  ts: number;
  chars: number;
  words: number;
  thanks: boolean;
  text: string;
  cwd: string | null;
  // The model of the first request that answered it; null when none is in the ledger.
  model: string | null;
}

export interface LedgerChat {
  key: string;
  provider: string;
  owner: OwnerInfo | null;
  prompts: LedgerPrompt[];
  turns: Turn[];
}

export interface LedgerRead {
  // Chats with at least one prompt the user typed, by `provider:sessionId` of the top session.
  chats: Map<string, LedgerChat>;
  // Turns of every unit, chats, subagents and agents prompted by Pimi.
  turns: Turn[];
  agents: number;
  subagents: number;
  longestRun: { chatKey: string; owner: OwnerInfo | null; ms: number } | null;
  tools: Map<string, number>;
  // Tool calls per chat key, for the narrative digest.
  chatTools: Map<string, Map<string, number>>;
}

interface PromptRow {
  ts: number;
  byAgent: boolean;
  chars: number;
  words: number;
  thanks: boolean;
  text: string;
  cwd: string | null;
}

interface Unit {
  provider: string;
  sessionId: string;
  subagentId: string | null;
  parentSessionId: string | null;
  prompts: PromptRow[];
  events: { ts: number; model: string | null }[];
}

type SessionFold = (provider: string, sessionId: string) => string;

function unitKey(provider: string, sessionId: string, subagentId: string | null): string {
  return `${provider}\u0000${sessionId}\u0000${subagentId ?? ""}`;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

// Prompts and requests of one unit, oldest first, cut into turns. Each prompt takes the model of
// the first request after it.
function unitTurns(unit: Unit): { turns: Turn[]; models: (string | null)[] } {
  const { prompts, events } = unit;
  const turns: Turn[] = [];
  const models: (string | null)[] = prompts.map(() => null);
  let turn: Turn | null = null;
  let lastAt = Number.NEGATIVE_INFINITY;
  let next = 0;
  let waiting: number[] = [];
  for (const event of events) {
    while (next < prompts.length && prompts[next]!.ts <= event.ts) {
      const at = prompts[next]!.ts;
      turn = { start: at, end: at };
      turns.push(turn);
      lastAt = at;
      waiting.push(next);
      next += 1;
    }
    if (turn === null || event.ts - lastAt > TURN_IDLE_MS) {
      turn = { start: event.ts, end: event.ts };
      turns.push(turn);
    }
    turn.end = event.ts;
    lastAt = event.ts;
    for (const index of waiting) models[index] = event.model;
    waiting = [];
  }
  for (; next < prompts.length; next += 1) {
    const at = prompts[next]!.ts;
    turns.push({ start: at, end: at });
  }
  return { turns, models };
}

function readUnits(input: {
  database: PimiDatabase;
  fold: SessionFold;
  startMs: number;
  endMs: number;
}): Map<string, Unit> {
  const { fold, startMs, endMs } = input;
  const db = input.database.db;
  const units = new Map<string, Unit>();
  const unitOf = (row: Record<string, unknown>): Unit => {
    const provider = String(row.provider);
    const sessionId = fold(provider, String(row.session_id));
    const subagentId = str(row.subagent_id);
    const key = unitKey(provider, sessionId, subagentId);
    let unit = units.get(key);
    if (!unit) {
      const parent = str(row.parent_session_id);
      unit = {
        provider,
        sessionId,
        subagentId,
        parentSessionId: parent === null ? null : fold(provider, parent),
        prompts: [],
        events: [],
      };
      units.set(key, unit);
    }
    return unit;
  };
  for (const row of db
    .prepare(
      `SELECT ts, provider, session_id, subagent_id, parent_session_id, by_agent, cwd, chars,
         words, thanks, text
       FROM usage_prompts WHERE ts >= ? AND ts < ? ORDER BY ts`,
    )
    .all(startMs, endMs)) {
    unitOf(row).prompts.push({
      ts: Number(row.ts),
      byAgent: Number(row.by_agent) === 1,
      chars: Number(row.chars),
      words: Number(row.words),
      thanks: Number(row.thanks) === 1,
      text: String(row.text),
      cwd: str(row.cwd),
    });
  }
  // One row per request in the period, held as two fields: a year of heavy use is a few hundred
  // thousand small entries.
  for (const row of db
    .prepare(
      `SELECT ts, provider, model, session_id, subagent_id, parent_session_id
       FROM usage_events WHERE ts >= ? AND ts < ? ORDER BY ts`,
    )
    .all(startMs, endMs)) {
    unitOf(row).events.push({ ts: Number(row.ts), model: str(row.model) });
  }
  return units;
}

// The prompts the user typed in a top-level unit. Pimi prompts its subagents and background chats
// itself; an agent prompts provider subagents and Codex guardian reviews (`byAgent`).
function typedPrompts(unit: Unit, models: (string | null)[]): LedgerPrompt[] {
  const typed: LedgerPrompt[] = [];
  unit.prompts.forEach((prompt, index) => {
    if (prompt.byAgent) return;
    typed.push({
      ts: prompt.ts,
      chars: prompt.chars,
      words: prompt.words,
      thanks: prompt.thanks,
      text: prompt.text,
      cwd: prompt.cwd,
      model: models[index] ?? null,
    });
  });
  return typed;
}

function readTools(input: {
  database: PimiDatabase;
  fold: SessionFold;
  chats: Map<string, LedgerChat>;
  startMs: number;
  endMs: number;
}): Pick<LedgerRead, "tools" | "chatTools"> {
  const tools = new Map<string, number>();
  const chatTools = new Map<string, Map<string, number>>();
  for (const row of input.database.db
    .prepare(
      `SELECT provider, session_id, name, COUNT(*) AS calls FROM usage_tool_calls
       WHERE ts >= ? AND ts < ? GROUP BY provider, session_id, name`,
    )
    .all(input.startMs, input.endMs)) {
    const name = String(row.name);
    const calls = Number(row.calls);
    tools.set(name, (tools.get(name) ?? 0) + calls);
    const sessionId = str(row.session_id);
    if (sessionId === null) continue;
    const provider = String(row.provider);
    const key = `${provider}:${input.fold(provider, sessionId)}`;
    if (!input.chats.has(key)) continue;
    const byName = chatTools.get(key) ?? new Map<string, number>();
    byName.set(name, (byName.get(name) ?? 0) + calls);
    chatTools.set(key, byName);
  }
  return { tools, chatTools };
}

// A Pimi subagent is a provider session of its own, linked to its parent chat by label.
function isSubagentUnit(unit: Unit, owner: OwnerInfo | null): boolean {
  return unit.subagentId !== null || unit.parentSessionId !== null || Boolean(owner?.parentAgentId);
}

export function readLedger(input: {
  database: PimiDatabase;
  owners: Map<string, OwnerInfo>;
  fold: SessionFold;
  startMs: number;
  endMs: number;
}): LedgerRead {
  const { owners } = input;
  const units = readUnits(input);
  const chats = new Map<string, LedgerChat>();
  const turns: Turn[] = [];
  const unitTurnsByChat: { chatKey: string; turns: Turn[] }[] = [];
  let subagents = 0;
  let longestRun: LedgerRead["longestRun"] = null;
  for (const unit of units.values()) {
    const ownKey = `${unit.provider}:${unit.sessionId}`;
    const owner = unit.subagentId === null ? (owners.get(ownKey) ?? null) : null;
    const isSubagent = isSubagentUnit(unit, owner);
    if (isSubagent) subagents += 1;
    const { turns: own, models } = unitTurns(unit);
    turns.push(...own);
    const chatKey = `${unit.provider}:${unit.parentSessionId ?? unit.sessionId}`;
    unitTurnsByChat.push({ chatKey, turns: own });
    const longest = own.reduce((max, turn) => Math.max(max, turn.end - turn.start), 0);
    if (longest > (longestRun?.ms ?? 0))
      // Credited to the chat that can be opened: a Pimi subagent's own, else the top one.
      longestRun = {
        chatKey: owner ? ownKey : chatKey,
        owner: owner ?? owners.get(chatKey) ?? null,
        ms: longest,
      };
    if (isSubagent || owner?.background === true) continue;
    const typed = typedPrompts(unit, models);
    if (typed.length === 0) continue;
    const chat = chats.get(chatKey);
    if (chat) chat.prompts.push(...typed);
    else
      chats.set(chatKey, {
        key: chatKey,
        provider: unit.provider,
        owner,
        prompts: typed,
        turns: [],
      });
  }
  // A chat's agent time covers its own session and the subagents it ran.
  for (const { chatKey, turns: own } of unitTurnsByChat) chats.get(chatKey)?.turns.push(...own);
  for (const chat of chats.values()) chat.prompts.sort((a, b) => a.ts - b.ts);
  const { tools, chatTools } = readTools({ ...input, chats });
  // Units are keyed by the folded session id, so a rewound chat is one agent.
  return { chats, turns, agents: units.size, subagents, longestRun, tools, chatTools };
}
