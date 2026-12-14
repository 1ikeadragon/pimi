// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  Copy,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";

export interface PaperAskContext {
  quote?: string;
  pageNumber?: number;
  note?: string;
}

interface AskMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  quote?: string;
  pageNumber?: number;
  streaming?: boolean;
  error?: string;
  provider?: string;
  model?: string | null;
}

interface NdjsonAskEvent {
  type?: string;
  text?: string;
  finalText?: string;
  provider?: string;
  model?: string | null;
  error?: string;
}

export interface AskDrawerProps {
  open: boolean;
  itemId: string;
  displayTitle: string;
  activePage: number;
  attachment: PaperAskContext | null;
  fallbackPaperText?: string;
  fallbackPages?: string[];
  onClearAttachment: () => void;
  onSaveToNotes: (markdown: string) => void;
  onHandOffToConsole: (prompt: string) => void;
  onClose: () => void;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) tokens.push(text.slice(last, match.index));
    const raw = match[0];
    if (raw.startsWith("`")) {
      tokens.push(
        <code key={key++} className="pr-ask-inline-code">
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith("**")) {
      tokens.push(<strong key={key++}>{raw.slice(2, -2)}</strong>);
    } else {
      tokens.push(<em key={key++}>{raw.slice(1, -1)}</em>);
    }
    last = match.index + raw.length;
  }
  if (last < text.length) tokens.push(text.slice(last));
  return tokens;
}

function renderMarkdownBlocks(markdown: string): React.ReactNode {
  const blocks: React.ReactNode[] = [];
  const lines = markdown.split("\n");
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={key++} className="pr-ask-code-block">
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: Array<{ id: string; text: string }> = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push({ id: `li-${i}`, text: lines[i].replace(/^\s*[-*•]\s+/, "") });
        i += 1;
      }
      blocks.push(
        <ul key={key++} className="pr-ask-list">
          {items.map((item) => (
            <li key={item.id}>{renderInlineMarkdown(item.text)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      blocks.push(
        <div key={key++} className="pr-ask-heading">
          {renderInlineMarkdown(line.replace(/^#{1,4}\s+/, ""))}
        </div>,
      );
      i += 1;
      continue;
    }
    if (line.trim().startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("> ")) {
        quoteLines.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={key++} className="pr-ask-quote">
          {renderInlineMarkdown(quoteLines.join(" "))}
        </blockquote>,
      );
      continue;
    }
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith("> ")
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key++} className="pr-ask-para">
        {renderInlineMarkdown(paraLines.join(" "))}
      </p>,
    );
  }
  return blocks;
}

const MAX_FALLBACK_ASK_CHARS = 36_000;

function buildCompactFallbackContext(
  fallbackPaperText: string | undefined,
  fallbackPages: string[] | undefined,
  pageNumber: number | undefined,
): { fallbackPaperText?: string } {
  if (Array.isArray(fallbackPages) && fallbackPages.length > 0) {
    const total = fallbackPages.length;
    const focusIdx = pageNumber && pageNumber >= 1 && pageNumber <= total ? pageNumber - 1 : 0;
    const picked = new Map<number, string>();
    let budget = MAX_FALLBACK_ASK_CHARS;
    const tryAdd = (idx: number) => {
      if (idx < 0 || idx >= total || picked.has(idx) || budget <= 400) return;
      const text = (fallbackPages[idx] ?? "").trim();
      if (!text) return;
      const formatted = `--- Page ${idx + 1} of ${total} ---\n${text}`;
      const slice = formatted.length <= budget ? formatted : formatted.slice(0, budget);
      picked.set(idx, slice);
      budget -= slice.length + 2;
    };
    tryAdd(focusIdx);
    tryAdd(focusIdx - 1);
    tryAdd(focusIdx + 1);
    tryAdd(0);
    tryAdd(1);
    for (let offset = 2; offset < total; offset += 1) {
      if (budget <= 400) break;
      tryAdd(focusIdx + offset);
      tryAdd(focusIdx - offset);
    }
    const joined = [...picked.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, chunk]) => chunk)
      .join("\n\n");
    if (joined) return { fallbackPaperText: joined };
  }
  const raw = fallbackPaperText?.trim();
  return raw ? { fallbackPaperText: raw.slice(0, MAX_FALLBACK_ASK_CHARS) } : {};
}

