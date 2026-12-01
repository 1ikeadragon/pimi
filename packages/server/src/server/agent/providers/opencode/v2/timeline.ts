import { mapOpencodeToolCall } from "../tool-call-mapper.js";
import type { SessionMessageAssistantTool } from "@opencode/client";
import { isStructuredOutputTool } from "./structured-output.js";
import type { SessionMessageInfo } from "@opencode/client";
import type { AgentStreamEvent, AgentTimelineItem } from "../../../agent-sdk-types.js";

function textPartKey(messageID: string, part: "text" | "reasoning", ordinal: number): string {
  return `${messageID}:${part}:${ordinal}`;
}

// A `slice` can share its source's storage, so every streamed chunk kept by the timeline
// store would hold the whole text it was cut from. Copying the UTF-16 code units makes
// the chunk independent; UTF-8 would corrupt a surrogate pair split across chunks.
function detachedSuffix(text: string, start: number): string {
  return Buffer.from(text.slice(start), "utf16le").toString("utf16le");
}

// Text and reasoning each number parts from zero, independent of snapshot position.
export class V2Timeline {
  private readonly content = new Map<string, string>();
  private readonly streams = new Map<string, string>();

  resetStreams() {
    this.streams.clear();
  }

  startPart(part: TextPartIdentity) {
    this.streams.set(textPartKey(part.assistantMessageID, part.type, part.ordinal), "");
  }

  constructor(
    private readonly onDivergence: (divergence: TextDivergence) => void,
    private readonly includeClientMessageId = true,
  ) {}

  delta(event: TextPartDelta): AgentStreamEvent[] {
    const key = textPartKey(event.assistantMessageID, event.type, event.ordinal);
    const streamed = this.streams.get(key);
    // Deltas are ephemeral and have no offset. After reconnect, only stream
    // parts whose start we observed; snapshots recover any interrupted part.
    if (streamed === undefined || event.delta.length === 0) return [];
    const text = streamed + event.delta;
    this.streams.set(key, text);
    const items = this.advance({
      messageID: event.assistantMessageID,
      part: event.type,
      ordinal: event.ordinal,
      text,
      source: "stream",
    });
    const timestamp = new Date().toISOString();
    return items.map((item) => ({
      type: "timeline",
      provider: "opencode",
      item,
      timestamp,
    }));
  }

  /**
   * The items that bring the published text of a part up to `text`. The text only ever grows, so
   * a snapshot that lags the stream publishes nothing. A `text` that is not an extension of what
   * was published means OpenCode rewrote the part, for example by restarting its stream after a
   * provider retry. The newest text is the authority: it replaces the stored text and is published
   * whole behind a notice, because published timeline text cannot be edited in place.
   */
  private advance(input: {
    messageID: string;
    part: "text" | "reasoning";
    ordinal: number;
    text: string;
    source: TextDivergence["source"];
  }): AgentTimelineItem[] {
    const { messageID, part, ordinal, text, source } = input;
    const key = textPartKey(messageID, part, ordinal);
    const emitted = this.content.get(key) ?? "";
    if (text.length <= emitted.length && emitted.startsWith(text)) return [];
    const grows = text.startsWith(emitted);
    this.content.set(key, text);
    const published = (suffix: string): AgentTimelineItem =>
      part === "text"
        ? { type: "assistant_message", text: suffix, messageId: messageID }
        : { type: "reasoning", text: suffix };
    if (grows) return [published(detachedSuffix(text, emitted.length))];
    const divergence: TextDivergence = {
      messageId: messageID,
      part,
      ordinal,
      emittedLength: emitted.length,
      incomingLength: text.length,
      source,
    };
    this.onDivergence(divergence);
    return [
      {
        type: "error",
        message: `OpenCode rewrote the ${part === "text" ? "reply" : "reasoning"} it had already sent (${emitted.length} characters before, ${text.length} now). The earlier text above is stale; the revised version follows.`,
      },
      published(detachedSuffix(text, 0)),
    ];
  }

  private pendingMessages: Promise<unknown> = Promise.resolve();

  // Publish each cursor advance in the same synchronous step. Buffering snapshot
  // events until image IO finishes lets live deltas overtake already committed text.
  messages(
    messages: SessionMessageInfo[],
    publish: (event: AgentStreamEvent) => void,
  ): Promise<void> {
    const result = this.pendingMessages.then(() => this.publishMessages(messages, publish));
    this.pendingMessages = result.catch(() => {});
    return result;
  }

  private async publishMessages(
    messages: SessionMessageInfo[],
    publish: (event: AgentStreamEvent) => void,
  ): Promise<void> {
    const state: TimelineState = { structured: false, accepted: false };
    for (const message of messages) {
      const timestamp = new Date(message.time.created).toISOString();
      const push = (item: AgentTimelineItem) =>
        publish({ type: "timeline", provider: "opencode", item, timestamp });
      if (message.type === "user") this.userMessage(message, state, push);
      else if (message.type === "assistant") await this.assistantMessage(message, state, push);
      else if (message.type === "compaction") this.compactionMessage(message, push);
    }
  }

  private userMessage(
    message: Extract<SessionMessageInfo, { type: "user" }>,
    state: TimelineState,
    push: (item: AgentTimelineItem) => void,
  ) {
    state.structured = message.metadata?.pimiOutputSchema !== undefined;
    state.accepted = false;
    if (this.content.has(message.id)) return;
    this.content.set(message.id, message.text);
    const clientMessageId = message.metadata?.pimiClientMessageId;
    push({
      type: "user_message",
      text: message.text,
      messageId: message.id,
      ...(this.includeClientMessageId && typeof clientMessageId === "string"
        ? { clientMessageId }
        : {}),
    });
  }

