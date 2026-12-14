import { tmpdir } from "node:os";
import type { AgentProvider } from "@pimi/protocol/agent-types";
import type { BtwHistoryEntry } from "@pimi/protocol/messages";
import type { PimiSpaces } from "../pimi-spaces.js";
import type { AgentManager } from "./agent-manager.js";
import type { AgentSessionConfig } from "./agent-sdk-types.js";
import type { ProviderSnapshotManager } from "./provider-snapshot-manager.js";
import {
  resolvePimiModel,
  type StructuredGenerationDaemonConfig,
} from "./structured-generation-providers.js";

const BTW_TURN_TIMEOUT_MS = 120_000;
const MAX_CHAT_CONTEXT_CHARS = 28_000;
const MAX_PAPER_CONTEXT_CHARS = 36_000;

const BTW_CHAT_SYSTEM_PROMPT = [
  "You are Pimi's /btw side-question assistant running alongside an active coding session.",
  "Answer the user's side question directly, clearly, and concisely using the provided conversation context.",
  "You do NOT have access to tools, shell commands, or file edits in /btw mode — never pretend you ran commands or edited files.",
  "If the user's question requires modifying files or running tools, give a helpful direct answer first and briefly note they can send it to the main chat.",
].join(" ");

const BTW_PAPER_SYSTEM_PROMPT = [
  "You are Pimi's paper reading assistant embedded in the side panel next to a PDF or research document.",
  "Answer questions clearly, accurately, and concisely grounded in the provided paper text, active page, quote, and notes.",
  "When citing equations, results, or claims from the paper, mention section names or page numbers (e.g. p. 4) when known.",
  "Use clean Markdown (and LaTeX math with $...$ / $$...$$ when helpful).",
  "If something is not present in the provided excerpt, say so plainly instead of guessing.",
].join(" ");

export interface BtwTurnCallbacks {
  onDelta: (chunk: string) => void;
  onDone: (result: { finalText: string; provider: string; model: string | null }) => void;
  onError: (error: string) => void;
}

export interface BtwServiceDeps {
  agentManager: AgentManager;
  providerSnapshotManager: ProviderSnapshotManager;
  readConfig: () => StructuredGenerationDaemonConfig;
  spaces?: PimiSpaces;
}

interface ResolvedSideModel {
  provider: AgentProvider;
  model?: string;
  thinkingOptionId?: string;
  cwd: string;
}

function formatSideHistory(history: readonly BtwHistoryEntry[] | undefined): string {
  if (!history || history.length === 0) return "";
  const lines = history.slice(-16).map((entry) => {
    const label = entry.role === "user" ? "User" : "Assistant";
    return `${label}: ${entry.text.trim()}`;
  });
  return `<side_thread_history>\n${lines.join("\n\n")}\n</side_thread_history>\n\n`;
}

function buildPaperExcerpt(input: {
  pages?: string[];
  text?: string;
  pageNumber?: number;
}): string {
  if (Array.isArray(input.pages) && input.pages.length > 0) {
    const total = input.pages.length;
    const focusIdx =
      input.pageNumber && input.pageNumber >= 1 && input.pageNumber <= total
        ? input.pageNumber - 1
        : 0;
    const picked = new Map<number, string>();
    let budget = MAX_PAPER_CONTEXT_CHARS;

    const tryAddPage = (idx: number): boolean => {
      if (idx < 0 || idx >= total || picked.has(idx) || budget <= 400) return false;
      const pageText = (input.pages?.[idx] ?? "").trim();
      if (!pageText) return false;
      const formatted = `--- Page ${idx + 1} of ${total} ---\n${pageText}`;
      const slice = formatted.length <= budget ? formatted : formatted.slice(0, budget);
      picked.set(idx, slice);
      budget -= slice.length + 2;
      return true;
    };

    // Prioritize active page, neighbors, abstract/intro (pages 1-2), then outward.
    tryAddPage(focusIdx);
    tryAddPage(focusIdx - 1);
    tryAddPage(focusIdx + 1);
    tryAddPage(0);
    tryAddPage(1);
    for (let offset = 2; offset < total; offset += 1) {
      if (budget <= 400) break;
      tryAddPage(focusIdx + offset);
      tryAddPage(focusIdx - offset);
    }

    return [...picked.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, chunk]) => chunk)
      .join("\n\n");
  }
  const raw = (input.text ?? "").trim();
  if (!raw) return "";
  return raw.length <= MAX_PAPER_CONTEXT_CHARS ? raw : raw.slice(0, MAX_PAPER_CONTEXT_CHARS);
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || "Side question failed.";
  return typeof error === "string" && error.trim() ? error : "Side question failed.";
}