async function consumeNdjsonStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: NdjsonAskEvent) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    let newlineIdx: number;
    while ((newlineIdx = buffered.indexOf("\n")) >= 0) {
      const line = buffered.slice(0, newlineIdx);
      buffered = buffered.slice(newlineIdx + 1);
      if (line.trim()) onEvent(JSON.parse(line) as NdjsonAskEvent);
    }
  }
  if (buffered.trim()) onEvent(JSON.parse(buffered) as NdjsonAskEvent);
}

function applyStreamEventToMessage(msg: AskMessage, ev: NdjsonAskEvent): AskMessage {
  if (ev.type === "delta" && typeof ev.text === "string") {
    return { ...msg, text: msg.text + ev.text };
  }
  if (ev.type === "done") {
    return {
      ...msg,
      text: ev.finalText || msg.text,
      streaming: false,
      provider: ev.provider,
      model: ev.model ?? null,
    };
  }
  if (ev.type === "error") {
    return { ...msg, streaming: false, error: ev.error || "Could not answer question." };
  }
  return msg;
}

const DEFAULT_PROMPTS = [
  "Summarize the main contribution of this paper",
  "Explain what's happening on this page",
  "What are the key assumptions and limitations?",
];

const QUOTE_PROMPTS = [
  "Explain this passage in simple terms",
  "Why is this claim important?",
  "How does this connect to the rest of the paper?",
];

function AskSuggestionButton({
  suggestion,
  onSelect,
}: {
  suggestion: string;
  onSelect: (text: string) => void;
}) {
  const handleClick = useCallback(() => onSelect(suggestion), [onSelect, suggestion]);
  return (
    <button type="button" className="pr-ask-suggestion-btn" onClick={handleClick}>
      <span>{suggestion}</span>
      <ArrowUpRight size={13} strokeWidth={1.85} className="pr-ask-suggestion-arrow" />
    </button>
  );
}

