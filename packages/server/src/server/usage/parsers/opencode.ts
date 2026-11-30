import { DatabaseSync } from "node:sqlite";
import { requestCostUsd } from "../prices.js";
import { promptRow, promptText } from "../prompt-text.js";
import { toNumber, type UsageEventRow, type UsageSink } from "../types.js";

const BATCH_ROWS = 2000;
const MAX_SESSION_DEPTH = 16;
// Another OpenCode process stamps time_updated before it commits, so a row can land behind the
// cursor; reading from a little before it picks those up (the upsert dedupes the overlap).
const CURSOR_SLACK_MS = 5000;
// The scan must never hold the daemon up behind OpenCode's writer: give up fast, retry next scan.
const BUSY_TIMEOUT_MS = 100;

interface SessionInfo {
  directory: string | null;
  parentId: string | null;
}

function emitTools(input: {
  rows: Record<string, unknown>[];
  ts: number;
  sessionId: string;
  sink: UsageSink;
}): void {
  for (const row of input.rows) {
    if (typeof row.id !== "string" || typeof row.name !== "string") continue;
    input.sink.toolCall({
      callId: row.id,
      ts: input.ts,
      provider: "opencode",
      sessionId: input.sessionId,
      name: row.name,
    });
  }
}

function recordedCost(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

// A user row in a child session is the task its parent agent sent.
function emitPrompt(input: {
  raw: unknown;
  ts: number;
  sessionId: string;
  messageId: string;
  parentSessionId: string | null;
  cwd: string | null;
  sink: UsageSink;
}): void {
  const text = typeof input.raw === "string" ? promptText(input.raw) : null;
  if (text === null) return;
  input.sink.prompt(
    promptRow({
      provider: "opencode",
      ts: input.ts,
      sessionId: input.sessionId,
      subagentId: null,
      parentSessionId: input.parentSessionId,
      byAgent: input.parentSessionId !== null,
      cwd: input.cwd,
      text,
      key: input.messageId,
    }),
  );
}

// OpenCode 2.x keeps every session in one SQLite file (<data dir>/opencode/opencode.db). An
// assistant row in `session_message` carries that response's `tokens`, `model` and the `tool`
// blocks it called, and a user row carries the prompt's `text`; `session_v2` carries the working directory and the parent of a subagent
// session. Returns the highest `time_updated` read, to pass back as `afterUpdated`: a response is
// rewritten (and its time_updated moves) while it streams and when it completes, so everything
// changed since the last read comes back (`onBatch` fires after each batch so the caller can
// persist rows and the cursor in bounded chunks), and a row read twice upserts onto the same dedupe key.
// A generator: each yield is a finished batch, so the caller can flush and let the event loop run
// (the query cannot use an index on time_updated, so a batch is real synchronous work).
// Returns "unsupported" for an OpenCode 1.x database (it has no session_message table) and
// "busy" when the database stayed locked; the caller treats both as nothing to read.
export function* readOpenCodeUsage(
  dbPath: string,
  afterUpdated: number,
  sink: UsageSink,
): Generator<number, { lastUpdated: number } | "unsupported" | "busy"> {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    const present = db
      .prepare(
        "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('session_message', 'session_v2')",
      )
      .get();
    if (Number(present?.n) < 2) return "unsupported";
    const rows = db.prepare(
      `SELECT id, type, session_id, time_created, time_updated,
         json_extract(data, '$.text') AS text,
         json_extract(data, '$.model.id') AS model, json_extract(data, '$.cost') AS cost,
         json_extract(data, '$.tokens.input') AS input,
         json_extract(data, '$.tokens.output') AS output,
         json_extract(data, '$.tokens.reasoning') AS reasoning,
         json_extract(data, '$.tokens.cache.read') AS cache_read,
         json_extract(data, '$.tokens.cache.write') AS cache_write
       FROM session_message
       WHERE type IN ('assistant', 'user') AND (time_updated, id) > (?, ?)
       ORDER BY time_updated, id LIMIT ${BATCH_ROWS}`,
    );
    const tools = db.prepare(
      `SELECT m.id AS message_id, json_extract(c.value, '$.id') AS id,
         json_extract(c.value, '$.name') AS name
       FROM session_message m, json_each(m.data, '$.content') c
       WHERE m.id IN (SELECT value FROM json_each(?)) AND json_extract(c.value, '$.type') = 'tool'`,
    );
    const sessionRow = db.prepare("SELECT directory, parent_id FROM session_v2 WHERE id = ?");
    const sessions = new Map<string, SessionInfo | null>();
    const sessionOf = (id: string): SessionInfo | null => {
      if (sessions.has(id)) return sessions.get(id) ?? null;
      const row = sessionRow.get(id);
      const info: SessionInfo | null = row
        ? {
            directory: typeof row.directory === "string" ? row.directory : null,
            parentId: typeof row.parent_id === "string" ? row.parent_id : null,
          }
        : null;
      sessions.set(id, info);
      return info;
    };
    // The chat a subagent session belongs to is the root of its parent chain.
    const rootOf = (id: string): string | null => {
      let current = id;
      for (let depth = 0; depth < MAX_SESSION_DEPTH; depth += 1) {
        const parent = sessionOf(current)?.parentId ?? null;
        if (parent === null) return current === id ? null : current;
        current = parent;
      }
      return current;
    };

    let lastUpdated = afterUpdated;
    let lastId = "";
    let readFrom = Math.max(0, afterUpdated - CURSOR_SLACK_MS);
    for (;;) {
      const batch = rows.all(readFrom, lastId);
      const toolsByMessage = groupByMessage(
        batch.length > 0 ? tools.all(JSON.stringify(batch.map((row) => String(row.id)))) : [],
      );
      for (const row of batch) {
        const ts = Number(row.time_created);
        const sessionId = String(row.session_id);
        const messageId = String(row.id);
        readFrom = Number(row.time_updated);
        lastUpdated = Math.max(lastUpdated, readFrom);
        lastId = messageId;
        if (row.type === "user") {
          emitPrompt({
            raw: row.text,
            ts,
            sessionId,
            messageId,
            parentSessionId: rootOf(sessionId),
            cwd: sessionOf(sessionId)?.directory ?? null,
            sink,
          });
          continue;
        }
        emitTools({ rows: toolsByMessage.get(messageId) ?? [], ts, sessionId, sink });
        const input = toNumber(row.input);
        const cacheRead = toNumber(row.cache_read);
        const cacheWrite = toNumber(row.cache_write);
        const reasoning = toNumber(row.reasoning);
        // OpenCode reports reasoning apart from output; the ledger's `output` includes it.
        const output = toNumber(row.output) + reasoning;
        const total = input + cacheRead + cacheWrite + output;
        if (total === 0) continue;
        const model = typeof row.model === "string" ? row.model : null;
        const event: UsageEventRow = {
          ts,
          provider: "opencode",
          model,
          sessionId,
          subagentId: null,
          parentSessionId: rootOf(sessionId),
          cwd: sessionOf(sessionId)?.directory ?? null,
          input,
          cacheRead,
          cacheWrite,
          cacheWrite1h: 0,
          output,
          reasoning,
          total,
          speed: "standard",
          usGeo: false,
          // OpenCode records the cost of each response itself (exact for paid and free models);
          // the price table covers only a response that lacks one.
          costUsd:
            recordedCost(row.cost) ??
            requestCostUsd({
              provider: "opencode",
              model,
              input,
              cacheRead,
              cacheWrite,
              cacheWrite1h: 0,
              output,
              speed: "standard",
              usGeo: false,
            }),
          dedupeKey: `opencode:${messageId}`,
        };
        sink.event(event);
      }
      if (batch.length > 0) yield lastUpdated;
      if (batch.length < BATCH_ROWS) break;
    }
    return { lastUpdated };
  } catch (error) {
    if (isSqliteBusy(error)) return "busy";
    throw error;
  } finally {
    db.close();
  }
}

function isSqliteBusy(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { errcode } = error as { errcode?: number };
  return (
    errcode === 5 ||
    errcode === 6 ||
    /database is locked|database table is locked/i.test(error.message)
  );
}

function groupByMessage(rows: Record<string, unknown>[]): Map<string, Record<string, unknown>[]> {
  const grouped = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = String(row.message_id);
    const list = grouped.get(key);
    if (list) list.push(row);
    else grouped.set(key, [row]);
  }
  return grouped;
}
