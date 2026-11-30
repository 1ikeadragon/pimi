import type { RecapStats } from "@pimi/protocol/recap";
import type { Task } from "@pimi/protocol/task/types";
import { parseStoredAgentRecord, type StoredAgentRecord } from "../agent/agent-storage.js";
import type { PimiDatabase } from "../db/pimi-db.js";
import { normalizePrompt } from "../prompt/normalize.js";
import type { OwnerInfo, UsageReader } from "../usage/aggregate.js";
import { readLedger, type LedgerChat, type LedgerPrompt, type Turn } from "./ledger.js";

export interface RecapRange {
  startMs: number;
  endMs: number;
  timezoneOffsetMinutes: number;
}

export interface RecapSources {
  pimiDatabase: PimiDatabase;
  timelineDatabase: PimiDatabase;
  // Commits buffered timeline rows so the read sees the current turn.
  flushTimeline: () => void;
  usage: Pick<UsageReader, "owners" | "sessionFold" | "loadProjects">;
  // Reads the transcripts appended since the last ledger scan (or joins the scan running).
  refreshUsage: () => Promise<void>;
  listTasks: () => Promise<Task[]>;
}

/** What the narrative model reads about one chat. Never sent to clients. */
export interface RecapChatDigest {
  title: string | null;
  // Plans and changes are known for Pimi chats only.
  inPimi: boolean;
  project: string | null;
  prompts: number;
  promptSamples: string[];
  planned: boolean;
  filesChanged: number;
  tools: string[];
}

export interface RecapDigest {
  chats: RecapChatDigest[];
  doneTasks: string[];
}

export interface RecapComputation {
  stats: RecapStats;
  digest: RecapDigest;
  // The model most prompts went to; the narrative's automatic model pick ends with it.
  topModel: { provider: string; model: string } | null;
}

interface RecapRow {
  ts: string;
  type: string;
  fields: string | null;
  change: string | null;
}

// json_extract with several paths returns one JSON array, so each row's JSON is parsed once in
// SQLite and only the few fields Recap reads cross into JS. Tool outputs never leave the database.
const ROWS_SQL = `
  SELECT r.ts AS ts, r.type AS type,
    CASE r.type
      WHEN 'user_message' THEN json_extract(r.json, '$.text')
      WHEN 'tool_call' THEN json_extract(r.json, '$.name', '$.status', '$.detail.type', '$.detail.filePath')
    END AS fields,
    CASE WHEN r.type = 'tool_call' AND json_extract(r.json, '$.detail.type') IN ('edit', 'write')
      THEN json_extract(r.json, '$.detail.unifiedDiff', '$.detail.oldString', '$.detail.newString', '$.detail.content')
    END AS change
  FROM timeline_rows r JOIN timeline_agents a ON a.key = r.agent_key
  WHERE a.agent_id = ? AND r.ts >= ? AND r.ts < ?
  ORDER BY r.seq`;

const PROMPT_SAMPLES_PER_CHAT = 3;
const PROMPT_SAMPLE_CHARS = 240;
const DIGEST_CHATS = 40;
const GO_TO_PROMPT_MAX_CHARS = 100;
const SHORTEST_PROMPT_MAX_CHARS = 80;
const TOP_LIST = 8;
// The first scan after an upgrade reads every transcript again (minutes on a large history). Recap
// waits this long for the scan, then answers from the rows stored so far.
const USAGE_REFRESH_WAIT_MS = 10_000;

// What Pimi's own timeline knows about one Pimi chat: what the ledger cannot see.
interface PimiChatTally {
  promptSamples: string[];
  planned: boolean;
  files: Set<string>;
}

interface PromptTally {
  count: number;
  words: number;
  thanks: number;
  hours: number[];
  days: Map<string, number>;
  normalized: Map<string, { text: string; count: number }>;
  shortest: { text: string; chars: number } | null;
}

interface ChangeTally {
  added: number;
  removed: number;
  files: Set<string>;
}

function toRecapRow(row: Record<string, unknown>): RecapRow {
  return {
    ts: String(row.ts),
    type: String(row.type),
    fields: asString(row.fields),
    change: asString(row.change),
  };
}