  private async assistantMessage(
    message: Extract<SessionMessageInfo, { type: "assistant" }>,
    state: TimelineState,
    push: (item: AgentTimelineItem) => void,
  ) {
    // Snapshot parts are indexed by position in `message.content`, but deltas
    // number text and reasoning separately. Track a per-type ordinal so both
    // paths address the same cursor entry.
    let textOrdinal = 0;
    let reasoningOrdinal = 0;
    for (const [partIndex, part] of message.content.entries()) {
      if (part.type === "tool" && isStructuredOutputTool(part.name)) {
        this.structuredOutputPart(message.id, partIndex, part, state, push);
      } else if (part.type === "text" || part.type === "reasoning") {
        const ordinal = part.type === "text" ? textOrdinal++ : reasoningOrdinal++;
        this.textPart(message.id, part, ordinal, state, push);
      } else {
        await this.toolPart(message.id, partIndex, part, push);
      }
    }
  }

  private structuredOutputPart(
    messageID: string,
    partIndex: number,
    part: Extract<
      Extract<SessionMessageInfo, { type: "assistant" }>["content"][number],
      { type: "tool" }
    >,
    state: TimelineState,
    push: (item: AgentTimelineItem) => void,
  ) {
    if (!state.structured || state.accepted || part.state.status !== "completed") return;
    const value = part.state.metadata?.pimiStructuredOutput;
    if (value === undefined) return;
    state.accepted = true;
    const key = `${messageID}:${partIndex}`;
    const text = JSON.stringify(value);
    if (this.content.get(key) === text) return;
    this.content.set(key, text);
    push({ type: "assistant_message", text, messageId: messageID });
  }

  private textPart(
    messageID: string,
    part: Extract<
      Extract<SessionMessageInfo, { type: "assistant" }>["content"][number],
      { type: "text" } | { type: "reasoning" }
    >,
    ordinal: number,
    state: TimelineState,
    push: (item: AgentTimelineItem) => void,
  ) {
    if (state.structured && part.type === "text") return;
    for (const item of this.advance({
      messageID,
      part: part.type,
      ordinal,
      text: part.text,
      source: "snapshot",
    }))
      push(item);
  }

  private async toolPart(
    messageID: string,
    partIndex: number,
    part: Extract<
      Extract<SessionMessageInfo, { type: "assistant" }>["content"][number],
      { type: "tool" }
    >,
    push: (item: AgentTimelineItem) => void,
  ) {
    const key = `${messageID}:${partIndex}`;
    const serialized = JSON.stringify(part);
    if (serialized === this.content.get(key)) return;
    this.content.set(key, serialized);
    const { output, images } = splitToolContent(part.state);
    const item = toolFromV2(part, output);
    if (item) push(item);
    // Images follow their tool call as one item, so base64 never reaches the tool output.
    const imageKey = `${key}:images`;
    if (images.length > 0 && !this.content.has(imageKey)) {
      this.content.set(imageKey, "");
      push({
        type: "provider_images",
        images: images.map((image) => ({ url: image.uri, mimeType: image.mime })),
        callId: part.id,
      });
    }
  }

  private compactionMessage(
    message: Extract<SessionMessageInfo, { type: "compaction" }>,
    push: (item: AgentTimelineItem) => void,
  ) {
    if (message.status === "failed") {
      if (this.content.get(message.id) === "failed") return;
      this.content.set(message.id, "failed");
      const detail = message.error.message.trim() || message.error.type;
      push({ type: "error", message: `Compaction failed: ${detail}` });
      return;
    }
    const status = message.status === "running" ? "loading" : "completed";
    if (this.content.get(message.id) === status) return;
    this.content.set(message.id, status);
    const preTokens =
      message.status === "completed" && message.tokens
        ? message.tokens.input + message.tokens.cache.read + message.tokens.cache.write
        : 0;
    push({
      type: "compaction",
      status,
      trigger: message.reason,
      ...(preTokens > 0 ? { preTokens } : {}),
    });
  }
}

interface TimelineState {
  structured: boolean;
  accepted: boolean;
}

interface TextPartIdentity {
  assistantMessageID: string;
  type: "text" | "reasoning";
  ordinal: number;
}

interface TextPartDelta extends TextPartIdentity {
  delta: string;
}

export interface TextDivergence {
  messageId: string;
  part: "text" | "reasoning";
  ordinal: number;
  emittedLength: number;
  incomingLength: number;
  /** Whether the rewritten text came from a history snapshot or the live delta stream. */
  source: "snapshot" | "stream";
}
function splitToolContent(state: SessionMessageAssistantTool["state"]): {
  output: string | undefined;
  images: { uri: string; mime: string }[];
} {
  if (!("content" in state) || !state.content) return { output: undefined, images: [] };
  const images: { uri: string; mime: string }[] = [];
  const output = state.content
    .map((part) => {
      if (part.type === "text") return part.text;
      if (!part.uri.startsWith("data:image/")) return part.uri;
      images.push(part);
      return "[image]";
    })
    .join("\n");
  return { output, images };
}

function toolFromV2(
  tool: SessionMessageAssistantTool,
  output: string | undefined,
): AgentTimelineItem | null {
  const state = tool.state;
  return mapOpencodeToolCall({
    toolName: tool.name,
    callId: tool.id,
    input: state.input,
    status: state.status === "error" ? "failed" : state.status,
    output,
    error: state.status === "error" ? state.error : undefined,
    metadata: "metadata" in state ? state.metadata : undefined,
  });
}
