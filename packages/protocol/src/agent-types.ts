import type { AgentMessage } from "./agent-message.js";
import type { AgentAttachment } from "./messages.js";
import type { PimiReviewSummary } from "./pimi-task.js";

export type AgentProvider = string;

/** An image a message refers to; fetched on demand by id. */
export interface AgentImageRef {
  imageId: string;
  mimeType: string;
  byteSize: number;
  width?: number;
  height?: number;
  alt?: string;
  unavailable?: "too_large" | "unsupported";
  /** An http(s) image the daemon never stored; the client loads it from this URL. */
  remoteUrl?: string;
}

/** An image as a provider reported it: inline bytes, a file path, or a URL. */
export interface ProviderImageSource {
  path?: string | null;
  url?: string | null;
  /** Base64, or a data URI. */
  data?: string | null;
  mimeType?: string | null;
  altText?: string | null;
}

/**
 * Server-internal. A provider reports images this way; the agent manager stores them and swaps
 * the item for `assistant_images` before it is recorded or sent, so it never reaches a client.
 */
export interface ProviderImagesTimelineItem {
  type: "provider_images";
  images: ProviderImageSource[];
  callId?: string;
}

export interface AgentMetadata {
  [key: string]: unknown;
}

export type AgentProviderNotice =
  | { type: "info"; message: string }
  | { type: "warning"; message: string }
  | { type: "error"; message: string };

/**
 * Stdio-based MCP server (spawns a subprocess).
 */
export interface McpStdioServerConfig {
  type: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /**
   * When true, all tools from this server are always included in the prompt
   * and never deferred behind tool search. Honored by the Claude provider.
   */
  alwaysLoad?: boolean;
}

/**
 * HTTP-based MCP server.
 */
export interface McpHttpServerConfig {
  type: "http";
  url: string;
  headers?: Record<string, string>;
  /**
   * When true, all tools from this server are always included in the prompt
   * and never deferred behind tool search. Honored by the Claude provider.
   */
  alwaysLoad?: boolean;
}

/**
 * SSE-based MCP server (Server-Sent Events over HTTP).
 */
export interface McpSseServerConfig {
  type: "sse";
  url: string;
  headers?: Record<string, string>;
  /**
   * When true, all tools from this server are always included in the prompt
   * and never deferred behind tool search. Honored by the Claude provider.
   */
  alwaysLoad?: boolean;
}

/**
 * Canonical MCP server configuration.
 * Discriminated union by `type` field.
 * Each provider normalizes this to their expected format.
 */
export type McpServerConfig = McpStdioServerConfig | McpHttpServerConfig | McpSseServerConfig;

export interface AgentMode {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  colorTier?: string;
  /** The mode that never waits on a permission prompt. */
  isUnattended?: boolean;
}

export type ProviderStatus = "ready" | "loading" | "error" | "unavailable";

export interface AgentModelDefinition {
  provider: AgentProvider;
  id: string;
  aliases?: string[];
  isSelectable?: boolean;
  label: string;
  description?: string;
  isDefault?: boolean;
  metadata?: AgentMetadata;
  contextWindowMaxTokens?: number;
  thinkingOptions?: AgentSelectOption[];
  defaultThinkingOptionId?: string;
  /** Provider modes this model cannot run; the mode picker omits them for this model. */
  unsupportedModeIds?: string[];
  /** Mode a new agent on this model starts in when the provider's default is unsupported. */
  defaultModeId?: string;
}

export interface AgentSelectOption {
  id: string;
  label: string;
  description?: string;
  isDefault?: boolean;
  metadata?: AgentMetadata;
}

/** A provider addresses models by ID; repeated rows retain the first definition. */
export function normalizeAgentModelCatalog(models: AgentModelDefinition[]): AgentModelDefinition[] {
  const ids = new Set<string>();
  const unique = models.filter((model) => {
    if (ids.has(model.id)) return false;
    ids.add(model.id);
    return true;
  });
  return unique.length === models.length ? models : unique;
}