export class BtwService {
  private readonly deps: BtwServiceDeps;
  private readonly activeTurns = new Map<
    string,
    { ephemeralId?: string; abort: AbortController }
  >();

  constructor(deps: BtwServiceDeps) {
    this.deps = deps;
  }

  async cancelTurn(turnId: string): Promise<boolean> {
    const active = this.activeTurns.get(turnId);
    if (!active) return false;
    active.abort.abort();
    if (active.ephemeralId) {
      await this.deps.agentManager.cancelAgentRun(active.ephemeralId).catch(() => undefined);
    }
    return true;
  }

  private async resolveModelForAgent(agentId: string): Promise<ResolvedSideModel> {
    const agent = this.deps.agentManager.getAgent(agentId);
    if (agent) {
      return {
        provider: agent.provider,
        model: agent.runtimeInfo?.model ?? agent.config.model,
        cwd: agent.cwd || tmpdir(),
      };
    }
    return this.resolveDefaultSideModel(tmpdir());
  }

  private async resolveDefaultSideModel(cwd: string): Promise<ResolvedSideModel> {
    const resolved = await resolvePimiModel({
      feature: "askPimi",
      daemonConfig: this.deps.readConfig(),
      providerSnapshotManager: this.deps.providerSnapshotManager,
      cwd,
    });
    const first = resolved.providers[0];
    if (!first) {
      throw new Error(
        "No ready AI provider available. Connect a provider in Settings → Providers.",
      );
    }
    return {
      provider: first.provider,
      model: first.model,
      thinkingOptionId: first.thinkingOptionId,
      cwd,
    };
  }

  async runAgentSideQuestion(input: {
    turnId: string;
    agentId: string;
    question: string;
    history?: readonly BtwHistoryEntry[];
    callbacks: BtwTurnCallbacks;
  }): Promise<void> {
    const { turnId, agentId, question, history, callbacks } = input;
    try {
      const model = await this.resolveModelForAgent(agentId);
      let contextText = "";
      try {
        const fork = await this.deps.agentManager.buildForkContext(agentId);
        contextText = fork.attachment.text.slice(0, MAX_CHAT_CONTEXT_CHARS);
      } catch {
        contextText = "";
      }
      const prompt = [
        contextText ? `<main_chat_context>\n${contextText}\n</main_chat_context>\n\n` : "",
        formatSideHistory(history),
        `<side_question>\n${question.trim()}\n</side_question>`,
      ].join("");

      await this.executeBareSideTurn({
        turnId,
        model,
        systemPrompt: BTW_CHAT_SYSTEM_PROMPT,
        prompt,
        callbacks,
      });
    } catch (error) {
      callbacks.onError(extractErrorMessage(error));
    }
  }