function parseArray(value: string | null): unknown[] {
  if (value === null) return [];
  const parsed: unknown = JSON.parse(value);
  return Array.isArray(parsed) ? parsed : [];
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function countLines(text: string | null): number {
  if (!text) return 0;
  return text.split("\n").length;
}

function tallyChange(change: ChangeTally, detailType: string, values: unknown[]): void {
  const [unifiedDiff, oldString, newString, content] = values.map(asString);
  if (detailType === "write") {
    change.added += countLines(content);
    return;
  }
  if (unifiedDiff) {
    for (const line of unifiedDiff.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) change.added += 1;
      else if (line.startsWith("-") && !line.startsWith("---")) change.removed += 1;
    }
    return;
  }
  change.added += countLines(newString);
  change.removed += countLines(oldString);
}

function tallyPrompt(prompts: PromptTally, prompt: LedgerPrompt, offsetMs: number): void {
  prompts.count += 1;
  prompts.words += prompt.words;
  if (prompt.thanks) prompts.thanks += 1;
  const local = new Date(prompt.ts + offsetMs);
  prompts.hours[local.getUTCHours()] += 1;
  const day = local.toISOString().slice(0, 10);
  prompts.days.set(day, (prompts.days.get(day) ?? 0) + 1);
  // The ledger keeps a prompt's first 100 characters, so only shorter prompts are whole.
  if (prompt.chars <= GO_TO_PROMPT_MAX_CHARS) {
    const key = normalizePrompt(prompt.text);
    const seen = prompts.normalized.get(key);
    if (seen) seen.count += 1;
    else prompts.normalized.set(key, { text: prompt.text, count: 1 });
  }
  const hasWord = /[\p{L}\p{N}]/u.test(prompt.text);
  if (hasWord && (prompts.shortest === null || prompt.chars < prompts.shortest.chars)) {
    prompts.shortest = {
      text: prompt.text.slice(0, SHORTEST_PROMPT_MAX_CHARS),
      chars: prompt.chars,
    };
  }
}

// Reads one Pimi chat's timeline for the period: its plan, its file changes and the first prompts
// in full (the ledger keeps only their start).
function readPimiChat(input: {
  sources: RecapSources;
  record: StoredAgentRecord;
  fromIso: string;
  toIso: string;
  change: ChangeTally;
}): PimiChatTally {
  const { record, change } = input;
  const chat: PimiChatTally = {
    promptSamples: [],
    // Claude Code and Codex emit a plan item; OpenCode has no plan item, so a chat launched in
    // the read-only "plan" mode counts as planned for every provider.
    planned: record.config?.modeId === "plan",
    files: new Set(),
  };
  const rows = input.sources.timelineDatabase.db
    .prepare(ROWS_SQL)
    .all(record.id, input.fromIso, input.toIso)
    .map(toRecapRow);
  for (const row of rows) {
    if (row.type === "user_message") {
      const text = (row.fields ?? "").trim();
      if (text && chat.promptSamples.length < PROMPT_SAMPLES_PER_CHAT)
        chat.promptSamples.push(text.slice(0, PROMPT_SAMPLE_CHARS));
      continue;
    }
    if (row.type !== "tool_call") continue;
    const [, status, detailType, filePath] = parseArray(row.fields).map(asString);
    if (detailType === "plan") chat.planned = true;
    const isChange = detailType === "edit" || detailType === "write";
    if (isChange && status === "completed" && row.change !== null) {
      tallyChange(change, detailType, parseArray(row.change));
      if (filePath) {
        change.files.add(filePath);
        chat.files.add(filePath);
      }
    }
  }
  return chat;
}

/** The most agents with a turn running at one moment. Ends sort before starts at the same time. */
function peakParallel(turns: readonly Turn[]): number {
  const edges: Array<[number, number]> = [];
  for (const turn of turns) {
    if (turn.end <= turn.start) continue;
    edges.push([turn.start, 1], [turn.end, -1]);
  }
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let running = 0;
  let peak = 0;
  for (const [, delta] of edges) {
    running += delta;
    peak = Math.max(peak, running);
  }
  return peak;
}

function unionMs(turns: readonly Turn[]): number {
  const sorted = turns.filter((turn) => turn.end > turn.start).sort((a, b) => a.start - b.start);
  let total = 0;
  let open: Turn | null = null;
  for (const turn of sorted) {
    if (open && turn.start <= open.end) {
      open.end = Math.max(open.end, turn.end);
      continue;
    }
    if (open) total += open.end - open.start;
    open = { ...turn };
  }
  if (open) total += open.end - open.start;
  return total;
}

function turnMs(turns: readonly Turn[]): number {
  return turns.reduce((sum, turn) => sum + (turn.end - turn.start), 0);
}