export interface ProviderSnapshotEntry {
  provider: AgentProvider;
  status: ProviderStatus;
  enabled: boolean;
  source?: "builtin" | "custom";
  error?: string;
  models?: AgentModelDefinition[];
  modes?: AgentMode[];
  fetchedAt?: string;
  label?: string;
  description?: string;
  iconSvg?: string;
  /** The registered provider a custom provider extends; the app shows its icon. */
  baseProvider?: string;
  defaultModeId?: string | null;
}

export interface AgentFeatureToggle {
  type: "toggle";
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  icon?: string;
  value: boolean;
}

export interface AgentFeatureSelect {
  type: "select";
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  icon?: string;
  /** Desktop toolbar presentation; omitted means labeled. Mobile selectors stay labeled. */
  desktopTrigger?: "icon" | "label";
  value: string | null;
  options: AgentSelectOption[];
}

export type AgentFeature = AgentFeatureToggle | AgentFeatureSelect;

export interface AgentCapabilityFlags {
  [capability: string]: boolean | undefined;
  supportsStreaming: boolean;
  supportsSessionPersistence: boolean;
  supportsSessionListing?: boolean;
  supportsDynamicModes: boolean;
  supportsMcpServers: boolean;
  supportsReasoningStream: boolean;
  supportsToolInvocations: boolean;
  supportsRewindConversation?: boolean;
  supportsRewindFiles?: boolean;
  supportsRewindBoth?: boolean;
}

export interface AgentPersistenceHandle {
  provider: AgentProvider;
  sessionId: string;
  /** Provider specific handle (Codex thread id, Claude resume token, etc). */
  nativeHandle?: string;
  metadata?: AgentMetadata;
}

export type AgentPromptContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | AgentAttachment;

export type AgentPromptInput = string | AgentPromptContentBlock[];

export interface AgentRunOptions {
  outputSchema?: unknown;
  resumeFrom?: AgentPersistenceHandle;
  maxThinkingTokens?: number;
}

export interface AgentContextBreakdown {
  capturedAt: string;
  usedTokens: number;
  capacityTokens: number;
  categories: { name: string; tokens: number; kind: "used" | "free" | "buffer" | "deferred" }[];
}

export interface AgentUsageCounters {
  /** Input tokens not read from the prompt cache. Every adapter reports this net of cache reads. */
  inputTokens?: number;
  cachedInputTokens?: number;
  cacheWriteInputTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
  reportedTotalTokens?: number;
  totalCostUsd?: number;
}

export interface AgentUsageSample extends AgentUsageCounters {
  capturedAt: string;
}

export const MAX_AGENT_USAGE_SAMPLES = 36;

export interface AgentChatCache {
  readTokens: number;
  promptTokens: number;
}

export interface AgentUsage extends AgentUsageCounters {
  contextWindowMaxTokens?: number;
  contextWindowUsedTokens?: number;
  contextBreakdown?: AgentContextBreakdown;
  reportScope?: "request" | "turn" | "session";
  /** Prompt tokens read from cache, out of all prompt tokens, summed over the whole chat. */
  chatCache?: AgentChatCache;
  modelCosts?: { model: string; usd: number }[];
  recentSamples?: AgentUsageSample[];
}

export const TOOL_CALL_ICON_NAMES = [
  "wrench",
  "square_terminal",
  "eye",
  "pencil",
  "search",
  "bot",
  "sparkles",
  "brain",
  "mic_vocal",
] as const;

export type ToolCallIconName = (typeof TOOL_CALL_ICON_NAMES)[number];

