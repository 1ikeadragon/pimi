import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import {
  QueuedAgentMessageSchema,
  type AgentAttachment,
  type QueuedAgentMessage,
} from "@pimi/protocol/messages";
import type { PimiDatabase } from "../db/pimi-db.js";

export interface QueuedMessageStore {
  list(agentId: string): QueuedAgentMessage[];
  enqueue(agentId: string, message: QueuedAgentMessage): QueuedAgentMessage;
  remove(agentId: string, queuedMessageId: string): QueuedAgentMessage | null;
  reorder(agentId: string, orderedIds: readonly string[]): QueuedAgentMessage[];
  claimNext(agentId: string): QueuedAgentMessage | null;
  prepend(agentId: string, message: QueuedAgentMessage): void;
  deleteAgent(agentId: string): void;
}

function computeReorderedQueue(
  current: readonly QueuedAgentMessage[],
  orderedIds: readonly string[],
): QueuedAgentMessage[] {
  if (current.length <= 1 || orderedIds.length === 0) return [...current];
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  const placed = new Set<string>();
  const reordered: QueuedAgentMessage[] = [];
  for (const id of orderedIds) {
    if (placed.has(id)) continue;
    const match = byId.get(id);
    if (!match) continue;
    placed.add(id);
    reordered.push(match);
  }
  for (const entry of current) {
    if (!placed.has(entry.id)) reordered.push(entry);
  }
  return reordered;
}