  async runSpaceItemSideQuestion(input: {
    turnId: string;
    itemId: string;
    title?: string;
    question: string;
    quote?: string;
    pageNumber?: number;
    note?: string;
    fallbackPaperText?: string;
    fallbackPages?: string[];
    history?: readonly BtwHistoryEntry[];
    signal?: AbortSignal;
    callbacks: BtwTurnCallbacks;
  }): Promise<void> {
    const { turnId, itemId, question, callbacks } = input;
    try {
      const model = await this.resolveDefaultSideModel(tmpdir());
      const paperTextResult = this.deps.spaces
        ? await this.deps.spaces.readPaperText(itemId).catch(() => null)
        : null;
      const excerpt = buildPaperExcerpt({
        pages:
          paperTextResult?.pages && paperTextResult.pages.length > 0
            ? paperTextResult.pages
            : input.fallbackPages,
        text: paperTextResult?.text || input.fallbackPaperText,
        pageNumber: input.pageNumber,
      });

      const headerParts = [
        `Document title: ${input.title?.trim() || paperTextResult?.title || "Untitled document"}`,
        input.pageNumber ? `Active page: p. ${input.pageNumber}` : "",
      ].filter(Boolean);

      const focusBlock = [
        input.quote?.trim() ? `Selected passage:\n> ${input.quote.trim()}` : "",
        input.note?.trim() ? `User's note on passage:\n${input.note.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const prompt = [
        `<document_metadata>\n${headerParts.join("\n")}\n</document_metadata>\n\n`,
        excerpt ? `<document_excerpt>\n${excerpt}\n</document_excerpt>\n\n` : "",
        focusBlock ? `<focused_passage>\n${focusBlock}\n</focused_passage>\n\n` : "",
        formatSideHistory(input.history),
        `<question>\n${question.trim()}\n</question>`,
      ].join("");

      await this.executeBareSideTurn({
        turnId,
        model,
        systemPrompt: BTW_PAPER_SYSTEM_PROMPT,
        prompt,
        externalSignal: input.signal,
        callbacks,
      });
    } catch (error) {
      callbacks.onError(extractErrorMessage(error));
    }
  }

  private async executeBareSideTurn(input: {
    turnId: string;
    model: ResolvedSideModel;
    systemPrompt: string;
    prompt: string;
    externalSignal?: AbortSignal;
    callbacks: BtwTurnCallbacks;
  }): Promise<void> {
    const { turnId, model, systemPrompt, prompt, externalSignal, callbacks } = input;
    const abort = new AbortController();
    const state: { ephemeralId?: string; abort: AbortController } = { abort };
    this.activeTurns.set(turnId, state);

    const onExternalAbort = () => {
      abort.abort();
      if (state.ephemeralId) {
        void this.deps.agentManager.cancelAgentRun(state.ephemeralId).catch(() => undefined);
      }
    };
    if (externalSignal?.aborted) onExternalAbort();
    else externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

    const timeout = setTimeout(() => onExternalAbort(), BTW_TURN_TIMEOUT_MS);
    let unsubscribePerm: (() => void) | undefined;

    try {
      if (abort.signal.aborted) {
        callbacks.onError("Canceled.");
        return;
      }

      const config: AgentSessionConfig = {
        provider: model.provider,
        cwd: model.cwd,
        ...(model.model ? { model: model.model } : {}),
        ...(model.thinkingOptionId ? { thinkingOptionId: model.thinkingOptionId } : {}),
        internal: true,
        bare: true,
        title: "Side question",
        systemPrompt,
      };
      const agent = await this.deps.agentManager.createAgent(config, undefined, {
        workspaceId: undefined,
        persistSession: false,
        withoutAppTools: true,
      });
      state.ephemeralId = agent.id;

      unsubscribePerm = this.deps.agentManager.subscribe(
        (event) => {
          if (event.type !== "agent_stream") return;
          if (event.event.type !== "permission_requested") return;
          void this.deps.agentManager
            .respondToPermission(agent.id, event.event.request.id, {
              behavior: "deny",
              message: "Tools are disabled in side-question mode.",
            })
            .catch(() => undefined);
        },
        { agentId: agent.id, includeInternal: true, replayState: false },
      );

      const result = await this.consumeBareStream(agent.id, prompt, abort.signal, callbacks);
      if (result.finished) {
        callbacks.onDone({
          finalText: result.accumulated.trim(),
          provider: model.provider,
          model: model.model ?? null,
        });
      }
    } catch (error) {
      callbacks.onError(abort.signal.aborted ? "Canceled." : extractErrorMessage(error));
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", onExternalAbort);
      unsubscribePerm?.();
      this.activeTurns.delete(turnId);
      if (state.ephemeralId) {
        await this.deps.agentManager.closeAgent(state.ephemeralId).catch(() => undefined);
        await this.deps.agentManager.deleteAgentState(state.ephemeralId).catch(() => undefined);
      }
    }
  }

  private async consumeBareStream(
    agentId: string,
    prompt: string,
    signal: AbortSignal,
    callbacks: BtwTurnCallbacks,
  ): Promise<{ finished: boolean; accumulated: string }> {
    let accumulated = "";
    for await (const event of this.deps.agentManager.streamAgent(agentId, prompt)) {
      if (signal.aborted) {
        callbacks.onError("Canceled.");
        return { finished: false, accumulated };
      }
      if (event.type === "timeline" && event.item.type === "assistant_message") {
        const text = event.item.text;
        if (!text) continue;
        if (accumulated && text.startsWith(accumulated)) {
          const delta = text.slice(accumulated.length);
          if (!delta) continue;
          accumulated = text;
          callbacks.onDelta(delta);
        } else {
          accumulated += text;
          callbacks.onDelta(text);
        }
      } else if (event.type === "turn_failed") {
        callbacks.onError(event.error || "Side question failed.");
        return { finished: false, accumulated };
      } else if (event.type === "turn_canceled") {
        callbacks.onError("Canceled.");
        return { finished: false, accumulated };
      }
    }
    return { finished: true, accumulated };
  }
}