export type ToolCallDetail =
  | {
      type: "shell";
      command: string;
      cwd?: string;
      output?: string;
      /** How far into the command's whole output `output` starts, when its beginning is left out. */
      outputOffset?: number;
      exitCode?: number | null;
      /** The background work item this command started; its output stays readable after the call settles. */
      backgroundId?: string;
    }
  | {
      type: "read";
      filePath: string;
      content?: string;
      offset?: number;
      limit?: number;
    }
  | {
      type: "edit";
      filePath: string;
      oldString?: string;
      newString?: string;
      unifiedDiff?: string;
    }
  | {
      type: "write";
      filePath: string;
      content?: string;
    }
  | {
      type: "search";
      query: string;
      toolName?: "search" | "grep" | "glob" | "web_search";
      content?: string;
      filePaths?: string[];
      webResults?: Array<{
        title: string;
        url: string;
      }>;
      annotations?: string[];
      numFiles?: number;
      numMatches?: number;
      durationMs?: number;
      durationSeconds?: number;
      truncated?: boolean;
      mode?: "content" | "files_with_matches" | "count";
    }
  | {
      type: "fetch";
      url: string;
      prompt?: string;
      result?: string;
      code?: number;
      codeText?: string;
      bytes?: number;
      durationMs?: number;
    }
  | {
      type: "worktree_setup";
      worktreePath: string;
      branchName: string;
      commands: Array<{
        index: number;
        command: string;
        cwd: string;
        log: string;
        status: "running" | "completed" | "failed";
        exitCode: number | null;
        durationMs?: number;
      }>;
      truncated?: boolean;
    }
  | {
      type: "sub_agent";
      subAgentType?: string;
      description?: string;
      childSessionId?: string;
    }
  | {
      type: "plain_text";
      label?: string;
      text?: string;
      icon?: ToolCallIconName;
    }
  | {
      type: "plan";
      text: string;
    }
  | {
      type: "unknown";
      input: unknown;
      output: unknown;
    };

interface ToolCallBase {
  agentMessage?: AgentMessage;
  [key: string]: unknown;
  type: "tool_call";
  callId: string;
  name: string;
  detail: ToolCallDetail;
  metadata?: Record<string, unknown>;
}

type ToolCallRunningTimelineItem = ToolCallBase & {
  status: "running";
  error: null;
};

type ToolCallCompletedTimelineItem = ToolCallBase & {
  status: "completed";
  error: null;
};

type ToolCallFailedTimelineItem = ToolCallBase & {
  status: "failed";
  error: unknown;
};

type ToolCallCanceledTimelineItem = ToolCallBase & {
  status: "canceled";
  error: null;
};

export type ToolCallTimelineItem =
  | ToolCallRunningTimelineItem
  | ToolCallCompletedTimelineItem
  | ToolCallFailedTimelineItem
  | ToolCallCanceledTimelineItem;

export interface CompactionTimelineItem {
  [key: string]: unknown;
  type: "compaction";
  status: "loading" | "completed";
  trigger?: "auto" | "manual";
  preTokens?: number;
}

export interface PluginTimelineItem {
  type: "plugin";
  id: string;
  pluginId: string;
  kind: string;
  version: number;
  data: JsonValue;
}

export interface AgentProviderSwitchEndpoint {
  provider: AgentProvider;
  providerLabel?: string;
  model?: string | null;
  modelLabel?: string;
}

export interface AgentProviderSwitchMarker {
  from: AgentProviderSwitchEndpoint;
  to: AgentProviderSwitchEndpoint;
  /** Set when the daemon moved the chat because the provider reported a limit, not the user. */
  reason?: "limit";
  /** ISO time the limited provider says it recovers. Only on `reason: "limit"`. */
  resetsAt?: string;
  /**
   * Only on `reason: "limit"`. `carried` means the chat's permission mode moved to the closest
   * equivalent on the new provider, named by `label`. Not carried means no equivalent existed and
   * the new provider's default applies; `label` then names the mode that was left behind.
   */
  permissionMode?: { carried: boolean; label?: string };
}

/**
 * What the new provider was told about the chat so far, recorded when the history is delivered
 * with the first prompt after a provider switch.
 */