export function buildQueuedAgentMessage(input: {
  id?: string;
  text: string;
  attachments?: readonly AgentAttachment[];
  images?: QueuedAgentMessage["images"];
  now?: Date;
}): QueuedAgentMessage {
  const stamp = (input.now ?? new Date()).toISOString();
  return {
    id: input.id?.trim() || randomUUID(),
    text: input.text,
    ...(input.attachments?.length ? { attachments: [...input.attachments] } : {}),
    ...(input.images?.length ? { images: [...input.images] } : {}),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export class MemoryQueuedMessageStore implements QueuedMessageStore {
  private readonly queues = new Map<string, QueuedAgentMessage[]>();

  list(agentId: string): QueuedAgentMessage[] {
    return [...(this.queues.get(agentId) ?? [])];
  }

  enqueue(agentId: string, message: QueuedAgentMessage): QueuedAgentMessage {
    const current = this.queues.get(agentId) ?? [];
    const existing = current.find((entry) => entry.id === message.id);
    if (existing) return existing;
    this.queues.set(agentId, [...current, message]);
    return message;
  }

  remove(agentId: string, queuedMessageId: string): QueuedAgentMessage | null {
    const current = this.queues.get(agentId);
    if (!current?.length) return null;
    const index = current.findIndex((entry) => entry.id === queuedMessageId);
    if (index < 0) return null;
    const [removed] = current.splice(index, 1);
    if (current.length === 0) this.queues.delete(agentId);
    return removed ?? null;
  }

  reorder(agentId: string, orderedIds: readonly string[]): QueuedAgentMessage[] {
    const current = this.queues.get(agentId) ?? [];
    const next = computeReorderedQueue(current, orderedIds);
    if (next.length > 0) this.queues.set(agentId, next);
    return [...next];
  }

  claimNext(agentId: string): QueuedAgentMessage | null {
    const current = this.queues.get(agentId);
    if (!current?.length) return null;
    const [head, ...rest] = current;
    if (rest.length === 0) this.queues.delete(agentId);
    else this.queues.set(agentId, rest);
    return head ?? null;
  }

  prepend(agentId: string, message: QueuedAgentMessage): void {
    const current = this.queues.get(agentId) ?? [];
    if (current.some((entry) => entry.id === message.id)) return;
    this.queues.set(agentId, [message, ...current]);
  }

  deleteAgent(agentId: string): void {
    this.queues.delete(agentId);
  }
}

export class SqlQueuedMessageStore implements QueuedMessageStore {
  private readonly logger: Logger;

  constructor(
    private readonly database: PimiDatabase,
    logger: Logger,
  ) {
    this.logger = logger.child({ module: "agent", component: "queued-messages" });
  }

  private parseRow(json: unknown, id: unknown): QueuedAgentMessage | null {
    if (typeof json !== "string") return null;
    try {
      return QueuedAgentMessageSchema.parse(JSON.parse(json));
    } catch (error) {
      this.logger.warn({ err: error, id }, "Skipping malformed queued message row");
      return null;
    }
  }

  list(agentId: string): QueuedAgentMessage[] {
    const rows = this.database.db
      .prepare(
        "SELECT id, json FROM agent_queued_messages WHERE agent_id = ? ORDER BY position ASC, rowid ASC",
      )
      .all(agentId);
    const items: QueuedAgentMessage[] = [];
    for (const row of rows) {
      const parsed = this.parseRow(row.json, row.id);
      if (parsed) items.push(parsed);
    }
    return items;
  }

  enqueue(agentId: string, message: QueuedAgentMessage): QueuedAgentMessage {
    return this.database.transaction(() => {
      const existing = this.database.db
        .prepare("SELECT id, agent_id, json FROM agent_queued_messages WHERE id = ?")
        .get(message.id);
      if (existing) {
        if (existing.agent_id === agentId) {
          const parsed = this.parseRow(existing.json, existing.id);
          if (parsed) return parsed;
        }
        // Replace a corrupt or stale duplicate-id row rather than crashing on PRIMARY KEY.
        this.database.db.prepare("DELETE FROM agent_queued_messages WHERE id = ?").run(message.id);
      }
      const maxRow = this.database.db
        .prepare(
          "SELECT COALESCE(MAX(position), 0) AS max_pos FROM agent_queued_messages WHERE agent_id = ?",
        )
        .get(agentId);
      const nextPos = Number(maxRow?.max_pos ?? 0) + 1;
      this.database.db
        .prepare(
          "INSERT INTO agent_queued_messages (id, agent_id, position, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          message.id,
          agentId,
          nextPos,
          JSON.stringify(message),
          message.createdAt,
          message.updatedAt,
        );
      return message;
    });
  }

  remove(agentId: string, queuedMessageId: string): QueuedAgentMessage | null {
    return this.database.transaction(() => {
      const row = this.database.db
        .prepare("SELECT id, json FROM agent_queued_messages WHERE id = ? AND agent_id = ?")
        .get(queuedMessageId, agentId);
      if (!row) return null;
      this.database.db
        .prepare("DELETE FROM agent_queued_messages WHERE id = ? AND agent_id = ?")
        .run(queuedMessageId, agentId);
      return this.parseRow(row.json, row.id);
    });
  }

  reorder(agentId: string, orderedIds: readonly string[]): QueuedAgentMessage[] {
    return this.database.transaction(() => {
      const current = this.list(agentId);
      const next = computeReorderedQueue(current, orderedIds);
      if (next.length <= 1) return next;
      const unchanged = next.every((entry, idx) => entry.id === current[idx]?.id);
      if (unchanged) return next;
      const stamp = new Date().toISOString();
      const updated: QueuedAgentMessage[] = [];
      const updateStmt = this.database.db.prepare(
        "UPDATE agent_queued_messages SET position = ?, json = ?, updated_at = ? WHERE id = ? AND agent_id = ?",
      );
      for (let i = 0; i < next.length; i++) {
        const entry = { ...next[i], updatedAt: stamp };
        updated.push(entry);
        updateStmt.run(i + 1, JSON.stringify(entry), stamp, entry.id, agentId);
      }
      return updated;
    });
  }

  claimNext(agentId: string): QueuedAgentMessage | null {
    return this.database.transaction(() => {
      while (true) {
        const row = this.database.db
          .prepare(
            "SELECT id, json FROM agent_queued_messages WHERE agent_id = ? ORDER BY position ASC, rowid ASC LIMIT 1",
          )
          .get(agentId);
        if (!row || typeof row.id !== "string") return null;
        this.database.db
          .prepare("DELETE FROM agent_queued_messages WHERE id = ? AND agent_id = ?")
          .run(row.id, agentId);
        const parsed = this.parseRow(row.json, row.id);
        if (parsed) return parsed;
      }
    });
  }

  prepend(agentId: string, message: QueuedAgentMessage): void {
    this.database.transaction(() => {
      const existing = this.database.db
        .prepare("SELECT 1 FROM agent_queued_messages WHERE id = ?")
        .get(message.id);
      if (existing) return;
      const minRow = this.database.db
        .prepare(
          "SELECT COALESCE(MIN(position), 1) AS min_pos FROM agent_queued_messages WHERE agent_id = ?",
        )
        .get(agentId);
      const nextPos = Number(minRow?.min_pos ?? 1) - 1;
      this.database.db
        .prepare(
          "INSERT INTO agent_queued_messages (id, agent_id, position, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(
          message.id,
          agentId,
          nextPos,
          JSON.stringify(message),
          message.createdAt,
          message.updatedAt,
        );
    });
  }

  deleteAgent(agentId: string): void {
    this.database.db.prepare("DELETE FROM agent_queued_messages WHERE agent_id = ?").run(agentId);
  }
}
