import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { z } from "zod";
import type { AgentManager, ManagedAgent } from "../agent/agent-manager.js";
import { loggableError } from "../agent/agent-response-loop.js";
import { listProvidersWithoutSmallModel } from "../agent/structured-generation-providers.js";
import { isUserChat } from "../action-items/service.js";
import type { PimiDatabase } from "../db/pimi-db.js";
import type { SqlRecordStore } from "../db/sql-record-store.js";
import {
  callPromptModel,
  createNextPromptStore,
  createPromptHabitsStore,
  deleteProjectHabits,
  generateHabits,
  oneLine,
  projectIdOfWorkspace,
  promptHabitsId,
  readProjectPrompts,
  SOURCE_MATERIAL_LINE,
  SUGGESTION_MAX_CHARS,
  type ModelContext,
  type PromptHabit,
  type StoredNextPrompt,
  type StoredPromptHabits,
} from "./habits.js";
import type { SuggestionSources } from "./suggestions.js";

// Every number here is a choice, not a measurement.
// A turn's end waits this long before the model call, so a queued prompt that starts the next
// turn right away costs nothing.
const SETTLE_MS = 500;
// What the model is shown of the chat: the last few prompts and the end of the last reply.
const CHAT_PROMPTS = 4;
const CHAT_PROMPT_CHARS = 300;
const REPLY_TAIL_CHARS = 1200;
// The habit list is rewritten once this many new prompts were typed in the project.
const HABITS_REFRESH_PROMPTS = 5;
// Chips offered under the new-chat composer.
const MAX_STARTERS = 3;

export interface NextPrompt {
  agentId: string;
  text: string | null;
}

export interface PromptStarter {
  text: string;
  /** False when the text is only the opening words of a prompt the user finishes. */
  complete: boolean;
}

export interface NextPromptServiceOptions {
  database: PimiDatabase;
  sources: SuggestionSources;
  logger: Logger;
  agentManager: AgentManager;
  hasHeartbeat: (agentId: string) => Promise<boolean>;
  isEnabled: () => boolean;
  modelContext: () => Omit<ModelContext, "chat">;
}

// One model call that can be stopped: abort the signal, then close the throwaway session.
interface ModelCall {
  helperAgentId: string;
  controller: AbortController;
}

const NextPromptResponseSchema = z.object({ suggestion: z.string() });

// The newest rows of one chat, read straight from the timeline so a turn of any length (hundreds
// of tool calls) still finds them. SQLite clips the text.
const CHAT_TABLES = "timeline_rows r JOIN timeline_agents a ON a.key = r.agent_key";
const LAST_PROMPTS_SQL = `
  SELECT r.seq AS seq, substr(json_extract(r.json, '$.text'), 1, ${CHAT_PROMPT_CHARS * 2}) AS text
  FROM ${CHAT_TABLES}
  WHERE a.agent_id = ? AND r.type = 'user_message' AND trim(json_extract(r.json, '$.text')) <> ''
  ORDER BY r.seq DESC LIMIT ${CHAT_PROMPTS}`;
const LAST_REPLY_SQL = `
  SELECT r.seq AS seq, substr(json_extract(r.json, '$.text'), -${REPLY_TAIL_CHARS * 2}) AS text
  FROM ${CHAT_TABLES}
  WHERE a.agent_id = ? AND r.type = 'assistant_message' AND trim(json_extract(r.json, '$.text')) <> ''
  ORDER BY r.seq DESC LIMIT 1`;

function buildNextPromptPrompt(input: {
  habits: readonly PromptHabit[];
  prompts: readonly string[];
  reply: string;
}): string {
  const habits =
    input.habits.length > 0
      ? input.habits
          .map(
            (habit) =>
              `- when: ${habit.when} | ${habit.complete ? "prompt" : "prompt starts with"}: ${habit.prompt}`,
          )
          .join("\n")
      : "(none yet)";
  return [
    "Guess the next message this developer will type to their coding agent.",
    "You get their habits in this project, their last messages in this chat, and the end of the agent's last reply.",
    [
      "Rules:",
      '- If a habit\'s "when" matches what just happened, use that habit.',
      '- A habit marked "prompt starts with" is only the opening words. Finish it into a full prompt with what this chat is about. If you cannot tell how it ends, do not use that habit.',
      '- Otherwise write the short, obvious next step they would ask for, like "run the tests" or "commit this".',
      `- Write it the way they write: same language, same length, no greeting. One line, at most ${SUGGESTION_MAX_CHARS} characters. It must be a whole prompt they could send without adding a word.`,
      '- If you cannot tell what they would type, or the agent asked a question only they can answer, return { "suggestion": "" }.',
    ].join("\n"),
    'Example: the agent\'s reply ends "All 14 tests pass." and a habit says when "After tests pass", prompt "push it and update the changelog". Answer: { "suggestion": "push it and update the changelog" }',
    'Example: the agent\'s reply ends "I wrote the summary to notes/release.md." and a habit says when "After the agent writes a document", prompt starts with "Add absolute paths to". Answer: { "suggestion": "Add absolute paths to notes/release.md" }',
    SOURCE_MATERIAL_LINE,
    'Return JSON: { "suggestion": string }',
    `<habits>\n${habits}\n</habits>`,
    `<their-last-messages>\n${input.prompts.map((prompt) => `- ${prompt}`).join("\n")}\n</their-last-messages>`,
    `<end-of-agent-reply>\n${input.reply}\n</end-of-agent-reply>`,
  ].join("\n\n");
}