function AskMessageRow({
  msg,
  copied,
  saved,
  onCopy,
  onSaveNote,
}: {
  msg: AskMessage;
  copied: boolean;
  saved: boolean;
  onCopy: (id: string, text: string) => void;
  onSaveNote: (msg: AskMessage) => void;
}) {
  const handleCopy = useCallback(() => onCopy(msg.id, msg.text), [msg.id, msg.text, onCopy]);
  const handleSave = useCallback(() => onSaveNote(msg), [msg, onSaveNote]);

  const quotePreview = msg.quote ? (
    <div className="pr-ask-msg-quote">
      {msg.pageNumber ? <span className="pr-ask-quote-pg">p. {msg.pageNumber}</span> : null}
      <span>
        “{msg.quote.slice(0, 180)}
        {msg.quote.length > 180 ? "…" : ""}”
      </span>
    </div>
  ) : null;

  if (msg.role === "user") {
    return (
      <div className="pr-ask-msg pr-ask-msg-user">
        {quotePreview}
        <div className="pr-ask-user-text">{msg.text}</div>
      </div>
    );
  }

  let body: React.ReactNode;
  if (msg.error) {
    body = <div className="pr-ask-error">{msg.error}</div>;
  } else if (msg.text) {
    body = renderMarkdownBlocks(msg.text);
  } else {
    body = (
      <span className="pr-ask-dots" aria-label="Thinking">
        <span />
        <span />
        <span />
      </span>
    );
  }

  const showActions = !msg.streaming && Boolean(msg.text) && !msg.error;

  return (
    <div className="pr-ask-msg pr-ask-msg-ai">
      {quotePreview}
      <div className="pr-ask-ai-body">
        {body}
        {showActions ? (
          <div className="pr-ask-msg-actions">
            <button type="button" className="pr-ask-action-chip" onClick={handleCopy}>
              {copied ? <Check size={11.5} /> : <Copy size={11.5} />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
            <button type="button" className="pr-ask-action-chip" onClick={handleSave}>
              {saved ? <Check size={11.5} /> : <BookmarkPlus size={11.5} />}
              <span>{saved ? "Saved" : "Save to notes"}</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AskDrawer({
  open,
  itemId,
  displayTitle,
  activePage,
  attachment,
  fallbackPaperText,
  fallbackPages,
  onClearAttachment,
  onSaveToNotes,
  onHandOffToConsole,
  onClose,
}: AskDrawerProps) {
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevItemIdRef = useRef(itemId);
  const copyTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevItemIdRef.current !== itemId) {
      prevItemIdRef.current = itemId;
      abortRef.current?.abort();
      abortRef.current = null;
      setMessages([]);
      setDraft("");
      setStreaming(false);
    }
  }, [itemId]);

  useEffect(() => {
    if (!open) return undefined;
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(t);
  }, [open, attachment]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setMessages((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
  }, []);

  const handleClear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setMessages([]);
  }, []);

  const updateAssistantMsg = useCallback(
    (assistantId: string, updater: (msg: AskMessage) => AskMessage) => {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? updater(m) : m)));
    },
    [],
  );

  const sendQuestion = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || streaming) return;

      const usedAttachment = attachment;
      const pageNum = usedAttachment?.pageNumber ?? (activePage > 0 ? activePage : undefined);
      const history = messages
        .filter((m) => !m.error && m.text.trim().length > 0)
        .slice(-14)
        .map((m) => ({ role: m.role, text: m.text }));

      const userId = `u-${Date.now().toString(36)}`;
      const assistantId = `a-${Date.now().toString(36)}`;

      setMessages((prev) => [
        ...prev,
        {
          id: userId,
          role: "user",
          text: question,
          quote: usedAttachment?.quote,
          pageNumber: pageNum,
        },
        { id: assistantId, role: "assistant", text: "", streaming: true },
      ]);
      setDraft("");
      if (usedAttachment) onClearAttachment();
      setStreaming(true);

      const abort = new AbortController();
      abortRef.current = abort;

      try {
        const fallbackContext = buildCompactFallbackContext(
          fallbackPaperText,
          fallbackPages,
          pageNum,
        );
        const res = await fetch("/api/spaces/ask", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            itemId,
            title: displayTitle,
            question,
            quote: usedAttachment?.quote,
            pageNumber: pageNum,
            note: usedAttachment?.note,
            ...fallbackContext,
            history,
          }),
          signal: abort.signal,
        });

        if (!res.ok || !res.body) {
          const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errPayload.error || `Request failed (${res.status})`);
        }

        await consumeNdjsonStream(res.body, (ev) => {
          updateAssistantMsg(assistantId, (msg) => applyStreamEventToMessage(msg, ev));
        });
      } catch (error) {
        if (!abort.signal.aborted) {
          const errText = error instanceof Error ? error.message : String(error);
          updateAssistantMsg(assistantId, (msg) => ({ ...msg, streaming: false, error: errText }));
        }
      } finally {
        if (abortRef.current === abort) abortRef.current = null;
        setStreaming(false);
        updateAssistantMsg(assistantId, (msg) =>
          msg.streaming ? { ...msg, streaming: false } : msg,
        );
      }
    },
    [
      activePage,
      attachment,
      displayTitle,
      fallbackPages,
      fallbackPaperText,
      itemId,
      messages,
      onClearAttachment,
      streaming,
      updateAssistantMsg,
    ],
  );

  const handleSelectSuggestion = useCallback(
    (text: string) => {
      void sendQuestion(text);
    },
    [sendQuestion],
  );

  const handleDraftChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(e.target.value),
    [],
  );

  const handleSendClick = useCallback(() => {
    void sendQuestion(draft);
  }, [draft, sendQuestion]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void sendQuestion(draft);
      }
    },
    [draft, onClose, sendQuestion],
  );

  const handleCopy = useCallback((id: string, text: string) => {
    void (async () => {
      await navigator.clipboard?.writeText(text);
      setCopiedId(id);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1400);
    })();
  }, []);

  const handleSaveNote = useCallback(
    (msg: AskMessage) => {
      const pageLabel = msg.pageNumber ? ` (p. ${msg.pageNumber})` : "";
      onSaveToNotes(`### Q&A${pageLabel}\n${msg.text.trim()}`);
      setSavedId(msg.id);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => setSavedId(null), 1600);
    },
    [onSaveToNotes],
  );

  const handleHandOff = useCallback(() => {
    const pageLabel = attachment?.pageNumber ?? activePage;
    const quoteBlock = attachment?.quote ? `\n> ${attachment.quote}\n` : "";
    const lastUser = messages.toReversed().find((m) => m.role === "user")?.text ?? draft.trim();
    const prompt = `Regarding "${displayTitle}" (space:${itemId}${pageLabel ? `, p. ${pageLabel}` : ""}):${quoteBlock}\n${lastUser}`;
    onHandOffToConsole(prompt.trim());
  }, [activePage, attachment, displayTitle, draft, itemId, messages, onHandOffToConsole]);

  if (!open) return null;

  const suggestions = attachment?.quote ? QUOTE_PROMPTS : DEFAULT_PROMPTS;

  return (
    <aside className="pr-ask-drawer" aria-label="Ask Pimi about this paper">
      <div className="pr-ask-inner">
        <div className="pr-ask-header">
          <div className="pr-ask-title-group">
            <span className="pr-drawer-label pr-ask-label">
              <Sparkles size={13.5} strokeWidth={1.9} />
              <span>Ask Pimi</span>
            </span>
            {activePage > 0 ? <span className="pr-ask-page-pill">p. {activePage}</span> : null}
          </div>
          <div className="pr-ask-header-actions">
            <button
              type="button"
              className="pr-icon-btn"
              title="Open in full Agent console"
              aria-label="Open in full Agent console"
              onClick={handleHandOff}
            >
              <ArrowUpRight size={14} strokeWidth={1.8} />
            </button>
            {messages.length > 0 ? (
              <button
                type="button"
                className="pr-icon-btn"
                title="Clear side conversation"
                aria-label="Clear side conversation"
                onClick={handleClear}
              >
                <Trash2 size={13.5} strokeWidth={1.8} />
              </button>
            ) : null}
            <button
              type="button"
              className="pr-icon-btn"
              title="Close Ask sidebar (Esc)"
              aria-label="Close Ask sidebar"
              onClick={onClose}
            >
              <X size={14} strokeWidth={1.85} />
            </button>
          </div>
        </div>

        <div ref={listRef} className="pr-ask-messages">
          {messages.length === 0 ? (
            <div className="pr-ask-empty">
              <div className="pr-ask-empty-title">
                {attachment?.quote ? "Ask about this passage" : "Ask about this paper"}
              </div>
              <div className="pr-ask-suggestions">
                {suggestions.map((suggestion) => (
                  <AskSuggestionButton
                    key={suggestion}
                    suggestion={suggestion}
                    onSelect={handleSelectSuggestion}
                  />
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <AskMessageRow
                key={msg.id}
                msg={msg}
                copied={copiedId === msg.id}
                saved={savedId === msg.id}
                onCopy={handleCopy}
                onSaveNote={handleSaveNote}
              />
            ))
          )}
        </div>

        <div className="pr-ask-composer-wrap">
          {attachment?.quote ? (
            <div className="pr-ask-attachment-chip">
              <div className="pr-ask-attachment-body">
                {attachment.pageNumber ? (
                  <span className="pr-ask-quote-pg">p. {attachment.pageNumber}</span>
                ) : null}
                <span className="pr-ask-attachment-text">
                  “{attachment.quote.slice(0, 140)}
                  {attachment.quote.length > 140 ? "…" : ""}”
                </span>
              </div>
              <button
                type="button"
                className="pr-icon-btn pr-ask-attachment-clear"
                aria-label="Remove attached passage"
                onClick={onClearAttachment}
              >
                <X size={12} />
              </button>
            </div>
          ) : null}

          <div className="pr-ask-composer">
            <textarea
              ref={inputRef}
              id="pr-ask-input"
              className="pr-ask-input"
              rows={2}
              value={draft}
              placeholder={
                attachment?.quote ? "Ask about this passage…" : "Ask a question about this paper…"
              }
              onChange={handleDraftChange}
              onKeyDown={handleKeyDown}
            />
            <div className="pr-ask-composer-foot">
              <span className="pr-ask-composer-hint">{streaming ? "Answering…" : "↵ Send"}</span>
              {streaming ? (
                <button
                  type="button"
                  className="pr-ask-send-btn is-stop"
                  aria-label="Stop response"
                  title="Stop"
                  onClick={handleStop}
                >
                  <Square size={9} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="pr-ask-send-btn"
                  disabled={!draft.trim()}
                  aria-label="Send question"
                  title="Send (Enter)"
                  onClick={handleSendClick}
                >
                  <ArrowUp size={14.5} strokeWidth={2.25} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