function topEntries(map: Map<string, number>, limit: number): Array<[string, number]> {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

function goToPrompt(prompts: PromptTally): RecapStats["goToPrompt"] {
  let best: { text: string; count: number } | null = null;
  for (const entry of prompts.normalized.values()) {
    if (entry.count < 2) continue;
    if (!best || entry.count > best.count) best = entry;
  }
  return best ? { text: best.text, count: best.count } : null;
}

function busiestDay(prompts: PromptTally): RecapStats["busiestDay"] {
  const [top] = topEntries(prompts.days, 1);
  return top ? { day: top[0], prompts: top[1] } : null;
}

function peakHour(prompts: PromptTally): number | null {
  if (prompts.count === 0) return null;
  return prompts.hours.indexOf(Math.max(...prompts.hours));
}

function loadAgents(database: PimiDatabase, fromIso: string): StoredAgentRecord[] {
  // updated_at only moves forward, so an agent with a row in the period was updated after it began.
  const rows = database.db
    .prepare("SELECT json FROM agents WHERE updated_at >= ? AND internal = 0")
    .all(fromIso);
  return rows.map((row) => parseStoredAgentRecord(JSON.parse(String(row.json))));
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function refreshUsage(sources: RecapSources): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, USAGE_REFRESH_WAIT_MS);
  });
  try {
    await Promise.race([sources.refreshUsage(), waited]);
  } finally {
    clearTimeout(timer);
  }
}

// The directory most of the chat's prompts were typed in; the Pimi chat's own as a fallback.
function chatCwd(chat: LedgerChat): string | null {
  const counts = new Map<string, number>();
  for (const prompt of chat.prompts)
    if (prompt.cwd) counts.set(prompt.cwd, (counts.get(prompt.cwd) ?? 0) + 1);
  return topEntries(counts, 1)[0]?.[0] ?? chat.owner?.cwd ?? null;
}

function chatRef(input: {
  provider: string;
  owner: OwnerInfo | null;
  fallbackTitle: string | null;
}) {
  return {
    provider: input.provider,
    agentId: input.owner?.agentId ?? null,
    workspaceId: input.owner?.workspaceId ?? null,
    title: input.owner?.title ?? input.fallbackTitle,
  };
}

function firstPromptTitle(chat: LedgerChat | undefined): string | null {
  const text = chat?.prompts[0]?.text.replace(/\s+/g, " ").trim();
  return text ? text : null;
}