/**
 * The suggested next prompt of each chat, and the habit lists it is drawn from.
 *
 * Per finished turn of a top-level user chat: one small-model call on the chat's own provider,
 * started SETTLE_MS after the turn ends. It runs only for a chat whose composer a client is
 * showing, and not when the user typed in that chat since the turn started; a chat nobody is
 * looking at waits until someone opens it. The answer is kept in memory and as a `prompt_next` row
 * in pimi.db, so a restart keeps it, until the user types, sends, or deletes the chat.
 *
 * Per HABITS_REFRESH_PROMPTS new prompts typed to one provider in a project: one more call that
 * rewrites that provider's habit list for the project (`prompt_habits` row in pimi.db). Nothing is
 * written to the chat or sent to its agent.
 */
export class NextPromptService {
  private readonly logger: Logger;
  private readonly agentManager: AgentManager;
  private readonly database: PimiDatabase;
  private readonly sources: SuggestionSources;
  private readonly hasHeartbeat: (agentId: string) => Promise<boolean>;
  private readonly isEnabled: () => boolean;
  private readonly modelContext: NextPromptServiceOptions["modelContext"];
  private readonly habitsStore: SqlRecordStore<StoredPromptHabits>;
  private readonly nextStore: SqlRecordStore<StoredNextPrompt>;
  // Chat id to the clients showing that chat's composer.
  private readonly viewers = new Map<string, Set<(next: NextPrompt) => void>>();
  private readonly cache = new Map<string, string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  // Chat id to the call answering for it.
  private readonly inFlight = new Map<string, ModelCall>();
  // Chats whose turn ended while nobody was showing them: answered when a client opens one.
  private readonly waiting = new Set<string>();
  // Chats the user typed in since their last turn started: they get no suggestion for that turn.
  private readonly typedIn = new Set<string>();
  // Prompts typed since a habit list was written, by habit list id. Counted from the database the
  // first time the list is seen, then one per finished turn.
  private readonly newPrompts = new Map<string, number>();
  // Habit list id to the call rewriting it.
  private readonly distilling = new Map<string, ModelCall>();
  private unsubscribe: (() => void) | null = null;

  constructor(options: NextPromptServiceOptions) {
    this.logger = options.logger.child({ module: "prompt-suggestions" });
    this.agentManager = options.agentManager;
    this.database = options.database;
    this.sources = options.sources;
    this.hasHeartbeat = options.hasHeartbeat;
    this.isEnabled = options.isEnabled;
    this.modelContext = options.modelContext;
    this.habitsStore = createPromptHabitsStore({ database: options.database, logger: this.logger });
    this.nextStore = createNextPromptStore({ database: options.database, logger: this.logger });
  }