export interface AgentHandoffMarker {
  /** `summary`: a model-written summary plus recent history. `excerpt`: the rule-based excerpt
   * only (no summary was ready or it failed). `verbatim`: the whole history was short enough. */
  mode: "summary" | "excerpt" | "verbatim";
  /** The model that wrote the summary. Only on `mode: "summary"`. */
  model?: string;
  /** Directory on the daemon host that holds the full transcript. */
  transcriptPath?: string;
}

/**
 * A provider's structured report that it cannot take more work for now. Set only by the provider
 * adapter from a typed signal, never from error text.
 */
export interface AgentTurnLimit {
  kind: "usage" | "rate" | "credits";
  /** ISO time the limit lifts, when the provider says. */
  resetsAt?: string;
}

/**
 * Records that another agent answered this agent's permission prompt. The prompt itself is
 * not a timeline row, so without this the chat shows nothing between the request and the tool
 * running.
 */
export interface AgentPermissionResolutionMarker {
  decision: "allow" | "deny";
  kind: AgentPermissionRequestKind;
  /** Display name of what was asked for, such as "Shell" or "Edit". */
  tool: string;
  /** The command, path or query, when the request has one. */
  summary?: string;
  /** `title` is the responder's title when it answered; a client that knows the agent shows its current one. */
  resolvedBy: { agentId: string; title: string };
}

/**
 * Offers the user Review on a checkout a turn changed. The daemon writes it once the turn ends,
 * so it appears whether or not the agent suggested a review itself.
 */
export interface AgentReviewSuggestionMarker {
  /** The Git checkout folder Review opens. */
  path: string;
  branch: string | null;
  /** The branch the changes are compared against. */
  baseRef: string | null;
  /** `null` when the checkout's diff size is not known. */
  stats: PimiReviewSummary | null;
  origin: { agentId: string };
}

export interface AgentTaskItem {
  text: string;
  completed: boolean;
  id?: string;
  status?: "pending" | "in_progress" | "completed";
  activeForm?: string;
}

export type AgentTimelineItem =
  | {
      type: "user_message";
      text: string;
      messageId?: string;
      clientMessageId?: string;
      attachments?: AgentAttachment[];
      images?: AgentImageRef[];
    }
  | { type: "assistant_message"; text: string; messageId?: string }
  /** Images one tool result produced, fetched on demand by id. */
  | { type: "assistant_images"; images: AgentImageRef[]; callId?: string }
  | ProviderImagesTimelineItem
  | { type: "reasoning"; text: string }
  | ToolCallTimelineItem
  | { type: "todo"; items: AgentTaskItem[] }
  | { type: "error"; message: string }
  | {
      type: "notification";
      level: "info" | "warning" | "error";
      message: string;
      providerSwitch?: AgentProviderSwitchMarker;
      handoff?: AgentHandoffMarker;
      permissionResolution?: AgentPermissionResolutionMarker;
      reviewSuggestion?: AgentReviewSuggestionMarker;
    }
  | CompactionTimelineItem
  | PluginTimelineItem;