export async function computeRecap(
  sources: RecapSources,
  range: RecapRange,
): Promise<RecapComputation> {
  const fromIso = new Date(range.startMs).toISOString();
  const toIso = new Date(range.endMs).toISOString();
  const offsetMs = range.timezoneOffsetMinutes * 60_000;
  sources.flushTimeline();
  await refreshUsage(sources);

  const owners = sources.usage.owners();
  const ledger = readLedger({
    database: sources.pimiDatabase,
    owners,
    fold: sources.usage.sessionFold(),
    startMs: range.startMs,
    endMs: range.endMs,
  });
  await yieldToEventLoop();

  // Pimi's timelines add what the ledger cannot see: changes, plans and whole prompts.
  const change: ChangeTally = { added: 0, removed: 0, files: new Set() };
  const pimiChats = new Map<string, PimiChatTally>();
  for (const record of loadAgents(sources.pimiDatabase, fromIso)) {
    pimiChats.set(record.id, readPimiChat({ sources, record, fromIso, toIso, change }));
    // One agent's rows are one synchronous read; yield so a long period never stalls the daemon.
    await yieldToEventLoop();
  }
  const pimiOf = (chat: LedgerChat) =>
    chat.owner ? (pimiChats.get(chat.owner.agentId) ?? null) : null;

  const prompts: PromptTally = {
    count: 0,
    words: 0,
    thanks: 0,
    hours: Array.from({ length: 24 }, () => 0),
    days: new Map(),
    normalized: new Map(),
    shortest: null,
  };
  const chats = [...ledger.chats.values()];
  const cwds = new Map(chats.map((chat) => [chat.key, chatCwd(chat)]));
  const projects = await sources.usage.loadProjects(cwds.values());
  const projectOf = (chat: LedgerChat) =>
    projects.resolve(cwds.get(chat.key) ?? null)?.label ?? null;

  const models = new Map<string, { provider: string; model: string; prompts: number }>();
  const projectTally = new Map<string, { project: string; chats: number; prompts: number }>();
  for (const chat of chats) {
    for (const prompt of chat.prompts) {
      tallyPrompt(prompts, prompt, offsetMs);
      const model = prompt.model ?? "unknown";
      const modelKey = `${chat.provider}\u0000${model}`;
      const entry = models.get(modelKey) ?? { provider: chat.provider, model, prompts: 0 };
      entry.prompts += 1;
      models.set(modelKey, entry);
    }
    const project = projectOf(chat);
    if (project) {
      const entry = projectTally.get(project) ?? { project, chats: 0, prompts: 0 };
      entry.chats += 1;
      entry.prompts += chat.prompts.length;
      projectTally.set(project, entry);
    }
  }
  const modelList = [...models.values()].sort((a, b) => b.prompts - a.prompts);
  const inPimi = chats.filter((chat) => chat.owner !== null);

  const longest = ledger.longestRun;
  const longestRun: RecapStats["longestRun"] = longest
    ? {
        ...chatRef({
          provider: longest.chatKey.slice(0, longest.chatKey.indexOf(":")),
          owner: longest.owner,
          fallbackTitle: firstPromptTitle(ledger.chats.get(longest.chatKey)),
        }),
        ms: longest.ms,
      }
    : null;

  const byPrompts = [...chats].sort(
    (a, b) => b.prompts.length - a.prompts.length || turnMs(b.turns) - turnMs(a.turns),
  );
  const tasks = await sources.listTasks();
  const doneTasks = tasks.filter((task) => {
    if (task.status !== "done" || !task.completedAt) return false;
    const at = Date.parse(task.completedAt);
    return at >= range.startMs && at < range.endMs;
  });

  const stats: RecapStats = {
    prompts: prompts.count,
    chats: chats.length,
    pimiChats: inPimi.length,
    agents: ledger.agents,
    subagents: ledger.subagents,
    peakParallel: peakParallel(ledger.turns),
    longestRun,
    agentMs: turnMs(ledger.turns),
    activeMs: unionMs(ledger.turns),
    linesAdded: change.added,
    linesRemoved: change.removed,
    filesChanged: change.files.size,
    plannedChats: inPimi.filter((chat) => pimiOf(chat)?.planned === true).length,
    peakHour: peakHour(prompts),
    busiestDay: busiestDay(prompts),
    hours: prompts.hours,
    days: [...prompts.days.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, count]) => ({ day, prompts: count })),
    goToPrompt: goToPrompt(prompts),
    shortestPrompt: prompts.shortest?.text ?? null,
    thanks: prompts.thanks,
    avgPromptWords: prompts.count > 0 ? prompts.words / prompts.count : null,
    models: modelList.slice(0, TOP_LIST),
    tools: topEntries(ledger.tools, TOP_LIST).map(([name, calls]) => ({ name, calls })),
    projects: [...projectTally.values()].sort((a, b) => b.prompts - a.prompts).slice(0, TOP_LIST),
    topChats: byPrompts.slice(0, TOP_LIST).map((chat) =>
      Object.assign(
        chatRef({
          provider: chat.provider,
          owner: chat.owner,
          fallbackTitle: firstPromptTitle(chat),
        }),
        { project: projectOf(chat), prompts: chat.prompts.length, agentMs: turnMs(chat.turns) },
      ),
    ),
    doneTasks: doneTasks.length,
  };
  const digest: RecapDigest = {
    chats: byPrompts.slice(0, DIGEST_CHATS).map((chat) => {
      const pimi = pimiOf(chat);
      return {
        title: chat.owner?.title ?? firstPromptTitle(chat),
        inPimi: chat.owner !== null,
        project: projectOf(chat),
        prompts: chat.prompts.length,
        promptSamples:
          pimi && pimi.promptSamples.length > 0
            ? pimi.promptSamples
            : chat.prompts.slice(0, PROMPT_SAMPLES_PER_CHAT).map((prompt) => prompt.text),
        planned: pimi?.planned ?? false,
        filesChanged: pimi?.files.size ?? 0,
        tools: topEntries(ledger.chatTools.get(chat.key) ?? new Map(), 5).map(([name]) => name),
      };
    }),
    doneTasks: doneTasks.map((task) => task.title),
  };
  const top = modelList[0];
  return {
    stats,
    digest,
    topModel: top && top.model !== "unknown" ? { provider: top.provider, model: top.model } : null,
  };
}