  /** Loads the suggestions the chats were showing when the daemon last stopped, then listens. */
  async start(): Promise<void> {
    for (const stored of await this.nextStore.list()) this.cache.set(stored.id, stored.text);
    this.unsubscribe = this.agentManager.subscribe(
      (event) => {
        if (event.type === "agent_removed") {
          this.typedIn.delete(event.agentId);
          this.clear(event.agentId);
          return;
        }
        if (event.type !== "agent_stream") return;
        if (event.event.type === "turn_started") {
          this.typedIn.delete(event.agentId);
          this.clear(event.agentId);
        } else if (event.event.type === "turn_completed") {
          void this.onTurnCompleted(event.agentId);
        }
      },
      { replayState: false },
    );
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const call of [...this.inFlight.values(), ...this.distilling.values()]) {
      this.stopCall(call);
    }
    this.inFlight.clear();
    this.distilling.clear();
  }

  /**
   * A client shows this chat's composer until the returned function is called. `listener` gets the
   * chat's suggestion each time it changes. Starts the call a turn left waiting for a viewer.
   */
  watch(agentId: string, listener: (next: NextPrompt) => void): () => void {
    const listeners = this.viewers.get(agentId) ?? new Set();
    listeners.add(listener);
    this.viewers.set(agentId, listeners);
    if (this.waiting.delete(agentId)) this.schedule(agentId, 0);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.viewers.get(agentId) === listeners) {
        this.viewers.delete(agentId);
      }
    };
  }

  /** The chat's suggestion. Makes no model call. */
  get(agentId: string): NextPrompt {
    return { agentId, text: this.isEnabled() ? (this.cache.get(agentId) ?? null) : null };
  }

  /**
   * The user typed in this chat: drop its suggestion, stop the call that is writing one, and write
   * none until the next turn starts.
   */
  dismiss(agentId: string): void {
    this.typedIn.add(agentId);
    this.clear(agentId);
  }

  /** What the user usually opens a chat with on this provider in this project. Stored list only. */
  async starters(projectId: string, provider: string): Promise<PromptStarter[]> {
    if (!this.isEnabled()) return [];
    const record = await this.habitsStore.get(promptHabitsId(projectId, provider));
    return (record?.habits ?? [])
      .filter((habit) => habit.start)
      .slice(0, MAX_STARTERS)
      .map((habit) => ({ text: habit.prompt, complete: habit.complete }));
  }

  /** Ready providers whose chats get no suggestions: no small model and none picked in settings. */
  async providersWithoutModel(): Promise<string[]> {
    const context = this.modelContext();
    return listProvidersWithoutSmallModel({
      feature: "promptSuggestions",
      providerSnapshotManager: context.providerSnapshotManager,
      daemonConfig: context.daemonConfig,
    });
  }

  /** The project was deleted: its habit lists go with it. */
  forgetProject(projectId: string): void {
    deleteProjectHabits(this.database, projectId);
  }

  // The chat when it is one the user prompts by hand and the setting is on. A chat on a heartbeat
  // is prompted by a timer, so it gets no suggestion and teaches no habit.
  private async userChat(agentId: string): Promise<ManagedAgent | null> {
    if (!this.isEnabled()) return null;
    const agent = this.agentManager.getAgent(agentId);
    if (!agent || !isUserChat(agent) || (await this.hasHeartbeat(agentId))) return null;
    return agent;
  }

  private stopCall(call: ModelCall): void {
    call.controller.abort();
    void this.agentManager.closeAgent(call.helperAgentId).catch(() => undefined);
  }

  private clear(agentId: string): void {
    const timer = this.timers.get(agentId);
    if (timer) clearTimeout(timer);
    this.timers.delete(agentId);
    this.waiting.delete(agentId);
    const call = this.inFlight.get(agentId);
    if (call) {
      this.inFlight.delete(agentId);
      this.stopCall(call);
    }
    if (!this.cache.delete(agentId)) return;
    void this.nextStore.delete(agentId).catch((error: unknown) => {
      this.logger.warn({ err: loggableError(error), agentId }, "Prompt suggestion delete failed");
    });
    this.publish({ agentId, text: null });
  }

  private publish(next: NextPrompt): void {
    for (const listener of this.viewers.get(next.agentId) ?? []) {
      try {
        listener(next);
      } catch (error) {
        this.logger.error({ err: error }, "Prompt suggestion listener failed");
      }
    }
  }

  private async onTurnCompleted(agentId: string): Promise<void> {
    try {
      const agent = await this.userChat(agentId);
      if (!agent) return;
      this.countPrompt(agent);
      this.schedule(agentId, SETTLE_MS);
    } catch (error) {
      this.logger.warn({ err: loggableError(error), agentId }, "Prompt suggestion failed");
    }
  }

  private schedule(agentId: string, delayMs: number): void {
    const existing = this.timers.get(agentId);
    if (existing) clearTimeout(existing);
    this.timers.set(
      agentId,
      setTimeout(() => {
        this.timers.delete(agentId);
        void this.suggest(agentId);
      }, delayMs),
    );
  }

  private chatContext(agent: ManagedAgent): ModelContext {
    return { ...this.modelContext(), chat: { provider: agent.provider, cwd: agent.cwd } };
  }

  private projectOf(agent: ManagedAgent): string | null {
    return agent.workspaceId ? projectIdOfWorkspace(this.database, agent.workspaceId) : null;
  }

  // The last prompts of the chat and the end of its last reply. Null when the chat does not end
  // with a reply to a prompt.
  private readChat(agentId: string): { prompts: string[]; reply: string } | null {
    this.sources.flushTimeline();
    const db = this.sources.timelineDatabase.db;
    const promptRows = db.prepare(LAST_PROMPTS_SQL).all(agentId);
    const replyRow = db.prepare(LAST_REPLY_SQL).get(agentId);
    const newestPrompt = promptRows[0];
    if (!newestPrompt || !replyRow || Number(replyRow.seq) < Number(newestPrompt.seq)) return null;
    const reply = String(replyRow.text).trim().slice(-REPLY_TAIL_CHARS);
    const prompts = promptRows
      .map((row) => oneLine(String(row.text), CHAT_PROMPT_CHARS))
      .filter(Boolean)
      .toReversed();
    return prompts.length > 0 && reply ? { prompts, reply } : null;
  }

  private async suggest(agentId: string): Promise<void> {
    if (this.inFlight.has(agentId) || this.typedIn.has(agentId)) return;
    if (!this.viewers.has(agentId)) {
      this.waiting.add(agentId);
      return;
    }
    const call: ModelCall = { helperAgentId: randomUUID(), controller: new AbortController() };
    this.inFlight.set(agentId, call);
    const { signal } = call.controller;
    try {
      const agent = await this.userChat(agentId);
      // A running chat is answered when its turn ends, so a reply is never read half-streamed.
      if (!agent || agent.lifecycle === "running" || signal.aborted) return;
      const chat = this.readChat(agentId);
      if (!chat) return;
      const projectId = this.projectOf(agent);
      const habits = projectId
        ? ((await this.habitsStore.get(promptHabitsId(projectId, agent.provider)))?.habits ?? [])
        : [];
      if (signal.aborted) return;
      const called = await callPromptModel(this.chatContext(agent), {
        prompt: buildNextPromptPrompt({ habits, ...chat }),
        schema: NextPromptResponseSchema,
        schemaName: "NextPrompt",
        helperAgentId: call.helperAgentId,
        signal,
      });
      // Typing, a new turn or a delete during the call stopped it: drop the answer.
      if (!called || signal.aborted) return;
      const text = oneLine(called.result.suggestion, SUGGESTION_MAX_CHARS);
      this.logger.info(
        { agentId, provider: agent.provider, ...called.cost, chars: text.length },
        "Prompt suggestion call",
      );
      if (!text) return;
      this.cache.set(agentId, text);
      // Not awaited: a dismiss during the write must still see this text as the current one.
      void this.nextStore.put({ id: agentId, text }).catch((error: unknown) => {
        this.logger.warn({ err: loggableError(error), agentId }, "Prompt suggestion save failed");
      });
      this.publish({ agentId, text });
    } catch (error) {
      if (!signal.aborted) {
        this.logger.warn({ err: loggableError(error), agentId }, "Prompt suggestion failed");
      }
    } finally {
      if (this.inFlight.get(agentId) === call) this.inFlight.delete(agentId);
    }
  }

  private countPrompt(agent: ManagedAgent): void {
    const projectId = this.projectOf(agent);
    if (!projectId) return;
    const id = promptHabitsId(projectId, agent.provider);
    const counted = this.newPrompts.get(id);
    if (counted !== undefined) {
      this.newPrompts.set(id, counted + 1);
      if (counted + 1 < HABITS_REFRESH_PROMPTS) return;
    }
    void this.distill(id, projectId, agent);
  }

  // Rewrites one habit list when enough new prompts were typed. One run per list at a time.
  private async distill(id: string, projectId: string, agent: ManagedAgent): Promise<void> {
    if (this.distilling.has(id)) return;
    const call: ModelCall = { helperAgentId: randomUUID(), controller: new AbortController() };
    this.distilling.set(id, call);
    const { provider } = agent;
    try {
      const record = await this.habitsStore.get(id);
      const prompts = await readProjectPrompts(this.sources, {
        projectId,
        provider,
        nowMs: Date.now(),
      });
      const fresh = prompts.filter((prompt) => !record || prompt.ts > record.readThrough).length;
      if (fresh < HABITS_REFRESH_PROMPTS) {
        this.newPrompts.set(id, fresh);
        return;
      }
      // A provider that cannot answer is asked again after the next batch of prompts, not on
      // every turn.
      this.newPrompts.set(id, 0);
      const current = record?.habits ?? [];
      const generated = await generateHabits(this.chatContext(agent), {
        prompts,
        current,
        helperAgentId: call.helperAgentId,
        signal: call.controller.signal,
      });
      if (!generated || call.controller.signal.aborted) return;
      const newest = prompts[prompts.length - 1];
      await this.habitsStore.put({
        id,
        projectId,
        provider,
        // An empty answer never wipes a list that has habits in it.
        habits: generated.habits.length > 0 ? generated.habits : current,
        updatedAt: new Date().toISOString(),
        readThrough: newest?.ts ?? new Date().toISOString(),
      });
      this.logger.info(
        {
          projectId,
          provider,
          ...generated.cost,
          prompts: prompts.length,
          habitsBefore: current.length,
          habitsReturned: generated.habits.length,
        },
        "Prompt habits call",
      );
    } catch (error) {
      if (!call.controller.signal.aborted) {
        this.logger.warn({ err: loggableError(error), projectId }, "Prompt habits update failed");
      }
    } finally {
      if (this.distilling.get(id) === call) this.distilling.delete(id);
    }
  }
}