export type AgentStreamEvent =
  | { type: "thread_started"; sessionId: string; provider: AgentProvider }
  | { type: "turn_started"; provider: AgentProvider; turnId?: string }
  | { type: "turn_completed"; provider: AgentProvider; usage?: AgentUsage; turnId?: string }
  | { type: "usage_updated"; provider: AgentProvider; usage: AgentUsage; turnId?: string }
  /**
   * New output of a running shell tool call: `output` starts at `offset` characters into the
   * command's whole output. `reset` means it does not follow what the client has, so the client
   * starts over from it. Sent live and not stored: the finished call carries the whole output.
   */
  | {
      type: "tool_call_output";
      provider: AgentProvider;
      callId: string;
      offset: number;
      output: string;
      reset?: true;
      turnId?: string;
    }
  | {
      type: "mode_changed";
      provider: AgentProvider;
      currentModeId: string | null;
      availableModes: AgentMode[];
    }
  | { type: "model_changed"; provider: AgentProvider; runtimeInfo: AgentRuntimeInfo }
  | {
      type: "thinking_option_changed";
      provider: AgentProvider;
      thinkingOptionId: string | null;
    }
  | {
      type: "turn_failed";
      provider: AgentProvider;
      error: string;
      code?: string;
      diagnostic?: string;
      limit?: AgentTurnLimit;
      turnId?: string;
    }
  | { type: "turn_canceled"; provider: AgentProvider; reason: string; turnId?: string }
  | {
      type: "timeline";
      item: AgentTimelineItem;
      provider: AgentProvider;
      turnId?: string;
      timestamp?: string;
    }
  | {
      type: "permission_requested";
      provider: AgentProvider;
      request: AgentPermissionRequest;
      turnId?: string;
    }
  | {
      type: "permission_resolved";
      provider: AgentProvider;
      requestId: string;
      resolution: AgentPermissionResponse;
      turnId?: string;
    }
  | {
      type: "attention_required";
      provider: AgentProvider;
      reason: "finished" | "error" | "permission";
      timestamp: string;
    };

export function getAgentStreamEventTurnId(event: AgentStreamEvent): string | undefined {
  return "turnId" in event ? event.turnId : undefined;
}

export type AgentPermissionRequestKind = "tool" | "plan" | "question" | "mode" | "other";

export type AgentPermissionUpdate = AgentMetadata;

export interface AgentPermissionAction {
  id: string;
  label: string;
  behavior: "allow" | "deny";
  variant?: "primary" | "secondary" | "danger";
  intent?: "implement" | "implement_resume" | "dismiss";
}

export interface AgentPermissionRequest {
  id: string;
  provider: AgentProvider;
  name: string;
  kind: AgentPermissionRequestKind;
  title?: string;
  description?: string;
  input?: AgentMetadata;
  detail?: ToolCallDetail;
  suggestions?: AgentPermissionUpdate[];
  actions?: AgentPermissionAction[];
  metadata?: AgentMetadata;
}

export type AgentPermissionResponse =
  | {
      behavior: "allow";
      selectedActionId?: string;
      updatedInput?: AgentMetadata;
      updatedPermissions?: AgentPermissionUpdate[];
    }
  | {
      behavior: "deny";
      selectedActionId?: string;
      message?: string;
      interrupt?: boolean;
    };

export interface AgentRunResult {
  sessionId: string;
  finalText: string;
  usage?: AgentUsage;
  timeline: AgentTimelineItem[];
  canceled?: boolean;
}

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type ProviderOptions = Record<string, unknown>;

export interface McpToolRef {
  kind: "mcp";
  server: string;
  tool: string;
}

export interface ToolPolicy {
  preapproved: McpToolRef[];
}

export interface AgentSessionConfig {
  provider: AgentProvider;
  cwd: string;
  /**
   * Provider-agnostic system/developer instruction string.
   * Mapped by each provider to its native instruction field.
   */
  systemPrompt?: string;
  /**
   * Create only: an agent profile id or exact name. The daemon adds the profile's instructions to
   * the system prompt and records the profile on the agent.
   */
  profileId?: string;
  /** Crew mode: this chat leads a crew and gets the `delegate` tool. */
  crew?: boolean;
  modeId?: string;
  model?: string;
  thinkingOptionId?: string;
  featureValues?: Record<string, unknown>;
  title?: string | null;
  providerOptions?: ProviderOptions;
  toolPolicy?: ToolPolicy;
  mcpServers?: Record<string, McpServerConfig>;
  /**
   * Internal agents are hidden from listings and don't trigger notifications.
   * They are used for ephemeral system tasks like commit/PR generation.
   */
  internal?: boolean;
}

export interface AgentRuntimeInfo {
  provider: AgentProvider;
  sessionId: string | null;
  model?: string | null;
  thinkingOptionId?: string | null;
  modeId?: string | null;
  extra?: AgentMetadata;
}
