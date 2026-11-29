import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { z } from "zod";
import type { AgentManager, ManagedAgent } from "../agent/agent-manager.js";
import { loggableError } from "../agent/agent-response-loop.js";
import { isUserChat } from "../action-items/service.js";
import type { PimiDatabase } from "../db/pimi-db.js";
import type { SqlRecordStore } from "../db/sql-record-store.js";
import {
  callPromptModel,
  createNextPromptStore,
  createPromptHabitsStore,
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
// Timeline rows scanned from the end to find them.
const TAIL_ROWS = 120;
// The habit list is rewritten once this many new prompts were typed in the project.
const HABITS_REFRESH_PROMPTS = 5;
// Chips offered under the new-chat composer.
const MAX_STARTERS = 3;

export interface NextPrompt {
  agentId: string;
  text: string | null;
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

const NextPromptResponseSchema = z.object({ suggestion: z.string() });

export function buildNextPromptPrompt(input: {
  habits: readonly PromptHabit[];
  prompts: readonly string[];
  reply: string;
}): string {
  const habits =
    input.habits.length > 0
      ? input.habits.map((habit) => `- when: ${habit.when} | prompt: ${habit.prompt}`).join("\n")
      : "(none yet)";
  return [
    "Guess the next message this developer will type to their coding agent.",
    "You get their habits in this project, their last messages in this chat, and the end of the agent's last reply.",
    [
      "Rules:",
      "- If a habit's \"when\" matches what just happened, use that habit's prompt.",
      '- Otherwise write the short, obvious next step they would ask for, like "run the tests" or "commit this".',
      `- Write it the way they write: same language, same length, no greeting. One line, at most ${SUGGESTION_MAX_CHARS} characters.`,
      '- If you cannot tell what they would type, or the agent asked a question only they can answer, return { "suggestion": "" }.',
    ].join("\n"),
    'Example: the agent\'s reply ends "All 14 tests pass." and a habit says when "After tests pass", prompt "push it and update the changelog". Answer: { "suggestion": "push it and update the changelog" }',
    SOURCE_MATERIAL_LINE,
    'Return JSON: { "suggestion": string }',
    `<habits>\n${habits}\n</habits>`,
    `<their-last-messages>\n${input.prompts.map((prompt) => `- ${prompt}`).join("\n")}\n</their-last-messages>`,
    `<end-of-agent-reply>\n${input.reply}\n</end-of-agent-reply>`,
  ].join("\n\n");
}

/**
 * The suggested next prompt of each chat, and the habit list of each project it is drawn from.
 *
 * Per finished turn of a top-level user chat: one small-model call on the chat's own provider,
 * started SETTLE_MS after the turn ends and only while a client listens. The answer is kept per chat
 * (in memory, and as a `prompt_next` row in pimi.db so a restart keeps it) until the user types,
 * sends, or deletes the chat. Per HABITS_REFRESH_PROMPTS new
 * prompts in a project: one more call that rewrites the project's habit list (`prompt_habits` row
 * in pimi.db). Nothing is written to the chat or sent to its agent.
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
  private readonly listeners = new Set<(next: NextPrompt) => void>();
  private readonly cache = new Map<string, string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  // Chat id to the throwaway session answering for it, so typing can close that session.
  private readonly inFlight = new Map<string, string>();
  // Chats whose turn ended while no client listened: answered when a client asks.
  private readonly waiting = new Set<string>();
  // Prompts typed in a project since its habit list was written. Counted from the database the
  // first time the project is seen, then one per finished turn.
  private readonly newPrompts = new Map<string, number>();
  private readonly distilling = new Set<string>();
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
          this.clear(event.agentId);
          return;
        }
        if (event.type !== "agent_stream") return;
        if (event.event.type === "turn_started") this.clear(event.agentId);
        else if (event.event.type === "turn_completed") this.onTurnCompleted(event.agentId);
      },
      { replayState: false },
    );
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  onChanged(listener: (next: NextPrompt) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The chat's suggestion. Starts the call a turn left waiting while no client was connected. */
  get(agentId: string): NextPrompt {
    if (this.waiting.delete(agentId) && this.userChat(agentId)) this.schedule(agentId, 0);
    return { agentId, text: this.isEnabled() ? (this.cache.get(agentId) ?? null) : null };
  }

  /** The user started typing: drop the suggestion and stop the call that is writing one. */
  dismiss(agentId: string): void {
    this.clear(agentId);
  }

  /** What the user usually opens a chat with in this project. Reads the stored list only. */
  async starters(projectId: string): Promise<string[]> {
    if (!this.isEnabled()) return [];
    const record = await this.habitsStore.get(promptHabitsId(projectId));
    return (record?.habits ?? [])
      .filter((habit) => habit.start)
      .map((habit) => habit.prompt)
      .slice(0, MAX_STARTERS);
  }

  private userChat(agentId: string): ManagedAgent | null {
    if (!this.isEnabled()) return null;
    const agent = this.agentManager.getAgent(agentId);
    return agent && isUserChat(agent) ? agent : null;
  }

  private clear(agentId: string): void {
    const timer = this.timers.get(agentId);
    if (timer) clearTimeout(timer);
    this.timers.delete(agentId);
    this.waiting.delete(agentId);
    const helper = this.inFlight.get(agentId);
    if (helper) {
      this.inFlight.delete(agentId);
      void this.agentManager.closeAgent(helper).catch(() => undefined);
    }
    if (!this.cache.delete(agentId)) return;
    this.forget(agentId);
    this.publish({ agentId, text: null });
  }

  private forget(agentId: string): void {
    void this.nextStore.delete(agentId).catch((error: unknown) => {
      this.logger.warn({ err: loggableError(error), agentId }, "Prompt suggestion delete failed");
    });
  }

  private publish(next: NextPrompt): void {
    for (const listener of this.listeners) {
      try {
        listener(next);
      } catch (error) {
        this.logger.error({ err: error }, "Prompt suggestion listener failed");
      }
    }
  }

  private onTurnCompleted(agentId: string): void {
    const agent = this.userChat(agentId);
    if (!agent) return;
    this.countPrompt(agent);
    if (this.listeners.size === 0) {
      this.waiting.add(agentId);
      return;
    }
    this.schedule(agentId, SETTLE_MS);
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
    return {
      ...this.modelContext(),
      chat: {
        provider: agent.provider,
        cwd: agent.cwd,
        model: agent.runtimeInfo?.model ?? agent.config.model,
      },
    };
  }

  private projectOf(agent: ManagedAgent): string | null {
    return agent.workspaceId ? projectIdOfWorkspace(this.database, agent.workspaceId) : null;
  }

  // The last prompts of the chat and the end of its last reply. Null when the chat does not end
  // with a reply to a prompt.
  private readChat(agentId: string): { prompts: string[]; reply: string } | null {
    const rows = this.agentManager.fetchTimeline(agentId, {
      direction: "tail",
      limit: TAIL_ROWS,
    }).rows;
    const prompts: string[] = [];
    let reply = "";
    for (let index = rows.length - 1; index >= 0 && prompts.length < CHAT_PROMPTS; index -= 1) {
      const item = rows[index]?.item;
      if (item?.type === "user_message" && item.text.trim()) {
        prompts.unshift(oneLine(item.text, CHAT_PROMPT_CHARS));
      } else if (item?.type === "assistant_message" && prompts.length === 0 && !reply) {
        reply = item.text.trim().slice(-REPLY_TAIL_CHARS);
      }
    }
    return prompts.length > 0 && reply ? { prompts, reply } : null;
  }

  private async suggest(agentId: string): Promise<void> {
    if (this.inFlight.has(agentId)) return;
    const helper = randomUUID();
    this.inFlight.set(agentId, helper);
    try {
      const agent = this.userChat(agentId);
      // A running chat is answered when its turn ends, so a reply is never read half-streamed.
      if (!agent || agent.lifecycle === "running" || (await this.hasHeartbeat(agentId))) return;
      const chat = this.readChat(agentId);
      if (!chat) return;
      const projectId = this.projectOf(agent);
      const habits = projectId
        ? ((await this.habitsStore.get(promptHabitsId(projectId)))?.habits ?? [])
        : [];
      if (this.inFlight.get(agentId) !== helper) return;
      const called = await callPromptModel(this.chatContext(agent), {
        prompt: buildNextPromptPrompt({ habits, ...chat }),
        schema: NextPromptResponseSchema,
        schemaName: "NextPrompt",
        helperAgentId: helper,
      });
      // Typing, a new turn or a delete during the call took this entry away: drop the answer.
      if (!called || this.inFlight.get(agentId) !== helper) return;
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
      if (this.inFlight.get(agentId) === helper) {
        this.logger.warn({ err: loggableError(error), agentId }, "Prompt suggestion failed");
      }
    } finally {
      if (this.inFlight.get(agentId) === helper) this.inFlight.delete(agentId);
    }
  }

  private countPrompt(agent: ManagedAgent): void {
    const projectId = this.projectOf(agent);
    if (!projectId) return;
    const counted = this.newPrompts.get(projectId);
    if (counted !== undefined) {
      this.newPrompts.set(projectId, counted + 1);
      if (counted + 1 >= HABITS_REFRESH_PROMPTS) void this.distill(projectId, agent);
      return;
    }
    void this.distill(projectId, agent);
  }

  // Rewrites the project's habit list when enough new prompts were typed. One run per project.
  private async distill(projectId: string, agent: ManagedAgent): Promise<void> {
    if (this.distilling.has(projectId)) return;
    this.distilling.add(projectId);
    try {
      const id = promptHabitsId(projectId);
      const record = await this.habitsStore.get(id);
      const prompts = readProjectPrompts(this.sources, projectId, Date.now());
      const fresh = prompts.filter((prompt) => !record || prompt.ts > record.readThrough).length;
      if (fresh < HABITS_REFRESH_PROMPTS) {
        this.newPrompts.set(projectId, fresh);
        return;
      }
      // A provider that cannot answer is asked again after the next batch of prompts, not on
      // every turn.
      this.newPrompts.set(projectId, 0);
      const generated = await generateHabits(this.chatContext(agent), prompts);
      if (!generated) return;
      const newest = prompts[prompts.length - 1];
      await this.habitsStore.put({
        id,
        projectId,
        habits: generated.habits,
        updatedAt: new Date().toISOString(),
        readThrough: newest?.ts ?? new Date().toISOString(),
      });
      this.logger.info(
        {
          projectId,
          provider: agent.provider,
          ...generated.cost,
          prompts: prompts.length,
          habits: generated.habits.length,
        },
        "Prompt habits call",
      );
    } catch (error) {
      this.logger.warn({ err: loggableError(error), projectId }, "Prompt habits update failed");
    } finally {
      this.distilling.delete(projectId);
    }
  }
}
