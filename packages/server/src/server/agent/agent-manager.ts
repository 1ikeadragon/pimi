import type { AttachedAgentTool, PluginAgentToolsRuntime } from "../plugins/agent-tools.js";
import type { AgentToolResult } from "@pimi/plugin/server";
import type { RuntimeCleanupCandidate } from "./idle-runtime-cleanup/index.js";
import { ensureAgentLoaded } from "./agent-loading.js";
import { withRecordedUsage } from "./usage-samples.js";
import type { PluginLifecycle } from "../plugins/lifecycle/index.js";
import { describeHookAgent, publishAgentStream } from "../plugins/lifecycle/index.js";
import type { PluginSessionOpenRequest } from "@pimi/plugin/server";
import { randomUUID } from "node:crypto";
import { withLaunchAgent } from "../../utils/process-launch.js";
import { basename, resolve } from "node:path";
import { stat } from "node:fs/promises";
import {
  AGENT_LIFECYCLE_STATUSES,
  type AgentLifecycleStatus,
} from "@pimi/protocol/agent-lifecycle";
import {
  getParentAgentIdFromLabels,
  ATTACK_RUN_LABEL,
  isDelegatedAgent,
  PARENT_AGENT_ID_LABEL,
  STOPPED_BY_AGENT_ID_LABEL,
  STOPPED_WITH_SUBAGENTS_LABEL,
} from "@pimi/protocol/agent-labels";
import type { Logger } from "pino";
import type {
  AgentHandoffMarker,
  AgentProviderSwitchMarker,
  ToolPolicy,
} from "@pimi/protocol/agent-types";
import type { ProviderPimiToolsPolicy } from "@pimi/protocol/provider-config";
import {
  applyPackagePolicy,
  DEFAULT_PACKAGE_POLICY,
  type PackagePolicy,
} from "@pimi/protocol/package-runner-policy";
import { z } from "zod";
import type { TerminalManager } from "../../terminal/terminal-manager.js";
import type { McpPackageSource } from "../package-runs.js";

import {
  getAgentStreamEventTurnId,
  type AgentCapabilityFlags,
  type AgentClient,
  type AgentCreateSessionOptions,
  type AgentResumePurpose,
  type AgentResumeSessionOptions,
  type AgentFeature,
  type AgentLaunchContext,
  type AgentSlashCommand,
  type AgentMode,
  type AgentPermissionRequest,
  type AgentPermissionResponse,
  type AgentPermissionResult,
  type AgentPersistenceHandle,
  type AgentProviderNotice,
  type AgentPromptInput,
  type AgentProvider,
  type AgentRunOptions,
  type AgentSteerOptions,
  type AgentRunResult,
  type AgentSession,
  type AgentSessionConfig,
  type McpServerConfig,
  type SteerResult,
  type AgentStreamEvent,
  type AgentTimelineItem,
  type AgentUsage,
  type AgentRuntimeInfo,
  type ImportedTimelineEntry,
  type ImportableProviderSession,
  type ListImportableSessionsOptions,
  type OlderHistoryEvent,
} from "./agent-sdk-types.js";
import { buildArchivedAgentRecord, type ArchivedStoredAgentRecord } from "./agent-archive.js";
import { toStoredAgentRecord } from "./agent-projections.js";
import type { StoredAgentRecord, AgentStorage } from "./agent-storage.js";
import {
  InMemoryAgentTimelineStore,
  WINDOWED_TIMELINE_BASE_SEQ,
  type SeedAgentTimelineOptions,
} from "./agent-timeline-store.js";
import type {
  AgentTimelineFetchOptions,
  AgentTimelineFetchResult,
  AgentTimelineRow,
} from "./agent-timeline-store-types.js";
import {
  AGENT_STREAM_COALESCE_DEFAULT_WINDOW_MS,
  AgentStreamCoalescer,
} from "./agent-stream-coalescer.js";
import {
  AgentRunState,
  type ForegroundTurnWaiter,
  type PendingForegroundRun,
} from "./agent-run-state.js";
import { invokeRewindCapability, type RewindMode } from "./rewind/rewind.js";
import { parseAgentMessage, projectAgentMessages } from "./agent-messages/index.js";
import { isStaleProviderSessionError } from "./stale-provider-session-error.js";
import {
  PIMI_MCP_SERVER_NAME,
  stripInternalPimiMcpServer,
  withRuntimePimiMcpServer,
} from "./runtime-mcp-config.js";
import { resolveCreateAgentTitles } from "./create-agent-title.js";
import type {
  PimiToolCatalog,
  PimiToolCatalogFactory,
  PimiToolRuntimeContext,
} from "./tools/types.js";
import { redactStrings, type OutputRedactor } from "../vault/redact-deep.js";
import { isPimiToolEnabled, isPimiToolPolicyEnabled } from "./pimi-tool-policy.js";
import {
  buildPimiInstructionParts,
  composeDaemonAppendPrompt,
  type PimiInstructionPart,
} from "./instructions/pimi-layers.js";
import {
  ProviderSubagentStore,
  type ProviderSubagentDescriptor,
  type ProviderSubagentStoreEvent,
} from "./provider-subagents/store.js";
import { AgentBackgroundWorkStore, type AgentBackgroundWorkItem } from "./background-work/index.js";
import type { BackgroundWorkOutputRead } from "./background-work/output.js";
import { lazyPimiToolCatalog } from "./tools/lazy-tool-groups.js";
import { CREW_DELEGATE_TOOL, crewChangeNote } from "./tools/crew-delegate.js";
import { withTimeout } from "../../utils/promise-timeout.js";
import { extractAttention } from "../persistence-hooks.js";
import {
  PIMI_VISUALIZATION_BRIEF,
  PIMI_VISUALIZATION_GUIDE_TOOL,
  PIMI_VISUALIZATION_INSTRUCTIONS,
  PIMI_VISUALIZATION_TOOL_BRIEF,
} from "@pimi/protocol/chat-visualization";
import { buildAgentForkContextAttachment, MAX_FORK_CONTEXT_CHARS } from "./activity-curator.js";
import type { HandoffController } from "./handoff/controller.js";
import type { HandoffRefresher } from "./handoff/refresher.js";
import type { HandoffHistorySource } from "./handoff/history.js";
import type { HandoffModelTarget } from "./handoff/summary-model.js";
import type { GenerateSummary } from "./handoff/summarizer.js";
import { withTranscriptReadAccess } from "./handoff/read-access.js";
import { buildAgentPrompt, isChatHistoryAttachment } from "./prompt-attachments.js";
import type { AgentAttachment, QueuedAgentMessage } from "@pimi/protocol/messages";
import type { AgentImageRef } from "@pimi/protocol/agent-types";
import { canMessageProviderSubagent } from "@pimi/protocol/provider-subagent-messaging";
import { storeProviderImage, type AgentImageStore } from "./agent-images.js";
import {
  buildQueuedAgentMessage,
  MemoryQueuedMessageStore,
  type QueuedMessageStore,
} from "./queued-messages.js";
import { AgentBusyError, sendPromptToAgent } from "./agent-prompt.js";
import { SlashCommandsCache } from "./slash-commands-cache.js";
import { SqliteTimelineStore, timelineSessionKey } from "./sqlite-timeline-store.js";
import { prependInPlace } from "../../utils/array-in-place.js";
import {
  buildTimelinePromptIndex,
  buildTimelinePromptPage,
  PROMPT_PAGE_MAX_LIMIT,
  type TimelinePromptIndex,
  type TimelinePromptPage,
} from "./timeline-prompt-index.js";
import type { ChatIndexBackfill } from "./timeline-search/backfill.js";
import type { ChatSearchService } from "./timeline-search/search-service.js";

const INTERRUPTED_MESSAGE = "Interrupted";

export interface ChatSearchRuntime {
  search: ChatSearchService;
  backfill: ChatIndexBackfill;
}
import {
  SentAttachmentJoiner,
  prepareSentAttachments,
  type SentAttachmentStore,
  type SentImageInput,
} from "./sent-attachments.js";
import {
  AgentProviderSwitchError,
  buildProviderSwitchTimelineItem,
  describeEndpoint,
  isProviderSwitchTimelineItem,
  withoutCarriedContext,
  type AgentProviderSwitchTarget,
} from "./provider-switch.js";

/** What decides the Pimi tools a session opening for this agent lists. */
function launchToolContext(
  agentId: string,
  pimiToolPolicy: ProviderPimiToolsPolicy | undefined,
  opening: { labels?: Record<string, string>; crew?: boolean } | undefined,
): PimiToolRuntimeContext {
  return {
    callerAgentId: agentId,
    pimiToolPolicy,
    attackRun: carriesAttackRun(opening),
    crew: opening?.crew,
  };
}

/** Every agent of an Attack run carries the run's label: the lead from the run, the rest from create_agent. */
function carriesAttackRun(launch: { labels?: Record<string, string> } | undefined): boolean {
  return Boolean(launch?.labels?.[ATTACK_RUN_LABEL]);
}

const RELOAD_SESSION_CLOSE_TIMEOUT_MS = 3_000;
const INTERRUPT_SESSION_TIMEOUT_MS = 2_000;
const IMPORTABLE_SESSION_LIST_TIMEOUT_MS = 90_000;
const STORED_AGENT_CAPABILITIES: AgentCapabilityFlags = {
  supportsStreaming: false,
  supportsSessionPersistence: true,
  supportsDynamicModes: false,
  supportsMcpServers: false,
  supportsReasoningStream: false,
  supportsToolInvocations: true,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
};

type TimeoutResult = "completed" | "timed_out";

function submittedPromptText(prompt: AgentPromptInput): string {
  if (typeof prompt === "string") {
    return prompt;
  }
  return prompt
    .flatMap((block) => (block.type === "text" && !("mimeType" in block) ? [block.text] : []))
    .join("\n")
    .trim();
}

/** What a prompt carried besides the typed text: structured attachments and screenshots. */
function sentPromptParts(prompt: AgentPromptInput): {
  attachments: AgentAttachment[];
  images: SentImageInput[];
} {
  const attachments: AgentAttachment[] = [];
  const images: SentImageInput[] = [];
  if (typeof prompt === "string") return { attachments, images };
  for (const block of prompt) {
    if (block.type === "image") images.push({ data: block.data, mimeType: block.mimeType });
    else if (block.type !== "text" || "mimeType" in block) attachments.push(block);
  }
  return { attachments, images };
}

function captureInitialChatContext(agent: ManagedAgent, prompt: AgentPromptInput): void {
  if (agent.lastUserMessageAt || agent.initialChatContext || !Array.isArray(prompt)) return;
  const history = prompt.find(isChatHistoryAttachment);
  if (history) agent.initialChatContext = history.text.slice(0, MAX_FORK_CONTEXT_CHARS);
}

/** Puts the conversation so far in front of a prompt for a session that has no memory of it. */
function withCarriedContext(prompt: AgentPromptInput, context: string): AgentPromptInput {
  const blocks = typeof prompt === "string" ? [{ type: "text" as const, text: prompt }] : prompt;
  return [
    {
      type: "text",
      mimeType: "text/plain",
      contextKind: "chat_history",
      title: "Chat history",
      text: context,
    },
    ...blocks,
  ];
}

/** Puts a note from Pimi in front of the prompt the provider gets; the chat's own message is unchanged. */
function withLeadingNote(prompt: AgentPromptInput, note: string): AgentPromptInput {
  if (typeof prompt === "string") return `${note}\n\n${prompt}`;
  return [{ type: "text", text: note }, ...prompt];
}

/**
 * Settings that mean the same thing to every provider move with the chat. Model,
 * mode, thinking and feature values belong to the provider being left, so the
 * new session starts from the target's own defaults.
 */
function buildSwitchedSessionConfig(
  current: AgentSessionConfig,
  target: AgentProviderSwitchTarget,
): AgentSessionConfig {
  const { cwd, title, systemPrompt, mcpServers, toolPolicy, internal, profile, crew } = current;
  const { provider, model, modeId, featureValues } = target;
  return {
    provider,
    cwd,
    title,
    systemPrompt,
    profile,
    crew,
    // The new session opens with the lead instructions in its system prompt.
    crewTold: crew,
    mcpServers,
    toolPolicy,
    internal,
    model,
    modeId,
    featureValues,
  };
}

/** How to open the session that takes over an agent, and what it inherits. */
interface SessionReplacementPlan {
  client: AgentClient;
  config: AgentSessionConfig;
  /** The provider thread to resume. Null starts a new one. */
  handle: AgentPersistenceHandle | null;
  supportsMcpServers: boolean;
  closeReason: string;
  rehydrateFromDisk: boolean;
  historyPrimed: boolean;
  lastUsage: AgentUsage | undefined;
  lastError: string | undefined;
  attention: AttentionState;
  pendingProviderContext: string | null;
  /** Reopens the agent when this plan fails after the previous runtime was released. */
  fallback?: SessionReplacementPlan;
}

/**
 * A rehydrating reload replays like a first open, windowed so a big transcript is not read
 * whole. A reload that keeps the timeline continues the released session instead.
 */
function replacementResumeOptions(
  plan: SessionReplacementPlan,
  progress: SessionReplacementProgress,
): AgentResumeSessionOptions | undefined {
  if (plan.rehydrateFromDisk) return { windowedHistory: true };
  if (progress.continueFrom) return { windowedHistory: true, continueFrom: progress.continueFrom };
  return undefined;
}

interface SessionReplacementProgress {
  closed?: ManagedAgentClosed;
  /** The released session whose unread older history the replacement takes over. */
  continueFrom?: AgentSession;
}

/** Why a session was reopened on the thread it already had; logged with every reload. */
export type SessionReloadReason =
  /** The user chose Reload agent. */
  | "user_reload"
  /** A voice mode or other config change needs a new session. */
  | "config_override"
  /** A send found the live session retired by its plugin runtime. */
  | "stale_provider_session"
  /** The plugin runtime changed since this session opened. */
  | "stale_plugin_session"
  /** A prompt arrived on a session that was opened only to read history. */
  | "history_session_upgrade";

interface ReplacementLaunch {
  storedConfig: AgentSessionConfig;
  providerLaunchConfig: AgentSessionConfig;
  launchContext: AgentLaunchContext;
  pimiToolPolicy: ProviderPimiToolsPolicy | undefined;
  attackRun: boolean;
}

type ProviderSwitchEndpoint = AgentProviderSwitchMarker["from"];

function describeSwitchSource(
  agent: ManagedAgent,
  labels: SwitchAgentProviderOptions["source"],
): ProviderSwitchEndpoint {
  // Labels read before the lifecycle lane may describe a provider this chat has since left.
  const current = labels?.provider === agent.provider ? labels : undefined;
  return {
    provider: agent.provider,
    model: agent.runtimeInfo?.model ?? agent.config.model ?? null,
    ...(current?.providerLabel ? { providerLabel: current.providerLabel } : {}),
    ...(current?.modelLabel ? { modelLabel: current.modelLabel } : {}),
  };
}

function describeHandoff(handoff: AgentHandoffMarker): string {
  switch (handoff.mode) {
    case "summary":
      return "Handoff: summary sent";
    case "excerpt":
      return "Handoff: recent history sent";
    case "verbatim":
      return "Handoff: full history sent";
  }
}

function describeSwitchTarget(
  agent: ManagedAgent,
  target: AgentProviderSwitchTarget,
): ProviderSwitchEndpoint {
  return {
    provider: agent.provider,
    model: agent.runtimeInfo?.model ?? agent.config.model ?? null,
    ...(target.providerLabel ? { providerLabel: target.providerLabel } : {}),
    ...(target.modelLabel ? { modelLabel: target.modelLabel } : {}),
  };
}

export interface SwitchAgentProviderOptions {
  /** Display names for the provider being left. Ignored when they describe another provider. */
  source?: { provider: AgentProvider; providerLabel?: string; modelLabel?: string };
  /** Set by the daemon, never a user, when a provider limit caused the move. */
  limit?: Pick<AgentProviderSwitchMarker, "reason" | "resetsAt" | "permissionMode">;
}

export class AgentManagerShuttingDownError extends Error {
  constructor() {
    super("Agent manager is shutting down");
    this.name = "AgentManagerShuttingDownError";
  }
}

/** The provider replayed no history for a chat whose stored timeline still holds messages. */
export class StoredTimelineKeptError extends Error {
  constructor(agentId: string) {
    super(
      `The provider returned no history for chat ${agentId}, but its saved messages are still ` +
        "stored. They were kept; open the chat again once the provider transcript is readable.",
    );
    this.name = "StoredTimelineKeptError";
  }
}

export class AgentRunCancellationError extends Error {
  constructor(agentId: string, action: "reload" | "replace" | "rewind" | "stop" | "switch") {
    super(
      `Cannot ${action} agent ${agentId} because its active run cancellation was not acknowledged`,
    );
    this.name = "AgentRunCancellationError";
  }
}

export type AgentRunCancellationResult =
  | { status: "not_running" }
  | { status: "settled" }
  | { status: "refused" };

/** A session that will run in a directory needs that directory to be there. */
async function assertUsableWorkingDirectory(cwd: string): Promise<void> {
  try {
    const stats = await stat(cwd);
    if (!stats.isDirectory()) {
      throw new Error(`Working directory is not a directory: ${cwd}`);
    }
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error as NodeJS.ErrnoException).code === "ENOENT"
    ) {
      throw new Error(`Working directory does not exist: ${cwd}`, { cause: error });
    }
    if (error instanceof Error) {
      throw error;
    }
    throw new Error(`Failed to access working directory: ${cwd}`, { cause: error });
  }
}

interface ReadAgentBackgroundWorkOutputOptions {
  agentId: string;
  itemId: string;
  cursor: number | null;
}

interface StopAgentBackgroundWorkOptions {
  agentId: string;
  itemId: string;
  stopToken: string;
}

async function resolveResumePurpose(
  record: StoredAgentRecord | null,
  requested: AgentResumePurpose | undefined,
  cwd: string,
): Promise<AgentResumePurpose> {
  if (!record) return requested ?? "interactive";
  if (record.archivedAt) return "history";
  if (requested !== "history") return "interactive";
  try {
    await stat(cwd);
    return "interactive";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "history";
    throw error;
  }
}

interface PreparedSessionConfig {
  storedConfig: AgentSessionConfig;
  launchConfig: AgentSessionConfig;
  pimiToolPolicy: ProviderPimiToolsPolicy | undefined;
  /** The agent carries an Attack run's label. Every agent of a run does: create_agent stamps it. */
  attackRun: boolean;
}

/** What decides which Pimi tools an agent's session lists, fixed when the session launches. */
export interface PimiToolListing {
  attackRun: boolean;
  /** The provider loads MCP tool schemas on demand, so a listed tool costs it only its name. */
  defersTools: boolean;
}

interface NormalizeConfigOptions {
  resolveDefaultModel?: boolean;
  env?: Record<string, string>;
  /** Defaults to interactive. A history load reads persisted state and runs nothing. */
  purpose?: AgentResumePurpose;
}

interface TimeoutOptions {
  operation: Promise<void>;
  timeoutMs: number;
  onLateError?: (error: unknown) => void;
}

function formatProviderList(providers: readonly string[]): string {
  return providers.length > 0 ? providers.join(", ") : "none";
}

function buildStoredAgentConfig(record: StoredAgentRecord): AgentSessionConfig {
  const config: AgentSessionConfig = {
    provider: record.provider,
    cwd: record.cwd,
  };
  // lastModeId is the last live mode — it also covers provider-side switches
  // that never reach record.config.modeId.
  const modeId = record.lastModeId ?? record.config?.modeId;
  if (modeId != null) config.modeId = modeId;
  if (!record.config) {
    return config;
  }
  if (record.config.model != null) config.model = record.config.model;
  if (record.config.thinkingOptionId != null) {
    config.thinkingOptionId = record.config.thinkingOptionId;
  }
  if (record.config.featureValues != null) {
    config.featureValues = record.config.featureValues;
  }
  if (record.config.providerOptions != null) {
    config.providerOptions = record.config.providerOptions;
  }
  if (record.config.toolPolicy != null) config.toolPolicy = record.config.toolPolicy;
  if (record.config.systemPrompt != null) {
    config.systemPrompt = record.config.systemPrompt;
  }
  if (record.config.mcpServers != null) config.mcpServers = record.config.mcpServers;
  if (record.config.profile != null) config.profile = record.config.profile;
  if (record.config.crew) config.crew = true;
  if (record.config.crewTold) config.crewTold = true;
  return stripInternalPimiMcpServer(config);
}

export { AGENT_LIFECYCLE_STATUSES, type AgentLifecycleStatus };
export type {
  AgentTimelineCursor,
  AgentTimelineFetchDirection,
  AgentTimelineFetchOptions,
  AgentTimelineFetchResult,
  AgentTimelineRow,
  AgentTimelineWindow,
} from "./agent-timeline-store-types.js";

export type AgentManagerEvent =
  | { type: "agent_state"; agent: ManagedAgent }
  | { type: "agent_stored_state"; agentId: string }
  | { type: "agent_removed"; agentId: string; workspaceId?: string; internal: boolean }
  | { type: "provider_subagent"; event: ProviderSubagentStoreEvent }
  | { type: "background_work"; agentId: string; items: AgentBackgroundWorkItem[] }
  | { type: "timeline_replacement"; agentId: string; epoch: string }
  | {
      type: "agent_stream";
      agentId: string;
      event: AgentStreamEvent;
      seq?: number;
      epoch?: string;
      timestamp?: string;
    };

export type AgentSubscriber = (event: AgentManagerEvent) => void;

export interface SubscribeOptions {
  agentId?: string;
  replayState?: boolean;
  /** Receive events for internal agents too. Off by default for global subscribers. */
  includeInternal?: boolean;
}

interface HydrateTimelineOptions {
  force?: boolean;
  broadcast?: boolean | (() => boolean);
  broadcastTimeline?: boolean;
}

export type ImportablePersistedAgentQueryOptions = ListImportableSessionsOptions & {
  /**
   * When set, only providers in this set are scanned, in addition to the
   * built-in importable allowlist + enabled + non-derived rules.
   */
  providerFilter?: Set<string>;
};

export interface ManagedImportableProviderSession extends ImportableProviderSession {
  provider: AgentProvider;
}

export interface ImportableSessionProviderError {
  provider: AgentProvider;
  message: string;
}

export interface ManagedImportableSessionsResult {
  sessions: ManagedImportableProviderSession[];
  providerErrors: ImportableSessionProviderError[];
}

export type AgentAttentionCallback = (params: {
  agentId: string;
  provider: AgentProvider;
  reason: "finished" | "error" | "permission";
  /** Set when the attention is a blocked `vault_run`; the command as the user would read it. */
  vaultCommand?: string;
}) => void;

export type AgentArchivedCallback = (agentId: string) => Promise<void> | void;

export interface ProviderAvailability {
  provider: AgentProvider;
  available: boolean;
  error: string | null;
}

interface AgentManagerRescueTimeouts {
  reloadSessionCloseMs?: number;
  interruptSessionMs?: number;
}

interface ProviderEnabledFlag {
  enabled: boolean;
  derivedFromProviderId?: string | null;
  applyToolPolicy?: (
    config: AgentSessionConfig,
    toolPolicy: ToolPolicy | undefined,
  ) => AgentSessionConfig;
}
type ProviderEnabledMap = Partial<Record<AgentProvider, ProviderEnabledFlag>>;
type ProviderClientMap = Partial<Record<AgentProvider, AgentClient>>;

export interface CreateAgentOptions {
  labels?: Record<string, string>;
  initialPrompt?: string;
  env?: Record<string, string>;
  persistSession?: boolean;
  initialTitle?: string | null;
  initialTitleProvisional?: boolean;
  // undefined is an explicit decision: the agent never appears in the sidebar.
  workspaceId: string | undefined;
  /** Background agents stay out of discovery, tabs, tracks and attention. Fixed at creation. */
  background?: boolean;
  /**
   * Run an internal model query without app tools or plugin hooks. MCP servers named in the
   * query's own config are still attached.
   */
  withoutAppTools?: boolean;
  /** Re-opening a stored record that has no provider persistence handle yet. */
  restoring?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  lastUserMessageAt?: Date | null;
  attention?: AttentionState;
  initialChatContext?: string;
}

interface StartedHandoff {
  /** The history to send with the next prompt; null when the chat has none. */
  message: string | null;
  items: number;
  summarising: boolean;
  /** Runs once the new session owns the context. */
  install: () => void;
  refreshTranscript: () => void;
}

/** What a provider switch needs to tell the next provider about the chat. */
export interface AgentHandoffServices {
  controller: HandoffController;
  refresher: HandoffRefresher;
  createSummaryModel: (where: HandoffModelTarget) => GenerateSummary;
}

export interface AgentManagerOptions {
  handoff: AgentHandoffServices;
  pluginLifecycle?: PluginLifecycle;
  /** An internal workspace makes every agent created inside it internal. */
  clients?: ProviderClientMap;
  providerDefinitions?: ProviderEnabledMap;
  idFactory?: () => string;
  registry?: AgentStorage;
  onAgentAttention?: AgentAttentionCallback;
  onWorkspaceStateMayHaveChanged?: (params: { cwd: string }) => void;
  /** A completed edit or write tool call named `filePath`, resolved against the agent's cwd. */
  onAgentFileEdited?: (params: { cwd: string; filePath: string }) => void;
  generateChatTitle?: (
    manager: AgentManager,
    agent: ManagedAgent,
    prompt: string,
  ) => Promise<string>;
  isAutoNamingEnabled?: () => boolean;
  /** The chat record's title when the user or a tool set it explicitly, else null. */
  resolveChatRecordTitle?: (workspaceId: string) => Promise<string | null>;
  /** Mints a workspace record beside `fromWorkspaceId` (same project and directory); returns its id. */
  createChatWorkspace?: (input: {
    fromWorkspaceId: string;
    title: string | null;
  }) => Promise<string>;
  timelineStore?: InMemoryAgentTimelineStore;
  /** Where chat timelines are kept across daemon restarts; without it they live in memory only. */
  timelineArchive?: SqliteTimelineStore;
  sentAttachments?: SentAttachmentStore;
  agentImages?: AgentImageStore;
  queuedMessages?: QueuedMessageStore;
  terminalManager?: TerminalManager | null;
  mcpBaseUrl?: string;
  mcpAuthToken?: string;
  mcpCallerAuthToken?: (agentId: string) => string;
  pluginAgentTools?: PluginAgentToolsRuntime;
  pimiToolsEnabled?: boolean;
  pimiToolCatalogFactory?: PimiToolCatalogFactory;
  resolvePimiToolPolicy?: (provider: AgentProvider) => ProviderPimiToolsPolicy | undefined;
  /** Whether a bundled skill is selected and installed, so agents that read skills can load it. */
  isSkillAvailable?: (name: string) => Promise<boolean>;
  /** Live supply-chain policy applied to stdio MCP servers launched for agents. */
  getPackagePolicy?: () => PackagePolicy;
  appendSystemPrompt?: string;
  vault?: {
    /** Removes secret values from timeline rows and stream events before they are stored or sent. */
    redactor: OutputRedactor;
    /** Prompt lines about the vault tools; empty while the user has no vault. */
    instructions: () => string[];
  };
  agentStreamCoalesceWindowMs?: number;
  rescueTimeouts?: AgentManagerRescueTimeouts;
  beforeSteerUnavailableFallback?: (input: {
    agentId: string;
    expectedTurnId: string;
  }) => Promise<void>;
  logger: Logger;
}

export type ActiveTurnSteerDispatchResult =
  | { status: "inactive" | "steered" }
  | { status: "replaced"; iterator: AsyncGenerator<AgentStreamEvent> };

function stripSteerOptions(options?: AgentSteerOptions): AgentRunOptions | undefined {
  if (!options) return undefined;
  const { clearPendingPermissions: _, ...runOptions } = options;
  return runOptions;
}

export interface WaitForAgentOptions {
  signal?: AbortSignal;
  waitForActive?: boolean;
}

export interface WaitForAgentResult {
  status: AgentLifecycleStatus;
  permission: AgentPermissionRequest | null;
  lastMessage: string | null;
}

export interface WaitForAgentStartOptions {
  signal?: AbortSignal;
}

export type AttentionState =
  | { requiresAttention: false }
  | {
      requiresAttention: true;
      attentionReason: "finished" | "error" | "permission";
      attentionTimestamp: Date;
    };

/** Private helpers and background agents report to their creator, never to the user. */
function raisesAttention(agent: Pick<ManagedAgent, "internal" | "background">): boolean {
  return !agent.internal && !agent.background;
}

/** The attention a read agent gets back when marked unread; null while it is still working. */
function unreadAttentionReason(status: AgentLifecycleStatus): "finished" | "error" | null {
  if (status === "idle" || status === "closed") return "finished";
  if (status === "error") return "error";
  return null;
}

function resolveInitialAttention(input: AttentionState | undefined): AttentionState {
  if (input == null || !input.requiresAttention) {
    return { requiresAttention: false };
  }
  return {
    requiresAttention: true,
    attentionReason: input.attentionReason,
    attentionTimestamp: new Date(input.attentionTimestamp),
  };
}

interface StreamEventFlags {
  shouldDispatchEvent: boolean;
  shouldNotifyWaiters: boolean;
}

type ActiveTurnTerminalDisposition = "closed_current" | "stale" | "untracked";

interface HandleStreamEventOptions {
  fromHistory?: boolean;
}

interface ManagedAgentBase {
  id: string;
  provider: AgentProvider;
  cwd: string;
  /**
   * Workspace this agent belongs to, stamped at creation. Independent of cwd:
   * cwd answers "where does it run", workspaceId answers "which workspace owns it".
   * Null/undefined for legacy agents created before ownership stamping.
   */
  workspaceId?: string;
  capabilities: AgentCapabilityFlags;
  config: AgentSessionConfig;
  /** Explicit launch overrides, before per-opening hooks and daemon-owned variables. */
  launchEnv?: Record<string, string>;
  runtimeInfo?: AgentRuntimeInfo;
  createdAt: Date;
  updatedAt: Date;
  availableModes: AgentMode[];
  features?: AgentFeature[];
  currentModeId: string | null;
  pendingPermissions: Map<string, AgentPermissionRequest>;
  bufferedPermissionResolutions: Map<
    string,
    Extract<AgentStreamEvent, { type: "permission_resolved" }>
  >;
  inFlightPermissionResponses: Set<string>;
  pendingReplacement: boolean;
  persistence: AgentPersistenceHandle | null;
  historyPrimed: boolean;
  lastUserMessageAt: Date | null;
  initialChatContext?: string;
  /**
   * The conversation so far, owed to a provider session that has not seen it.
   * Sent with the next prompt, then cleared. Undefined means "not known here":
   * the stored record keeps its value.
   */
  pendingProviderContext?: string | null;
  /** The next prompt is held while the summary for `pendingProviderContext` is written. */
  handoffSummarising?: boolean;
  activeTurnId: string | null;
  activeTurnStartedAt: Date | null;
  /** The provider sent a model request at this time and has seen no output for it yet. */
  awaitingModelSince: Date | null;
  lastUsage?: AgentUsage;
  lastError?: string;
  attention: AttentionState;
  foregroundTurnWaiters: Set<ForegroundTurnWaiter>;
  finalizedForegroundTurnIds: Set<string>;
  unsubscribeSession: (() => void) | null;
  /**
   * Internal agents are hidden from listings and don't trigger notifications.
   */
  internal?: boolean;
  /**
   * Background agents are durable but hidden from default discovery and never raise attention.
   * Fixed at creation.
   */
  background?: boolean;
  /**
   * User-defined labels for categorizing agents (e.g., { surface: "workspace" }).
   */
  labels: Record<string, string>;
}

type ManagedAgentWithSession = ManagedAgentBase & {
  session: AgentSession;
};

type ManagedAgentInitializing = ManagedAgentWithSession & {
  lifecycle: "initializing";
  activeForegroundTurnId: null;
};

type ManagedAgentIdle = ManagedAgentWithSession & {
  lifecycle: "idle";
  activeForegroundTurnId: null;
};

type ManagedAgentRunning = ManagedAgentWithSession & {
  lifecycle: "running";
  activeForegroundTurnId: string | null;
};

type ManagedAgentError = ManagedAgentWithSession & {
  lifecycle: "error";
  activeForegroundTurnId: null;
  lastError: string;
};

type ManagedAgentClosed = ManagedAgentBase & {
  lifecycle: "closed";
  session: null;
  activeForegroundTurnId: null;
};

export type ManagedAgent =
  | ManagedAgentInitializing
  | ManagedAgentIdle
  | ManagedAgentRunning
  | ManagedAgentError
  | ManagedAgentClosed;

export interface AgentMetricsSnapshot {
  total: number;
  subscriptionCount: number;
  byLifecycle: Record<string, number>;
  withActiveForegroundTurn: number;
  timelineStats: {
    totalItems: number;
    maxItemsPerAgent: number;
    /** Resident projected rows for the chats holding the most, to spot unbounded growth. */
    largestTimelines: Array<{ agentId: string; items: number }>;
  };
}

type ActiveManagedAgent =
  | ManagedAgentInitializing
  | ManagedAgentIdle
  | ManagedAgentRunning
  | ManagedAgentError;

type LiveManagedAgent = ActiveManagedAgent;
/** `null` removes a label. */
export type AgentLabelPatch = Record<string, string | null>;

function attachManagedTurnIdentity(
  agent: ActiveManagedAgent,
  event: AgentStreamEvent,
  fromHistory: boolean,
): { event: AgentStreamEvent; turnId: string | undefined } {
  const existingTurnId = getAgentStreamEventTurnId(event);
  if (fromHistory || existingTurnId !== undefined) {
    return { event, turnId: existingTurnId };
  }
  switch (event.type) {
    case "turn_started": {
      const turnId =
        agent.activeForegroundTurnId ?? agent.activeTurnId ?? `autonomous-${randomUUID()}`;
      return { event: { ...event, turnId }, turnId };
    }
    case "turn_completed":
    case "turn_failed":
    case "turn_canceled": {
      const turnId = agent.activeForegroundTurnId ?? agent.activeTurnId ?? undefined;
      return turnId ? { event: { ...event, turnId }, turnId } : { event, turnId };
    }
    case "timeline": {
      // Live provider items belong to the foreground turn that owns their dispatch.
      // Provider history deliberately keeps absent IDs because it has no daemon turn identity.
      const turnId = agent.activeForegroundTurnId ?? agent.activeTurnId ?? undefined;
      return turnId ? { event: { ...event, turnId }, turnId } : { event, turnId };
    }
    default:
      return { event, turnId: undefined };
  }
}

interface WriteLabelsResult {
  record: StoredAgentRecord | null;
  live: boolean;
}

interface AgentMetadataPatch {
  title?: string;
  labels?: AgentLabelPatch;
}

const SYSTEM_ERROR_PREFIX = "[System Error]";

function normalizePersistenceForConfig(
  handle: AgentPersistenceHandle | null,
  config: AgentSessionConfig,
): AgentPersistenceHandle | null {
  if (!handle) {
    return null;
  }
  const { mcpServers: _launchMcpServers, ...metadata } = handle.metadata ?? {};
  return {
    ...handle,
    metadata: {
      ...metadata,
      cwd: config.cwd,
      ...(config.mcpServers ? { mcpServers: config.mcpServers } : {}),
    },
  };
}

interface SubscriptionRecord {
  callback: AgentSubscriber;
  agentId: string | null;
  includeInternal: boolean;
}

interface SteerEventBarrier {
  events: AgentStreamEvent[];
}

const BUSY_STATUSES: Set<AgentLifecycleStatus> = new Set(["initializing", "running"]);
const AgentIdSchema = z.guid();

function isAgentBusy(status: AgentLifecycleStatus): boolean {
  return BUSY_STATUSES.has(status);
}

function isTurnTerminalEvent(event: AgentStreamEvent): boolean {
  return (
    event.type === "turn_completed" ||
    event.type === "turn_failed" ||
    event.type === "turn_canceled"
  );
}

function abortMessage(reason: unknown, fallbackMessage: string): string {
  if (typeof reason === "string") return reason;
  if (reason instanceof Error) return reason.message;
  return fallbackMessage;
}

function createAbortError(signal: AbortSignal | undefined, fallbackMessage: string): Error {
  const message = abortMessage(signal?.reason, fallbackMessage);
  return Object.assign(new Error(message), { name: "AbortError" });
}

// PIMI_CHAT_ID lets an agent rename or archive its own chat; several chats can
// share one cwd, so the agent can't work it out from PIMI_AGENT_CWD.
function agentIdentityEnv({
  agentId,
  cwd,
  opening,
}: {
  agentId: string;
  cwd: string;
  opening: { workspaceId?: string | null } | undefined;
}): Record<string, string> {
  const workspaceId = opening?.workspaceId;
  return {
    PIMI_AGENT_ID: agentId,
    PIMI_AGENT_CWD: cwd,
    ...(workspaceId ? { PIMI_CHAT_ID: workspaceId } : {}),
  };
}

// Launch env and the registered agent must agree, or the next snapshot erases the stored workspace.
function resolveResumeWorkspaceId({
  options,
  record,
}: {
  options: { workspaceId?: string } | undefined;
  record: Pick<StoredAgentRecord, "workspaceId"> | null;
}): string | undefined {
  return options?.workspaceId ?? record?.workspaceId;
}

function validateAgentId(agentId: string, source: string): string {
  const result = AgentIdSchema.safeParse(agentId);
  if (!result.success) {
    throw new Error(`${source}: agentId must be a UUID`);
  }
  return result.data;
}

function applyLabelPatch(
  labels: Record<string, string>,
  patch: AgentLabelPatch,
): Record<string, string> {
  const nextLabels = { ...labels };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete nextLabels[key];
    } else {
      nextLabels[key] = value;
    }
  }
  return nextLabels;
}

function sleepUnref(ms: number): Promise<void> {
  return new Promise((done) => {
    setTimeout(done, ms).unref();
  });
}

/** Rows read from the stored copy per step when scrolling back through a long chat. */
const OLDER_TIMELINE_BLOCK_ROWS = 500;

function buildExplicitTimelineSeedForRegister(
  now: Date,
  options:
    | {
        timeline?: AgentTimelineItem[];
        timelineRows?: AgentTimelineRow[];
        timelineNextSeq?: number;
        createdAt?: Date;
        updatedAt?: Date;
      }
    | undefined,
): SeedAgentTimelineOptions | null {
  const hasTimeline = Boolean(options?.timeline?.length);
  const hasTimelineRows = Boolean(options?.timelineRows?.length);
  const hasTimelineNextSeq = options?.timelineNextSeq !== undefined;
  if (!hasTimeline && !hasTimelineRows && !hasTimelineNextSeq) {
    return null;
  }
  return {
    items: options?.timeline,
    rows: options?.timelineRows,
    nextSeq: options?.timelineNextSeq,
    timestamp: (options?.updatedAt ?? options?.createdAt ?? now).toISOString(),
  };
}

function buildImportedTimelineRows(entries: readonly ImportedTimelineEntry[]): AgentTimelineRow[] {
  const rows: AgentTimelineRow[] = [];
  for (const entry of entries) {
    for (const item of projectAgentMessages(entry.item)) {
      rows.push({
        seq: rows.length + 1,
        timestamp: entry.timestamp ?? new Date().toISOString(),
        item,
      });
    }
  }
  return rows;
}

function resolveImportedAgentTitle(
  config: AgentSessionConfig,
  firstPrompt: string | null,
): string | null {
  if (!firstPrompt) {
    return null;
  }
  const { explicitTitle, provisionalTitle } = resolveCreateAgentTitles({
    configTitle: config.title,
    initialPrompt: firstPrompt,
  });
  return explicitTitle ?? provisionalTitle ?? null;
}

function getFirstUserMessageTextFromImport(
  entries: readonly ImportedTimelineEntry[],
): string | null {
  for (const { item } of entries) {
    if (item.type !== "user_message") {
      continue;
    }
    const text = item.text.trim();
    if (text) {
      return text;
    }
  }
  return null;
}

// A child in another workspace is that workspace's chat, so it outlives its parent. A child in the
// parent's workspace is part of the parent's chat and is archived with it.
function shouldDetachFromArchivedParent(
  parent: Pick<StoredAgentRecord, "workspaceId">,
  child: StoredAgentRecord,
): boolean {
  return (
    parent.workspaceId !== undefined &&
    child.workspaceId !== undefined &&
    parent.workspaceId !== child.workspaceId
  );
}

const DETACHED_AGENT_LABEL_PATCH: AgentLabelPatch = { [PARENT_AGENT_ID_LABEL]: null };

interface ChatMember {
  id: string;
  labels: Record<string, string>;
  createdAt: number;
}

/**
 * How long an archived internal agent stays readable by id. Storage plays this
 * role for public agents; internal agents never reach it, and a one-shot helper
 * can finish and auto-archive before its creator's `waitForFinish` arrives.
 */
const RETIRED_INTERNAL_AGENT_TTL_MS = 10 * 60 * 1000;
const RETIRED_INTERNAL_AGENT_LIMIT = 500;

export interface RetiredInternalAgent {
  record: ArchivedStoredAgentRecord;
  lastMessage: string | null;
}

/** Reports and live output that arrive without the user or agent doing anything new. */
function isPassiveStreamEvent(event: AgentStreamEvent): boolean {
  return event.type === "usage_updated" || event.type === "tool_call_output";
}

function resolveRescueTimeouts(
  overrides: AgentManagerRescueTimeouts | undefined,
): Required<AgentManagerRescueTimeouts> {
  return {
    reloadSessionCloseMs: overrides?.reloadSessionCloseMs ?? RELOAD_SESSION_CLOSE_TIMEOUT_MS,
    interruptSessionMs: overrides?.interruptSessionMs ?? INTERRUPT_SESSION_TIMEOUT_MS,
  };
}

export class AgentManager {
  private readonly pluginLifecycle: PluginLifecycle | undefined;
  private readonly retiredInternalAgents = new Map<
    string,
    RetiredInternalAgent & { expiresAt: number }
  >();
  private readonly clients = new Map<AgentProvider, AgentClient>();
  private readonly providerEnabled = new Map<AgentProvider, boolean>();
  private readonly providerDefinitions = new Map<AgentProvider, ProviderEnabledFlag>();
  private readonly agents = new Map<string, LiveManagedAgent>();
  private readonly timelineStore: InMemoryAgentTimelineStore;
  private readonly providerSubagents = new ProviderSubagentStore();
  private readonly backgroundWork = new AgentBackgroundWorkStore();
  private readonly agentsAwaitingInitialSnapshotPersist = new Set<string>();
  private readonly sessionEventTails = new Map<string, Promise<void>>();
  private readonly steerEventBarriers = new Map<string, SteerEventBarrier>();
  private readonly foregroundMutationTails = new Map<string, Promise<void>>();
  private readonly runs = new AgentRunState();
  private readonly subscribers = new Set<SubscriptionRecord>();
  private readonly idFactory: () => string;
  private readonly registry?: AgentStorage;
  private readonly timelineArchive?: SqliteTimelineStore;
  private readonly handoff: AgentHandoffServices;
  private chatSearch: ChatSearchRuntime | null = null;
  private readonly sentAttachments?: SentAttachmentStore;
  private readonly agentImages?: AgentImageStore;
  private readonly queuedMessages: QueuedMessageStore;
  private readonly completedTurnReadyToDrain = new Set<string>();
  private readonly queuedDrainInFlight = new Set<string>();
  private readonly sentJoiners = new Map<string, SentAttachmentJoiner>();
  private readonly previousStatuses = new Map<string, AgentLifecycleStatus>();
  private readonly backgroundTasks = new Set<Promise<void>>();
  private readonly agentRegistrationTasks = new Set<Promise<void>>();
  private readonly inFlightAgentCloses = new Map<string, Promise<void>>();
  private readonly historySessions = new WeakSet<AgentSession>();
  private readonly reloadedSessionCloses = new WeakMap<AgentSession, Promise<void>>();
  private readonly runtimeCleanupIdentities = new WeakMap<AgentSession, object>();
  private readonly collectingRuntimes = new Set<string>();
  private readonly lifecycleMutationTails = new Map<string, Promise<void>>();
  private readonly summaryWaitAborts = new Map<string, AbortController>();
  private readonly agentStreamCoalescer: AgentStreamCoalescer;
  private mcpBaseUrl: string | null;
  private readonly mcpAuthToken: string | null;
  private readonly mcpCallerAuthToken: AgentManagerOptions["mcpCallerAuthToken"];
  private sessionOpenGeneration = 0;
  private readonly sessionOpenGenerations = new Map<string, number>();
  private readonly attachedPluginTools = new Map<string, AttachedAgentTool[]>();
  private readonly pluginAgentTools: PluginAgentToolsRuntime | undefined;
  private pimiToolsEnabled = true;
  private pimiToolCatalogFactory: PimiToolCatalogFactory | null = null;
  private readonly pimiToolPolicies = new Map<string, ProviderPimiToolsPolicy | undefined>();
  /** Agents whose provider gets Pimi's tools through the lazy loader; set before the session exists so a resume-time tools/list sees it. */
  private readonly pimiToolListings = new Map<string, PimiToolListing>();
  private isSkillAvailable: (name: string) => Promise<boolean> = async () => false;
  private getPackagePolicy: () => PackagePolicy = () => DEFAULT_PACKAGE_POLICY;
  // Stdio MCP servers seen at launch, as configured. Covers servers that plugins contribute at
  // launch and that no saved agent record holds.
  private readonly launchedMcpServers = new Map<string, McpPackageSource>();
  private readonly resolvePimiToolPolicy: (
    provider: AgentProvider,
  ) => ProviderPimiToolsPolicy | undefined;
  private appendSystemPrompt: string;
  private readonly vault: AgentManagerOptions["vault"];
  private onAgentAttention?: AgentAttentionCallback;
  private onAgentArchived?: AgentArchivedCallback;
  private onWorkspaceStateMayHaveChanged?: (params: { cwd: string }) => void;
  private onAgentFileEdited?: (params: { cwd: string; filePath: string }) => void;
  private readonly generateChatTitle?: AgentManagerOptions["generateChatTitle"];
  private readonly isAutoNamingEnabled?: () => boolean;
  private readonly resolveChatRecordTitle?: (workspaceId: string) => Promise<string | null>;
  private readonly createChatWorkspace?: AgentManagerOptions["createChatWorkspace"];
  private logger: Logger;
  private readonly rescueTimeouts: Required<AgentManagerRescueTimeouts>;
  private readonly beforeSteerUnavailableFallback?: AgentManagerOptions["beforeSteerUnavailableFallback"];
  private acceptingAgentRegistrations = true;

  constructor(options: AgentManagerOptions) {
    this.pluginLifecycle = options.pluginLifecycle;
    this.pluginAgentTools = options.pluginAgentTools;
    this.timelineStore = options.timelineStore ?? new InMemoryAgentTimelineStore();
    this.idFactory = options.idFactory ?? (() => randomUUID());
    this.registry = options?.registry;
    this.timelineArchive = options.timelineArchive;
    this.handoff = options.handoff;
    this.sentAttachments = options.sentAttachments;
    this.agentImages = options.agentImages;
    this.queuedMessages = options.queuedMessages ?? new MemoryQueuedMessageStore();
    this.onAgentAttention = options?.onAgentAttention;
    this.onWorkspaceStateMayHaveChanged = options?.onWorkspaceStateMayHaveChanged;
    this.onAgentFileEdited = options?.onAgentFileEdited;
    this.generateChatTitle = options.generateChatTitle;
    this.isAutoNamingEnabled = options.isAutoNamingEnabled;
    this.resolveChatRecordTitle = options.resolveChatRecordTitle;
    this.createChatWorkspace = options.createChatWorkspace;
    this.mcpBaseUrl = options?.mcpBaseUrl ?? null;
    this.mcpAuthToken = options?.mcpAuthToken ?? null;
    this.mcpCallerAuthToken = options.mcpCallerAuthToken;
    this.configurePimiTools(options);
    this.resolvePimiToolPolicy = options.resolvePimiToolPolicy ?? (() => undefined);
    this.appendSystemPrompt = options.appendSystemPrompt ?? "";
    this.vault = options.vault;
    this.logger = options.logger.child({ module: "agent", component: "agent-manager" });
    this.rescueTimeouts = resolveRescueTimeouts(options.rescueTimeouts);
    this.beforeSteerUnavailableFallback = options.beforeSteerUnavailableFallback;
    this.agentStreamCoalescer = new AgentStreamCoalescer({
      windowMs: options.agentStreamCoalesceWindowMs ?? AGENT_STREAM_COALESCE_DEFAULT_WINDOW_MS,
      timers: { setTimeout, clearTimeout },
      onFlush: ({ agentId, item, provider, turnId }) => {
        const event = this.recordAndDispatchTimelineItem(agentId, item, provider, turnId);
        this.notifyForegroundTurnWaiters(agentId, event);
      },
    });
    this.updateProviderRegistry({
      providerDefinitions: options.providerDefinitions ?? {},
      clients: options.clients ?? {},
    });
  }

  private configurePimiTools(options: AgentManagerOptions): void {
    this.pimiToolsEnabled = options.pimiToolsEnabled ?? true;
    this.pimiToolCatalogFactory = options.pimiToolCatalogFactory ?? null;
    if (options.isSkillAvailable) this.isSkillAvailable = options.isSkillAvailable;
    if (options.getPackagePolicy) this.getPackagePolicy = options.getPackagePolicy;
  }

  registerClient(provider: AgentProvider, client: AgentClient): void {
    this.clients.set(provider, client);
  }

  updateProviderRegistry(input: {
    providerDefinitions: ProviderEnabledMap;
    clients: ProviderClientMap;
    retiredProviders?: readonly AgentProvider[];
  }): void {
    this.providerEnabled.clear();
    this.providerDefinitions.clear();
    for (const [provider, definition] of Object.entries(input.providerDefinitions)) {
      if (definition) {
        this.providerEnabled.set(provider, definition.enabled);
        this.providerDefinitions.set(provider, definition);
      }
    }

    this.clients.clear();
    for (const [provider, client] of Object.entries(input.clients)) {
      if (client) {
        this.clients.set(provider, client);
      }
    }

    for (const provider of input.retiredProviders ?? []) {
      for (const agent of this.agents.values()) {
        if (agent.provider !== provider) continue;
        void this.closeAgent(agent.id).catch((error) => {
          this.logger.warn(
            { err: error, agentId: agent.id, provider },
            "Failed to close agent after provider retirement",
          );
        });
      }
    }
  }

  getRegisteredProviderIds(): AgentProvider[] {
    return Array.from(this.clients.keys());
  }

  setAgentAttentionCallback(callback: AgentAttentionCallback): void {
    this.onAgentAttention = callback;
  }

  setAgentArchivedCallback(callback: AgentArchivedCallback): void {
    this.onAgentArchived = callback;
  }

  setMcpBaseUrl(url: string | null): void {
    this.mcpBaseUrl = url;
  }

  prepareForShutdown(): void {
    this.acceptingAgentRegistrations = false;
  }

  setPimiToolsEnabled(enabled: boolean): void {
    this.pimiToolsEnabled = enabled;
  }

  setPimiToolCatalogFactory(factory: PimiToolCatalogFactory | null): void {
    this.pimiToolCatalogFactory = factory;
  }

  invalidatePluginSessions(): void {
    this.sessionOpenGeneration++;
  }

  async reloadStalePluginSession(agentId: string): Promise<void> {
    if (!this.needsPluginSessionReload(agentId)) return;
    await this.trackAgentRegistrationOperation(
      this.runLifecycleMutation(agentId, async () => {
        if (!this.needsPluginSessionReload(agentId)) return;
        await this.reloadAgentSessionInternal(agentId, "stale_plugin_session");
      }),
    );
  }

  private needsPluginSessionReload(agentId: string): boolean {
    const agent = this.getAgent(agentId);
    return (
      agent !== null &&
      agent.lifecycle !== "closed" &&
      this.sessionOpenGenerations.get(agentId) !== this.sessionOpenGeneration &&
      !this.hasInFlightRun(agentId)
    );
  }

  getPluginTools(agentId: string): readonly AttachedAgentTool[] {
    return (this.attachedPluginTools.get(agentId) ?? []).filter((tool) =>
      this.pluginAgentTools?.isToolPluginAvailable(tool.pluginId, tool.pluginInstanceId),
    );
  }

  async executePluginTool(
    tool: AttachedAgentTool,
    agentId: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<AgentToolResult> {
    const agent = this.getAgent(agentId);
    if (!agent || agent.lifecycle === "closed") throw new Error(`Agent is not live: ${agentId}`);
    if (!this.pluginAgentTools) throw new Error("Plugin tools are unavailable");
    const record = await this.registry?.get(agentId);
    return this.pluginAgentTools.callTool(
      tool.pluginId,
      tool.pluginInstanceId,
      describeHookAgent({ ...agent, title: record?.title ?? agent.config.title }),
      tool.name,
      input,
      signal,
    );
  }

  private detachPluginTools(agentId: string): void {
    this.attachedPluginTools.delete(agentId);
    this.sessionOpenGenerations.delete(agentId);
    this.pluginAgentTools?.detachTools(agentId);
  }

  getPimiToolPolicy(agentId: string): ProviderPimiToolsPolicy | undefined {
    return this.pimiToolPolicies.get(agentId);
  }

  /** The facts that decide which Pimi tools the agent's session lists; unset for an agent never launched here. */
  getPimiToolListing(agentId: string): PimiToolListing | undefined {
    return this.pimiToolListings.get(agentId);
  }

  private recordPimiToolPolicy(
    agentId: string,
    provider: string,
    policy: ProviderPimiToolsPolicy | undefined,
    attackRun: boolean,
  ): void {
    this.pimiToolPolicies.set(agentId, policy);
    this.pimiToolListings.set(agentId, {
      attackRun,
      defersTools: this.clients.get(provider)?.capabilities?.defersMcpTools === true,
    });
  }

  /**
   * Capability token the daemon's own MCP clients must present to the Agent MCP
   * endpoint when a daemon password is configured. Read by the per-client
   * session to authenticate its own MCP connection. Stays in the daemon — never
   * sent to remote clients.
   */
  getMcpAuthToken(): string | null {
    return this.mcpAuthToken;
  }

  setAppendSystemPrompt(prompt: string | null | undefined): void {
    this.appendSystemPrompt = prompt ?? "";
  }

  public getMetricsSnapshot(): AgentMetricsSnapshot {
    const byLifecycle: Record<string, number> = {};
    let withActiveForegroundTurn = 0;
    let totalItems = 0;
    let maxItemsPerAgent = 0;
    const timelineSizes: Array<{ agentId: string; items: number }> = [];

    for (const agent of this.agents.values()) {
      byLifecycle[agent.lifecycle] = (byLifecycle[agent.lifecycle] ?? 0) + 1;

      if (agent.activeForegroundTurnId !== null) {
        withActiveForegroundTurn++;
      }

      if (!this.timelineStore.has(agent.id)) {
        continue;
      }

      const len = this.timelineStore.getItems(agent.id).length;
      totalItems += len;
      timelineSizes.push({ agentId: agent.id, items: len });
      if (len > maxItemsPerAgent) {
        maxItemsPerAgent = len;
      }
    }

    return {
      total: this.agents.size,
      subscriptionCount: this.subscribers.size,
      byLifecycle,
      withActiveForegroundTurn,
      timelineStats: {
        totalItems,
        maxItemsPerAgent,
        largestTimelines: timelineSizes.sort((a, b) => b.items - a.items).slice(0, 3),
      },
    };
  }

  private touchUpdatedAt(agent: ManagedAgent): Date {
    const nowMs = Date.now();
    const previousMs = agent.updatedAt.getTime();
    const nextMs = nowMs > previousMs ? nowMs : previousMs + 1;
    const next = new Date(nextMs);
    agent.updatedAt = next;
    return next;
  }

  private nextStoredUpdatedAt(record: StoredAgentRecord): string {
    const previousMs = Date.parse(record.updatedAt);
    const nowMs = Date.now();
    const nextMs = nowMs > previousMs ? nowMs : previousMs + 1;
    return new Date(nextMs).toISOString();
  }

  hasInFlightRun(agentId: string): boolean {
    const agent = this.agents.get(agentId);
    if (!agent) {
      return false;
    }

    return (
      agent.lifecycle === "running" ||
      Boolean(agent.activeForegroundTurnId) ||
      this.runs.hasRun(agentId)
    );
  }

  subscribe(callback: AgentSubscriber, options?: SubscribeOptions): () => void {
    const targetAgentId =
      options?.agentId == null ? null : validateAgentId(options.agentId, "subscribe");
    const record: SubscriptionRecord = {
      callback,
      agentId: targetAgentId,
      includeInternal: options?.includeInternal === true,
    };
    this.subscribers.add(record);

    if (options?.replayState !== false) {
      if (record.agentId) {
        const agent = this.agents.get(record.agentId);
        if (agent) {
          callback({
            type: "agent_state",
            agent: { ...agent },
          });
        }
      } else {
        // Global subscribers skip internal agents unless they opted in.
        for (const agent of this.agents.values()) {
          if (agent.internal && !record.includeInternal) {
            continue;
          }
          callback({
            type: "agent_state",
            agent: { ...agent },
          });
        }
      }
    }

    return () => {
      this.subscribers.delete(record);
    };
  }

  subscriptionCount(): number {
    return this.subscribers.size;
  }

  listAgents(options?: { includeInternal?: boolean }): ManagedAgent[] {
    return Array.from(this.agents.values())
      .filter((agent) => options?.includeInternal === true || !agent.internal)
      .map((agent) => Object.assign({}, agent));
  }

  /** Archived internal agents still readable by id; see getRetiredInternalAgent. */
  listRetiredInternalAgents(): RetiredInternalAgent[] {
    const now = Date.now();
    const retired: RetiredInternalAgent[] = [];
    for (const [agentId, entry] of this.retiredInternalAgents) {
      if (entry.expiresAt <= now) {
        this.retiredInternalAgents.delete(agentId);
        continue;
      }
      retired.push({ record: entry.record, lastMessage: entry.lastMessage });
    }
    return retired;
  }

  async listImportableSessions(
    options?: ImportablePersistedAgentQueryOptions,
  ): Promise<ManagedImportableSessionsResult> {
    const providerEntries = Array.from(this.clients.entries()).filter(
      ([provider, client]) =>
        client.capabilities.supportsSessionListing &&
        !!client.listImportableSessions &&
        this.isProviderImportable(provider, options?.providerFilter),
    );
    const providerResults = await Promise.all(
      providerEntries.map(async ([provider, client]) => {
        try {
          const sessions = await withTimeout(
            client.listImportableSessions!({
              limit: options?.limit,
              query: options?.query,
              scanLimit: options?.scanLimit,
              cwd: options?.cwd,
            }),
            IMPORTABLE_SESSION_LIST_TIMEOUT_MS,
            `Timed out listing importable sessions for provider '${provider}' after ${IMPORTABLE_SESSION_LIST_TIMEOUT_MS}ms`,
          );
          return {
            sessions: sessions
              .filter((session) => matchesImportableSessionQuery(session, options?.query))
              .map((session) => Object.assign(session, { provider })),
            error: null,
          };
        } catch (error) {
          this.logger.warn(
            { err: error, provider },
            "Failed to list importable sessions for provider",
          );
          return {
            sessions: [],
            error: {
              provider,
              message: error instanceof Error ? error.message : String(error),
            },
          };
        }
      }),
    );
    const sessions = providerResults.flatMap((result) => result.sessions);

    const limit = options?.limit ?? 20;
    return {
      sessions: sessions
        .sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime())
        .slice(0, limit),
      providerErrors: providerResults.flatMap((result) => (result.error ? [result.error] : [])),
    };
  }

  private isProviderImportable(
    provider: AgentProvider,
    providerFilter: Set<string> | undefined,
  ): boolean {
    if (this.providerEnabled.get(provider) === false) {
      return false;
    }
    if (providerFilter && !providerFilter.has(provider)) {
      return false;
    }
    return true;
  }

  async listProviderAvailability(): Promise<ProviderAvailability[]> {
    return Promise.all(
      Array.from(this.clients.keys()).map((provider) => this.getProviderAvailability(provider)),
    );
  }

  async getProviderAvailability(provider: AgentProvider): Promise<ProviderAvailability> {
    const client = this.clients.get(provider);
    if (!client) {
      return {
        provider,
        available: false,
        error: `No client registered for provider '${provider}'`,
      };
    }

    try {
      const available = await client.isAvailable();
      return {
        provider,
        available,
        error: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn({ err: error, provider }, "Failed to check provider availability");
      return {
        provider,
        available: false,
        error: message,
      };
    }
  }

  readonly slashCommands = new SlashCommandsCache();

  async listDraftCommands(config: AgentSessionConfig): Promise<AgentSlashCommand[]> {
    const normalizedConfig = await this.normalizeConfig(config, { resolveDefaultModel: false });
    const client = this.requireClient(normalizedConfig.provider);
    if (!normalizedConfig.model) {
      return [];
    }
    const available = await client.isAvailable();
    if (!available) {
      throw new Error(
        `Provider '${normalizedConfig.provider}' is not available. Please ensure the CLI is installed.`,
      );
    }

    if (client.listCommands) {
      return await client.listCommands(normalizedConfig);
    }

    const session = await client.createSession(normalizedConfig);
    try {
      if (!session.listCommands) {
        throw new Error(
          `Provider '${normalizedConfig.provider}' does not support listing commands`,
        );
      }
      return await session.listCommands();
    } finally {
      try {
        await session.close();
      } catch (error) {
        this.logger.warn(
          { err: error, provider: normalizedConfig.provider },
          "Failed to close draft command listing session",
        );
      }
    }
  }

  async listDraftFeatures(config: AgentSessionConfig): Promise<AgentFeature[]> {
    const normalizedConfig = await this.normalizeConfig(config, { resolveDefaultModel: false });
    const client = this.requireClient(normalizedConfig.provider);
    if (!normalizedConfig.model && !client.listFeatures) {
      return [];
    }
    const available = await client.isAvailable();
    if (!available) {
      throw new Error(
        `Provider '${normalizedConfig.provider}' is not available. Please ensure the CLI is installed.`,
      );
    }

    if (client.listFeatures) {
      return await client.listFeatures(normalizedConfig);
    }

    const session = await client.createSession(normalizedConfig);
    try {
      return session.features ?? [];
    } finally {
      try {
        await session.close();
      } catch (error) {
        this.logger.warn(
          { err: error, provider: normalizedConfig.provider },
          "Failed to close draft feature listing session",
        );
      }
    }
  }

  usageSession(id: string) {
    const agent = this.agents.get(id);
    return agent?.session?.usageSession?.() ?? null;
  }

  getAgent(id: string): ManagedAgent | null {
    const agent = this.agents.get(id);
    return agent ? { ...agent } : null;
  }

  async waitForAgentClose(agentId: string): Promise<void> {
    // Loading during reload must wait for the replacement, not resume another writer.
    await this.lifecycleMutationTails.get(agentId);
    await this.inFlightAgentCloses?.get(agentId)?.catch(() => undefined);
  }

  /** Cross-chat search and its "Index older chats" run; set once by the daemon that owns the archive. */
  attachChatSearch(runtime: ChatSearchRuntime): void {
    this.chatSearch = runtime;
  }

  getChatSearch(): ChatSearchRuntime | null {
    return this.chatSearch;
  }

  getTimeline(id: string): AgentTimelineItem[] {
    this.requireAgent(id);
    return this.timelineStore.getItems(id);
  }

  async getTimelineRows(id: string): Promise<AgentTimelineRow[]> {
    this.requireAgent(id);
    await this.ensureTimelineRowsBefore(id, { all: true });
    return this.timelineStore.getRows(id);
  }

  findTimelineToolCall(id: string, callId: string, turnId?: string) {
    this.requireAgent(id);
    return this.timelineStore.findToolCall(id, callId, turnId);
  }

  /**
   * Whether an agent that is not loaded can answer from its stored timeline: the copy is
   * complete, matches the provider session and holds no provider subagents (the same rules as
   * opening it). Never binds the agent or loads a session.
   */
  canOpenFromStore(agentId: string, handle: AgentPersistenceHandle | null): boolean {
    if (!this.timelineArchive || this.agents.has(agentId) || this.timelineStore.has(agentId)) {
      return false;
    }
    return (
      "agent" in this.timelineArchive.peekOpen(agentId, { sessionKey: timelineSessionKey(handle) })
    );
  }

  /**
   * One page of an unloaded agent's timeline, read from its stored copy. Only the newest page
   * is served (tail, no cursor): reading older pages or catching up needs the loaded agent.
   * Returns null when the agent cannot open from storage or the request needs a load.
   */
  peekStoredTimeline(
    agentId: string,
    handle: AgentPersistenceHandle | null,
    options: AgentTimelineFetchOptions,
  ): AgentTimelineFetchResult | null {
    const archive = this.timelineArchive;
    if (!archive || options.cursor || (options.direction ?? "tail") !== "tail") return null;
    if (!this.canOpenFromStore(agentId, handle)) return null;
    const opened = archive.peekOpen(agentId, { sessionKey: timelineSessionKey(handle) });
    if ("refusal" in opened) return null;
    try {
      const tail = archive.readTail(agentId);
      // The page is built on a throwaway store with the stored epoch and seqs, so the timeline
      // the background load opens from the same copy continues them.
      const scratch = new InMemoryAgentTimelineStore();
      scratch.initialize(agentId, {
        ...(tail.rows.length > 0 ? { rows: tail.rows } : { nextSeq: 1 }),
        epoch: opened.agent.epoch,
      });
      scratch.setOlderAvailable(agentId, tail.hasOlder);
      return scratch.fetch(agentId, options);
    } catch (error) {
      this.logger.warn({ err: error, agentId }, "Failed to read stored timeline page");
      return null;
    }
  }

  /**
   * The prompt outline from the stored copy, without loading the chat's rows or its provider
   * session. Null unless the stored copy holds the whole chat and belongs to the loaded timeline
   * (or, for a chat that is not loaded, would open as it is).
   */
  peekStoredPrompts(
    agentId: string,
    handle: AgentPersistenceHandle | null,
    page: { beforeSeq?: number; limit: number } | undefined,
  ): TimelinePromptIndex | TimelinePromptPage | null {
    const archive = this.timelineArchive;
    if (!archive) return null;
    let epoch: string;
    if (this.timelineStore.has(agentId)) {
      epoch = this.timelineStore.getEpoch(agentId);
      if (!archive.getAgent(agentId)?.complete || archive.getBoundEpoch(agentId) !== epoch) {
        return null;
      }
    } else {
      const opened = archive.peekOpen(agentId, { sessionKey: timelineSessionKey(handle) });
      if ("refusal" in opened) return null;
      epoch = opened.agent.epoch;
    }
    if (!page) return buildTimelinePromptIndex(epoch, archive.readPrompts(agentId));
    // One more than the page, so the builder can tell whether older prompts exist.
    const limit = Math.min(page.limit, PROMPT_PAGE_MAX_LIMIT) + 1;
    return buildTimelinePromptPage(
      epoch,
      archive.readPrompts(agentId, { beforeSeq: page.beforeSeq, limit }),
      page,
    );
  }

  fetchTimeline(id: string, options?: AgentTimelineFetchOptions): AgentTimelineFetchResult {
    this.requireAgent(id);
    return this.timelineStore.fetch(id, options);
  }

  async buildForkContext(
    id: string,
    options: {
      boundaryCursor?: { epoch: string; seq: number };
      boundaryMessageId?: string;
    } = {},
  ) {
    const agent = this.requirePublicAgent(id);
    await this.ensureTimelineRowsBefore(id, { all: true });
    const timeline = this.fetchTimeline(id, { direction: "tail", limit: 0 });
    const record = await this.registry?.get(id);
    return buildAgentForkContextAttachment({
      rows: timeline.rows,
      cursorBoundary: options.boundaryCursor
        ? { timelineEpoch: timeline.epoch, cursor: options.boundaryCursor }
        : null,
      boundaryMessageId: options.boundaryMessageId,
      agentTitle: record?.title ?? agent.config.title,
      cwd: agent.cwd,
      provider: agent.provider,
      model: agent.runtimeInfo?.model ?? agent.config.model,
      inheritedContext: agent.initialChatContext ?? record?.initialChatContext,
    });
  }

  getCompletedCompactionCount(id: string): number | undefined {
    const agent = this.requireAgent(id);
    if (!agent.historyPrimed) return undefined;
    return this.timelineStore.getCompletedCompactionCount(id);
  }

  listProviderSubagents(parentAgentId: string): ProviderSubagentDescriptor[] {
    this.requirePublicAgent(parentAgentId);
    return this.providerSubagents.list(parentAgentId);
  }

  listAgentBackgroundWork(agentId: string): AgentBackgroundWorkItem[] {
    this.requirePublicAgent(agentId);
    return this.backgroundWork.list(agentId);
  }

  async stopAgentBackgroundWork({
    agentId,
    itemId,
    stopToken,
  }: StopAgentBackgroundWorkOptions): Promise<void> {
    this.requirePublicAgent(agentId);
    // Inventory events share the session queue; drain events already received before
    // authorizing the token, including a reconnect's ownership revocation.
    await this.sessionEventTails.get(agentId)?.catch(() => undefined);
    const agent = this.requirePublicAgent(agentId);
    if (!agent.session || !agent.session.stopBackgroundWork)
      throw new Error("Background work cannot be stopped");
    const item = this.backgroundWork.list(agentId).find((entry) => entry.id === itemId);
    if (!item?.canStop || item.stopToken !== stopToken)
      throw new Error("Background work is no longer available to stop");
    await agent.session.stopBackgroundWork(itemId);
  }

  async readAgentBackgroundWorkOutput({
    agentId,
    itemId,
    cursor,
  }: ReadAgentBackgroundWorkOutputOptions): Promise<BackgroundWorkOutputRead> {
    const agent = this.requirePublicAgent(agentId);
    if (!agent.session?.readBackgroundWorkOutput)
      throw new Error("Background work output cannot be read");
    // Decided before the read: a response that says the item had left was read after it ended.
    const running = this.backgroundWork.list(agentId).some((entry) => entry.id === itemId);
    const page = await agent.session.readBackgroundWorkOutput(itemId, cursor);
    return { ...page, running };
  }

  getAgentBackgroundWorkSummary(agentId: string): { count: number } | undefined {
    return this.backgroundWork.summary(agentId);
  }

  private clearBackgroundWork(agentId: string): void {
    const items = this.backgroundWork.clear(agentId);
    if (items) this.dispatch({ type: "background_work", agentId, items });
  }

  listProviderSubagentActivity(): ProviderSubagentDescriptor[] {
    const publicParentIds = new Set(
      Array.from(this.agents.values())
        .filter((agent) => !agent.internal)
        .map((agent) => agent.id),
    );
    return this.providerSubagents
      .listAll()
      .filter((subagent) => publicParentIds.has(subagent.parentAgentId));
  }

  getProviderSubagent(
    parentAgentId: string,
    subagentId: string,
  ): ProviderSubagentDescriptor | null {
    this.requirePublicAgent(parentAgentId);
    return this.providerSubagents.get(parentAgentId, subagentId);
  }

  /**
   * How a user message reaches one provider subagent: straight to the child when the provider has
   * a channel to it, otherwise as a parent-session prompt that asks the parent model to relay it.
   * Throws when the provider has neither, so a caller never sends the message elsewhere.
   */
  routeProviderSubagentMessage(
    parentAgentId: string,
    subagentId: string,
    text: string,
  ): { via: "direct"; send: () => Promise<void> } | { via: "relay"; prompt: string } {
    const parent = this.requirePublicAgent(parentAgentId);
    if (!this.providerSubagents.get(parentAgentId, subagentId)) {
      throw new Error("Subagent not found");
    }
    if (!canMessageProviderSubagent(parent.provider)) {
      throw new Error(`${parent.provider} subagents cannot receive messages`);
    }
    const session = parent.session;
    if (!session) throw new Error("The parent agent is not running");
    if (session.sendProviderSubagentMessage) {
      const send = session.sendProviderSubagentMessage.bind(session);
      return { via: "direct", send: () => send(subagentId, text) };
    }
    const prompt = session.wrapProviderSubagentMessage?.(subagentId, text);
    if (!prompt) throw new Error("This subagent can no longer be messaged");
    return { via: "relay", prompt };
  }

  fetchProviderSubagentTimeline(
    parentAgentId: string,
    subagentId: string,
    options?: AgentTimelineFetchOptions,
  ): AgentTimelineFetchResult {
    this.requirePublicAgent(parentAgentId);
    return this.providerSubagents.fetchTimeline(parentAgentId, subagentId, options);
  }

  /** A workspace's visible agents that are not archived, live state winning over stored. */
  private async listChatMembers(workspaceId: string): Promise<Map<string, ChatMember>> {
    const members = new Map<string, ChatMember>();
    for (const record of (await this.registry?.listByWorkspace(workspaceId)) ?? []) {
      if (record.archivedAt || record.internal || record.background) continue;
      members.set(record.id, {
        id: record.id,
        labels: record.labels,
        createdAt: Date.parse(record.createdAt),
      });
    }
    for (const agent of this.agents.values()) {
      if (agent.workspaceId !== workspaceId || agent.internal || agent.background) continue;
      members.set(agent.id, {
        id: agent.id,
        labels: agent.labels,
        createdAt: agent.createdAt.getTime(),
      });
    }
    return members;
  }

  /** Where an agent's parent lives: `"unknown"` for a parent this daemon has no record of. */
  private async resolveParentWorkspace(
    labels: Record<string, string> | undefined,
  ): Promise<
    { parented: false } | { parented: true; workspaceId: string | undefined | "unknown" }
  > {
    const parentId = getParentAgentIdFromLabels(labels);
    if (!parentId) return { parented: false };
    const parent = this.agents.get(parentId) ?? (await this.registry?.get(parentId));
    return { parented: true, workspaceId: parent ? parent.workspaceId : "unknown" };
  }

  /**
   * A workspace is one chat: a root agent and the subagents below it. The root is the agent with
   * no parent, or with a parent in another workspace. Several independent agent tabs may share a
   * workspace; this returns the oldest other root when an explicit detach needs its own chat.
   */
  private async findChatRoot(workspaceId: string, exceptAgentId?: string): Promise<string | null> {
    const members = await this.listChatMembers(workspaceId);
    let root: ChatMember | null = null;
    for (const member of members.values()) {
      if (member.id === exceptAgentId) continue;
      const parentId = getParentAgentIdFromLabels(member.labels);
      if (parentId && members.has(parentId)) continue;
      const parent = await this.resolveParentWorkspace(member.labels);
      if (
        parent.parented &&
        (parent.workspaceId === "unknown" || parent.workspaceId === workspaceId)
      ) {
        continue;
      }
      if (!root || member.createdAt < root.createdAt) root = member;
    }
    return root?.id ?? null;
  }

  /**
   * Moves a root agent that shares its workspace with another chat into a workspace of its own,
   * in the same project and directory, together with the subagents below it.
   */
  private async giveOwnChatWorkspace(agentId: string): Promise<void> {
    const registry = this.requireRegistry();
    const record = await registry.get(agentId);
    const workspaceId = this.agents.get(agentId)?.workspaceId ?? record?.workspaceId;
    if (!workspaceId || !record || record.internal || record.background) return;
    if (!this.createChatWorkspace || !(await this.findChatRoot(workspaceId, agentId))) return;

    const tree = await this.collectChatTree(agentId, workspaceId);
    const nextWorkspaceId = await this.createChatWorkspace({
      fromWorkspaceId: workspaceId,
      title: record.title ?? null,
    });
    for (const id of tree) {
      const live = this.agents.get(id);
      if (live) {
        live.workspaceId = nextWorkspaceId;
        this.touchUpdatedAt(live);
        await this.persistSnapshot(live);
        this.emitState(live, { persist: false });
        continue;
      }
      const moved = await registry.updateRecord(id, (current) => ({
        ...current,
        workspaceId: nextWorkspaceId,
      }));
      if (moved && !moved.internal && !moved.archivedAt) this.dispatchStoredAgentState(moved);
    }
  }

  /** An agent and every agent below it in the same workspace, archived ones included. */
  private async collectChatTree(agentId: string, workspaceId: string): Promise<string[]> {
    const registry = this.requireRegistry();
    const childrenByParent = new Map<string, string[]>();
    const addChild = (id: string, labels: Record<string, string> | undefined): void => {
      const parentId = getParentAgentIdFromLabels(labels);
      if (!parentId || id === agentId) return;
      const children = childrenByParent.get(parentId);
      if (!children) childrenByParent.set(parentId, [id]);
      else if (!children.includes(id)) children.push(id);
    };
    for (const stored of await registry.listByWorkspace(workspaceId))
      addChild(stored.id, stored.labels);
    for (const live of this.agents.values()) {
      if (live.workspaceId === workspaceId) addChild(live.id, live.labels);
    }
    const tree: string[] = [];
    const seen = new Set<string>();
    const queue = [agentId];
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (seen.has(next)) continue;
      seen.add(next);
      tree.push(next);
      queue.push(...(childrenByParent.get(next) ?? []));
    }
    return tree;
  }

  createAgent(
    config: AgentSessionConfig,
    agentId: string | undefined,
    options: CreateAgentOptions,
  ): Promise<ManagedAgent> {
    return this.trackAgentRegistrationOperation(this.createAgentInternal(config, agentId, options));
  }

  private async createAgentInternal(
    config: AgentSessionConfig,
    agentId: string | undefined,
    options: CreateAgentOptions,
  ): Promise<ManagedAgent> {
    this.assertAcceptingAgentRegistrations();
    const resolvedAgentId = validateAgentId(agentId ?? this.idFactory(), "createAgent");
    const withoutAppTools =
      config.internal === true && (options.withoutAppTools === true || config.bare === true);
    if (this.pluginLifecycle && !config.internal && !options.restoring) {
      const request = await this.pluginLifecycle.before("agent.create.before", {
        config,
        env: options.env,
      });
      // The hook sees the wire config, which has no `profile` record; keep the one we resolved.
      config = {
        ...request.config,
        internal: config.internal,
        ...(config.profile ? { profile: config.profile } : {}),
      };
      options = { ...options, env: request.env };
    }
    // A chat created in Crew mode opens with the lead instructions in its system prompt.
    if (config.crew && !options.restoring) config = { ...config, crewTold: true };
    return this.createPlacedAgent(config, resolvedAgentId, options, withoutAppTools);
  }

  private async ensurePendingContextTranscriptDirectory(
    agentId: string,
    record: StoredAgentRecord | null | undefined,
  ): Promise<void> {
    if (!record?.pendingProviderContext || this.handoff.controller.hasTranscript(agentId)) return;
    await this.handoff.controller
      .ensureTranscriptDirectory(agentId)
      .catch((error) =>
        this.logger.warn(
          { err: error, agentId },
          "Failed to recreate handoff transcript directory",
        ),
      );
  }

  private maybeResyncTranscriptAfterRestore(
    agent: ManagedAgent,
    record: StoredAgentRecord | null | undefined,
  ): void {
    if (!agent.pendingProviderContext) return;
    this.resyncTranscriptInBackground(agent, record?.title ?? agent.config.title ?? null);
  }

  private async createPlacedAgent(
    config: AgentSessionConfig,
    resolvedAgentId: string,
    options: CreateAgentOptions,
    withoutAppTools: boolean,
  ): Promise<ManagedAgent> {
    if (!options.restoring) {
      // A new session starts fresh while preserving any carried timeline rows on the id.
      await this.deleteAgentState(resolvedAgentId, { keepCarriedTimeline: true });
    }
    const storedRecord = options.restoring ? await this.registry?.get(resolvedAgentId) : null;
    await this.ensurePendingContextTranscriptDirectory(resolvedAgentId, storedRecord);
    const { storedConfig, launchConfig, pimiToolPolicy, attackRun } =
      await this.prepareSessionConfig(config, resolvedAgentId, {
        env: options.env,
        background: options.background,
        labels: options.labels,
        withoutAppTools,
      });
    this.requireEnabledProvider(storedConfig.provider);
    const client = await this.requireAvailableClient({
      provider: storedConfig.provider,
    });
    this.recordPimiToolPolicy(resolvedAgentId, storedConfig.provider, pimiToolPolicy, attackRun);
    const title = options.initialTitle ?? storedRecord?.title ?? storedConfig.title ?? null;
    const launchContext = withoutAppTools
      ? { agentId: resolvedAgentId, env: options.env }
      : await this.buildLaunchContext(
          resolvedAgentId,
          client,
          storedConfig.cwd,
          pimiToolPolicy,
          options.env,
          {
            reason: options.restoring ? "resume" : "create",
            crew: storedConfig.crew === true,
            purpose: "interactive",
            workspaceId: options.workspaceId ?? null,
            title,
            labels: options.labels ?? {},
          },
        );
    const providerLaunchConfig = this.resolveProviderLaunchConfig(launchConfig, launchContext);
    const createOptions = this.buildCreateSessionOptions(options);
    const session = await withLaunchAgent(resolvedAgentId, () =>
      client.createSession(providerLaunchConfig, launchContext, createOptions),
    );
    await this.requireExternalMcpSupport(session, providerLaunchConfig, launchContext);
    const agent = await this.registerSession(session, storedConfig, resolvedAgentId, {
      labels: options.labels,
      initialTitle: options.initialTitle,
      initialTitleProvisional: Boolean(
        !options.restoring && options.initialTitleProvisional && !storedConfig.title?.trim(),
      ),
      workspaceId: options.workspaceId,
      background: options.background,
      launchEnv: options.env ? { ...options.env } : undefined,
      historyPrimed: true,
      restoring: options.restoring,
      createdAt: options.createdAt,
      updatedAt: options.updatedAt,
      lastUserMessageAt: options.lastUserMessageAt,
      attention: options.attention,
      initialChatContext: options.initialChatContext,
    });
    this.maybeResyncTranscriptAfterRestore(agent, storedRecord);
    if (!agent.internal && !options.restoring) {
      this.pluginLifecycle?.emit("agent.create.after", {
        agent: describeHookAgent({ ...agent, title: agent.config.title }),
      });
    }
    return agent;
  }

  private buildCreateSessionOptions(options?: {
    persistSession?: boolean;
  }): AgentCreateSessionOptions | undefined {
    return options?.persistSession === undefined
      ? undefined
      : { persistSession: options.persistSession };
  }

  // Reconstruct an agent from provider persistence. Callers should explicitly
  // hydrate timeline history after resume.
  resumeAgentFromPersistence(
    handle: AgentPersistenceHandle,
    overrides?: Partial<AgentSessionConfig>,
    agentId?: string,
    options?: {
      createdAt?: Date;
      updatedAt?: Date;
      lastUserMessageAt?: Date | null;
      labels?: Record<string, string>;
      workspaceId?: string;
      background?: boolean;
      attention?: AttentionState;
    },
    resumeOptions?: AgentResumeSessionOptions,
  ): Promise<ManagedAgent> {
    const resolvedAgentId = validateAgentId(
      agentId ?? this.idFactory(),
      "resumeAgentFromPersistence",
    );
    return this.trackAgentRegistrationOperation(
      this.runLifecycleMutation(resolvedAgentId, () =>
        this.resumeAgentFromPersistenceInternal(
          handle,
          overrides,
          resolvedAgentId,
          options,
          resumeOptions,
        ),
      ),
    );
  }

  private async resumeAgentFromPersistenceInternal(
    handle: AgentPersistenceHandle,
    overrides?: Partial<AgentSessionConfig>,
    agentId?: string,
    options?: {
      createdAt?: Date;
      updatedAt?: Date;
      lastUserMessageAt?: Date | null;
      labels?: Record<string, string>;
      workspaceId?: string;
      background?: boolean;
      attention?: AttentionState;
    },
    resumeOptions?: AgentResumeSessionOptions,
  ): Promise<ManagedAgent> {
    this.assertAcceptingAgentRegistrations();
    const resolvedAgentId = validateAgentId(
      agentId ?? this.idFactory(),
      "resumeAgentFromPersistence",
    );
    const metadata = (handle.metadata ?? {}) as Partial<AgentSessionConfig>;
    const mergedConfig = {
      ...metadata,
      ...overrides,
      provider: handle.provider,
    } as AgentSessionConfig;
    // Decide residency from durable state inside the lifecycle lane. A loader may
    // have read the record before a queued archive or restore completed. Residency is
    // settled before the config is prepared, because a history load reads an archived
    // agent whose working directory may be gone.
    const phaseStartedAt = performance.now();
    let phaseMark = phaseStartedAt;
    const phases: Record<string, number> = {};
    const markPhase = (name: string): void => {
      const now = performance.now();
      phases[name] = Math.round(now - phaseMark);
      phaseMark = now;
    };
    const record = this.registry ? await this.registry.get(resolvedAgentId) : null;
    const purpose = await resolveResumePurpose(record, resumeOptions?.purpose, mergedConfig.cwd);
    markPhase("recordMs");
    const currentResumeOptions = {
      purpose,
      windowedHistory: true,
    } satisfies AgentResumeSessionOptions;

    const launchEnv = record?.launchEnv;
    const workspaceId = resolveResumeWorkspaceId({ options, record });
    const { storedConfig, launchConfig, pimiToolPolicy, attackRun } =
      await this.prepareSessionConfig(mergedConfig, resolvedAgentId, {
        purpose,
        env: launchEnv,
        background: record?.background,
        labels: record?.labels,
      });
    markPhase("prepareSessionConfigMs");
    const client = this.requireClient(handle.provider);
    const available = await client.isAvailable();
    markPhase("isAvailableMs");
    if (!available) {
      throw new Error(
        `Provider '${handle.provider}' is not available. Please ensure the CLI is installed.`,
      );
    }
    this.recordPimiToolPolicy(resolvedAgentId, handle.provider, pimiToolPolicy, attackRun);
    const launchContext = await this.buildLaunchContext(
      resolvedAgentId,
      client,
      storedConfig.cwd,
      pimiToolPolicy,
      launchEnv,
      {
        reason: "resume",
        crew: storedConfig.crew === true,
        purpose,
        workspaceId,
        title: record?.title ?? mergedConfig.title ?? null,
        labels: record?.labels ?? options?.labels ?? {},
      },
    );
    markPhase("buildLaunchContextMs");
    await this.ensurePendingContextTranscriptDirectory(resolvedAgentId, record);
    const providerLaunchConfig = this.resolveProviderLaunchConfig(launchConfig, launchContext);
    const session = await withLaunchAgent(resolvedAgentId, () =>
      client.resumeSession(handle, providerLaunchConfig, launchContext, currentResumeOptions),
    );
    markPhase("resumeSessionMs");
    if (purpose === "history") this.historySessions.add(session);
    await this.requireExternalMcpSupport(session, providerLaunchConfig, launchContext);
    markPhase("requireExternalMcpSupportMs");
    const registered = await this.registerSession(session, storedConfig, resolvedAgentId, {
      ...options,
      workspaceId,
      launchEnv,
      persistence: handle,
      lastUsage: record?.lastUsage,
      initialChatContext: record?.initialChatContext,
      restoring: true,
    });
    this.maybeResyncTranscriptAfterRestore(registered, record);
    markPhase("registerSessionMs");
    this.logger.debug(
      {
        agentId: resolvedAgentId,
        provider: handle.provider,
        purpose,
        ...phases,
        totalMs: Math.round(performance.now() - phaseStartedAt),
      },
      "agent.resume_phases",
    );
    return registered;
  }

  importProviderSession(input: {
    provider: AgentProvider;
    providerHandleId: string;
    cwd: string;
    workspaceId: string;
    labels?: Record<string, string>;
  }): Promise<ManagedAgent> {
    return this.trackAgentRegistrationOperation(this.importProviderSessionInternal(input));
  }

  private async importProviderSessionInternal(input: {
    provider: AgentProvider;
    providerHandleId: string;
    cwd: string;
    workspaceId: string;
    labels?: Record<string, string>;
  }): Promise<ManagedAgent> {
    this.assertAcceptingAgentRegistrations();
    const resolvedAgentId = validateAgentId(this.idFactory(), "importProviderSession");
    this.requireEnabledProvider(input.provider);
    return this.importPlacedProviderSession(input, resolvedAgentId);
  }

  private async importPlacedProviderSession(
    input: {
      provider: AgentProvider;
      providerHandleId: string;
      cwd: string;
      workspaceId: string;
      labels?: Record<string, string>;
    },
    resolvedAgentId: string,
  ): Promise<ManagedAgent> {
    const client = await this.requireAvailableClient({ provider: input.provider });
    if (!client.importSession) {
      throw new Error(`Provider '${input.provider}' does not support importing sessions`);
    }

    const { storedConfig, launchConfig, pimiToolPolicy, attackRun } =
      await this.prepareSessionConfig(
        {
          provider: input.provider,
          cwd: input.cwd,
        },
        resolvedAgentId,
      );
    this.recordPimiToolPolicy(resolvedAgentId, input.provider, pimiToolPolicy, attackRun);
    const launchContext = await this.buildLaunchContext(
      resolvedAgentId,
      client,
      storedConfig.cwd,
      pimiToolPolicy,
      undefined,
      {
        reason: "import",
        crew: storedConfig.crew === true,
        purpose: "interactive",
        workspaceId: input.workspaceId,
        labels: input.labels ?? {},
      },
    );
    const providerLaunchConfig = this.resolveProviderLaunchConfig(launchConfig, launchContext);
    const imported = await client.importSession(
      {
        providerHandleId: input.providerHandleId,
        cwd: input.cwd,
      },
      { config: providerLaunchConfig, storedConfig, launchContext },
    );
    await this.requireExternalMcpSupport(imported.session, providerLaunchConfig, launchContext);
    let handedToRegistration = false;
    try {
      const importedConfig = await this.normalizeConfig(
        stripInternalPimiMcpServer(imported.config),
      );
      // A windowed provider replays only the newest turns; registration records them and leaves
      // the older ones to be paged in, exactly as for a resumed chat.
      const history: AgentStreamEvent[] = [
        ...(imported.providerSubagentEvents ?? []),
        ...imported.timeline.map(
          (entry): AgentStreamEvent => ({
            type: "timeline",
            item: entry.item,
            provider: input.provider,
            ...(entry.timestamp ? { timestamp: entry.timestamp } : {}),
          }),
        ),
      ];
      const initialTitle = resolveImportedAgentTitle(
        importedConfig,
        imported.firstPrompt ?? getFirstUserMessageTextFromImport(imported.timeline),
      );

      handedToRegistration = true;
      const agent = await this.registerSession(imported.session, importedConfig, resolvedAgentId, {
        labels: input.labels,
        workspaceId: input.workspaceId,
        persistence: imported.persistence,
        importedHistory: history,
        initialTitle,
        publishWhenReady: true,
      });
      return agent;
    } finally {
      if (!handedToRegistration) {
        await this.closeUnregisteredSession(imported.session);
      }
    }
  }

  // Hot-reload an active agent session with config overrides. By default the
  // in-memory timeline is preserved (used for voice-mode toggles and similar
  // config swaps). When `rehydrateFromDisk` is set, the timeline is wiped so a
  // new epoch is minted and provider history is re-streamed — this is what the
  // user-facing "Reload agent" action wants when the on-disk session was
  // mutated outside Pimi.
  reloadAgentSession(
    agentId: string,
    reason: SessionReloadReason,
    overrides?: Partial<AgentSessionConfig>,
    options?: { rehydrateFromDisk?: boolean },
  ): Promise<ManagedAgent> {
    return this.trackAgentRegistrationOperation(
      this.runLifecycleMutation(agentId, () =>
        this.reloadAgentSessionInternal(agentId, reason, overrides, options),
      ),
    );
  }

  /**
   * Move a chat to another provider under the same agent id. The timeline,
   * labels and workspace stay; the provider session is new, so the
   * conversation so far rides with the next prompt.
   */
  switchAgentProvider(
    agentId: string,
    target: AgentProviderSwitchTarget,
    options?: SwitchAgentProviderOptions,
  ): Promise<ManagedAgent> {
    const operation = this.trackAgentRegistrationOperation(
      this.runLifecycleMutation(agentId, () =>
        this.switchAgentProviderInternal(agentId, target, options),
      ),
    );
    void operation.then(
      () => {
        if (this.queuedMessages.list(agentId).length > 0) {
          this.scheduleQueuedMessageDrain(agentId);
        }
        return undefined;
      },
      () => undefined,
    );
    return operation;
  }

  private async reloadAgentSessionInternal(
    agentId: string,
    reason: SessionReloadReason,
    overrides?: Partial<AgentSessionConfig>,
    options?: { rehydrateFromDisk?: boolean },
  ): Promise<ManagedAgent> {
    this.assertAcceptingAgentRegistrations();
    let existing = this.requireSessionAgent(agentId);
    if (this.hasInFlightRun(agentId)) {
      await this.cancelAgentRunBefore(agentId, "reload");
      existing = this.requireSessionAgent(agentId);
    }
    const rehydrateFromDisk = options?.rehydrateFromDisk ?? false;
    this.logger.info(
      {
        agentId,
        reason,
        provider: existing.provider,
        sessionId: existing.persistence?.sessionId ?? undefined,
        rehydrateFromDisk,
        lifecycle: existing.lifecycle,
        nextTimelineSeq: this.timelineStore.has(agentId)
          ? this.timelineStore.getNextSeq(agentId)
          : null,
      },
      "agent.session_reload",
    );
    const plan = this.planSessionResume(existing);
    return this.replaceAgentSession(existing, {
      ...plan,
      config: {
        ...existing.config,
        ...overrides,
        provider: plan.config.provider,
      } as AgentSessionConfig,
      rehydrateFromDisk,
      historyPrimed: rehydrateFromDisk ? false : existing.historyPrimed,
    });
  }

  /** Reopen an agent on the provider thread it already has. */
  private planSessionResume(existing: ActiveManagedAgent): SessionReplacementPlan {
    const handle = existing.persistence;
    const provider = handle?.provider ?? existing.provider;
    return {
      client: this.requireClient(provider),
      config: { ...existing.config, provider },
      handle,
      supportsMcpServers: existing.session.capabilities.supportsMcpServers === true,
      closeReason: "agent reloaded",
      rehydrateFromDisk: false,
      historyPrimed: existing.historyPrimed,
      lastUsage: existing.lastUsage,
      lastError: existing.lastError,
      attention: existing.attention,
      pendingProviderContext: existing.pendingProviderContext ?? null,
    };
  }

  private async switchAgentProviderInternal(
    agentId: string,
    target: AgentProviderSwitchTarget,
    options?: SwitchAgentProviderOptions,
  ): Promise<ManagedAgent> {
    this.assertAcceptingAgentRegistrations();
    const record = await this.registry?.get(agentId);
    const requested = this.requireSwitchableAgent(agentId, record?.archivedAt);
    if (target.provider === requested.provider) {
      // Not a switch: the session stays, and the model changes the way the picker always did.
      if (this.historySessions.has(requested.session)) {
        await this.reloadAgentSessionInternal(agentId, "history_session_upgrade");
      }
      const liveRequested = this.requireSessionAgent(agentId);
      const from = describeSwitchSource(liveRequested, options?.source);
      if (target.model) await this.setAgentModel(agentId, target.model);
      if (options?.limit) {
        // A limit move is always on the record, even between two models of one provider.
        await this.appendTimelineItem(
          agentId,
          buildProviderSwitchTimelineItem({
            ...options.limit,
            from,
            to: describeSwitchTarget(this.requireAgent(agentId), target),
          }),
        );
      }
      return { ...this.requireAgent(agentId) };
    }
    // Everything that can refuse the switch runs before the current session is touched.
    const client = await this.requireSwitchTargetClient(target.provider);
    const existing = await this.settleAgentBeforeSwitch(requested);
    const from = describeSwitchSource(existing, options?.source);
    const handoff = await this.startHandoff({ existing, record, from, target, options });
    const carriedContext = handoff.message;
    let switched: ManagedAgent;
    try {
      switched = await this.openSwitchedSession({ existing, client, target, carriedContext });
    } catch (error) {
      this.handoff.controller.cancel(agentId);
      throw error;
    }
    handoff.install();
    await this.appendTimelineItem(
      agentId,
      buildProviderSwitchTimelineItem({
        ...options?.limit,
        from,
        to: describeSwitchTarget(switched, target),
      }),
    );
    this.markTimelineCarried(agentId);
    handoff.refreshTranscript();
    this.logger.info(
      {
        agentId,
        from: from.provider,
        to: switched.provider,
        model: switched.config.model,
        contextChars: carriedContext?.length ?? 0,
        contextItems: handoff.items,
        summarising: handoff.summarising,
      },
      "agent.provider_switch.completed",
    );
    return { ...this.requireAgent(agentId) };
  }

  /**
   * Builds what the next provider is told about the chat and starts the summary job. Its
   * message is null when the chat has no history. `install` runs once the new session owns the context: a summary that
   * finished before that is applied then, and later ones as they arrive.
   */
  private async startHandoff(input: {
    existing: ActiveManagedAgent;
    record: StoredAgentRecord | null | undefined;
    from: ProviderSwitchEndpoint;
    target: AgentProviderSwitchTarget;
    options: SwitchAgentProviderOptions | undefined;
  }): Promise<StartedHandoff> {
    const { existing, record, from, target, options } = input;
    const agentId = existing.id;
    this.handoff.refresher.cancel(agentId);
    const inheritedContext = existing.initialChatContext ?? record?.initialChatContext;
    const source = this.handoffSource(agentId);
    if (!((source.maxSeq() ?? 0) > 0 || inheritedContext)) {
      return {
        message: null,
        items: 0,
        summarising: false,
        install: () => undefined,
        refreshTranscript: () => undefined,
      };
    }
    let installed = false;
    let early: string | null = null;
    const prepared = await this.handoff.controller.prepare({
      agentId,
      source,
      title: record?.title ?? existing.config.title ?? null,
      cwd: existing.cwd,
      sourceLabel: describeEndpoint(from),
      targetLabel: describeEndpoint({
        provider: target.provider,
        model: target.model,
        providerLabel: target.providerLabel,
        modelLabel: target.modelLabel,
      }),
      reason: options?.limit ? "limit" : "user",
      inheritedContext,
      generate: this.handoff.createSummaryModel({
        cwd: existing.cwd,
        target: { provider: target.provider, model: target.model },
        // The provider that hit its limit cannot be asked to write the summary.
        ...(options?.limit ? { excludeProvider: existing.provider } : {}),
      }),
      onSummary: (message) => {
        if (installed) this.applyHandoffSummary(agentId, message);
        else early = message;
      },
    });
    return {
      message: prepared.message,
      items: prepared.itemCount,
      summarising: prepared.summarising,
      refreshTranscript: prepared.refreshTranscript,
      install: () => {
        installed = true;
        if (early) this.applyHandoffSummary(agentId, early);
      },
    };
  }

  /** The chat's stored rows in turn-aligned blocks; the handoff never loads the whole timeline. */
  private handoffSource(agentId: string): HandoffHistorySource {
    const archive = this.timelineArchive;
    const epoch = () => this.timelineStore.getEpoch(agentId);
    const stored = () => archive !== undefined && archive.getBoundEpoch(agentId) === epoch();
    return {
      epoch,
      maxSeq: () =>
        stored()
          ? archive!.maxSeq(agentId)
          : (this.timelineStore.getRows(agentId).at(-1)?.seq ?? null),
      blocks: (afterSeq) => this.handoffBlocks(agentId, afterSeq, stored()),
    };
  }

  private async *handoffBlocks(
    agentId: string,
    afterSeq: number,
    fromArchive: boolean,
  ): AsyncGenerator<AgentTimelineRow[]> {
    if (!fromArchive) {
      // No stored copy bound to this timeline (no archive, or an unbound agent): the rows in memory.
      const rows = this.timelineStore.getRows(agentId).filter((row) => row.seq > afterSeq);
      for (let start = 0; start < rows.length; start += 500) yield rows.slice(start, start + 500);
      return;
    }
    let cursor = afterSeq;
    for (;;) {
      const block = this.timelineArchive!.readForwardBlock(agentId, cursor);
      if (!block) return;
      yield block;
      cursor = block[block.length - 1]!.seq;
      // The reads are synchronous SQLite; let the daemon serve other work between blocks.
      await new Promise<void>((next) => setImmediate(next));
    }
  }

  private applyHandoffSummary(agentId: string, message: string): void {
    const agent = this.agents.get(agentId);
    // Nothing is owed once the first prompt has carried the history.
    if (!agent?.pendingProviderContext) return;
    agent.pendingProviderContext = message;
    this.persistSnapshot(agent).catch((error) =>
      this.logger.warn({ err: error, agentId }, "Failed to persist handoff summary"),
    );
  }

  /** The summary handed to the next provider is built from a settled, complete timeline. */
  private async settleAgentBeforeSwitch(agent: ActiveManagedAgent): Promise<ActiveManagedAgent> {
    let settled = agent;
    if (this.hasInFlightRun(agent.id)) {
      await this.cancelAgentRunBefore(agent.id, "switch");
      settled = this.requireSessionAgent(agent.id);
    }
    if (!settled.historyPrimed) {
      await this.hydrateTimelineFromLegacyProviderHistory(settled);
    }
    await this.ensureTimelineRowsBefore(agent.id, { all: true });
    return settled;
  }

  private async openSwitchedSession(input: {
    existing: ActiveManagedAgent;
    client: AgentClient;
    target: AgentProviderSwitchTarget;
    carriedContext: string | null;
  }): Promise<ManagedAgent> {
    const { existing, client, target, carriedContext } = input;
    const resume = this.planSessionResume(existing);
    try {
      return await this.replaceAgentSession(existing, {
        client,
        config: buildSwitchedSessionConfig(existing.config, target),
        handle: null,
        supportsMcpServers: client.capabilities.supportsMcpServers === true,
        closeReason: "agent switched provider",
        rehydrateFromDisk: false,
        // The timeline is the record of this chat. The new thread has no history to read.
        historyPrimed: true,
        // Usage and errors describe the session being left.
        lastUsage: undefined,
        lastError: undefined,
        attention: existing.attention,
        pendingProviderContext: carriedContext,
        fallback: {
          ...resume,
          // Keep the original session's owed context on rollback; fall back to the new
          // switch's context only if the original session had no handle and no prior context.
          pendingProviderContext: resume.handle
            ? resume.pendingProviderContext
            : (resume.pendingProviderContext ?? carriedContext),
        },
      });
    } catch (error) {
      this.logger.error(
        { err: error, agentId: existing.id, from: existing.provider, to: target.provider },
        "agent.provider_switch.failed",
      );
      if (error instanceof AgentProviderSwitchError) throw error;
      throw new AgentProviderSwitchError(
        "switch_failed",
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }
  }

  private requireSwitchableAgent(
    agentId: string,
    archivedAt: string | null | undefined,
  ): ActiveManagedAgent {
    const agent = this.agents.get(validateAgentId(agentId, "switchAgentProvider"));
    if (!agent || agent.internal) {
      throw new AgentProviderSwitchError("agent_not_switchable", `Unknown agent '${agentId}'`);
    }
    if (archivedAt) {
      throw new AgentProviderSwitchError("agent_not_switchable", `Agent is archived: ${agentId}`);
    }
    if (agent.background) {
      throw new AgentProviderSwitchError(
        "agent_not_switchable",
        "A background agent cannot switch providers",
      );
    }
    if (agent.session === null) {
      throw new AgentProviderSwitchError(
        "agent_not_switchable",
        `Agent '${agentId}' has no active session`,
      );
    }
    return agent;
  }

  private async requireSwitchTargetClient(provider: AgentProvider): Promise<AgentClient> {
    if (!this.clients.has(provider)) {
      throw new AgentProviderSwitchError("unknown_provider", `Unknown provider '${provider}'`);
    }
    if (this.providerEnabled.get(provider) === false) {
      throw new AgentProviderSwitchError("provider_disabled", `Provider '${provider}' is disabled`);
    }
    try {
      return await this.requireAvailableClient({ provider });
    } catch (error) {
      throw new AgentProviderSwitchError(
        "provider_unavailable",
        error instanceof Error ? error.message : `Provider '${provider}' is not available`,
        { cause: error },
      );
    }
  }

  /**
   * Rows from before a switch exist nowhere in the new provider's history, so they are flagged
   * as carried: a rebuild from the provider keeps them and replaces only what comes after.
   */
  private markTimelineCarried(agentId: string): void {
    try {
      this.timelineArchive?.markCarried(
        agentId,
        timelineSessionKey(this.agents.get(agentId)?.persistence),
      );
    } catch (error) {
      // The switch already happened. The chat stays whole until its runtime is released.
      this.logger.error(
        { err: error, agentId },
        "Failed to mark carried timeline; earlier messages will be missing after a restart",
      );
    }
  }

  /**
   * Release an agent's runtime and install another session under the same id.
   * Reload resumes the same provider thread; a provider switch starts a new one.
   */
  private async replaceAgentSession(
    agent: ActiveManagedAgent,
    plan: SessionReplacementPlan,
  ): Promise<ManagedAgent> {
    const progress: SessionReplacementProgress = {};
    const continues = this.canContinueOlderHistory(agent, plan);
    if (continues) {
      // An older block in flight reads from the session about to be released.
      await this.olderTimelineLoads.get(agent.id)?.catch(() => undefined);
      progress.continueFrom = agent.session;
    }
    // A resumed session that cannot take over the older-history cursor cannot serve the rows the
    // stored timeline is still missing. Read them from the session that holds the cursor.
    if (!plan.rehydrateFromDisk && !continues) {
      try {
        await this.ensureTimelineRowsBefore(agent.id, { all: true });
      } catch (error) {
        // The swap must not depend on the old transcript being readable; the rows that could not
        // be loaded stay out of the timeline and no further older history is offered.
        this.logger.warn(
          { err: error, agentId: agent.id },
          "Could not load older history before replacing the session",
        );
        if (this.timelineStore.has(agent.id)) this.timelineStore.setOlderAvailable(agent.id, false);
      }
    }
    try {
      return await this.openReplacementSession(agent, plan, progress);
    } catch (error) {
      const closed = progress.closed;
      // A registered agent means the replacement got far enough to own the id.
      if (!closed || !plan.fallback || this.agents.has(agent.id)) throw error;
      try {
        await this.openReplacementSession(closed, plan.fallback, {});
      } catch (fallbackError) {
        this.logger.error(
          { err: fallbackError, agentId: agent.id, provider: plan.fallback.config.provider },
          "Failed to reopen the previous session after a failed replacement",
        );
        this.emitClosedAgent(closed, { persist: false });
      }
      throw error;
    }
  }

  /**
   * The replacement resumes the same provider thread and the timeline already in memory is kept,
   * so the new session only needs the live state of the newest turns and the old session's
   * cursor into the older ones.
   */
  private canContinueOlderHistory(
    agent: ActiveManagedAgent,
    plan: SessionReplacementPlan,
  ): boolean {
    return (
      plan.handle !== null &&
      plan.handle.provider === agent.provider &&
      !plan.rehydrateFromDisk &&
      plan.historyPrimed &&
      agent.session.capabilities.continuesOlderHistory === true
    );
  }

  /** Everything a replacement needs that can be decided while the current session still runs. */
  private async prepareReplacementLaunch(
    agent: ActiveManagedAgent | ManagedAgentClosed,
    plan: SessionReplacementPlan,
  ): Promise<ReplacementLaunch> {
    const agentId = agent.id;
    const { storedConfig, launchConfig, pimiToolPolicy, attackRun } =
      await this.prepareSessionConfig(plan.config, agentId, {
        env: agent.launchEnv,
        background: agent.background,
        labels: agent.labels,
      });
    const previousPluginTools = this.attachedPluginTools.get(agentId);
    const previousOpenGeneration = this.sessionOpenGenerations.get(agentId);
    try {
      const launchContext = await this.buildLaunchContext(
        agentId,
        plan.client,
        storedConfig.cwd,
        pimiToolPolicy,
        agent.launchEnv,
        {
          reason: "refresh",
          crew: storedConfig.crew === true,
          purpose: "interactive",
          workspaceId: agent.workspaceId,
          title: await this.resolveInitialPersistedTitle(agentId, agent.config, null),
          labels: agent.labels,
        },
      );
      const providerLaunchConfig = this.resolveProviderLaunchConfig(launchConfig, launchContext);
      const externalMcpServers = stripInternalPimiMcpServer(providerLaunchConfig).mcpServers ?? {};
      if (Object.keys(externalMcpServers).length > 0 && !plan.supportsMcpServers) {
        throw this.unsupportedMcpError(providerLaunchConfig, launchContext);
      }
      return { storedConfig, providerLaunchConfig, launchContext, pimiToolPolicy, attackRun };
    } catch (error) {
      this.detachPluginTools(agentId);
      // A session that keeps running keeps the plugin tools it was opened with.
      if (agent.lifecycle !== "closed") {
        if (previousPluginTools) this.attachedPluginTools.set(agentId, previousPluginTools);
        if (previousOpenGeneration !== undefined) {
          this.sessionOpenGenerations.set(agentId, previousOpenGeneration);
        }
      }
      throw error;
    }
  }

  private async releaseRuntimeForReplacement(
    agent: ActiveManagedAgent,
    closeReason: string,
  ): Promise<ManagedAgentClosed> {
    // A persisted thread can have only one writer, even when its turn is idle.
    await this.closeReloadedSession(agent.session, agent.id);
    await this.drainSessionEvents(agent.id);
    this.cancelRunningProviderSubagents(agent.id);
    this.clearBackgroundWork(agent.id);
    return this.prepareAgentForClosure(agent, closeReason);
  }

  private reportFailedReplacement(input: {
    agent: ActiveManagedAgent | ManagedAgentClosed;
    closed: ManagedAgentClosed | undefined;
    hasFallback: boolean;
    error: unknown;
  }): void {
    const { agent, closed, hasFallback, error } = input;
    if (agent.lifecycle === "closed") return;
    if (closed) {
      // With a fallback the caller reopens the agent, or reports it closed if that fails too.
      if (!hasFallback) this.emitClosedAgent(closed, { persist: false });
      return;
    }
    if (this.agents.get(agent.id) !== agent) return;
    agent.lifecycle = "error";
    agent.lastError = error instanceof Error ? error.message : String(error);
    this.raiseErrorAttention(agent);
    this.emitState(agent);
  }

  private async openReplacementSession(
    agent: ActiveManagedAgent | ManagedAgentClosed,
    plan: SessionReplacementPlan,
    progress: SessionReplacementProgress,
  ): Promise<ManagedAgent> {
    const agentId = agent.id;
    const { client } = plan;
    const hadPreviousPimiToolPolicy = this.pimiToolPolicies.has(agentId);
    const previousPimiToolPolicy = this.pimiToolPolicies.get(agentId);
    const previousPimiToolListing = this.pimiToolListings.get(agentId);
    const { storedConfig, providerLaunchConfig, launchContext, pimiToolPolicy, attackRun } =
      await this.prepareReplacementLaunch(agent, plan);

    let session: AgentSession | undefined;
    let closedExisting: ManagedAgentClosed | undefined;
    let handedToRegistration = false;
    try {
      if (agent.lifecycle === "closed") {
        closedExisting = agent;
      } else {
        closedExisting = await this.releaseRuntimeForReplacement(agent, plan.closeReason);
        progress.closed = closedExisting;
        await this.persistSnapshot(closedExisting);
      }
      this.assertAcceptingAgentRegistrations();

      this.recordPimiToolPolicy(agentId, storedConfig.provider, pimiToolPolicy, attackRun);
      const resumeOptions = replacementResumeOptions(plan, progress);
      session = await withLaunchAgent(agentId, () =>
        plan.handle
          ? client.resumeSession(plan.handle!, providerLaunchConfig, launchContext, resumeOptions)
          : client.createSession(providerLaunchConfig, launchContext),
      );
      await this.requireExternalMcpSupport(session, providerLaunchConfig, launchContext);
      this.assertAcceptingAgentRegistrations();

      if (plan.rehydrateFromDisk) {
        // Wipe the in-memory timeline so registerSession mints a new epoch and
        // hydrateTimelineFromProvider re-streams the freshly read provider history.
        this.timelineStore.delete(agentId);
        this.timelineArchive?.unbind(agentId);
        for (const event of this.providerSubagents.deleteParent(agentId)) {
          this.dispatch({ type: "provider_subagent", event });
        }
      }

      // Preserve existing labels and timeline across the replacement.
      handedToRegistration = true;
      return this.registerSession(session, storedConfig, agentId, {
        labels: agent.labels,
        workspaceId: agent.workspaceId,
        background: agent.background,
        launchEnv: agent.launchEnv,
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
        lastUserMessageAt: agent.lastUserMessageAt,
        historyPrimed: plan.historyPrimed,
        lastUsage: plan.lastUsage,
        lastError: plan.lastError,
        attention: plan.attention,
        pendingProviderContext: plan.pendingProviderContext,
        initialChatContext: agent.initialChatContext,
        restoring: true,
      });
    } catch (error) {
      this.reportFailedReplacement({
        agent,
        closed: closedExisting,
        hasFallback: plan.fallback !== undefined,
        error,
      });
      throw error;
    } finally {
      if (!handedToRegistration) {
        this.detachPluginTools(agentId);
        if (hadPreviousPimiToolPolicy) {
          this.pimiToolPolicies.set(agentId, previousPimiToolPolicy);
        } else {
          this.pimiToolPolicies.delete(agentId);
        }
        if (previousPimiToolListing) this.pimiToolListings.set(agentId, previousPimiToolListing);
        else this.pimiToolListings.delete(agentId);
        if (session) {
          await this.closeUnregisteredSession(session);
        }
      }
    }
  }

  private async closeReloadedSession(session: AgentSession, agentId: string): Promise<void> {
    let operation = this.reloadedSessionCloses.get(session);
    if (!operation) {
      operation = session.close();
      this.reloadedSessionCloses.set(session, operation);
      // Keep pending closes across request timeouts; a retry must await the same release.
      void operation.catch(() => this.reloadedSessionCloses.delete(session));
    }
    const result = await this.waitWithTimeout({
      operation,
      timeoutMs: this.rescueTimeouts.reloadSessionCloseMs,
      onLateError: (error) => {
        this.logger.warn(
          { err: error, agentId },
          "Previous session close failed after refresh timeout",
        );
      },
    });
    if (result === "timed_out") {
      throw new Error("Timed out closing previous session during refresh");
    }
  }

  private async waitWithTimeout(options: TimeoutOptions): Promise<TimeoutResult> {
    let didTimeOut = false;
    let timer: NodeJS.Timeout | null = null;
    const operation = options.operation
      .then((): TimeoutResult => "completed")
      .catch((error) => {
        if (didTimeOut) {
          options.onLateError?.(error);
          return "timed_out" as const;
        }
        throw error;
      });

    try {
      return await Promise.race([
        operation,
        new Promise<TimeoutResult>((resolvePromise) => {
          timer = setTimeout(() => {
            didTimeOut = true;
            resolvePromise("timed_out");
          }, options.timeoutMs);
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }

  /**
   * The archived snapshot of an internal agent, for a while after archive.
   * Null once it has expired or was never an internal agent.
   */
  getRetiredInternalAgent(agentId: string): RetiredInternalAgent | null {
    const entry = this.retiredInternalAgents.get(agentId);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.retiredInternalAgents.delete(agentId);
      return null;
    }
    return { record: entry.record, lastMessage: entry.lastMessage };
  }

  private retireInternalAgent(entry: RetiredInternalAgent): void {
    const now = Date.now();
    for (const [agentId, retired] of this.retiredInternalAgents) {
      if (retired.expiresAt <= now) {
        this.retiredInternalAgents.delete(agentId);
      }
    }
    while (this.retiredInternalAgents.size >= RETIRED_INTERNAL_AGENT_LIMIT) {
      const oldest = this.retiredInternalAgents.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.retiredInternalAgents.delete(oldest);
    }
    this.retiredInternalAgents.set(entry.record.id, {
      ...entry,
      expiresAt: now + RETIRED_INTERNAL_AGENT_TTL_MS,
    });
  }

  /** Capture runtime capabilities without handing lifecycle ownership to the collector. */
  getRuntimeCleanupCandidates(): RuntimeCleanupCandidate[] {
    if (!this.registry) return [];
    const candidates: RuntimeCleanupCandidate[] = [];
    for (const agent of this.agents.values()) {
      const updatedAt = agent.updatedAt;
      let identity = this.runtimeCleanupIdentities.get(agent.session);
      if (!identity) {
        identity = Object.freeze({});
        this.runtimeCleanupIdentities.set(agent.session, identity);
      }
      const isEligible = () =>
        this.agents.get(agent.id) === agent &&
        agent.updatedAt === updatedAt &&
        this.runtimeHasNoPendingWork(agent);
      candidates.push({
        identity,
        agentId: agent.id,
        parentAgentId: getParentAgentIdFromLabels(agent.labels) ?? undefined,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? null,
        lastActivityAt: updatedAt.getTime(),
        isEligible,
        canStopRuntime: agent.session.canStopRuntime?.bind(agent.session),
        closeIfEligible: async (revalidate) => {
          if (!agent.persistence?.sessionId) return false;
          // Block prompt admission before entering the close lane. A skipped close also
          // releases this barrier, so the waiting prompt keeps the existing runtime.
          this.collectingRuntimes.add(agent.id);
          try {
            return await this.runLifecycleMutation(agent.id, () =>
              this.closeAgentRuntime(agent.id, () => isEligible() && revalidate()),
            );
          } finally {
            this.collectingRuntimes.delete(agent.id);
          }
        },
      });
    }
    return candidates;
  }

  private runtimeHasNoPendingWork(agent: LiveManagedAgent): boolean {
    return (
      agent.lifecycle === "idle" &&
      !agent.internal &&
      agent.activeForegroundTurnId === null &&
      !this.runs.hasRun(agent.id) &&
      !agent.pendingReplacement &&
      agent.pendingPermissions.size === 0 &&
      agent.inFlightPermissionResponses.size === 0 &&
      (this.collectingRuntimes.has(agent.id) || !this.lifecycleMutationTails.has(agent.id)) &&
      !this.foregroundMutationTails.has(agent.id) &&
      !this.sessionEventTails.has(agent.id) &&
      !this.handoff.controller.isSummarising(agent.id) &&
      !this.handoff.controller.hasRunningJob(agent.id) &&
      !this.providerSubagents.list(agent.id).some((child) => child.status === "running")
    );
  }

  closeAgent(agentId: string): Promise<void> {
    const existing = this.inFlightAgentCloses.get(agentId);
    if (existing) {
      return existing;
    }

    const close = this.runLifecycleMutation(agentId, async () => {
      // A preceding reload or archive may already have closed the durable agent.
      if (this.agents.has(agentId)) await this.closeAgentRuntime(agentId);
    });
    this.inFlightAgentCloses.set(agentId, close);
    const clearClose = () => {
      if (this.inFlightAgentCloses.get(agentId) === close) {
        this.inFlightAgentCloses.delete(agentId);
      }
    };
    void close.then(clearClose, clearClose);
    return close;
  }

  private async closeAgentRuntime(agentId: string, canClose?: () => boolean): Promise<boolean> {
    const agent = this.requireAgent(agentId);
    this.logger.trace(
      {
        agentId,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId: agent.activeForegroundTurnId ?? undefined,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
        pendingPermissions: agent.pendingPermissions.size,
      },
      "agent.manager.close.start",
    );
    await this.drainSessionEvents(agentId);
    if (canClose && !canClose()) return false;
    // Retain ownership until shutdown succeeds. A failed close may still own a
    // native writer, so publishing a resumable closed snapshot would orphan it.
    await agent.session.close();
    await this.drainSessionEvents(agentId);
    this.cancelRunningProviderSubagents(agentId);
    // close() drops the session's subscribers before the provider could report an empty list.
    this.clearBackgroundWork(agentId);
    const closedAgent = this.prepareAgentForClosure(agent, "agent closed");

    let persistError: unknown;
    try {
      await this.persistSnapshot(closedAgent);
    } catch (error) {
      persistError = error;
    }
    this.detachPluginTools(agentId);
    this.emitClosedAgent(closedAgent, { persist: false });
    this.logger.trace(
      {
        agentId,
        provider: closedAgent.provider,
        sessionId: closedAgent.persistence?.sessionId ?? undefined,
      },
      "agent.manager.close.complete",
    );

    if (persistError !== undefined) {
      throw persistError;
    }
    return true;
  }

  private cancelRunningProviderSubagents(parentAgentId: string): void {
    for (const subagent of this.providerSubagents.list(parentAgentId)) {
      if (subagent.status !== "running") {
        continue;
      }
      const event = this.providerSubagents.apply(parentAgentId, subagent.provider, {
        type: "upsert",
        id: subagent.id,
        status: "canceled",
      });
      this.dispatch({ type: "provider_subagent", event });
    }
  }

  /** Regenerable from the stored timeline, so deleted and archived chats do not keep a second copy. */
  private async removeHandoffTranscript(agentId: string): Promise<void> {
    this.handoff.refresher.forget(agentId);
    await this.handoff.controller
      .removeTranscript(agentId)
      .catch((error) =>
        this.logger.warn({ err: error, agentId }, "Failed to remove handoff transcript"),
      );
  }

  /** Re-materializes a transcript directory in the background after unarchive or restart. */
  private resyncTranscriptInBackground(agent: ManagedAgent, title: string | null): void {
    const endpoint = agent.config.model
      ? `${agent.provider} · ${agent.config.model}`
      : agent.provider;
    void this.handoff.controller
      .syncTranscript(this.handoffSource(agent.id), {
        agentId: agent.id,
        title,
        cwd: agent.cwd,
        endpoint,
      })
      .catch((error) =>
        this.logger.warn({ err: error, agentId: agent.id }, "agent.handoff.transcript_failed"),
      );
  }

  async archiveAgent(agentId: string): Promise<{ archivedAt: string }> {
    return this.runLifecycleMutation(agentId, () => this.archiveAgentUnlocked(agentId));
  }

  private async archiveAgentUnlocked(
    agentId: string,
    requestedArchivedAt?: string,
  ): Promise<{ archivedAt: string }> {
    const agent = this.requireAgent(agentId);
    if (agent.internal) {
      // Nothing about an internal agent is on disk, and archiving must not put
      // it there. Its final snapshot is kept in memory for a while (see
      // getRetiredInternalAgent); the runtime is closed and the committed
      // timeline dropped, so `getAgent` returns null from here on.
      const archivedAt = requestedArchivedAt ?? new Date().toISOString();
      const lastMessage = await this.getLastAssistantMessage(agentId);
      const record = buildArchivedAgentRecord(
        toStoredAgentRecord(agent, { title: agent.config.title ?? null, internal: true }),
        { archivedAt, updatedAt: archivedAt },
      );
      await this.closeAgentRuntime(agentId);
      await this.deleteAgentState(agentId);
      this.retireInternalAgent({ record, lastMessage });
      await this.cascadeArchiveChildren(record);
      return { archivedAt };
    }
    if (!this.registry) {
      throw new Error("Agent storage is not configured");
    }

    await this.registry.applySnapshot(agent, {
      internal: agent.internal,
    });
    const stored = await this.registry.get(agentId);
    if (!stored) {
      throw new Error(`Agent ${agentId} not found in storage after snapshot`);
    }

    const { archivedAt } = await this.markRecordArchived(stored, requestedArchivedAt);
    agent.updatedAt = new Date(archivedAt);
    await this.closeAgentRuntime(agentId);
    await this.syncNativeArchiveState(stored.provider, stored.persistence, "archive");
    this.discardRetainedAgentState(agentId);
    await this.removeHandoffTranscript(agentId);

    await this.cascadeArchiveChildren(stored);

    return { archivedAt };
  }

  // Children created via the MCP `create_agent` tool carry the parent-agent-id
  // label pointing back at the caller. Archiving the parent cascades to those
  // children so subagent fleets don't outlive their orchestrator. Detached
  // handoff agents omit this label, so they stand outside the cascade.
  private async cascadeArchiveChildren(
    parent: Pick<StoredAgentRecord, "id" | "workspaceId">,
  ): Promise<void> {
    const registry = this.registry;
    if (!registry) {
      return;
    }
    const parentAgentId = parent.id;
    const records = await registry.listActive();
    for (const record of records) {
      if (record.archivedAt) {
        continue;
      }
      if (record.labels?.[PARENT_AGENT_ID_LABEL] !== parentAgentId) {
        continue;
      }
      const child = await registry.get(record.id);
      if (!child || child.archivedAt || child.labels?.[PARENT_AGENT_ID_LABEL] !== parentAgentId) {
        continue;
      }
      await this.runLifecycleMutation(child.id, async () => {
        const currentChild = await registry.get(child.id);
        if (
          !currentChild ||
          currentChild.archivedAt ||
          currentChild.labels?.[PARENT_AGENT_ID_LABEL] !== parentAgentId
        ) {
          return;
        }
        if (shouldDetachFromArchivedParent(parent, currentChild)) {
          const detached = await this.detachAgentUnlocked(currentChild.id);
          if (!detached.live) {
            this.dispatchStoredAgentState(detached.record);
          }
        } else if (this.agents.has(currentChild.id)) {
          await this.archiveAgentUnlocked(currentChild.id);
        } else {
          await this.archiveSnapshotUnlocked(currentChild.id, new Date().toISOString());
        }
      });
    }
    // Internal children never reach storage, so the scan above cannot see them.
    // They have no tab to keep open and no listing to detach into, so they
    // always archive with the parent.
    for (const child of Array.from(this.agents.values())) {
      if (!child.internal || getParentAgentIdFromLabels(child.labels) !== parentAgentId) {
        continue;
      }
      await this.runLifecycleMutation(child.id, async () => {
        const current = this.agents.get(child.id);
        if (!current || getParentAgentIdFromLabels(current.labels) !== parentAgentId) {
          return;
        }
        await this.archiveAgentUnlocked(current.id);
      });
    }
  }

  private async markRecordArchived(
    record: StoredAgentRecord,
    archivedAt = new Date().toISOString(),
  ): Promise<ArchivedStoredAgentRecord> {
    const archivedRecord = await this.persistArchivedRecord(record, {
      archivedAt,
      updatedAt: archivedAt,
    });

    if (this.agents.has(record.id)) {
      this.notifyAgentState(record.id);
    } else if (!archivedRecord.internal) {
      this.dispatchStoredAgentState(archivedRecord);
    }

    await this.fireAgentArchived(record.id);

    return archivedRecord;
  }

  private async persistArchivedRecord(
    record: StoredAgentRecord,
    options: { archivedAt: string; updatedAt?: string },
  ): Promise<ArchivedStoredAgentRecord> {
    const archivedRecord = buildArchivedAgentRecord(record, options);
    await this.requireRegistry().upsert(archivedRecord);
    if (!record.archivedAt && !record.internal) {
      this.pluginLifecycle?.emit("agent.archive.after", {
        agent: describeHookAgent(archivedRecord),
        archivedAt: archivedRecord.archivedAt,
      });
    }
    return archivedRecord;
  }

  private async fireAgentArchived(agentId: string): Promise<void> {
    const callback = this.onAgentArchived;
    if (!callback) {
      return;
    }
    try {
      await callback(agentId);
    } catch (error) {
      this.logger.warn({ err: error, agentId }, "onAgentArchived callback failed");
    }
  }

  private dispatchStoredAgentState(record: StoredAgentRecord): void {
    const updatedAt = new Date(record.updatedAt);
    const attention = extractAttention(record);
    this.dispatch({
      type: "agent_state",
      agent: {
        id: record.id,
        provider: record.provider,
        cwd: record.cwd,
        workspaceId: record.workspaceId,
        session: null,
        capabilities: STORED_AGENT_CAPABILITIES,
        config: buildStoredAgentConfig(record),
        runtimeInfo: record.runtimeInfo,
        lifecycle: "closed",
        createdAt: new Date(record.createdAt),
        updatedAt,
        availableModes: [],
        features: record.features,
        currentModeId: record.lastModeId ?? null,
        pendingPermissions: new Map(),
        bufferedPermissionResolutions: new Map(),
        inFlightPermissionResponses: new Set(),
        pendingReplacement: false,
        activeForegroundTurnId: null,
        activeTurnId: null,
        activeTurnStartedAt: null,
        awaitingModelSince: null,
        foregroundTurnWaiters: new Set(),
        finalizedForegroundTurnIds: new Set(),
        unsubscribeSession: null,
        persistence: record.persistence ?? null,
        historyPrimed: true,
        lastUserMessageAt: record.lastUserMessageAt ? new Date(record.lastUserMessageAt) : null,
        lastUsage: record.lastUsage,
        lastError: record.lastError ?? undefined,
        attention,
        internal: record.internal,
        background: record.background,
        labels: record.labels,
      },
    });
  }

  async setAgentMode(agentId: string, modeId: string): Promise<AgentProviderNotice | null> {
    const agent = await this.ensureInteractiveSession(agentId);
    const notice = (await agent.session.setMode(modeId)) ?? null;
    await this.drainSessionEvents(agentId);
    const currentMode = (await agent.session.getCurrentMode()) ?? modeId;
    agent.config.modeId = currentMode ?? undefined;
    agent.currentModeId = currentMode;
    // Update runtimeInfo to reflect the new mode
    if (agent.runtimeInfo) {
      agent.runtimeInfo = { ...agent.runtimeInfo, modeId: currentMode };
    }
    this.touchUpdatedAt(agent);
    this.emitState(agent);
    return notice;
  }

  async setAgentModel(agentId: string, modelId: string | null): Promise<void> {
    const agent = await this.ensureInteractiveSession(agentId);
    const normalizedModelId =
      typeof modelId === "string" && modelId.trim().length > 0 ? modelId : null;

    if (agent.session.setModel) {
      await agent.session.setModel(normalizedModelId);
    }
    await this.drainSessionEvents(agentId);

    agent.config.model = normalizedModelId ?? undefined;
    if (agent.runtimeInfo) {
      agent.runtimeInfo = { ...agent.runtimeInfo, model: normalizedModelId };
    }
    this.refreshSessionPersistence(agent);
    this.touchUpdatedAt(agent);
    this.emitState(agent);
  }

  /**
   * Turn Crew mode on or off. The `delegate` tool list belongs to the provider session, so the
   * session is marked stale and reopens before the chat's next turn; a running turn is left
   * alone. A provider can keep the system prompt its session started with (Claude Code does on
   * resume), so that turn also carries a note with the change: see `crewChangeNote`.
   */
  async setAgentCrew(agentId: string, enabled: boolean): Promise<void> {
    const agent = this.requireSessionAgent(agentId);
    if ((agent.config.crew === true) === enabled) return;
    if (enabled) agent.config.crew = true;
    else delete agent.config.crew;
    this.sessionOpenGenerations.delete(agentId);
    this.touchUpdatedAt(agent);
    this.emitState(agent);
  }

  async setAgentThinkingOption(
    agentId: string,
    thinkingOptionId: string | null,
  ): Promise<AgentProviderNotice | null> {
    const agent = await this.ensureInteractiveSession(agentId);
    const normalizedThinkingOptionId =
      typeof thinkingOptionId === "string" && thinkingOptionId.trim().length > 0
        ? thinkingOptionId
        : null;

    let notice: AgentProviderNotice | null = null;
    if (agent.session.setThinkingOption) {
      notice = (await agent.session.setThinkingOption(normalizedThinkingOptionId)) ?? null;
    }
    await this.drainSessionEvents(agentId);

    let effectiveThinkingOptionId = normalizedThinkingOptionId;
    const runtimeInfo = await agent.session.getRuntimeInfo();
    if (runtimeInfo.thinkingOptionId !== undefined) {
      effectiveThinkingOptionId = runtimeInfo.thinkingOptionId;
    }

    agent.config.thinkingOptionId = effectiveThinkingOptionId ?? undefined;
    if (agent.runtimeInfo) {
      agent.runtimeInfo = {
        ...agent.runtimeInfo,
        thinkingOptionId: effectiveThinkingOptionId,
      };
    }
    this.touchUpdatedAt(agent);
    this.emitState(agent);
    return notice;
  }

  async setAgentFeature(agentId: string, featureId: string, value: unknown): Promise<void> {
    const agent = await this.ensureInteractiveSession(agentId);

    if (!agent.session.setFeature) {
      throw new Error("Agent session does not support setting features");
    }

    await agent.session.setFeature(featureId, value);
    await this.drainSessionEvents(agentId);
    agent.config.featureValues = { ...agent.config.featureValues, [featureId]: value };
    this.touchUpdatedAt(agent);
    this.emitState(agent);
  }

  async setTitle(agentId: string, title: string): Promise<void> {
    const agent = this.requireAgent(agentId);
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      return;
    }
    if (
      this.agentsAwaitingInitialSnapshotPersist.has(agent.id) &&
      this.registry &&
      (await this.registry.get(agent.id)) === null
    ) {
      return;
    }
    this.touchUpdatedAt(agent);
    await this.persistSnapshot(agent, { title: normalizedTitle, provisionalTitle: false });
    this.emitState(agent, { persist: false });
  }

  async setLabels(agentId: string, labels: Record<string, string>): Promise<void> {
    await this.runLifecycleMutation(agentId, async () => {
      const agent = this.requireAgent(agentId);
      await this.writeLabels(agent.id, labels);
    });
  }

  /** Applies a label patch to a live or stored-only agent and publishes the change. */
  async patchLabels(agentId: string, patch: AgentLabelPatch): Promise<void> {
    await this.runLifecycleMutation(agentId, async () => {
      const result = await this.writeLabels(agentId, patch);
      if (!result.live && result.record && !result.record.internal) {
        this.dispatchStoredAgentState(result.record);
      }
    });
  }

  /**
   * A new turn ends the stop that `stop-cascade.ts` recorded: the agent drops its own markers,
   * and an agent whose Stop held subagents lets them go without resuming them.
   */
  private releaseStopMarkers(agent: ManagedAgent): void {
    const labels = agent.labels;
    if (!labels[STOPPED_BY_AGENT_ID_LABEL] && !labels[STOPPED_WITH_SUBAGENTS_LABEL]) {
      return;
    }
    const heldSubagents = Boolean(labels[STOPPED_WITH_SUBAGENTS_LABEL]);
    void (async () => {
      await this.patchLabels(agent.id, {
        [STOPPED_BY_AGENT_ID_LABEL]: null,
        [STOPPED_WITH_SUBAGENTS_LABEL]: null,
      });
      if (!heldSubagents) {
        return;
      }
      const held = new Set<string>();
      for (const live of this.agents.values()) {
        if (live.labels[STOPPED_BY_AGENT_ID_LABEL] === agent.id) held.add(live.id);
      }
      for (const record of (await this.registry?.listActive()) ?? []) {
        if (record.labels?.[STOPPED_BY_AGENT_ID_LABEL] === agent.id) held.add(record.id);
      }
      for (const subagentId of held) {
        await this.patchLabels(subagentId, { [STOPPED_BY_AGENT_ID_LABEL]: null });
      }
    })().catch((error: unknown) => {
      this.logger.warn({ err: error, agentId: agent.id }, "Failed to release stop markers");
    });
  }

  private async writeLabels(agentId: string, patch: AgentLabelPatch): Promise<WriteLabelsResult> {
    const liveAgent = this.agents.get(agentId);
    if (liveAgent) {
      liveAgent.labels = applyLabelPatch(liveAgent.labels, patch);
      this.touchUpdatedAt(liveAgent);
      await this.persistSnapshot(liveAgent);
      this.emitState(liveAgent, { persist: false });
      const record = this.registry ? await this.registry.get(agentId) : null;
      return { record, live: true };
    }

    const nextRecord = await this.writeStoredMetadata(agentId, { labels: patch });
    return { record: nextRecord, live: false };
  }

  private async writeStoredMetadata(
    agentId: string,
    patch: AgentMetadataPatch,
  ): Promise<StoredAgentRecord> {
    const registry = this.requireRegistry();
    const nextRecord = await registry.updateRecord(agentId, (record) => ({
      ...record,
      ...(patch.title ? { title: patch.title, provisionalTitle: undefined } : {}),
      ...(patch.labels ? { labels: applyLabelPatch(record.labels, patch.labels) } : {}),
      updatedAt: this.nextStoredUpdatedAt(record),
    }));
    if (!nextRecord) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    return nextRecord;
  }

  async detachAgent(agentId: string): Promise<{
    record: StoredAgentRecord;
    live: boolean;
    previousParentAgentId: string | null;
  }> {
    return this.runLifecycleMutation(agentId, () => this.detachAgentUnlocked(agentId));
  }

  private async detachAgentUnlocked(agentId: string): Promise<{
    record: StoredAgentRecord;
    live: boolean;
    previousParentAgentId: string | null;
  }> {
    const registry = this.requireRegistry();
    const liveAgent = this.agents.get(agentId);
    if (liveAgent) {
      const previousParentAgentId = getParentAgentIdFromLabels(liveAgent.labels);
      if (!previousParentAgentId) {
        await this.persistSnapshot(liveAgent);
        const record = await registry.get(agentId);
        if (!record) {
          throw new Error(`Agent not found in storage after detach: ${agentId}`);
        }
        return { record, live: true, previousParentAgentId: null };
      }

      await this.writeLabels(agentId, DETACHED_AGENT_LABEL_PATCH);
      await this.giveOwnChatWorkspace(agentId);
      const record = await registry.get(agentId);
      if (!record) {
        throw new Error(`Agent not found in storage after detach: ${agentId}`);
      }
      return { record, live: true, previousParentAgentId };
    }

    const record = await registry.get(agentId);
    if (!record) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    const previousParentAgentId = getParentAgentIdFromLabels(record.labels);
    if (!previousParentAgentId) {
      return { record, live: false, previousParentAgentId: null };
    }

    await this.writeLabels(agentId, DETACHED_AGENT_LABEL_PATCH);
    await this.giveOwnChatWorkspace(agentId);
    const detached = await registry.get(agentId);
    if (!detached) {
      throw new Error(`Agent not found in storage after detach: ${agentId}`);
    }
    return { record: detached, live: false, previousParentAgentId };
  }

  notifyAgentState(agentId: string): void {
    const agent = this.agents.get(agentId);
    if (!agent || agent.internal) {
      return;
    }
    this.touchUpdatedAt(agent);
    this.emitState(agent);
  }

  private notifyQueuedMessagesChanged(agentId: string): void {
    const agent = this.agents.get(agentId);
    if (agent) {
      if (agent.internal) return;
      this.touchUpdatedAt(agent);
      this.emitState(agent, { persist: false });
      return;
    }
    this.dispatch({ type: "agent_stored_state", agentId });
  }

  listQueuedMessages(agentId: string): QueuedAgentMessage[] {
    return this.queuedMessages.list(agentId);
  }

  async enqueueQueuedMessage(
    agentId: string,
    input: {
      id?: string;
      text: string;
      images?: readonly { data: string; mimeType: string }[];
      attachments?: readonly AgentAttachment[];
    },
  ): Promise<QueuedAgentMessage> {
    const prepared = prepareSentAttachments({
      attachments: input.attachments ?? [],
      images: input.images ?? [],
    });
    if (this.agentImages && prepared.blobs.size > 0) {
      for (const blob of prepared.blobs.values()) {
        await this.agentImages.put(agentId, { ...blob, origin: "user" });
      }
    }
    const record = buildQueuedAgentMessage({
      id: input.id,
      text: input.text,
      attachments: prepared.attachments,
      images: prepared.images,
    });
    const stored = this.queuedMessages.enqueue(agentId, record);
    this.notifyQueuedMessagesChanged(agentId);
    // If the active turn finished while image blobs were being written to disk, schedule an
    // immediate drain so the freshly queued message is never stranded on an idle agent.
    const current = this.agents.get(agentId);
    if (
      current &&
      current.lifecycle === "idle" &&
      current.activeForegroundTurnId === null &&
      !current.pendingReplacement &&
      current.pendingPermissions.size === 0 &&
      !this.hasInFlightRun(agentId)
    ) {
      this.scheduleQueuedMessageDrain(agentId);
    }
    return stored;
  }

  removeQueuedMessage(agentId: string, queuedMessageId: string): QueuedAgentMessage | null {
    const removed = this.queuedMessages.remove(agentId, queuedMessageId);
    if (removed) {
      this.notifyQueuedMessagesChanged(agentId);
    }
    return removed;
  }

  reorderQueuedMessages(agentId: string, orderedIds: readonly string[]): QueuedAgentMessage[] {
    const before = this.queuedMessages.list(agentId);
    const after = this.queuedMessages.reorder(agentId, orderedIds);
    const changed =
      before.length !== after.length || after.some((entry, idx) => entry.id !== before[idx]?.id);
    if (changed) {
      this.notifyQueuedMessagesChanged(agentId);
    }
    return after;
  }

  claimQueuedMessage(agentId: string, queuedMessageId: string): QueuedAgentMessage | null {
    return this.removeQueuedMessage(agentId, queuedMessageId);
  }

  claimNextQueuedMessage(agentId: string): QueuedAgentMessage | null {
    const claimed = this.queuedMessages.claimNext(agentId);
    if (claimed) {
      this.notifyQueuedMessagesChanged(agentId);
    }
    return claimed;
  }

  prependQueuedMessage(agentId: string, message: QueuedAgentMessage): void {
    this.queuedMessages.prepend(agentId, message);
    this.notifyQueuedMessagesChanged(agentId);
  }

  async hydrateQueuedMessageImages(
    agentId: string,
    refs?: readonly AgentImageRef[],
  ): Promise<Array<{ data: string; mimeType: string }>> {
    if (!refs?.length || !this.agentImages) return [];
    const hydrated: Array<{ data: string; mimeType: string }> = [];
    for (const ref of refs) {
      if (ref.unavailable) continue;
      const loaded = await this.agentImages.read(agentId, ref.imageId);
      if (!loaded) continue;
      hydrated.push({
        data: loaded.bytes.toString("base64"),
        mimeType: loaded.mimeType,
      });
    }
    return hydrated;
  }

  scheduleQueuedMessageDrain(agentId: string): void {
    if (!this.registry || this.queuedDrainInFlight.has(agentId)) return;
    if (this.queuedMessages.list(agentId).length === 0) return;
    this.queuedDrainInFlight.add(agentId);
    queueMicrotask(() => {
      let drainNext = false;
      void this.runQueuedMessageDrain(agentId)
        .then((shouldContinue) => {
          drainNext = shouldContinue;
          return undefined;
        })
        .finally(() => {
          this.queuedDrainInFlight.delete(agentId);
          if (drainNext) {
            this.scheduleQueuedMessageDrain(agentId);
          }
        });
    });
  }

  private async runQueuedMessageDrain(agentId: string): Promise<boolean> {
    if (!this.registry) return false;
    const storedRecord = await this.registry.get(agentId);
    if (storedRecord?.archivedAt) return false;
    const current = this.agents.get(agentId);
    if (
      current &&
      (current.lifecycle !== "idle" ||
        current.activeForegroundTurnId !== null ||
        current.pendingReplacement ||
        current.pendingPermissions.size > 0)
    ) {
      return false;
    }
    if (this.hasInFlightRun(agentId) || this.lifecycleMutationTails.has(agentId)) return false;
    const claimed = this.claimNextQueuedMessage(agentId);
    if (!claimed) return false;
    try {
      const images = await this.hydrateQueuedMessageImages(agentId, claimed.images);
      const prompt = buildAgentPrompt(claimed.text, images, claimed.attachments);
      const result = await sendPromptToAgent({
        agentManager: this,
        agentStorage: this.registry,
        agentId,
        prompt,
        messageId: claimed.id,
        unarchive: false,
        replaceRunning: false,
        clearPendingPermissions: false,
        logger: this.logger,
      });
      // Out-of-band commands (e.g. `/goal pause`) do not start a turn or emit `turn_completed`,
      // so continue draining any remaining queued messages immediately.
      return result.disposition === "out_of_band" && this.queuedMessages.list(agentId).length > 0;
    } catch (error) {
      if (error instanceof AgentBusyError) {
        this.logger.debug(
          { agentId, queuedMessageId: claimed.id },
          "Agent became busy during queued message drain; restoring to front of queue",
        );
      } else {
        this.logger.warn(
          { err: error, agentId, queuedMessageId: claimed.id },
          "Failed to auto-drain queued message; restoring to front of queue",
        );
      }
      this.prependQueuedMessage(agentId, claimed);
      return false;
    }
  }

  async clearAgentAttention(agentId: string): Promise<void> {
    const agent = this.requireAgent(agentId);
    if (agent.attention.requiresAttention) {
      agent.attention = { requiresAttention: false };
      await this.persistSnapshot(agent);
      this.emitState(agent, { persist: false });
    }
  }

  async markAgentUnread(agentId: string): Promise<void> {
    const liveAgent = this.agents.get(agentId);
    if (liveAgent) {
      const attentionReason = unreadAttentionReason(liveAgent.lifecycle);
      const hasPendingPermissions = liveAgent.pendingPermissions.size > 0;
      const canMarkUnread =
        attentionReason && !liveAgent.attention.requiresAttention && !hasPendingPermissions;
      if (!canMarkUnread) {
        throw new Error(`Agent is no longer settled and read: ${agentId}`);
      }
      liveAgent.attention = {
        requiresAttention: true,
        attentionReason,
        attentionTimestamp: new Date(),
      };
      await this.persistSnapshot(liveAgent);
      this.emitState(liveAgent, { persist: false });
      return;
    }

    const registry = this.requireRegistry();
    const record = await registry.get(agentId);
    const attentionReason = record?.lastStatus ? unreadAttentionReason(record.lastStatus) : null;
    const canMarkUnread =
      record && !record.internal && !record.archivedAt && !record.requiresAttention;
    if (!canMarkUnread || !attentionReason) {
      throw new Error(`Agent is no longer settled and read: ${agentId}`);
    }
    const updatedAt = this.nextStoredUpdatedAt(record);
    const nextRecord: StoredAgentRecord = {
      ...record,
      updatedAt,
      requiresAttention: true,
      attentionReason,
      attentionTimestamp: updatedAt,
    };
    await registry.upsert(nextRecord);
    this.dispatchStoredAgentState(nextRecord);
  }

  async archiveSnapshot(agentId: string, archivedAt: string): Promise<StoredAgentRecord> {
    return this.runLifecycleMutation(agentId, () =>
      this.archiveSnapshotUnlocked(agentId, archivedAt),
    );
  }

  private async archiveSnapshotUnlocked(
    agentId: string,
    archivedAt: string,
  ): Promise<StoredAgentRecord> {
    const registry = this.requireRegistry();
    // A stored-only archive can have waited behind a persisted resume. Reuse the
    // live archive transition so its newly acquired runtime is closed as well.
    if (this.agents.has(agentId)) {
      await this.archiveAgentUnlocked(agentId, archivedAt);
      const archivedRecord = await registry.get(agentId);
      if (!archivedRecord) throw new Error(`Agent not found: ${agentId}`);
      return archivedRecord;
    }

    const record = await registry.get(agentId);
    if (!record) {
      throw new Error(`Agent not found: ${agentId}`);
    }

    const nextRecord = await this.persistArchivedRecord(record, { archivedAt });

    await this.syncNativeArchiveState(record.provider, record.persistence, "archive");

    this.discardRetainedAgentState(agentId);
    await this.removeHandoffTranscript(agentId);
    if (!nextRecord.internal) this.dispatchStoredAgentState(nextRecord);

    await this.fireAgentArchived(agentId);
    await this.cascadeArchiveChildren(record);

    return nextRecord;
  }

  async unarchiveSnapshot(
    agentId: string,
    updates?: { workspaceId?: string; labels?: AgentLabelPatch },
  ): Promise<boolean> {
    return this.runLifecycleMutation(agentId, () =>
      this.unarchiveSnapshotUnlocked(agentId, updates),
    );
  }

  private async unarchiveSnapshotUnlocked(
    agentId: string,
    updates?: { workspaceId?: string; labels?: AgentLabelPatch },
  ): Promise<boolean> {
    const registry = this.requireRegistry();
    const record = await registry.get(agentId);
    if (!record || !record.archivedAt) {
      return false;
    }

    // Close and native restore share the lifecycle lane with persisted resume.
    // No new history or interactive runtime can acquire the writer between them.
    if (this.agents.has(agentId)) await this.closeAgentRuntime(agentId);
    await this.syncNativeArchiveState(record.provider, record.persistence, "restore");

    const nextRecord: StoredAgentRecord = {
      ...record,
      ...(updates?.workspaceId ? { workspaceId: updates.workspaceId } : {}),
      ...(updates?.labels ? { labels: applyLabelPatch(record.labels, updates.labels) } : {}),
      archivedAt: null,
      updatedAt: new Date().toISOString(),
    };
    await registry.upsert(nextRecord);

    if (this.getAgent(agentId)) {
      this.notifyAgentState(agentId);
    } else if (!nextRecord.internal) {
      // Same publication archiveSnapshot makes, so a stored-only agent reappears for every client.
      this.dispatchStoredAgentState(nextRecord);
    }
    return true;
  }

  async unarchiveSnapshotByHandle(handle: AgentPersistenceHandle): Promise<void> {
    const registry = this.requireRegistry();
    // Restoring an archived provider session is an explicit recovery operation.
    const records = await registry.listAll();
    const matched = records.find(
      (record) =>
        record.persistence?.provider === handle.provider &&
        record.persistence?.sessionId === handle.sessionId,
    );
    if (!matched) {
      return;
    }

    await this.unarchiveSnapshot(matched.id);
  }

  async updateAgentMetadata(
    agentId: string,
    updates: {
      title?: string;
      labels?: Record<string, string>;
    },
  ): Promise<void> {
    await this.runLifecycleMutation(agentId, () =>
      this.updateAgentMetadataUnlocked(agentId, updates),
    );
  }

  private async updateAgentMetadataUnlocked(
    agentId: string,
    updates: {
      title?: string;
      labels?: Record<string, string>;
    },
  ): Promise<void> {
    const liveAgent = this.getAgent(agentId);
    const requestedParent = updates.labels?.[PARENT_AGENT_ID_LABEL];
    if (requestedParent !== undefined) {
      const labels = liveAgent?.labels ?? (await this.registry?.get(agentId))?.labels;
      if (labels?.[PARENT_AGENT_ID_LABEL] !== requestedParent) {
        throw new Error("An agent's parent is set when it is created and cannot be changed");
      }
    }
    if (liveAgent) {
      if (updates.title) {
        await this.setTitle(agentId, updates.title);
      }
      if (updates.labels) {
        await this.writeLabels(agentId, updates.labels);
      }
      return;
    }

    await this.writeStoredMetadata(agentId, updates);
  }

  private async runLifecycleMutation<T>(agentId: string, mutation: () => Promise<T>): Promise<T> {
    // Parent cascade classifies a child inside the same lane used by label
    // writes, so a received ownership update cannot be overtaken.
    const previous = this.lifecycleMutationTails.get(agentId) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(mutation);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.lifecycleMutationTails.set(agentId, tail);
    void tail.finally(() => {
      if (this.lifecycleMutationTails.get(agentId) === tail) {
        this.lifecycleMutationTails.delete(agentId);
      }
    });
    return result;
  }

  async runAgent(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): Promise<AgentRunResult> {
    const events = this.streamAgent(agentId, prompt, options);
    const timeline: AgentTimelineItem[] = [];
    let finalText = "";
    let usage: AgentUsage | undefined;
    let canceled = false;

    for await (const event of events) {
      if (event.type === "timeline") {
        timeline.push(event.item);
      } else if (event.type === "turn_completed") {
        usage = event.usage;
      } else if (event.type === "turn_failed") {
        throw new Error(this.formatTurnFailedMessage(event));
      } else if (event.type === "turn_canceled") {
        canceled = true;
      }
    }

    finalText = this.getLastAssistantMessageFromTimeline(timeline) ?? "";

    const agent = this.requireAgent(agentId);
    const sessionId = agent.persistence?.sessionId;
    if (!sessionId) {
      throw new Error(`Agent ${agentId} has no persistence.sessionId after run completed`);
    }
    return {
      sessionId,
      finalText,
      usage,
      timeline,
      canceled,
    };
  }

  /**
   * Try to run a prompt out-of-band — i.e. without allocating a foreground turn
   * and without canceling any active turn. Returns true when the session
   * accepted the prompt as a side-effect command (e.g. /goal pause). Events
   * emitted by the handler flow through dispatchStream so they persist and
   * broadcast like normal timeline events.
   */
  async tryRunOutOfBand(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): Promise<boolean> {
    if (this.collectingRuntimes.has(agentId) || !this.agents.has(agentId)) {
      await this.waitForAgentClose(agentId);
      await ensureAgentLoaded(agentId, {
        agentManager: this,
        agentStorage: this.requireRegistry(),
        logger: this.logger,
      });
    }
    const agent = await this.ensureInteractiveSession(agentId);
    // Providers parse slash commands from the raw text, so a command another agent sent
    // must reach them without its sender envelope.
    const agentMessage = typeof prompt === "string" ? parseAgentMessage(prompt) : null;
    const handler = agent.session.tryHandleOutOfBand?.(
      agentMessage?.source ? agentMessage.text : prompt,
    );
    if (!handler) {
      return false;
    }
    this.touchUpdatedAt(agent);
    if (options?.clientMessageId) {
      this.recordSubmittedPrompt(agent, prompt, options.clientMessageId, "accepted");
      this.emitState(agent);
    }
    const dispatch = (event: AgentStreamEvent): void => {
      // Persist timeline items so they show up in fetchAgentTimeline; broadcast
      // for live subscribers. Other event types are broadcast only.
      if (event.type === "timeline") {
        this.touchUpdatedAt(agent);
        const row = this.recordTimeline(agent.id, event.item);
        this.dispatchStream(agent.id, event, {
          seq: row.seq,
          epoch: this.timelineStore.getEpoch(agent.id),
          timestamp: row.timestamp,
        });
        return;
      }
      this.dispatchStream(agent.id, event, { timestamp: new Date().toISOString() });
    };
    void this.runForegroundMutation(agentId, async () => {
      try {
        await handler.run({ emit: dispatch });
      } catch (error) {
        const text = error instanceof Error ? error.message : "Out-of-band command failed";
        dispatch({
          type: "timeline",
          provider: agent.provider,
          item: { type: "assistant_message", text: `[Error] ${text}` },
        });
      }
    });
    return true;
  }

  async appendTimelineItem(
    agentId: string,
    item: AgentTimelineItem,
    options?: { carried?: boolean },
  ): Promise<{ seq: number; epoch: string }> {
    const agent = this.requireAgent(agentId);
    this.touchUpdatedAt(agent);
    const row = this.recordTimeline(agentId, item, options);
    if (agent.lifecycle !== "running" && !this.hasInFlightRun(agentId)) {
      this.timelineArchive?.markTurnClosed(agentId, timelineSessionKey(agent.persistence));
    }
    this.dispatchStream(
      agentId,
      {
        type: "timeline",
        item,
        provider: agent.provider,
      },
      {
        seq: row.seq,
        epoch: this.timelineStore.getEpoch(agentId),
        timestamp: row.timestamp,
      },
    );
    await this.persistSnapshot(agent);
    return { seq: row.seq, epoch: this.timelineStore.getEpoch(agentId) };
  }

  async emitLiveTimelineItem(agentId: string, item: AgentTimelineItem): Promise<void> {
    const agent = this.requireAgent(agentId);
    this.touchUpdatedAt(agent);
    this.dispatchStream(agentId, {
      type: "timeline",
      item,
      provider: agent.provider,
    });
  }

  private async waitForPendingHandoffSummary(
    agent: ActiveManagedAgent,
    pendingRun: PendingForegroundRun,
  ): Promise<void> {
    const agentId = agent.id;
    if (!agent.pendingProviderContext || !this.handoff.controller.isSummarising(agentId)) return;
    // The switch is done; only this prompt waits, and only until the summary's deadline.
    const waitAbort = new AbortController();
    this.summaryWaitAborts.set(agentId, waitAbort);
    agent.handoffSummarising = true;
    this.emitState(agent, { persist: false });
    try {
      await this.handoff.controller.waitForSummary(agentId, waitAbort.signal);
    } finally {
      if (this.summaryWaitAborts.get(agentId) === waitAbort) {
        this.summaryWaitAborts.delete(agentId);
      }
      agent.handoffSummarising = false;
      if (this.agents.get(agentId) === agent) {
        this.emitState(agent, { persist: false });
      }
    }
    if (pendingRun.settled || waitAbort.signal.aborted) {
      throw new Error(`Agent ${agentId} run was canceled before its turn started`);
    }
  }

  private async startPendingForegroundTurn(params: {
    agent: ActiveManagedAgent;
    agentId: string;
    pendingRun: PendingForegroundRun;
    prompt: AgentPromptInput;
    options?: AgentRunOptions;
  }): Promise<string> {
    const { agent, agentId, pendingRun, prompt, options } = params;
    this.handoff.refresher.cancel(agentId);
    let deliveryFrozen = false;
    try {
      await this.waitForPendingHandoffSummary(agent, pendingRun);
      if (agent.pendingProviderContext) {
        this.handoff.controller.freezeDelivery(agentId);
        deliveryFrozen = true;
      }
      const carriedContext = agent.pendingProviderContext;
      const crewNote = crewChangeNote(agent.config);
      const turnPrompt = carriedContext ? withCarriedContext(prompt, carriedContext) : prompt;
      const result = await withLaunchAgent(agentId, () =>
        agent.session.startTurn(
          crewNote ? withLeadingNote(turnPrompt, crewNote) : turnPrompt,
          options,
        ),
      );
      if (pendingRun.settled) {
        throw new Error(`Agent ${agentId} run was canceled before its turn started`);
      }
      if (crewNote) {
        // The provider accepted the turn that carried it. A rejected start keeps it owed.
        if (agent.config.crew) agent.config.crewTold = true;
        else delete agent.config.crewTold;
        this.persistSnapshot(agent).catch((error) =>
          this.logger.warn({ err: error, agentId }, "Failed to persist the Crew mode note"),
        );
      }
      if (carriedContext) {
        // The provider accepted the turn that carried it. A rejected start keeps it owed.
        agent.pendingProviderContext = null;
        deliveryFrozen = false;
        this.logger.info(
          {
            agentId,
            provider: agent.provider,
            turnId: result.turnId,
            chars: carriedContext.length,
          },
          "agent.provider_switch.context_delivered",
        );
        const handoff = this.handoff.controller.delivered(agentId, carriedContext);
        await this.appendTimelineItem(
          agentId,
          {
            type: "notification",
            level: "info",
            message: describeHandoff(handoff),
            handoff,
          },
          { carried: true },
        );
      }
      return result.turnId;
    } catch (error) {
      if (deliveryFrozen) {
        this.handoff.controller.unfreezeDelivery(agentId);
      }
      if (pendingRun.settled) {
        throw error;
      }
      if (isStaleProviderSessionError(error)) {
        this.runs.settleForegroundStart(pendingRun, { status: "failed", error: error.message });
        agent.pendingReplacement = false;
        if (!agent.activeForegroundTurnId) agent.lifecycle = "idle";
        this.runs.settleForegroundRun(agentId, pendingRun.token);
        throw error;
      }
      agent.pendingReplacement = false;
      const errorMsg = error instanceof Error ? error.message : "Failed to start turn";
      this.runs.settleForegroundStart(pendingRun, { status: "failed", error: errorMsg });
      try {
        // A terminal rejection belongs after the submitted prompt even though no provider turn exists.
        if (options?.clientMessageId) {
          this.recordSubmittedPrompt(agent, prompt, options.clientMessageId, "rejected", {
            messageId: options.clientMessageId,
          });
        }
        await this.handleStreamEvent(agent, {
          type: "turn_failed",
          provider: agent.provider,
          error: errorMsg,
        });
        this.finalizeForegroundTurn(agent);
      } finally {
        // A steer waiting on this start is released only once the run is cleared.
        this.runs.settleForegroundRun(agentId, pendingRun.token);
      }
      throw error;
    }
  }

  private async ensureInteractiveSession(agentId: string): Promise<ActiveManagedAgent> {
    const agent = this.requireSessionAgent(agentId);
    if (this.historySessions.has(agent.session)) {
      await this.trackAgentRegistrationOperation(
        this.runLifecycleMutation(agentId, async () => {
          const record = await this.registry?.get(agentId);
          if (record?.archivedAt) throw new Error(`Agent is archived: ${agentId}`);
          const current = this.requireSessionAgent(agentId);
          if (this.historySessions.has(current.session)) {
            // Recheck inside the lane: another prompt may already have upgraded it.
            // Reload validates the directory before releasing readable history.
            await this.reloadAgentSessionInternal(agentId, "history_session_upgrade");
          }
        }),
      );
    }
    return this.requireSessionAgent(agentId);
  }

  private async *streamAfterHistoryLoad(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): AsyncGenerator<AgentStreamEvent> {
    await this.ensureInteractiveSession(agentId);
    yield* this.streamAgent(agentId, prompt, options);
  }

  private async *streamAfterRuntimeCollection(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): AsyncGenerator<AgentStreamEvent> {
    await this.waitForAgentClose(agentId);
    await ensureAgentLoaded(agentId, {
      agentManager: this,
      agentStorage: this.requireRegistry(),
      logger: this.logger,
    });
    yield* this.streamAgent(agentId, prompt, options);
  }

  private async *streamAfterLifecycleMutation(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): AsyncGenerator<AgentStreamEvent> {
    await this.lifecycleMutationTails.get(agentId)?.catch(() => undefined);
    yield* this.streamAgent(agentId, prompt, options);
  }

  streamAgent(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): AsyncGenerator<AgentStreamEvent> {
    if (this.lifecycleMutationTails.has(agentId))
      return this.streamAfterLifecycleMutation(agentId, prompt, options);
    if (this.collectingRuntimes.has(agentId) || (!this.agents.has(agentId) && this.registry))
      return this.streamAfterRuntimeCollection(agentId, prompt, options);
    const existingAgent = this.requireSessionAgent(agentId);
    if (this.historySessions.has(existingAgent.session))
      return this.streamAfterHistoryLoad(agentId, prompt, options);
    this.logger.trace(
      {
        agentId,
        provider: existingAgent.provider,
        sessionId: existingAgent.persistence?.sessionId ?? undefined,
        turnId: existingAgent.activeForegroundTurnId ?? undefined,
        lifecycle: existingAgent.lifecycle,
        activeForegroundTurnId: existingAgent.activeForegroundTurnId,
        hasTrackedRun: this.runs.hasRun(agentId),
        promptType: typeof prompt === "string" ? "string" : "structured",
        hasRunOptions: Boolean(options),
      },
      "agent.manager.stream.request",
    );
    if (existingAgent.activeForegroundTurnId || this.runs.hasRun(agentId)) {
      this.logger.trace(
        {
          agentId,
          provider: existingAgent.provider,
          sessionId: existingAgent.persistence?.sessionId ?? undefined,
          turnId: existingAgent.activeForegroundTurnId ?? undefined,
          lifecycle: existingAgent.lifecycle,
          hasTrackedRun: this.runs.hasRun(agentId),
        },
        "agent.manager.stream.reject",
      );
      throw new Error(`Agent ${agentId} already has an active run`);
    }

    const agent = existingAgent;
    const isReplacement = agent.pendingReplacement;
    agent.lastError = undefined;

    const pendingRun = this.runs.createPendingRun(agentId);

    const streamForwarder = async function* streamForwarder(this: AgentManager) {
      let turnId: string;
      let turnStream: ReturnType<AgentRunState["createTurnStream"]> | null = null;
      turnId = await this.startPendingForegroundTurn({
        agent,
        agentId,
        pendingRun,
        prompt,
        options,
      });

      if (isReplacement) {
        agent.pendingReplacement = false;
      }
      const turnStartedAt = new Date();
      this.runs.settleForegroundStart(pendingRun, { status: "started", turnId });
      agent.activeForegroundTurnId = turnId;
      this.openActiveTurn(agent, turnId, turnStartedAt);
      agent.attention = { requiresAttention: false };
      agent.lifecycle = "running";
      this.touchUpdatedAt(agent);
      this.releaseStopMarkers(agent);
      // AgentManager owns the accepted-turn boundary. Publish liveness before the canonical
      // prompt so clients can retire optimistic activity without painting an idle frame.
      // The provider's duplicate start for this turn is suppressed at the ingestion boundary.
      this.dispatchStream(
        agent.id,
        { type: "turn_started", provider: agent.provider, turnId },
        { timestamp: turnStartedAt.toISOString() },
      );
      const stagedSubmittedPromptEcho = options?.clientMessageId
        ? pendingRun.stagedEvents.find(
            (event): event is Extract<AgentStreamEvent, { type: "timeline" }> =>
              event.type === "timeline" &&
              event.item.type === "user_message" &&
              event.item.clientMessageId === options.clientMessageId,
          )
        : undefined;
      captureInitialChatContext(agent, prompt);
      if (options?.clientMessageId) {
        this.recordSubmittedPrompt(agent, prompt, options.clientMessageId, "accepted", {
          messageId: options.clientMessageId,
          turnId,
          providerMessageId:
            stagedSubmittedPromptEcho?.item.type === "user_message"
              ? stagedSubmittedPromptEcho.item.messageId
              : undefined,
        });
      }
      for (const stagedEvent of pendingRun.stagedEvents.splice(0)) {
        const isAcceptedTurnStart =
          stagedEvent.type === "turn_started" && getAgentStreamEventTurnId(stagedEvent) === turnId;
        if (isAcceptedTurnStart || stagedEvent === stagedSubmittedPromptEcho) {
          continue;
        }
        this.enqueueSessionEvent(agent.id, stagedEvent);
      }
      this.emitState(agent);
      this.logger.trace(
        {
          agentId,
          provider: agent.provider,
          sessionId: agent.persistence?.sessionId ?? undefined,
          turnId,
          lifecycle: agent.lifecycle,
          activeForegroundTurnId: agent.activeForegroundTurnId,
        },
        "agent.manager.stream.start",
      );

      turnStream = this.runs.createTurnStream(turnId);
      this.runs.addWaiter(agent, turnStream.waiter);

      try {
        const acceptedTurnStartedEvent: AgentStreamEvent = {
          type: "turn_started",
          provider: agent.provider,
          turnId,
        };
        yield acceptedTurnStartedEvent;
        for await (const event of turnStream.events(isTurnTerminalEvent)) {
          yield event;
        }
      } finally {
        if (turnStream) {
          this.runs.deleteWaiter(agent, turnStream.waiter);
        }
        this.runs.settleForegroundRun(agentId, pendingRun.token);
        if (!agent.activeForegroundTurnId) {
          await this.refreshRuntimeInfo(agent);
        }
      }
    }.call(this);

    return streamForwarder;
  }

  private finalizeForegroundTurn(agent: ActiveManagedAgent, turnId?: string): void {
    const mutableAgent = agent;
    if (turnId) {
      this.runs.rememberFinalizedTurn(mutableAgent, turnId);
    }
    mutableAgent.activeForegroundTurnId = null;
    this.applyActiveTurnTerminal(mutableAgent, turnId);
    const terminalError = mutableAgent.lastError;
    const shouldHoldBusyForReplacement = mutableAgent.pendingReplacement && !terminalError;
    let nextLifecycle: "running" | "error" | "idle";
    if (shouldHoldBusyForReplacement) {
      nextLifecycle = "running";
    } else if (terminalError) {
      nextLifecycle = "error";
    } else {
      nextLifecycle = "idle";
    }
    mutableAgent.lifecycle = nextLifecycle;
    const persistenceHandle =
      mutableAgent.session.describePersistence() ??
      (mutableAgent.runtimeInfo?.sessionId
        ? { provider: mutableAgent.provider, sessionId: mutableAgent.runtimeInfo.sessionId }
        : null);
    if (persistenceHandle) {
      mutableAgent.persistence = normalizePersistenceForConfig(
        persistenceHandle,
        mutableAgent.config,
      );
    }
    this.logger.trace(
      {
        agentId: agent.id,
        provider: agent.provider,
        sessionId: mutableAgent.persistence?.sessionId ?? undefined,
        turnId,
        lifecycle: mutableAgent.lifecycle,
        terminalError,
        pendingReplacement: mutableAgent.pendingReplacement,
      },
      "agent.manager.finalize",
    );
    if (!shouldHoldBusyForReplacement) {
      this.touchUpdatedAt(mutableAgent);
      this.emitState(mutableAgent);
    }
    const readyToDrain = this.completedTurnReadyToDrain.delete(agent.id);
    if (
      readyToDrain &&
      nextLifecycle === "idle" &&
      !shouldHoldBusyForReplacement &&
      mutableAgent.pendingPermissions.size === 0
    ) {
      this.scheduleQueuedMessageDrain(agent.id);
    }
  }

  private openActiveTurn(agent: ActiveManagedAgent, turnId: string, startedAt: Date): void {
    agent.activeTurnId = turnId;
    agent.activeTurnStartedAt = startedAt;
    agent.awaitingModelSince = null;
  }

  private applyActiveTurnTerminal(
    agent: ActiveManagedAgent,
    turnId?: string,
    fromHistory = false,
  ): ActiveTurnTerminalDisposition {
    if (fromHistory) return "stale";
    if (!agent.activeTurnId) return "untracked";
    if (turnId && agent.activeTurnId !== turnId) return "stale";
    agent.activeTurnId = null;
    agent.activeTurnStartedAt = null;
    agent.awaitingModelSince = null;
    // A turn can create a PR, push, or merge on the forge without touching anything a local
    // watcher sees, so every provider's turn end re-reads the checkout and forge.
    this.onWorkspaceStateMayHaveChanged?.({ cwd: agent.cwd });
    return "closed_current";
  }

  private recoverIdleAfterFailedReplace(agentId: string): void {
    const latest = this.agents.get(agentId);
    if (!latest) return;
    latest.pendingReplacement = false;
    if (
      latest.lifecycle === "running" &&
      !latest.activeForegroundTurnId &&
      !latest.activeTurnId &&
      !this.runs.hasRun(agentId)
    ) {
      const nextLifecycle: ManagedAgent["lifecycle"] = latest.lastError ? "error" : "idle";
      (latest as { lifecycle: ManagedAgent["lifecycle"] }).lifecycle = nextLifecycle;
      this.touchUpdatedAt(latest);
      this.emitState(latest);
    }
  }

  async replaceAgentRun(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): Promise<AsyncGenerator<AgentStreamEvent>> {
    const snapshot = this.requireAgent(agentId);
    if (
      snapshot.lifecycle !== "running" &&
      !snapshot.activeForegroundTurnId &&
      !this.runs.hasRun(agentId)
    ) {
      return this.streamAgent(agentId, prompt, options);
    }

    const agent = this.requireSessionAgent(agentId);
    agent.pendingReplacement = true;
    agent.lifecycle = "running";
    this.touchUpdatedAt(agent);
    this.emitState(agent);

    try {
      await this.cancelAgentRunBefore(agentId, "replace");
      return this.streamAgent(agentId, prompt, options);
    } catch (error) {
      this.recoverIdleAfterFailedReplace(agentId);
      throw error;
    }
  }

  async steerAgentRun(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentSteerOptions,
  ): Promise<SteerResult> {
    const agent = this.requireSessionAgent(agentId);
    const expectedTurnId = agent.activeForegroundTurnId ?? agent.activeTurnId;
    if (!expectedTurnId || !agent.session.steerActiveTurn) {
      return { status: "unavailable" };
    }
    const result = await this.runSteerAdmission(agent, expectedTurnId, async () => {
      const admission = await agent.session.steerActiveTurn!(prompt, {
        ...options,
        expectedTurnId,
      });
      if (admission.status === "accepted") {
        await this.recordAcceptedSteer(
          agent,
          prompt,
          options?.clientMessageId,
          expectedTurnId,
          admission.providerMessageId,
        );
      }
      return admission;
    });
    // An unavailable answer is only safe to fall back from while this admission
    // still owns the active turn. Never let an A admission replace a later B.
    if (result.status === "unavailable" && agent.activeTurnId !== expectedTurnId) {
      throw new Error("Active turn changed before steering could be delivered");
    }
    return result;
  }

  async steerOrReplaceActiveTurn(
    agentId: string,
    prompt: AgentPromptInput,
    options?: AgentSteerOptions,
  ): Promise<ActiveTurnSteerDispatchResult> {
    // A turn that is still starting has no id to steer yet. Replacing it would drop its
    // prompt, so wait until it is accepted (or fails) and steer the turn it became.
    await this.runs.waitForForegroundStart(agentId);
    const agent = this.requireSessionAgent(agentId);
    const expectedTurnId = agent.activeForegroundTurnId ?? agent.activeTurnId;
    if (!expectedTurnId) {
      return { status: "inactive" };
    }

    let result: SteerResult = { status: "unavailable" };
    if (agent.session.steerActiveTurn) {
      const admitted = await this.runForegroundMutation(agent.id, async () => {
        await this.drainSessionEvents(agent.id);
        this.agentStreamCoalescer.flushFor(agent.id);
        if (agent.activeTurnId === null) {
          return { status: "inactive" as const };
        }
        this.assertSteerAdmissionOwnsTurn(agent, expectedTurnId);
        const barrier: SteerEventBarrier = { events: [] };
        this.steerEventBarriers.set(agent.id, barrier);
        try {
          const admission = await agent.session.steerActiveTurn!(prompt, {
            ...options,
            expectedTurnId,
          });
          if (admission.status === "accepted") {
            await this.recordAcceptedSteer(
              agent,
              prompt,
              options?.clientMessageId,
              expectedTurnId,
              admission.providerMessageId,
            );
          }
          return admission;
        } finally {
          if (this.steerEventBarriers.get(agent.id) === barrier) {
            this.steerEventBarriers.delete(agent.id);
          }
          for (const event of barrier.events) {
            this.enqueueSessionEvent(agent.id, event);
          }
          await this.drainSessionEvents(agent.id);
        }
      });
      if (admitted.status === "inactive") {
        return { status: "inactive" };
      }
      result = admitted;
    }
    if (result.status === "accepted") {
      return { status: "steered" };
    }

    // If the active turn finished cleanly while steering was being admitted, let the caller start
    // a normal turn on the now-idle agent instead of throwing a turn-changed error.
    if (agent.activeTurnId === null) {
      return { status: "inactive" };
    }

    // Providers without autonomous steering keep their existing dispatch behavior. The shared
    // admission may recognize the turn, but only an accepted steer can own it without replacement.
    if (agent.activeForegroundTurnId === null && agent.activeTurnId === expectedTurnId) {
      return { status: "inactive" };
    }

    await this.beforeSteerUnavailableFallback?.({ agentId, expectedTurnId });
    if (agent.activeTurnId === null) {
      return { status: "inactive" };
    }
    this.assertSteerAdmissionOwnsTurn(agent, expectedTurnId);
    return {
      status: "replaced",
      iterator: await this.replaceAdmittedForegroundTurn(
        agent,
        expectedTurnId,
        prompt,
        stripSteerOptions(options),
      ),
    };
  }

  private assertSteerAdmissionOwnsTurn(agent: ActiveManagedAgent, expectedTurnId: string): void {
    if (agent.activeTurnId !== expectedTurnId) {
      throw new Error("Active turn changed before steering could be delivered");
    }
  }

  private async runSteerAdmission<T>(
    agent: ActiveManagedAgent,
    expectedTurnId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.runForegroundMutation(agent.id, async () => {
      await this.drainSessionEvents(agent.id);
      this.agentStreamCoalescer.flushFor(agent.id);
      this.assertSteerAdmissionOwnsTurn(agent, expectedTurnId);
      const barrier: SteerEventBarrier = { events: [] };
      this.steerEventBarriers.set(agent.id, barrier);
      try {
        return await operation();
      } finally {
        if (this.steerEventBarriers.get(agent.id) === barrier) {
          this.steerEventBarriers.delete(agent.id);
        }
        for (const event of barrier.events) {
          this.enqueueSessionEvent(agent.id, event);
        }
        await this.drainSessionEvents(agent.id);
      }
    });
  }

  private async runForegroundMutation<T>(agentId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.foregroundMutationTails.get(agentId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(operation);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.foregroundMutationTails.set(agentId, tail);
    try {
      return await run;
    } finally {
      if (this.foregroundMutationTails.get(agentId) === tail) {
        this.foregroundMutationTails.delete(agentId);
      }
    }
  }

  private async replaceAdmittedForegroundTurn(
    agent: ActiveManagedAgent,
    expectedTurnId: string,
    prompt: AgentPromptInput,
    options?: AgentRunOptions,
  ): Promise<AsyncGenerator<AgentStreamEvent>> {
    this.assertSteerAdmissionOwnsTurn(agent, expectedTurnId);
    agent.pendingReplacement = true;
    agent.lifecycle = "running";
    this.touchUpdatedAt(agent);
    this.emitState(agent);

    try {
      await this.cancelAgentRunBefore(agent.id, "replace");
      return this.streamAgent(agent.id, prompt, options);
    } catch (error) {
      this.recoverIdleAfterFailedReplace(agent.id);
      throw error;
    }
  }

  private async recordAcceptedSteer(
    agent: ActiveManagedAgent,
    prompt: AgentPromptInput,
    clientMessageId: string | undefined,
    expectedTurnId: string,
    providerMessageId: string | undefined,
  ): Promise<void> {
    if (!clientMessageId) {
      return;
    }
    this.recordSubmittedPrompt(agent, prompt, clientMessageId, "accepted", {
      messageId: clientMessageId,
      turnId: expectedTurnId,
      ...(providerMessageId ? { providerMessageId } : {}),
    });
    this.emitState(agent);
  }

  async waitForAgentRunStart(agentId: string, options?: WaitForAgentStartOptions): Promise<void> {
    const snapshot = this.getAgent(agentId);
    if (!snapshot) {
      throw new Error(`Agent ${agentId} not found`);
    }

    const pendingRun = this.runs.getPendingRun(agentId);
    if (
      (snapshot.lifecycle === "running" || pendingRun?.start.status === "started") &&
      !snapshot.pendingReplacement
    ) {
      return;
    }

    if (!snapshot.activeForegroundTurnId && !pendingRun && !snapshot.pendingReplacement) {
      throw new Error(`Agent ${agentId} has no pending run`);
    }

    if (options?.signal?.aborted) {
      throw createAbortError(options.signal, "wait_for_agent_start aborted");
    }

    await new Promise<void>((resolvePromise, reject) => {
      if (options?.signal?.aborted) {
        reject(createAbortError(options.signal, "wait_for_agent_start aborted"));
        return;
      }

      let unsubscribe: (() => void) | null = null;
      let abortHandler: (() => void) | null = null;

      const cleanup = () => {
        if (unsubscribe) {
          try {
            unsubscribe();
          } catch {
            // ignore cleanup errors
          }
          unsubscribe = null;
        }
        if (abortHandler && options?.signal) {
          try {
            options.signal.removeEventListener("abort", abortHandler);
          } catch {
            // ignore cleanup errors
          }
          abortHandler = null;
        }
      };

      const finishOk = () => {
        cleanup();
        resolvePromise();
      };

      const finishErr = (error: unknown) => {
        cleanup();
        reject(error);
      };

      if (options?.signal) {
        abortHandler = () =>
          finishErr(createAbortError(options.signal, "wait_for_agent_start aborted"));
        options.signal.addEventListener("abort", abortHandler, { once: true });
      }

      const checkCurrentState = () => {
        const current = this.getAgent(agentId);
        if (!current) {
          finishErr(new Error(`Agent ${agentId} not found`));
          return true;
        }

        const currentPendingRun = this.runs.getPendingRun(agentId);
        if (
          (current.lifecycle === "running" || currentPendingRun?.start.status === "started") &&
          !current.pendingReplacement
        ) {
          finishOk();
          return true;
        }

        if (currentPendingRun?.start.status === "failed") {
          finishErr(new Error(currentPendingRun.start.error));
          return true;
        }

        if (current.lifecycle === "error" && !currentPendingRun) {
          finishErr(new Error(current.lastError ?? `Agent ${agentId} failed to start`));
          return true;
        }

        if (!currentPendingRun && !current.activeForegroundTurnId && !current.pendingReplacement) {
          finishErr(new Error(`Agent ${agentId} run finished before starting`));
          return true;
        }

        return false;
      };

      unsubscribe = this.subscribe(
        (event) => {
          if (event.type !== "agent_state" || event.agent.id !== agentId) {
            return;
          }
          checkCurrentState();
        },
        { agentId, replayState: false },
      );

      checkCurrentState();
    });
  }

  async respondToPermission(
    agentId: string,
    requestId: string,
    response: AgentPermissionResponse,
  ): Promise<AgentPermissionResult | void> {
    const agent = this.requireAgent(agentId);
    if (agent.inFlightPermissionResponses.has(requestId)) {
      throw new Error("A response to this permission request is already being submitted");
    }
    agent.inFlightPermissionResponses.add(requestId);

    try {
      const result = await agent.session.respondToPermission(requestId, response);
      agent.pendingPermissions.delete(requestId);

      try {
        await this.refreshSessionState(agent);
      } catch {
        // Ignore refresh errors - state sync after permission approval is best effort.
      }

      this.touchUpdatedAt(agent);
      await this.persistSnapshot(agent);
      this.emitState(agent);

      const bufferedResolution = agent.bufferedPermissionResolutions.get(requestId);
      if (bufferedResolution) {
        agent.bufferedPermissionResolutions.delete(requestId);
        this.dispatchStream(agent.id, bufferedResolution, { timestamp: new Date().toISOString() });
      }

      return result;
    } finally {
      agent.inFlightPermissionResponses.delete(requestId);
      agent.bufferedPermissionResolutions.delete(requestId);
    }
  }

  async cancelAgentRun(agentId: string): Promise<AgentRunCancellationResult> {
    return this.runForegroundMutation(agentId, () => this.cancelAgentRunNow(agentId));
  }

  private async cancelAgentRunNow(agentId: string): Promise<AgentRunCancellationResult> {
    const agent = this.requireSessionAgent(agentId);
    const existingRun = this.runs.getRun(agentId);
    // Do NOT synthesize a phantom autonomous run when `lifecycle === "running"` is only being held
    // by `pendingReplacement` after the real turn already completed concurrently.
    const canTrackAutonomous =
      !existingRun &&
      agent.lifecycle === "running" &&
      (!agent.pendingReplacement ||
        agent.activeForegroundTurnId !== null ||
        agent.activeTurnId !== null);
    const run =
      existingRun ?? (canTrackAutonomous ? this.runs.trackAutonomousRun(agentId, null) : null);
    if (!run) {
      return { status: "not_running" };
    }

    this.summaryWaitAborts.get(agentId)?.abort();
    const interruptAcknowledged = await this.interruptSession(agent.session, agentId);
    const settlement = await this.waitWithTimeout({
      operation: run.settledPromise,
      timeoutMs: interruptAcknowledged
        ? INTERRUPT_SESSION_TIMEOUT_MS
        : this.rescueTimeouts.interruptSessionMs,
    });

    if (!interruptAcknowledged) {
      return { status: settlement === "completed" ? "settled" : "refused" };
    }

    const runTurnId = this.runs.getTurnId(agentId);
    if (settlement === "timed_out" && runTurnId) {
      this.logger.warn(
        { agentId, turnId: runTurnId, kind: run.kind },
        "cancelAgentRun: acknowledged turn still active after timeout, force-canceling",
      );
      await this.dispatchSessionEvent(agent, {
        type: "turn_canceled",
        provider: agent.provider,
        reason: "interrupted",
        turnId: runTurnId,
      });
      await run.settledPromise;
    } else if (settlement === "timed_out" && run.kind === "foreground") {
      this.logger.warn(
        { agentId, kind: run.kind },
        "cancelAgentRun: acknowledged pending turn still active after timeout, clearing it",
      );
      this.runs.settleForegroundRun(agentId, run.token);
      if (!agent.pendingReplacement) {
        this.markTurnInterrupted(agent);
        agent.lifecycle = "idle";
        this.touchUpdatedAt(agent);
        this.emitState(agent);
      }
    } else if (settlement === "timed_out" && run.kind === "autonomous") {
      this.logger.warn(
        { agentId, kind: run.kind },
        "cancelAgentRun: acknowledged turn still active after timeout, force-canceling",
      );
      await this.dispatchSessionEvent(agent, {
        type: "turn_canceled",
        provider: agent.provider,
        reason: "interrupted",
      });
    }

    if (agent.pendingPermissions.size > 0) {
      this.resolvePendingPermissionsForAgent(agent, agent.provider, undefined, "Interrupted");
      this.touchUpdatedAt(agent);
      this.emitState(agent);
    }
    return { status: "settled" };
  }

  private async cancelAgentRunBefore(
    agentId: string,
    action: "reload" | "replace" | "rewind" | "switch",
  ): Promise<void> {
    const result = await this.cancelAgentRun(agentId);
    if (result.status === "refused") {
      throw new AgentRunCancellationError(agentId, action);
    }
  }

  private async interruptSession(session: AgentSession, agentId: string): Promise<boolean> {
    try {
      const result = await this.waitWithTimeout({
        operation: session.interrupt(),
        timeoutMs: this.rescueTimeouts.interruptSessionMs,
        onLateError: (error) => {
          this.logger.warn(
            { err: error, agentId },
            "Session interrupt failed after timeout during cancel",
          );
        },
      });

      if (result === "timed_out") {
        this.logger.warn(
          { agentId, timeoutMs: this.rescueTimeouts.interruptSessionMs },
          "Timed out interrupting session during cancel",
        );
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error({ err: error, agentId }, "Failed to interrupt session");
      return false;
    }
  }

  getPendingPermissions(agentId: string): AgentPermissionRequest[] {
    const agent = this.requireSessionAgent(agentId);
    return Array.from(agent.pendingPermissions.values());
  }

  private peekPendingPermission(agent: ManagedAgent): AgentPermissionRequest | null {
    const iterator = agent.pendingPermissions.values().next();
    return iterator.done ? null : iterator.value;
  }

  /**
   * Hydrates the runtime timeline from provider history. No-ops if already hydrated.
   */
  async hydrateTimelineFromProvider(
    agentId: string,
    options?: HydrateTimelineOptions,
  ): Promise<void> {
    const agent = this.requireSessionAgent(agentId);
    await this.hydrateTimelineFromLegacyProviderHistory(agent, options);
  }

  async rewind(agentId: string, messageId: string, mode: RewindMode): Promise<void> {
    let agent = this.requireSessionAgent(agentId);
    if (this.historySessions.has(agent.session)) {
      agent = await this.ensureInteractiveSession(agentId);
    }
    // An interactive session must acquire its rewind lock without yielding.

    const submittedRow = this.timelineStore
      .getRows(agentId)
      .find(
        (row) =>
          row.item.type === "user_message" &&
          row.item.messageId === messageId &&
          row.item.clientMessageId === messageId,
      );
    if (submittedRow && !submittedRow.providerMessageId) {
      throw new Error("Cannot rewind before the provider acknowledges the submitted prompt");
    }
    this.assertRewindTargetBelongsToCurrentProvider(agentId, messageId);
    const providerMessageId = submittedRow?.providerMessageId ?? messageId;

    if (this.hasInFlightRun(agentId)) {
      await this.cancelAgentRunBefore(agentId, "rewind");
    }

    const lock = this.runs.createPendingRun(agentId);
    try {
      this.logger.info(
        { agentId, provider: agent.provider, messageId, mode },
        "agent.rewind.start",
      );
      await invokeRewindCapability(agent.session, { messageId: providerMessageId, mode });
      if (mode !== "files") {
        await this.hydrateTimelineFromProvider(agentId, {
          force: true,
          broadcast: true,
          broadcastTimeline: false,
        });
        this.dispatch({
          type: "timeline_replacement",
          agentId,
          epoch: this.timelineStore.getEpoch(agentId),
        });
      }
      // Rewind stages provider events under the run lock; publish its final state directly.
      this.refreshSessionPersistence(agent);
      await this.refreshSessionState(agent, { emit: false });
      await this.persistSnapshot(agent);
      this.emitState(agent, { persist: false });
      this.logger.info(
        { agentId, provider: agent.provider, messageId, mode },
        "agent.rewind.complete",
      );
    } catch (error) {
      // Native rewind can commit a fork before history refresh fails. Recovery
      // must resume that latest handle rather than the abandoned conversation.
      this.refreshSessionPersistence(agent);
      await this.persistSnapshot(agent);
      this.logger.warn(
        { err: error, agentId, provider: agent.provider, messageId, mode },
        "agent.rewind.failed",
      );
      throw error;
    } finally {
      this.runs.settleForegroundRun(agentId, lock.token);
    }
  }

  /** The current provider session has no checkpoint for a turn another provider ran. */
  private assertRewindTargetBelongsToCurrentProvider(agentId: string, messageId: string): void {
    const rows = this.timelineStore.getRows(agentId);
    const lastSwitch = rows.findLast((row) => isProviderSwitchTimelineItem(row.item));
    if (!lastSwitch) return;
    const target = rows.find(
      (row) =>
        (row.item.type === "user_message" || row.item.type === "assistant_message") &&
        row.item.messageId === messageId,
    );
    if (target && target.seq < lastSwitch.seq) {
      throw new Error("Cannot rewind to a message from before this chat switched providers");
    }
  }

  async deleteAgentState(
    agentId: string,
    options?: { keepCarriedTimeline?: boolean },
  ): Promise<void> {
    this.discardRetainedAgentState(agentId);
    this.timelineArchive?.deleteAgent(agentId, { keepCarried: options?.keepCarriedTimeline });
    if (!options?.keepCarriedTimeline) {
      await this.removeHandoffTranscript(agentId);
      await this.sentAttachments?.delete(agentId);
      await this.agentImages?.delete(agentId);
      this.queuedMessages.deleteAgent(agentId);
      this.completedTurnReadyToDrain.delete(agentId);
    }
  }

  async readAgentImage(
    agentId: string,
    imageId: string,
  ): Promise<{ mimeType: string; bytes: Buffer } | null> {
    return (await this.agentImages?.read(agentId, imageId)) ?? null;
  }

  /**
   * Swaps the images a provider reported for refs into the agent's image store. An item whose
   * images all fail to store is dropped, and each failure is logged.
   */
  private async storeProviderImages(
    agentId: string,
    item: AgentTimelineItem,
  ): Promise<AgentTimelineItem | null> {
    if (item.type !== "provider_images") return item;
    const store = this.agentImages;
    const images: AgentImageRef[] = [];
    for (const source of item.images) {
      try {
        const ref = store ? await storeProviderImage(store, agentId, source) : null;
        if (ref) images.push(ref);
      } catch (error) {
        this.logger.warn({ err: error, agentId }, "Failed to store agent image");
      }
    }
    return images.length > 0
      ? { type: "assistant_images", images, ...(item.callId ? { callId: item.callId } : {}) }
      : null;
  }

  /**
   * Applies a provider subagent event. A subagent's images go into the PARENT agent's image
   * store, so the panel fetches them with the parent agent id; `provider_images` itself is not an
   * item a client accepts.
   */
  private async applyProviderSubagentEvent(
    agentId: string,
    event: Extract<AgentStreamEvent, { type: "provider_subagent" }>,
  ): Promise<ReturnType<ProviderSubagentStore["apply"]> | null> {
    // Provider subagent state is rebuilt from the provider's history, so a chat that has any
    // does not open from its stored timeline.
    this.timelineArchive?.markProviderSubagents(agentId);
    let input = event.event;
    if (input.type === "timeline" && input.item.type === "provider_images") {
      const item = await this.storeProviderImages(agentId, input.item);
      if (!item) return null;
      input = { ...input, item };
    }
    return this.providerSubagents.apply(agentId, event.provider, input);
  }

  /**
   * Finishes replayed provider history: stores the images it reported, and gives user messages
   * back the pills and screenshots they were sent with and the text the user typed. Provider
   * history keeps only the prompt text, attachment bodies included.
   */
  private async completeHistoryEvents(
    agentId: string,
    events: Array<{ item: AgentTimelineItem }>,
    options: { fresh: boolean },
  ): Promise<void> {
    for (let index = 0; index < events.length; index += 1) {
      const event = events[index]!;
      if (event.item.type !== "provider_images") continue;
      const stored = await this.storeProviderImages(agentId, event.item);
      if (stored) event.item = stored;
      else events.splice(index--, 1);
    }
    if (!this.sentAttachments) return;
    let joiner = options.fresh ? undefined : this.sentJoiners.get(agentId);
    if (!joiner) {
      try {
        joiner = new SentAttachmentJoiner(await this.sentAttachments.load(agentId));
      } catch (error) {
        this.logger.error({ err: error, agentId }, "Failed to load sent attachments");
        return;
      }
      this.sentJoiners.set(agentId, joiner);
    }
    for (const event of events) {
      const { item } = event;
      if (item.type !== "user_message") continue;
      const record = joiner.match(item);
      if (!record) continue;
      event.item = {
        ...item,
        text: record.text,
        ...(record.attachments.length > 0 ? { attachments: record.attachments } : {}),
        ...(record.images.length > 0 ? { images: record.images } : {}),
      };
    }
  }

  private rememberSentAttachments(
    agentId: string,
    record: { clientMessageId: string; text: string },
    prepared: ReturnType<typeof prepareSentAttachments>,
  ): void {
    const store = this.sentAttachments;
    if (!store) return;
    void (async () => {
      for (const [, blob] of prepared.blobs) {
        await this.agentImages?.put(agentId, { ...blob, origin: "user" });
      }
      await store.append(agentId, {
        ...record,
        attachments: prepared.attachments,
        images: prepared.images,
      });
    })().catch((error) => {
      this.logger.warn({ err: error, agentId }, "Failed to store sent attachments");
    });
  }

  private rememberProviderMessageId(
    agentId: string,
    clientMessageId: string,
    providerMessageId: string,
  ): void {
    void this.sentAttachments
      ?.setProviderMessageId(agentId, clientMessageId, providerMessageId)
      .catch((error) => {
        this.logger.warn({ err: error, agentId }, "Failed to record sent message provider id");
      });
  }

  notifyAgentRemoved(agent: Pick<StoredAgentRecord, "id" | "workspaceId" | "internal">): void {
    this.dispatch({
      type: "agent_removed",
      agentId: agent.id,
      workspaceId: agent.workspaceId,
      internal: agent.internal === true,
    });
  }

  /** The chat's display title, or null when it has none yet. */
  async getAgentTitle(agentId: string): Promise<string | null> {
    const agent = this.agents.get(agentId);
    const record = await this.registry?.get(agentId);
    return record?.title?.trim() || agent?.config.title?.trim() || null;
  }

  async getLastAssistantMessage(agentId: string): Promise<string | null> {
    if (!this.timelineStore.has(agentId)) return null;
    return this.getLastAssistantMessageFromTimeline(this.timelineStore.getItems(agentId));
  }

  private getLastAssistantMessageFromTimeline(
    timeline: readonly AgentTimelineItem[],
  ): string | null {
    // Collect the last contiguous assistant messages (Claude streams chunks)
    const chunks: string[] = [];
    for (let i = timeline.length - 1; i >= 0; i--) {
      const item = timeline[i];
      if (item.type !== "assistant_message") {
        if (chunks.length) break;
        continue;
      }
      chunks.push(item.text);
    }
    return chunks.length ? chunks.toReversed().join("") : null;
  }

  async waitForAgentEvent(
    agentId: string,
    options?: WaitForAgentOptions,
  ): Promise<WaitForAgentResult> {
    const snapshot = this.getAgent(agentId);
    if (!snapshot) {
      throw new Error(`Agent ${agentId} not found`);
    }

    const pendingForegroundRun = this.runs.getPendingRun(agentId);
    const hasForegroundTurn =
      Boolean(snapshot.activeForegroundTurnId) || Boolean(pendingForegroundRun);

    const immediatePermission = this.peekPendingPermission(snapshot);
    if (immediatePermission) {
      return {
        status: snapshot.lifecycle,
        permission: immediatePermission,
        lastMessage: await this.getLastAssistantMessage(agentId),
      };
    }

    const initialStatus = snapshot.lifecycle;
    const initialBusy = isAgentBusy(initialStatus) || hasForegroundTurn;
    const waitForActive = options?.waitForActive ?? false;
    if (!waitForActive && !initialBusy) {
      return {
        status: initialStatus,
        permission: null,
        lastMessage: await this.getLastAssistantMessage(agentId),
      };
    }
    if (waitForActive && !initialBusy && !hasForegroundTurn) {
      return {
        status: initialStatus,
        permission: null,
        lastMessage: await this.getLastAssistantMessage(agentId),
      };
    }

    if (options?.signal?.aborted) {
      throw createAbortError(options.signal, "wait_for_agent aborted");
    }

    return await new Promise<WaitForAgentResult>((resolvePromise, reject) => {
      // Bug #1 Fix: Check abort signal AGAIN inside Promise constructor
      // to avoid race condition between pre-Promise check and abort listener registration
      if (options?.signal?.aborted) {
        reject(createAbortError(options.signal, "wait_for_agent aborted"));
        return;
      }

      let currentStatus: AgentLifecycleStatus = initialStatus;
      let hasStarted =
        isAgentBusy(initialStatus) ||
        Boolean(snapshot.activeForegroundTurnId) ||
        pendingForegroundRun?.start.status === "started";
      let terminalStatusOverride: AgentLifecycleStatus | null = null;
      let finished = false;

      // Bug #3 Fix: Declare unsubscribe and abortHandler upfront so cleanup can reference them
      let unsubscribe: (() => void) | null = null;
      let abortHandler: (() => void) | null = null;

      const cleanup = () => {
        // Clean up subscription
        if (unsubscribe) {
          try {
            unsubscribe();
          } catch {
            // ignore cleanup errors
          }
          unsubscribe = null;
        }

        // Clean up abort listener
        if (abortHandler && options?.signal) {
          try {
            options.signal.removeEventListener("abort", abortHandler);
          } catch {
            // ignore cleanup errors
          }
          abortHandler = null;
        }
      };

      const finish = (permission: AgentPermissionRequest | null) => {
        if (finished) {
          return;
        }
        finished = true;
        cleanup();
        void this.getLastAssistantMessage(agentId)
          .then((lastMessage) => {
            resolvePromise({
              status: currentStatus,
              permission,
              lastMessage,
            });
            return;
          })
          .catch(reject);
      };

      // Bug #3 Fix: Set up abort handler BEFORE subscription
      // to ensure cleanup handlers exist before callback can fire
      if (options?.signal) {
        abortHandler = () => {
          cleanup();
          reject(createAbortError(options.signal, "wait_for_agent aborted"));
        };
        options.signal.addEventListener("abort", abortHandler, { once: true });
      }

      // Bug #3 Fix: Now subscribe with cleanup handlers already in place
      // This prevents race condition if callback fires synchronously with replayState: true
      unsubscribe = this.subscribe(
        (event) => {
          if (event.type === "agent_state") {
            currentStatus = event.agent.lifecycle;
            const pending = this.peekPendingPermission(event.agent);
            if (pending) {
              finish(pending);
              return;
            }
            if (isAgentBusy(event.agent.lifecycle)) {
              hasStarted = true;
              return;
            }
            if (!waitForActive || hasStarted) {
              if (terminalStatusOverride) {
                currentStatus = terminalStatusOverride;
              }
              finish(null);
            }
            return;
          }

          if (event.type === "agent_stream") {
            if (event.event.type === "permission_requested") {
              finish(event.event.request);
              return;
            }
            if (event.event.type === "turn_failed") {
              hasStarted = true;
              terminalStatusOverride = "error";
              return;
            }
            if (event.event.type === "turn_completed") {
              hasStarted = true;
            }
            if (event.event.type === "turn_canceled") {
              hasStarted = true;
            }
          }
        },
        { agentId, replayState: true },
      );
    });
  }

  private async registerSession(
    session: AgentSession,
    config: AgentSessionConfig,
    agentId: string,
    options?: {
      createdAt?: Date;
      updatedAt?: Date;
      lastUserMessageAt?: Date | null;
      labels?: Record<string, string>;
      timeline?: AgentTimelineItem[];
      timelineRows?: AgentTimelineRow[];
      timelineNextSeq?: number;
      persistence?: AgentPersistenceHandle;
      historyPrimed?: boolean;
      /** The replay of an imported session, recorded before the agent is published. */
      importedHistory?: AgentStreamEvent[];
      lastUsage?: AgentUsage;
      lastError?: string;
      attention?: AttentionState;
      /**
       * Bringing a known agent back, rather than starting a new one. Its timestamps and
       * attention come from what was already recorded, and installing the session is not
       * activity in it.
       */
      restoring?: boolean;
      initialTitle?: string | null;
      initialTitleProvisional?: boolean;
      publishWhenReady?: boolean;
      workspaceId?: string;
      background?: boolean;
      launchEnv?: Record<string, string>;
      /** Omit to keep what the stored record owes the provider. */
      pendingProviderContext?: string | null;
      initialChatContext?: string;
    },
  ): Promise<ManagedAgent> {
    let managed: ActiveManagedAgent | undefined;
    try {
      this.assertAcceptingAgentRegistrations();
      const resolvedAgentId = validateAgentId(agentId, "registerSession");
      if (this.agents.has(resolvedAgentId)) {
        throw new Error(`Agent with id ${resolvedAgentId} already exists`);
      }
      const now = new Date();
      const pendingProviderContext = await this.resolvePendingProviderContext(
        resolvedAgentId,
        options?.pendingProviderContext,
      );
      const { timelineHasRows } = this.initializeAgentTimelineForRegister({
        agentId: resolvedAgentId,
        now,
        internal: config.internal === true,
        options,
      });

      managed = this.buildManagedAgentForRegister({
        resolvedAgentId,
        session,
        config,
        now,
        timelineHasRows,
        background: options?.background === true,
        options,
      });
      managed.pendingProviderContext = pendingProviderContext;

      // Read history before publishing the agent: a provider failure must leave the
      // session unregistered so the registration catch closes it.
      const startupHistory: AgentStreamEvent[] = [];
      if (session.initialTimeline?.length && !managed.historyPrimed) {
        for await (const event of session.streamHistory()) {
          startupHistory.push(event);
        }
      }

      this.assertAcceptingAgentRegistrations();
      this.agents.set(resolvedAgentId, managed);
      // Initialize previousStatus to track transitions
      this.previousStatuses.set(resolvedAgentId, managed.lifecycle);
      await this.recordRegistrationHistory(managed, options?.importedHistory, startupHistory);
      await this.refreshRuntimeInfo(managed, { emit: false });
      this.assertAgentRegistrationActive(managed);
      await this.persistInitialSnapshot(
        managed,
        options?.initialTitle,
        options?.initialTitleProvisional,
      );
      this.assertAgentRegistrationActive(managed);
      if (!options?.publishWhenReady) {
        this.emitState(managed, { persist: false });
      }

      await this.refreshSessionState(managed, { emit: false });
      this.assertAgentRegistrationActive(managed);
      managed.lifecycle = "idle";
      // Stamping now over a restored timestamp rewrote the workspace's "last used" in the
      // sidebar every time a chat was reopened, because workspace `statusEnteredAt` is
      // re-derived from persisted agent `updatedAt` on every daemon start.
      if (!options?.restoring) {
        this.touchUpdatedAt(managed);
      }
      await this.persistSnapshot(managed);
      this.assertAgentRegistrationActive(managed);
      this.emitState(managed, { persist: false });
      this.subscribeToSession(managed);
      await this.drainSessionEvents(managed.id);
      this.assertAgentRegistrationActive(managed);
      return { ...managed };
    } catch (error) {
      if (managed && this.agents.get(managed.id) === managed) {
        managed.unsubscribeSession?.();
        managed.unsubscribeSession = null;
        this.agents.delete(managed.id);
        this.previousStatuses.delete(managed.id);
      }
      await this.closeUnregisteredSession(session);
      throw error;
    }
  }

  /** Record the history a session arrives with before its agent is published. */
  private async recordRegistrationHistory(
    managed: ActiveManagedAgent,
    importedHistory: AgentStreamEvent[] | undefined,
    startupHistory: AgentStreamEvent[],
  ): Promise<void> {
    if (importedHistory) {
      await this.primeTimelineFromLegacyProviderHistory(managed, false, importedHistory);
    }
    const initialTimeline = managed.session.initialTimeline;
    if (!initialTimeline?.length) return;
    if (!managed.historyPrimed) {
      // Legacy/imported chats need their existing history before startup rows.
      await this.primeTimelineFromLegacyProviderHistory(managed, false, startupHistory);
    } else {
      for (const entry of buildImportedTimelineRows(initialTimeline)) {
        this.recordTimeline(managed.id, entry.item, { timestamp: entry.timestamp });
      }
    }
    this.refreshSessionPersistence(managed);
  }

  private async resolvePendingProviderContext(
    agentId: string,
    explicit: string | null | undefined,
  ): Promise<string | null> {
    if (explicit !== undefined) return explicit;
    const record = await this.registry?.get(agentId);
    return record?.pendingProviderContext ?? null;
  }

  private assertAcceptingAgentRegistrations(): void {
    if (!this.acceptingAgentRegistrations) {
      throw new AgentManagerShuttingDownError();
    }
  }

  private assertAgentRegistrationActive(agent: ActiveManagedAgent): void {
    if (!this.acceptingAgentRegistrations || this.agents.get(agent.id) !== agent) {
      throw new AgentManagerShuttingDownError();
    }
  }

  private async closeUnregisteredSession(session: AgentSession): Promise<void> {
    try {
      await session.close();
    } catch (error) {
      this.logger.warn({ err: error }, "Failed to close unregistered agent session");
    }
  }

  private async requireExternalMcpSupport(
    session: AgentSession,
    launchConfig: AgentSessionConfig,
    launchContext: AgentLaunchContext,
  ): Promise<void> {
    if (
      Object.keys(stripInternalPimiMcpServer(launchConfig).mcpServers ?? {}).length === 0 ||
      session.capabilities.supportsMcpServers === true
    ) {
      return;
    }
    await this.closeUnregisteredSession(session);
    throw this.unsupportedMcpError(launchConfig, launchContext);
  }

  private unsupportedMcpError(config: AgentSessionConfig, context: AgentLaunchContext): Error {
    const owners = [...new Set(Object.values(context.mcpServerOwners ?? {}))];
    const source = owners.length ? ` (plugin ${owners.join(", ")})` : "";
    return new Error(`Provider '${config.provider}' does not support MCP servers${source}`);
  }

  private tryReopenStoredCarriedTimeline(
    agentId: string,
    sessionKey: string | null,
    now: Date,
  ): { timelineHasRows: boolean } | null {
    const archive = this.timelineArchive;
    if (!archive) return null;
    const opened = archive.openFromStore(agentId, { sessionKey });
    if (!("agent" in opened)) return null;
    const tail = archive.readTail(agentId);
    this.timelineStore.initialize(agentId, {
      rows: tail.rows,
      epoch: opened.agent.epoch,
      timestamp: now.toISOString(),
    });
    this.timelineStore.setOlderAvailable(agentId, tail.hasOlder);
    return { timelineHasRows: tail.rows.length > 0 };
  }

  private initializeAgentTimelineForRegister(params: {
    agentId: string;
    now: Date;
    internal: boolean;
    options:
      | {
          timeline?: AgentTimelineItem[];
          timelineRows?: AgentTimelineRow[];
          timelineNextSeq?: number;
          persistence?: AgentPersistenceHandle;
          historyPrimed?: boolean;
          restoring?: boolean;
          createdAt?: Date;
          updatedAt?: Date;
        }
      | undefined;
  }): { timelineHasRows: boolean } {
    const { agentId, now, options } = params;
    const timelineAlreadyPrimed = this.timelineStore.has(agentId);
    const explicitTimelineSeed = buildExplicitTimelineSeedForRegister(now, options);
    const archive = params.internal ? undefined : this.timelineArchive;
    const sessionKey = timelineSessionKey(options?.persistence);

    if (
      !explicitTimelineSeed &&
      !timelineAlreadyPrimed &&
      options?.restoring &&
      options?.historyPrimed
    ) {
      const reopened = this.tryReopenStoredCarriedTimeline(agentId, sessionKey, now);
      if (reopened) return reopened;
    }

    if (explicitTimelineSeed || !timelineAlreadyPrimed) {
      this.timelineStore.initialize(
        agentId,
        explicitTimelineSeed ?? { timestamp: now.toISOString() },
      );
    }
    if (archive && !timelineAlreadyPrimed) {
      this.bindArchiveTimelineForRegister({
        archive,
        agentId,
        sessionKey,
        explicitTimelineSeed: explicitTimelineSeed !== null,
        timelineRows: options?.timelineRows,
        historyPrimed: options?.historyPrimed === true,
      });
    }
    return { timelineHasRows: timelineAlreadyPrimed };
  }

  private bindArchiveTimelineForRegister(input: {
    archive: SqliteTimelineStore;
    agentId: string;
    sessionKey: string | null;
    explicitTimelineSeed: boolean;
    timelineRows?: AgentTimelineRow[];
    historyPrimed: boolean;
  }): void {
    const { archive, agentId, sessionKey } = input;
    // A fresh in-memory timeline gets a stored copy only once it has a known origin: a chat
    // born here (complete from its first row), an import (a prime replaces it on the next open)
    // or, for a resumed chat, the open or prime that follows registration.
    archive.unbind(agentId);
    const epoch = this.timelineStore.getEpoch(agentId);
    if (input.explicitTimelineSeed) {
      archive.replace(agentId, { epoch, sessionKey, complete: false });
      for (const row of input.timelineRows ?? this.timelineStore.getRows(agentId)) {
        archive.put(agentId, row);
      }
      return;
    }
    if (input.historyPrimed) {
      archive.replace(agentId, { epoch, sessionKey, complete: true });
    }
    this.seedCarriedRows(agentId);
  }

  /** Rows a chat kept from providers it switched away from come back before any provider rows. */
  private seedCarriedRows(agentId: string): void {
    const archive = this.timelineArchive;
    if (!archive) return;
    if (archive.getBoundEpoch(agentId)) {
      const tail = archive.readTail(agentId);
      if (tail.rows.length === 0) return;
      this.timelineStore.initialize(agentId, {
        rows: tail.rows,
        epoch: this.timelineStore.getEpoch(agentId),
      });
      this.timelineStore.setOlderAvailable(agentId, tail.hasOlder);
      return;
    }
    const rows = archive.readCarriedRows(agentId);
    if (rows.length === 0) return;
    this.timelineStore.initialize(agentId, {
      rows,
      epoch: this.timelineStore.getEpoch(agentId),
    });
  }

  private buildManagedAgentForRegister(params: {
    resolvedAgentId: string;
    session: AgentSession;
    config: AgentSessionConfig;
    now: Date;
    timelineHasRows: boolean;
    background: boolean;
    options:
      | {
          createdAt?: Date;
          updatedAt?: Date;
          lastUserMessageAt?: Date | null;
          labels?: Record<string, string>;
          historyPrimed?: boolean;
          lastUsage?: AgentUsage;
          lastError?: string;
          attention?: AttentionState;
          persistence?: AgentPersistenceHandle;
          workspaceId?: string;
          launchEnv?: Record<string, string>;
          initialChatContext?: string;
        }
      | undefined;
  }): ActiveManagedAgent {
    const { resolvedAgentId, session, config, now, timelineHasRows, options = {} } = params;
    return {
      id: resolvedAgentId,
      provider: config.provider,
      cwd: config.cwd,
      workspaceId: options.workspaceId,
      launchEnv: options.launchEnv,
      initialChatContext: options.initialChatContext,
      session,
      capabilities: session.capabilities,
      config,
      runtimeInfo: undefined,
      lifecycle: "initializing",
      createdAt: options.createdAt ?? now,
      updatedAt: options.updatedAt ?? now,
      availableModes: [],
      currentModeId: null,
      pendingPermissions: new Map<string, AgentPermissionRequest>(),
      bufferedPermissionResolutions: new Map(),
      inFlightPermissionResponses: new Set(),
      pendingReplacement: false,
      activeForegroundTurnId: null,
      activeTurnId: null,
      activeTurnStartedAt: null,
      awaitingModelSince: null,
      foregroundTurnWaiters: new Set<ForegroundTurnWaiter>(),
      finalizedForegroundTurnIds: new Set<string>(),
      unsubscribeSession: null,
      persistence: normalizePersistenceForConfig(
        options.persistence ?? session.describePersistence(),
        config,
      ),
      historyPrimed: options.historyPrimed ?? timelineHasRows,
      lastUserMessageAt: options.lastUserMessageAt ?? null,
      lastUsage: options.lastUsage,
      lastError: options.lastError,
      attention: resolveInitialAttention(options.attention),
      internal: config.internal ?? false,
      background: params.background,
      labels: options.labels ?? {},
    } as ActiveManagedAgent;
  }

  private prepareAgentForClosure(
    agent: LiveManagedAgent,
    cancelReason: string,
  ): ManagedAgentClosed {
    this.agentStreamCoalescer.flushAndDiscard(agent.id);
    if (agent.lifecycle === "running" || this.hasInFlightRun(agent.id)) {
      this.markTurnInterrupted(agent);
    }
    this.agents.delete(agent.id);
    this.previousStatuses.delete(agent.id);
    if (agent.unsubscribeSession) {
      agent.unsubscribeSession();
      agent.unsubscribeSession = null;
    }
    this.runs.cancelWaiters(agent, (turnId) => ({
      type: "turn_canceled",
      provider: agent.provider,
      reason: cancelReason,
      turnId,
    }));
    this.runs.clearAgentRun(agent.id);
    return {
      ...agent,
      lifecycle: "closed",
      session: null,
      activeForegroundTurnId: null,
      activeTurnId: null,
      activeTurnStartedAt: null,
      awaitingModelSince: null,
      pendingPermissions: new Map(),
      bufferedPermissionResolutions: new Map(),
      inFlightPermissionResponses: new Set(),
      pendingReplacement: false,
      foregroundTurnWaiters: new Set(),
      finalizedForegroundTurnIds: new Set(),
      unsubscribeSession: null,
    };
  }

  private discardRetainedAgentState(agentId: string): void {
    this.timelineStore.delete(agentId);
    this.sentJoiners.delete(agentId);
    this.pimiToolPolicies.delete(agentId);
    this.pimiToolListings.delete(agentId);
    this.detachPluginTools(agentId);
    for (const event of this.providerSubagents.deleteParent(agentId)) {
      this.dispatch({ type: "provider_subagent", event });
    }
    this.clearBackgroundWork(agentId);
  }

  private emitClosedAgent(agent: ManagedAgentClosed, options?: { persist?: boolean }): void {
    this.emitState(agent, options);
    if (!agent.internal) {
      this.pluginLifecycle?.emit("agent.close.after", {
        agent: describeHookAgent({ ...agent, title: agent.config.title }),
      });
    }
  }
  private subscribeToSession(agent: ActiveManagedAgent): void {
    if (agent.unsubscribeSession) {
      return;
    }
    const agentId = agent.id;
    const unsubscribe = agent.session.subscribe((event: AgentStreamEvent) => {
      this.enqueueSessionEvent(agentId, event);
    });
    agent.unsubscribeSession = unsubscribe;
  }

  private enqueueSessionEvent(agentId: string, event: AgentStreamEvent): void {
    this.logger.trace(
      {
        agentId,
        provider: event.provider,
        sessionId: this.agents.get(agentId)?.persistence?.sessionId ?? undefined,
        turnId: getAgentStreamEventTurnId(event),
        event,
      },
      "agent.manager.enqueue",
    );
    const steerBarrier = this.steerEventBarriers.get(agentId);
    if (steerBarrier) {
      steerBarrier.events.push(event);
      return;
    }
    const pendingRun = this.runs.getPendingRun(agentId);
    if (pendingRun?.start.status === "pending") {
      pendingRun.stagedEvents.push(event);
      return;
    }
    const previous = this.sessionEventTails.get(agentId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        const current = this.agents.get(agentId);
        if (!current) {
          return;
        }
        if (current.session == null) {
          return;
        }
        this.logger.trace(
          {
            agentId,
            provider: event.provider,
            sessionId: current.persistence?.sessionId ?? undefined,
            turnId: getAgentStreamEventTurnId(event),
            event,
          },
          "agent.manager.dequeue",
        );
        await this.dispatchSessionEvent(current, event);
        return;
      })
      .catch((err) => {
        this.logger.error(
          { err, agentId, eventType: event.type },
          "Failed to process session event",
        );
      });

    this.sessionEventTails.set(agentId, next);
    this.trackBackgroundTask(next);
    void next.finally(() => {
      if (this.sessionEventTails.get(agentId) === next) {
        this.sessionEventTails.delete(agentId);
      }
    });
  }

  /**
   * Provider mutations may synchronously emit config events that are processed through the
   * asynchronous session queue. Apply those events before committing the mutation's explicit
   * manager state so call order remains authoritative.
   */
  private async drainSessionEvents(agentId: string): Promise<void> {
    while (true) {
      const tail = this.sessionEventTails.get(agentId);
      if (!tail) {
        return;
      }
      await tail;
      if (this.sessionEventTails.get(agentId) === tail) {
        return;
      }
    }
  }

  private async dispatchSessionEvent(
    agent: ActiveManagedAgent,
    event: AgentStreamEvent,
  ): Promise<void> {
    if (event.type === "provider_subagent") {
      const update = await this.applyProviderSubagentEvent(agent.id, event);
      if (update) this.dispatch({ type: "provider_subagent", event: update });
      return;
    }
    if (event.type === "background_work") {
      const items =
        event.items === null
          ? this.backgroundWork.clear(agent.id)
          : this.backgroundWork.apply(agent.id, event.items);
      if (items) this.dispatch({ type: "background_work", agentId: agent.id, items });
      return;
    }
    const turnId = getAgentStreamEventTurnId(event);
    const matchingWaiters = this.runs.getMatchingWaiters(agent, turnId);
    this.logger.trace(
      {
        agentId: agent.id,
        provider: event.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId,
        matchingWaiterCount: matchingWaiters.length,
        event,
      },
      "agent.manager.dispatch_session_event",
    );

    const shouldNotifyWaiters = await this.handleStreamEvent(agent, event);

    if (!shouldNotifyWaiters) {
      return;
    }

    this.runs.notifyWaiters(matchingWaiters, event, {
      terminal: isTurnTerminalEvent(event),
    });
    this.logger.trace(
      {
        agentId: agent.id,
        provider: event.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId,
        notifiedWaiterCount: matchingWaiters.length,
        terminal: isTurnTerminalEvent(event),
        event,
      },
      "agent.manager.notify_waiters",
    );
  }

  private async resolveInitialPersistedTitle(
    agentId: string,
    config: AgentSessionConfig,
    fallbackTitle: string | null,
  ): Promise<string | null> {
    const existing = await this.registry?.get(agentId);
    if (existing) {
      return existing.title ?? null;
    }
    const explicitTitle =
      typeof config.title === "string" && config.title.trim().length > 0
        ? config.title.trim()
        : null;
    return explicitTitle ?? fallbackTitle;
  }

  private async persistSnapshot(
    agent: ManagedAgent,
    options?: { title?: string | null; provisionalTitle?: boolean; internal?: boolean },
  ): Promise<void> {
    if (!this.registry) {
      return;
    }
    // Don't persist internal agents - they're ephemeral system tasks
    if (agent.internal) {
      return;
    }
    await this.registry.applySnapshot(agent, options);
  }

  private async persistInitialSnapshot(
    agent: ManagedAgent,
    initialTitle: string | null | undefined,
    provisionalTitle: boolean | undefined,
  ): Promise<void> {
    const existing = await this.registry?.get(agent.id);
    if (existing) {
      await this.persistSnapshot(agent);
      return;
    }
    await this.persistSnapshot(agent, {
      title: agent.config.title?.trim() || initialTitle || null,
      provisionalTitle: provisionalTitle || undefined,
    });
  }

  private requireRegistry(): AgentStorage {
    if (!this.registry) {
      throw new Error("Agent storage unavailable");
    }
    return this.registry;
  }

  /**
   * Provider-side mode switches (ACP current_mode_update, in-session
   * commands, permission-driven transitions) must land in config.modeId too —
   * reloadAgentSession and the persisted record derive the resumed session's
   * mode from it, so leaving it stale silently downgrades the mode on resume.
   */
  private applyObservedMode(agent: ActiveManagedAgent, modeId: string | null): void {
    agent.currentModeId = modeId;
    if (modeId != null) {
      agent.config.modeId = modeId;
    }
  }

  private async refreshSessionState(
    agent: ActiveManagedAgent,
    options?: { emit?: boolean },
  ): Promise<void> {
    try {
      const modes = await agent.session.getAvailableModes();
      agent.availableModes = modes;
    } catch {
      agent.availableModes = [];
    }

    try {
      this.applyObservedMode(agent, await agent.session.getCurrentMode());
    } catch {
      agent.currentModeId = null;
    }

    try {
      const pending = agent.session.getPendingPermissions();
      agent.pendingPermissions = new Map(pending.map((request) => [request.id, request]));
    } catch {
      agent.pendingPermissions.clear();
    }

    this.syncFeaturesFromSession(agent);
    await this.refreshRuntimeInfo(agent, options);
  }

  private async refreshRuntimeInfo(
    agent: ActiveManagedAgent,
    options?: { emit?: boolean },
  ): Promise<void> {
    try {
      const newInfo = await agent.session.getRuntimeInfo();
      const changed =
        newInfo.model !== agent.runtimeInfo?.model ||
        newInfo.thinkingOptionId !== agent.runtimeInfo?.thinkingOptionId ||
        newInfo.sessionId !== agent.runtimeInfo?.sessionId ||
        newInfo.modeId !== agent.runtimeInfo?.modeId;
      agent.runtimeInfo = newInfo;
      if (!agent.persistence && newInfo.sessionId) {
        agent.persistence = normalizePersistenceForConfig(
          { provider: agent.provider, sessionId: newInfo.sessionId },
          agent.config,
        );
      }
      // Emit state if runtimeInfo changed so clients get the updated model
      if (changed && options?.emit !== false) {
        this.emitState(agent);
      }
    } catch {
      // Keep existing runtimeInfo if refresh fails.
    }
  }

  private projectOlderHistoryEvents(events: readonly OlderHistoryEvent[]): {
    timeline: Extract<AgentStreamEvent, { type: "timeline" }>[];
    subagents: Extract<AgentStreamEvent, { type: "provider_subagent" }>[];
  } {
    const timeline: Extract<AgentStreamEvent, { type: "timeline" }>[] = [];
    const subagents: Extract<AgentStreamEvent, { type: "provider_subagent" }>[] = [];
    for (const event of events) {
      if (event.type === "provider_subagent") {
        subagents.push(event);
        continue;
      }
      if (event.type !== "timeline") continue;
      for (const item of projectAgentMessages(withoutCarriedContext(event.item))) {
        timeline.push({ ...event, item });
      }
    }
    return { timeline, subagents };
  }

  private async readAllOlderHistory(agent: ActiveManagedAgent): Promise<{
    timeline: Extract<AgentStreamEvent, { type: "timeline" }>[];
    subagents: Extract<AgentStreamEvent, { type: "provider_subagent" }>[];
  }> {
    const blocks: ReturnType<AgentManager["projectOlderHistoryEvents"]>[] = [];
    while (agent.session.hasOlderHistory?.()) {
      blocks.unshift(this.projectOlderHistoryEvents(await agent.session.loadOlderHistory!()));
    }
    return {
      timeline: blocks.flatMap((block) => block.timeline),
      subagents: blocks.flatMap((block) => block.subagents),
    };
  }

  /** Returns true when only the newest turns were replayed and older ones stay on demand. */
  private async prepareWindowedHistory(
    agent: ActiveManagedAgent,
    historyEvents: Extract<AgentStreamEvent, { type: "timeline" }>[],
    historySubagentEvents: Extract<AgentStreamEvent, { type: "provider_subagent" }>[],
  ): Promise<boolean> {
    if (!agent.session.hasOlderHistory?.()) return false;
    if (this.timelineStore.getItems(agent.id).length === 0) {
      this.timelineStore.rebase(agent.id, WINDOWED_TIMELINE_BASE_SEQ);
      return true;
    }
    const older = await this.readAllOlderHistory(agent);
    prependInPlace(historyEvents, older.timeline);
    prependInPlace(historySubagentEvents, older.subagents);
    return false;
  }

  private readonly olderTimelineLoads = new Map<string, Promise<void>>();

  /** Run one older-history task after the ones already queued for this agent. */
  private async runOlderTimelineTask(agentId: string, task: () => Promise<void>): Promise<void> {
    const previous = this.olderTimelineLoads.get(agentId);
    const run = (async () => {
      await previous?.catch(() => undefined);
      await task();
    })();
    this.olderTimelineLoads.set(agentId, run);
    try {
      await run;
    } finally {
      if (this.olderTimelineLoads.get(agentId) === run) this.olderTimelineLoads.delete(agentId);
    }
  }

  /**
   * Read one block of older history from the provider and store it under seqs numbered downwards
   * from the lowest stored row. Returns the rows (empty when the provider has none, or when the
   * timeline was replaced while the block was being read).
   */
  private async pullOlderBlockFromProvider(
    agent: ActiveManagedAgent,
    epoch: string,
    options: { intoMemory: boolean },
  ): Promise<AgentTimelineRow[]> {
    const agentId = agent.id;
    const block = this.projectOlderHistoryEvents(await agent.session.loadOlderHistory!());
    await this.completeHistoryEvents(agentId, block.timeline, { fresh: false });
    if (this.timelineStore.getEpoch(agentId) !== epoch) return [];
    const entries = block.timeline.map((event) => ({
      item: event.item,
      timestamp: event.timestamp,
    }));
    let rows: AgentTimelineRow[];
    if (options.intoMemory) {
      rows = this.timelineStore.prependItems(agentId, entries);
    } else {
      const lowest = this.timelineArchive?.minSeq(agentId) ?? this.timelineStore.getMinSeq(agentId);
      const first = (lowest || this.timelineStore.getMinSeq(agentId)) - entries.length;
      if (first < 1) throw new Error(`Timeline for '${agentId}' has no room for older history`);
      const stamp = new Date().toISOString();
      rows = entries.map((entry, index) => ({
        seq: first + index,
        timestamp: entry.timestamp ?? stamp,
        item: entry.item,
      }));
    }
    if (this.timelineArchive && rows.length > 0) {
      await this.timelineArchive.insertRows(agentId, epoch, rows);
    }
    for (const event of block.subagents) {
      const update = await this.applyProviderSubagentEvent(agentId, event);
      if (update) this.dispatch({ type: "provider_subagent", event: update });
    }
    return rows;
  }

  private async loadOlderTimelineRows(
    agentId: string,
    options: { beforeSeq?: number; rowsWanted?: number; all?: boolean },
  ): Promise<void> {
    const agent = this.agents.get(agentId);
    if (!agent) return;
    const epoch = this.timelineStore.getEpoch(agentId);
    while (this.timelineStore.hasOlderAvailable(agentId)) {
      const loaded = this.timelineStore.countRowsBefore(agentId, options.beforeSeq ?? Infinity);
      if (!options.all && loaded >= (options.rowsWanted ?? 0)) return;
      if (this.timelineStore.getEpoch(agentId) !== epoch) return;
      // Rows the stored copy already holds below the loaded ones come first.
      if (this.timelineArchive?.getBoundEpoch(agentId) === epoch) {
        const stored = this.timelineArchive.readBefore(
          agentId,
          this.timelineStore.getMinSeq(agentId),
          OLDER_TIMELINE_BLOCK_ROWS,
        );
        if (stored.rows.length > 0) {
          this.timelineStore.prependRows(agentId, stored.rows);
          // Loading every stored block is a loop of synchronous reads; let the daemon serve
          // other work between them.
          await new Promise<void>((next) => setImmediate(next));
          continue;
        }
      }
      if (!agent.session.hasOlderHistory?.()) {
        this.timelineStore.setOlderAvailable(agentId, false);
        return;
      }
      await this.pullOlderBlockFromProvider(agent, epoch, { intoMemory: true });
      if (this.timelineStore.getEpoch(agentId) !== epoch) return;
      if (!agent.session.hasOlderHistory?.()) {
        this.timelineArchive?.markComplete(agentId, epoch);
        // Rows below the loaded ones may still sit only in the stored copy; the loop reads them.
        if (this.timelineArchive?.minSeq(agentId) === this.timelineStore.getMinSeq(agentId)) {
          this.timelineStore.setOlderAvailable(agentId, false);
        }
      }
    }
  }

  /**
   * Move the rest of a windowed history from the provider into the stored copy while the chat is
   * idle, one block at a time, so the chat can later open from storage and be searched whole.
   * Blocks go to storage only; memory keeps its window and reads them back when scrolled to.
   */
  private async completeArchivedTimeline(agent: ActiveManagedAgent, epoch: string): Promise<void> {
    const agentId = agent.id;
    const session = agent.session;
    const live = () =>
      this.agents.get(agentId)?.session === session &&
      this.timelineStore.has(agentId) &&
      this.timelineStore.getEpoch(agentId) === epoch;
    try {
      while (live() && session.hasOlderHistory?.()) {
        if (this.agents.get(agentId)?.lifecycle !== "idle") {
          await sleepUnref(2000);
          continue;
        }
        await this.runOlderTimelineTask(agentId, async () => {
          if (!live() || !session.hasOlderHistory?.()) return;
          await this.pullOlderBlockFromProvider(agent, epoch, { intoMemory: false });
        });
        await sleepUnref(20);
      }
      if (live() && !session.hasOlderHistory?.())
        this.timelineArchive?.markComplete(agentId, epoch);
    } catch (error) {
      this.logger.warn(
        { err: error, agentId },
        "Stopped storing older history; the chat reads it from its provider when opened",
      );
    }
  }

  /**
   * Make sure at least `rowsWanted` rows start before `beforeSeq` (the whole timeline when
   * omitted), reading older blocks from storage or the provider as needed. Callers that read
   * more than a page of rows ask for everything with `all`.
   */
  async ensureTimelineRowsBefore(
    agentId: string,
    options: { beforeSeq?: number; rowsWanted?: number; all?: boolean },
  ): Promise<void> {
    if (!this.timelineStore.has(agentId) || !this.timelineStore.hasOlderAvailable(agentId)) return;
    await this.runOlderTimelineTask(agentId, () => this.loadOlderTimelineRows(agentId, options));
  }

  private async hydrateTimelineFromLegacyProviderHistory(
    agent: ActiveManagedAgent,
    options?: HydrateTimelineOptions,
  ): Promise<void> {
    if (agent.historyPrimed && !options?.force) {
      return;
    }

    const broadcast = options?.broadcast ?? false;
    const broadcastTimeline = options?.broadcastTimeline ?? broadcast;

    if (options?.force) {
      await this.forceHydrateTimelineFromLegacyProviderHistory(
        agent,
        typeof broadcast === "function" ? broadcast() : broadcast,
        typeof broadcastTimeline === "function" ? broadcastTimeline() : broadcastTimeline,
      );
      return;
    }

    if (!(await this.tryOpenTimelineFromArchive(agent, broadcast))) {
      await this.primeTimelineFromLegacyProviderHistory(agent, broadcast);
    }
    // An imported or reopened big chat has no turn to trigger the refresh.
    this.scheduleHandoffRefresh(agent);
  }

  /**
   * Open a chat from its stored timeline instead of replaying the provider transcript, when the
   * stored copy is complete and still matches the provider session (see SqliteTimelineStore).
   * Every refusal falls back to the replay.
   */
  private async tryOpenTimelineFromArchive(
    agent: ActiveManagedAgent,
    broadcast: boolean | (() => boolean),
  ): Promise<boolean> {
    const archive = this.timelineArchive;
    if (!archive || agent.internal) return false;
    const startedAt = performance.now();
    const opened = archive.openFromStore(agent.id, {
      sessionKey: timelineSessionKey(agent.persistence),
    });
    if ("refusal" in opened) {
      this.logger.debug(
        { agentId: agent.id, refusal: opened.refusal },
        "agent.history_open_refused",
      );
      return false;
    }
    let rows: AgentTimelineRow[];
    let hasOlder: boolean;
    try {
      const tail = archive.readTail(agent.id);
      rows = tail.rows;
      hasOlder = tail.hasOlder;
    } catch (error) {
      archive.unbind(agent.id);
      this.logger.warn({ err: error, agentId: agent.id }, "Failed to read stored timeline");
      return false;
    }
    this.timelineStore.initialize(agent.id, {
      ...(rows.length > 0 ? { rows } : { nextSeq: 1 }),
      epoch: opened.agent.epoch,
    });
    this.timelineStore.setOlderAvailable(agent.id, hasOlder);
    agent.historyPrimed = true;
    this.logger.info(
      {
        agentId: agent.id,
        rows: rows.length,
        hasOlder,
        openMs: Math.round(performance.now() - startedAt),
      },
      "agent.history_open_from_store",
    );
    if (typeof broadcast === "function" ? broadcast() : broadcast) {
      const epoch = this.timelineStore.getEpoch(agent.id);
      for (const row of rows) {
        this.dispatchStream(
          agent.id,
          { type: "timeline", item: row.item, provider: agent.provider },
          { seq: row.seq, epoch, timestamp: row.timestamp },
        );
      }
    }
    return true;
  }

  /**
   * Timestamps of the stored rows a rebuild is about to replace, by seq. Providers whose replay
   * carries no timestamps would otherwise stamp every old row with the rebuild time, which moves
   * old prompts into the current period. Empty when every replayed event has its own timestamp.
   */
  private priorRowTimestamps(
    agent: ActiveManagedAgent,
    events: readonly { timestamp?: string }[],
  ): Map<number, string> {
    const prior = new Map<number, string>();
    if (!this.timelineArchive || agent.internal || events.every((event) => event.timestamp)) {
      return prior;
    }
    for (const row of this.timelineArchive.readAll(agent.id)) prior.set(row.seq, row.timestamp);
    return prior;
  }

  /** A replayed event's own timestamp, else the one its row had before the rebuild. */
  private replayTimestamp(
    agentId: string,
    event: { timestamp?: string },
    prior: ReadonlyMap<number, string>,
  ): { timestamp: string } | undefined {
    const timestamp = event.timestamp ?? prior.get(this.timelineStore.getNextSeq(agentId));
    return timestamp ? { timestamp } : undefined;
  }

  /**
   * An empty replay of the provider's own history is not evidence that the chat is empty: its
   * transcript can be missing or unreachable. Replacing the stored copy then loses messages that
   * exist nowhere else, so the stored rows are kept and the open fails until the read works.
   */
  private assertReplayMayReplaceStoredCopy(
    agent: ActiveManagedAgent,
    replay: { provided: boolean; events: number },
  ): void {
    // A caller-provided history (an import, startup rows) is the new truth even when empty.
    if (replay.provided || replay.events > 0 || agent.internal) return;
    if (!this.timelineArchive?.hasReplaceableRows(agent.id)) return;
    throw new StoredTimelineKeptError(agent.id);
  }

  /** Start the stored copy of a timeline that was just rebuilt from the provider. */
  private beginArchivedTimeline(agent: ActiveManagedAgent, complete: boolean): void {
    if (!this.timelineArchive || agent.internal) return;
    this.timelineArchive.replace(agent.id, {
      epoch: this.timelineStore.getEpoch(agent.id),
      sessionKey: timelineSessionKey(agent.persistence),
      complete,
    });
  }

  private async forceHydrateTimelineFromLegacyProviderHistory(
    agent: ActiveManagedAgent,
    broadcast: boolean,
    broadcastTimeline: boolean,
  ): Promise<void> {
    const historyEvents: Extract<AgentStreamEvent, { type: "timeline" }>[] = [];
    const providerSubagentEvents: Extract<AgentStreamEvent, { type: "provider_subagent" }>[] = [];
    for await (const event of agent.session.streamHistory()) {
      if (event.type === "timeline") {
        for (const item of projectAgentMessages(withoutCarriedContext(event.item))) {
          historyEvents.push({ ...event, item });
        }
      } else if (event.type === "provider_subagent") {
        providerSubagentEvents.push(event);
      }
    }

    // A forced rebuild replaces the whole timeline, so a windowed replay is read to its start.
    if (agent.session.hasOlderHistory?.()) {
      const older = await this.readAllOlderHistory(agent);
      prependInPlace(historyEvents, older.timeline);
      prependInPlace(providerSubagentEvents, older.subagents);
    }
    await this.completeHistoryEvents(agent.id, historyEvents, { fresh: true });
    const prior = this.priorRowTimestamps(agent, historyEvents);
    this.agentStreamCoalescer.flushAndDiscard(agent.id);
    this.timelineStore.delete(agent.id);
    this.timelineStore.initialize(agent.id, { timestamp: new Date().toISOString() });
    this.beginArchivedTimeline(agent, true);
    this.seedCarriedRows(agent.id);
    agent.historyPrimed = true;

    for (const event of this.providerSubagents.deleteParent(agent.id)) {
      if (broadcast) {
        this.dispatch({ type: "provider_subagent", event });
      }
    }
    for (const event of providerSubagentEvents) {
      const update = await this.applyProviderSubagentEvent(agent.id, event);
      if (update && broadcast) {
        this.dispatch({ type: "provider_subagent", event: update });
      }
    }
    for (const event of historyEvents) {
      const row = this.recordTimeline(
        agent.id,
        event.item,
        this.replayTimestamp(agent.id, event, prior),
      );
      if (broadcastTimeline) {
        this.dispatchStream(agent.id, event, {
          seq: row.seq,
          epoch: this.timelineStore.getEpoch(agent.id),
          timestamp: row.timestamp,
        });
      }
    }
    this.settleArchivedTimeline(agent);
    this.touchUpdatedAt(agent);
    this.emitState(agent);
  }

  /** The rebuilt timeline is recorded: commit it and start indexing it. */
  private settleArchivedTimeline(
    agent: ActiveManagedAgent,
    options?: { windowed?: boolean },
  ): void {
    this.timelineArchive?.markTurnClosed(agent.id, timelineSessionKey(agent.persistence));
    if (options?.windowed && this.timelineArchive && !agent.internal) {
      void this.completeArchivedTimeline(agent, this.timelineStore.getEpoch(agent.id));
    }
  }

  private async primeTimelineFromLegacyProviderHistory(
    agent: ActiveManagedAgent,
    broadcast: boolean | (() => boolean),
    importedHistory?: AsyncIterable<AgentStreamEvent> | Iterable<AgentStreamEvent>,
  ): Promise<void> {
    const history = importedHistory ?? agent.session.streamHistory();
    const deferredBroadcast = typeof broadcast === "function";
    const historyEvents: Extract<AgentStreamEvent, { type: "timeline" }>[] = [];
    const historySubagentEvents: Extract<AgentStreamEvent, { type: "provider_subagent" }>[] = [];
    agent.historyPrimed = false;
    const primeStartedAt = performance.now();
    try {
      // Collect the whole replay before touching either store. A stream that fails
      // halfway then leaves the committed timeline as it was, instead of a partial
      // copy the next attempt would append to.
      for await (const event of history) {
        if (event.type === "provider_subagent") {
          historySubagentEvents.push(event);
          continue;
        }
        if (event.type !== "timeline") {
          continue;
        }
        for (const item of projectAgentMessages(withoutCarriedContext(event.item))) {
          historyEvents.push({ ...event, item });
        }
      }
    } catch (error) {
      this.logger.warn({ err: error, agentId: agent.id }, "Failed to hydrate provider history");
      throw error;
    }

    const collectedMs = performance.now() - primeStartedAt;
    this.assertReplayMayReplaceStoredCopy(agent, {
      provided: importedHistory !== undefined,
      events: historyEvents.length + historySubagentEvents.length,
    });
    // A windowed replay read only the newest turns. An empty timeline numbers them from a high
    // base so older blocks can be added below; a timeline that already holds carried rows needs
    // the whole history before it can be recorded.
    const windowed = await this.prepareWindowedHistory(agent, historyEvents, historySubagentEvents);
    await this.completeHistoryEvents(agent.id, historyEvents, { fresh: true });
    const prior = this.priorRowTimestamps(agent, historyEvents);
    // The replay is the timeline, so the stored copy of an earlier one is replaced. A windowed
    // replay is incomplete until its older blocks have been read.
    this.beginArchivedTimeline(agent, !windowed);

    const timelineEvents: Array<{
      event: Extract<AgentStreamEvent, { type: "timeline" }>;
      row: AgentTimelineRow;
    }> = [];
    const providerSubagentEvents: AgentManagerEvent[] = [];
    for (const event of historySubagentEvents) {
      const update = await this.applyProviderSubagentEvent(agent.id, event);
      if (!update) continue;
      const managerEvent: AgentManagerEvent = { type: "provider_subagent", event: update };
      if (deferredBroadcast) {
        providerSubagentEvents.push(managerEvent);
      } else if (broadcast) {
        this.dispatch(managerEvent);
      }
    }
    for (const event of historyEvents) {
      const row = this.recordTimeline(
        agent.id,
        event.item,
        this.replayTimestamp(agent.id, event, prior),
      );
      if (deferredBroadcast) {
        timelineEvents.push({ event, row });
      } else if (broadcast) {
        this.dispatchStream(agent.id, event, {
          seq: row.seq,
          epoch: this.timelineStore.getEpoch(agent.id),
          timestamp: row.timestamp,
        });
      }
    }
    agent.historyPrimed = true;
    if (windowed) this.timelineStore.setOlderAvailable(agent.id, true);
    this.settleArchivedTimeline(agent, { windowed });
    this.logger.info(
      {
        agentId: agent.id,
        windowed,
        collectMs: Math.round(collectedMs),
        recordMs: Math.round(performance.now() - primeStartedAt - collectedMs),
        events: historyEvents.length,
      },
      "agent.history_prime",
    );

    if (typeof broadcast !== "function" || !broadcast()) {
      return;
    }
    for (const event of providerSubagentEvents) {
      this.dispatch(event);
    }
    for (const { event, row } of timelineEvents) {
      this.dispatchStream(agent.id, event, {
        seq: row.seq,
        epoch: this.timelineStore.getEpoch(agent.id),
        timestamp: row.timestamp,
      });
    }
  }

  private notifyForegroundTurnWaiters(agentId: string, event: AgentStreamEvent): void {
    const turnId = getAgentStreamEventTurnId(event);
    if (turnId == null) {
      return;
    }

    const agent = this.agents.get(agentId);
    if (!agent) {
      return;
    }

    this.runs.notifyAgentWaiters(agent, event);
    this.logger.trace(
      {
        agentId,
        provider: event.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId,
        event,
      },
      "agent.manager.notify_waiters.coalesced",
    );
  }

  private async handleStreamEvent(
    agent: ActiveManagedAgent,
    event: AgentStreamEvent,
    options?: HandleStreamEventOptions,
  ): Promise<boolean> {
    if (event.type === "timeline" && event.item.type === "provider_images") {
      const item = await this.storeProviderImages(agent.id, event.item);
      if (!item) return false;
      event = { ...event, item };
    }
    const identified = attachManagedTurnIdentity(agent, event, options?.fromHistory === true);
    event = identified.event;
    const eventTurnId = identified.turnId;
    const isForegroundEvent = agent.activeForegroundTurnId === eventTurnId;
    this.traceHandleStreamEventStart(agent, event, eventTurnId, isForegroundEvent);
    if (
      eventTurnId &&
      isTurnTerminalEvent(event) &&
      this.runs.hasFinalizedTurn(agent, eventTurnId)
    ) {
      return false;
    }

    // Only update timestamp for live events, not history replay. Usage reports and live tool output are not activity:
    // Codex sends one as soon as a resumed thread attaches, and stamping it made merely opening
    // a chat move it to the top of the sidebar as "now".
    if (!options?.fromHistory) {
      if (!isPassiveStreamEvent(event)) {
        this.touchUpdatedAt(agent);
      }
      if (this.agentStreamCoalescer.handle(agent.id, event)) {
        this.traceCoalescerBuffered(agent, event, eventTurnId);
        return false;
      }
      this.agentStreamCoalescer.flushFor(agent.id);
    }

    let terminalDisposition: ActiveTurnTerminalDisposition = "untracked";
    if (isTurnTerminalEvent(event)) {
      terminalDisposition = this.applyActiveTurnTerminal(
        agent,
        eventTurnId,
        options?.fromHistory === true,
      );
    }

    const flags: StreamEventFlags = { shouldDispatchEvent: true, shouldNotifyWaiters: true };

    const dispatchPromise = this.dispatchStreamEventByType({
      agent,
      event,
      options,
      isForegroundEvent,
      eventTurnId,
      terminalDisposition,
      flags,
    });
    if (dispatchPromise) {
      await dispatchPromise;
    }

    if (!options?.fromHistory) {
      if (isTurnTerminalEvent(event)) {
        this.runs.settleTerminalRun(agent.id, eventTurnId);
        if (isForegroundEvent) {
          this.finalizeForegroundTurn(agent, eventTurnId);
        }
      }

      if (flags.shouldDispatchEvent) {
        this.dispatchStream(agent.id, event, { timestamp: new Date().toISOString() });
      }
    }

    this.traceHandleStreamEventEnd(agent, event, eventTurnId, flags);

    return flags.shouldNotifyWaiters;
  }

  private traceHandleStreamEventStart(
    agent: ActiveManagedAgent,
    event: AgentStreamEvent,
    turnId: string | undefined,
    isForegroundEvent: boolean,
  ): void {
    this.logger.trace(
      {
        agentId: agent.id,
        provider: event.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
        isForegroundEvent,
        event,
      },
      "agent.manager.handle_stream_event.start",
    );
  }

  private traceCoalescerBuffered(
    agent: ActiveManagedAgent,
    event: AgentStreamEvent,
    turnId: string | undefined,
  ): void {
    this.logger.trace(
      {
        agentId: agent.id,
        provider: event.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId,
        event,
      },
      "agent.manager.coalescer.buffer",
    );
  }

  private traceHandleStreamEventEnd(
    agent: ActiveManagedAgent,
    event: AgentStreamEvent,
    turnId: string | undefined,
    flags: StreamEventFlags,
  ): void {
    this.logger.trace(
      {
        agentId: agent.id,
        provider: event.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
        shouldDispatchEvent: flags.shouldDispatchEvent,
        shouldNotifyWaiters: flags.shouldNotifyWaiters,
        event,
      },
      "agent.manager.handle_stream_event.end",
    );
  }

  private onStreamUsageUpdated(agent: ActiveManagedAgent, usage: AgentUsage): void {
    const previous = agent.lastUsage;
    if (usage.contextBreakdown || usage.contextWindowMaxTokens !== undefined) {
      agent.lastUsage = { ...previous, ...usage };
    } else if (previous?.contextBreakdown) {
      agent.lastUsage = { ...usage, contextBreakdown: previous.contextBreakdown };
    } else {
      agent.lastUsage = usage;
    }
    agent.lastUsage = withRecordedUsage(previous, agent.lastUsage, usage);
    this.emitState(agent);
  }

  private dispatchStreamEventByType(params: {
    agent: ActiveManagedAgent;
    event: AgentStreamEvent;
    options: HandleStreamEventOptions | undefined;
    isForegroundEvent: boolean;
    eventTurnId: string | undefined;
    terminalDisposition: ActiveTurnTerminalDisposition;
    flags: StreamEventFlags;
  }): Promise<void> | undefined {
    const { agent, event, options, isForegroundEvent, eventTurnId, terminalDisposition, flags } =
      params;
    switch (event.type) {
      case "thread_started":
        this.onStreamThreadStarted(agent);
        return undefined;
      case "usage_updated":
        this.onStreamUsageUpdated(agent, event.usage);
        return undefined;
      case "mode_changed":
        this.applyObservedMode(agent, event.currentModeId);
        agent.availableModes = event.availableModes;
        if (agent.runtimeInfo) {
          agent.runtimeInfo = { ...agent.runtimeInfo, modeId: event.currentModeId };
        }
        flags.shouldDispatchEvent = false;
        this.emitState(agent);
        return undefined;
      case "model_changed":
        agent.runtimeInfo = event.runtimeInfo;
        if (!agent.persistence && event.runtimeInfo.sessionId) {
          agent.persistence = normalizePersistenceForConfig(
            { provider: agent.provider, sessionId: event.runtimeInfo.sessionId },
            agent.config,
          );
        }
        this.applyObservedMode(agent, event.runtimeInfo.modeId ?? agent.currentModeId);
        flags.shouldDispatchEvent = false;
        this.emitState(agent);
        return undefined;
      case "model_wait_changed":
        this.onStreamModelWaitChanged(agent, event, flags);
        return undefined;
      case "thinking_option_changed":
        agent.config.thinkingOptionId = event.thinkingOptionId ?? undefined;
        if (agent.runtimeInfo) {
          agent.runtimeInfo = {
            ...agent.runtimeInfo,
            thinkingOptionId: event.thinkingOptionId,
          };
        }
        flags.shouldDispatchEvent = false;
        this.emitState(agent);
        return undefined;
      case "timeline":
        return this.onStreamTimelineEvent({ agent, event, options, flags });
      case "turn_completed":
        this.onStreamTurnCompleted({
          agent,
          event,
          eventTurnId,
          isForegroundEvent,
          terminalDisposition,
        });
        return undefined;
      case "turn_failed":
        return this.onStreamTurnFailed({
          agent,
          event,
          eventTurnId,
          isForegroundEvent,
          terminalDisposition,
          options,
        });
      case "turn_canceled":
        this.onStreamTurnCanceled({
          agent,
          event,
          eventTurnId,
          isForegroundEvent,
          terminalDisposition,
          options,
        });
        return undefined;
      case "turn_started":
        this.onStreamTurnStarted({ agent, eventTurnId, isForegroundEvent, flags });
        return undefined;
      case "permission_requested":
        this.onStreamPermissionRequested(agent, event);
        return undefined;
      case "permission_resolved":
        this.onStreamPermissionResolved({ agent, event, options, flags });
        return undefined;
      default:
        return undefined;
    }
  }

  private onStreamModelWaitChanged(
    agent: ActiveManagedAgent,
    event: Extract<AgentStreamEvent, { type: "model_wait_changed" }>,
    flags: StreamEventFlags,
  ): void {
    flags.shouldDispatchEvent = false;
    // A wait belongs to the open turn; a late report after the turn ended is dropped.
    if (event.since !== null && !agent.activeTurnId) return;
    agent.awaitingModelSince = event.since === null ? null : new Date(event.since);
    this.emitState(agent);
  }

  private onStreamThreadStarted(agent: ActiveManagedAgent): void {
    const previousSessionId = agent.persistence?.sessionId ?? null;
    this.refreshSessionPersistence(agent);
    if (agent.persistence?.sessionId !== previousSessionId) {
      this.emitState(agent);
    }
    void this.refreshRuntimeInfo(agent);
  }

  private refreshSessionPersistence(agent: ActiveManagedAgent): void {
    const handle = agent.session.describePersistence();
    if (handle) {
      agent.persistence = normalizePersistenceForConfig(handle, agent.config);
    }
  }

  private async onStreamTimelineEvent(params: {
    agent: ActiveManagedAgent;
    event: Extract<AgentStreamEvent, { type: "timeline" }>;
    options: { fromHistory?: boolean } | undefined;
    flags: StreamEventFlags;
  }): Promise<void> {
    const { agent, event, options, flags } = params;

    flags.shouldDispatchEvent = false;
    flags.shouldNotifyWaiters = false;
    for (const item of projectAgentMessages(withoutCarriedContext(event.item))) {
      if (
        item.type === "user_message" &&
        item.clientMessageId &&
        this.reconcileSubmittedPromptEcho(agent, item, event.turnId)
      )
        continue;

      if (options?.fromHistory) {
        this.recordTimeline(
          agent.id,
          item,
          event.timestamp ? { timestamp: event.timestamp } : undefined,
        );
        continue;
      }

      this.recordAndDispatchTimelineItem(agent.id, item, event.provider, event.turnId);
      if (
        item.type === "tool_call" &&
        item.status === "completed" &&
        (item.detail?.type === "edit" || item.detail?.type === "write")
      ) {
        this.onAgentFileEdited?.({ cwd: agent.cwd, filePath: item.detail.filePath });
      }
      if (item.type === "user_message") {
        this.maybeGenerateChatTitle(agent, item.text);
        agent.lastUserMessageAt = new Date();
        this.emitState(agent);
      }
      flags.shouldNotifyWaiters = true;
    }
  }

  private onStreamTurnCompleted(params: {
    agent: ActiveManagedAgent;
    event: Extract<AgentStreamEvent, { type: "turn_completed" }>;
    eventTurnId: string | undefined;
    isForegroundEvent: boolean;
    terminalDisposition: ActiveTurnTerminalDisposition;
  }): void {
    const { agent, event, eventTurnId, isForegroundEvent, terminalDisposition } = params;
    this.logger.trace(
      {
        agentId: agent.id,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId: eventTurnId,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
      },
      "agent.manager.turn.completed",
    );
    if (terminalDisposition === "stale") return;
    if (event.usage) {
      const previous = agent.lastUsage;
      agent.lastUsage = withRecordedUsage(
        previous,
        { ...previous, ...event.usage },
        event.usage,
        true,
      );
    }
    // If no usage on turn_completed, keep lastUsage as-is so context window
    // data accumulated during streaming isn't lost when the provider omits
    // it from the completion event.
    agent.lastError = undefined;
    if (
      !isForegroundEvent &&
      !agent.activeForegroundTurnId &&
      agent.lifecycle !== "idle" &&
      !agent.pendingReplacement
    ) {
      (agent as ActiveManagedAgent).lifecycle = "idle";
      this.emitState(agent);
    }
    if (!agent.pendingReplacement) {
      if (isForegroundEvent && agent.activeForegroundTurnId) {
        this.completedTurnReadyToDrain.add(agent.id);
      } else if (
        !agent.activeForegroundTurnId &&
        agent.lifecycle === "idle" &&
        agent.pendingPermissions.size === 0
      ) {
        this.scheduleQueuedMessageDrain(agent.id);
      }
    }
    void this.refreshRuntimeInfo(agent);
    this.scheduleHandoffRefresh(agent);
  }

  /** Once the chat sits idle (turn done or history loaded), its handoff checkpoint is brought up to date in the background. */
  private scheduleHandoffRefresh(agent: ActiveManagedAgent): void {
    if (agent.internal || agent.background) return;
    const agentId = agent.id;
    this.handoff.refresher.onIdle(agentId, {
      source: this.handoffSource(agentId),
      probe: () => {
        const current = this.agents.get(agentId);
        if (
          !current ||
          current.internal ||
          current.background ||
          current.lifecycle !== "idle" ||
          current.pendingProviderContext ||
          this.handoff.controller.hasRunningJob(agentId) ||
          this.hasInFlightRun(agentId)
        ) {
          return null;
        }
        return {
          cwd: current.cwd,
          provider: current.provider,
          model: current.config.model ?? null,
          inheritedContext: current.initialChatContext,
        };
      },
    });
  }

  private async onStreamTurnFailed(params: {
    agent: ActiveManagedAgent;
    event: Extract<AgentStreamEvent, { type: "turn_failed" }>;
    eventTurnId: string | undefined;
    isForegroundEvent: boolean;
    terminalDisposition: ActiveTurnTerminalDisposition;
    options: { fromHistory?: boolean } | undefined;
  }): Promise<void> {
    const { agent, event, eventTurnId, isForegroundEvent, terminalDisposition, options } = params;
    this.logger.warn(
      {
        agentId: agent.id,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId: eventTurnId,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
        eventTurnId,
        error: event.error,
        code: event.code,
        diagnostic: event.diagnostic,
      },
      "handleStreamEvent: turn_failed",
    );
    if (terminalDisposition === "stale") return;
    if (!isForegroundEvent && !agent.activeForegroundTurnId) {
      agent.lifecycle = "error";
    }
    agent.lastError = event.error;
    await this.appendSystemErrorTimelineMessage(
      agent,
      event.provider,
      this.formatTurnFailedMessage(event),
      options,
    );
    this.resolvePendingPermissionsForAgent(agent, event.provider, options, "Turn failed");
    if (!isForegroundEvent && !agent.activeForegroundTurnId) {
      this.emitState(agent);
    }
  }

  // A cut turn leaves partial text that reads like a finished reply, so it gets a closing row.
  private markTurnInterrupted(agent: ManagedAgent, turnId?: string): void {
    const last = this.timelineStore.getLastItem(agent.id);
    if (last?.type === "notification" && last.message === INTERRUPTED_MESSAGE) return;
    this.recordAndDispatchTimelineItem(
      agent.id,
      { type: "notification", level: "info", message: INTERRUPTED_MESSAGE },
      agent.provider,
      turnId,
    );
  }

  private onStreamTurnCanceled(params: {
    agent: ActiveManagedAgent;
    event: Extract<AgentStreamEvent, { type: "turn_canceled" }>;
    eventTurnId: string | undefined;
    isForegroundEvent: boolean;
    terminalDisposition: ActiveTurnTerminalDisposition;
    options:
      | {
          fromHistory?: boolean;
        }
      | undefined;
  }): void {
    const { agent, event, eventTurnId, isForegroundEvent, terminalDisposition, options } = params;
    this.logger.trace(
      {
        agentId: agent.id,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId: eventTurnId,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
        eventTurnId,
      },
      "agent.manager.turn.canceled",
    );
    if (terminalDisposition === "stale") return;
    this.completedTurnReadyToDrain.delete(agent.id);
    // A new prompt that replaces the running turn shows the cut itself.
    if (!options?.fromHistory && !agent.pendingReplacement) {
      this.markTurnInterrupted(agent, eventTurnId);
    }
    if (!isForegroundEvent && !agent.activeForegroundTurnId && !agent.pendingReplacement) {
      agent.lifecycle = "idle";
    }
    agent.lastError = undefined;
    this.resolvePendingPermissionsForAgent(agent, event.provider, options, "Interrupted");
    if (!isForegroundEvent && !agent.activeForegroundTurnId) {
      this.emitState(agent);
    }
  }

  private onStreamTurnStarted(params: {
    agent: ActiveManagedAgent;
    eventTurnId: string | undefined;
    isForegroundEvent: boolean;
    flags: StreamEventFlags;
  }): void {
    const { agent, eventTurnId, isForegroundEvent, flags } = params;
    this.logger.trace(
      {
        agentId: agent.id,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId: eventTurnId,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
      },
      "agent.manager.turn.started",
    );
    if (isForegroundEvent) {
      flags.shouldDispatchEvent = false;
      flags.shouldNotifyWaiters = false;
      return;
    }
    if (agent.activeForegroundTurnId) {
      flags.shouldDispatchEvent = false;
      flags.shouldNotifyWaiters = false;
      return;
    }
    this.runs.trackAutonomousRun(agent.id, eventTurnId ?? null);
    if (eventTurnId) {
      this.openActiveTurn(agent, eventTurnId, new Date());
    }
    agent.lastError = undefined;
    agent.attention = { requiresAttention: false };
    agent.lifecycle = "running";
    this.emitState(agent);
  }

  private onStreamPermissionRequested(
    agent: ActiveManagedAgent,
    event: Extract<AgentStreamEvent, { type: "permission_requested" }>,
  ): void {
    const hadPendingPermissions = agent.pendingPermissions.size > 0;
    agent.pendingPermissions.set(event.request.id, event.request);
    this.refreshSessionPersistence(agent);
    if (!hadPendingPermissions && raisesAttention(agent)) {
      this.broadcastAgentAttention(agent, "permission");
    }
    this.emitState(agent);
  }

  private onStreamPermissionResolved(params: {
    agent: ActiveManagedAgent;
    event: Extract<AgentStreamEvent, { type: "permission_resolved" }>;
    options: { fromHistory?: boolean } | undefined;
    flags: StreamEventFlags;
  }): void {
    const { agent, event, options, flags } = params;
    agent.pendingPermissions.delete(event.requestId);
    this.refreshSessionPersistence(agent);
    if (!options?.fromHistory && agent.inFlightPermissionResponses.has(event.requestId)) {
      agent.bufferedPermissionResolutions.set(event.requestId, event);
      flags.shouldDispatchEvent = false;
      return;
    }
    this.emitState(agent);
    if (
      !options?.fromHistory &&
      agent.pendingPermissions.size === 0 &&
      agent.lifecycle === "idle" &&
      agent.activeForegroundTurnId === null &&
      !agent.pendingReplacement &&
      !this.hasInFlightRun(agent.id)
    ) {
      this.scheduleQueuedMessageDrain(agent.id);
    }
  }

  private resolvePendingPermissionsForAgent(
    agent: ActiveManagedAgent,
    provider: AgentProvider,
    options: { fromHistory?: boolean } | undefined,
    message: string,
  ): void {
    for (const [requestId] of agent.pendingPermissions) {
      agent.pendingPermissions.delete(requestId);
      if (!options?.fromHistory) {
        this.dispatchStream(agent.id, {
          type: "permission_resolved",
          provider,
          requestId,
          resolution: { behavior: "deny", message },
        });
      }
    }
  }

  private recordAndDispatchTimelineItem(
    agentId: string,
    item: AgentTimelineItem,
    provider: AgentProvider,
    turnId?: string,
    options?: { providerMessageId?: string },
  ): AgentStreamEvent {
    const row = this.recordTimeline(agentId, item, { ...options, turnId });
    const event: AgentStreamEvent = {
      type: "timeline",
      item,
      provider,
      ...(turnId !== undefined ? { turnId } : {}),
    };
    this.dispatchStream(agentId, event, {
      seq: row.seq,
      epoch: this.timelineStore.getEpoch(agentId),
      timestamp: row.timestamp,
    });

    return event;
  }

  private recordSubmittedPrompt(
    agent: ActiveManagedAgent,
    prompt: AgentPromptInput,
    clientMessageId: string,
    outcome: "accepted" | "rejected",
    options?: { messageId?: string; providerMessageId?: string; turnId?: string },
  ): void {
    const text = submittedPromptText(prompt);
    const prepared = this.sentAttachments
      ? prepareSentAttachments(sentPromptParts(prompt))
      : { attachments: [], images: [], blobs: new Map() };
    if (
      (prepared.attachments.length > 0 || prepared.images.length > 0) &&
      !this.timelineStore.getSubmittedUserMessage(agent.id, clientMessageId)
    ) {
      this.rememberSentAttachments(agent.id, { clientMessageId, text }, prepared);
    }
    if (options?.providerMessageId) {
      this.rememberProviderMessageId(agent.id, clientMessageId, options.providerMessageId);
    }
    const items = projectAgentMessages({
      type: "user_message",
      text,
      clientMessageId,
      ...(options?.messageId ? { messageId: options.messageId } : {}),
      ...(prepared.attachments.length > 0 ? { attachments: prepared.attachments } : {}),
      ...(prepared.images.length > 0 ? { images: prepared.images } : {}),
    });
    for (const item of items) {
      // Human attempts stay in history on rejection; delivery notifications require acceptance.
      if (outcome === "rejected" && item.type !== "user_message") continue;
      this.recordSubmittedPromptItem(agent, item, options);
    }
  }

  private recordSubmittedPromptItem(
    agent: ActiveManagedAgent,
    item: AgentTimelineItem,
    options?: { providerMessageId?: string; turnId?: string },
  ): void {
    if (
      item.type === "user_message" &&
      item.clientMessageId &&
      this.timelineStore.getSubmittedUserMessage(agent.id, item.clientMessageId)
    )
      return;
    this.touchUpdatedAt(agent);
    if (item.type === "user_message") {
      this.maybeGenerateChatTitle(agent, item.text);
      agent.lastUserMessageAt = new Date();
    }
    this.recordAndDispatchTimelineItem(agent.id, item, agent.provider, options?.turnId, options);
  }

  // The first root agent of a chat whose title was set explicitly takes that title instead of
  // deriving one from its prompt.
  private async adoptChatRecordTitle(agent: ManagedAgent, createdAt: number): Promise<boolean> {
    if (!agent.workspaceId || agent.labels[PARENT_AGENT_ID_LABEL] || !this.resolveChatRecordTitle) {
      return false;
    }
    const workspaceId = agent.workspaceId;
    // Registry records, not live agents: a released or restarted sibling is still a sibling.
    const siblings = await this.registry?.listByWorkspace(workspaceId);
    if (siblings?.some((other) => other.id !== agent.id && !other.archivedAt)) return false;
    const recordTitle = await this.resolveChatRecordTitle(workspaceId);
    if (!recordTitle || !this.registry) return false;
    const updated = await this.runLifecycleMutation(agent.id, () =>
      this.registry!.updateRecord(agent.id, (current) => {
        if (
          current.archivedAt ||
          Date.parse(current.createdAt) !== createdAt ||
          (current.title && !current.provisionalTitle)
        ) {
          return null;
        }
        return { ...current, title: recordTitle, provisionalTitle: undefined };
      }),
    );
    if (!updated) return false;
    const live = this.agents.get(agent.id);
    if (live) this.emitState(live, { persist: false });
    return true;
  }

  private maybeGenerateChatTitle(agent: ManagedAgent, prompt: string): void {
    const registry = this.registry;
    if (!registry || agent.lastUserMessageAt || agent.internal) return;
    const { provisionalTitle } = resolveCreateAgentTitles({ initialPrompt: prompt });
    if (!provisionalTitle) return;

    const createdAt = agent.createdAt.getTime();
    void (async () => {
      if (await this.adoptChatRecordTitle(agent, createdAt)) return;
      const initial = await this.runLifecycleMutation(agent.id, () =>
        registry.updateRecord(agent.id, (current) => {
          if (
            current.archivedAt ||
            Date.parse(current.createdAt) !== createdAt ||
            (current.title && !current.provisionalTitle)
          ) {
            return null;
          }
          return { ...current, title: current.title || provisionalTitle, provisionalTitle: true };
        }),
      );
      if (!initial) return;
      const live = this.agents.get(agent.id);
      if (live) this.emitState(live, { persist: false });
      if (
        !this.generateChatTitle ||
        !agent.workspaceId ||
        agent.background ||
        this.isAutoNamingEnabled?.() === false
      )
        return;

      const title = await this.generateChatTitle(this, agent, prompt);
      const updated = await this.runLifecycleMutation(agent.id, () =>
        registry.updateRecord(agent.id, (current) => {
          // An explicit rename clears the provisional flag even when its text matches the fallback.
          if (
            this.isAutoNamingEnabled?.() === false ||
            current.archivedAt ||
            current.createdAt !== initial.createdAt ||
            current.title !== initial.title ||
            !current.provisionalTitle
          ) {
            return null;
          }
          return { ...current, title, provisionalTitle: undefined };
        }),
      );
      if (updated) {
        const current = this.agents.get(agent.id);
        if (current) this.emitState(current, { persist: false });
        else this.dispatchStoredAgentState(updated);
      }
    })().catch((error) => {
      this.logger.warn({ err: error, agentId: agent.id }, "Failed to generate chat title");
    });
  }

  private reconcileSubmittedPromptEcho(
    agent: ActiveManagedAgent,
    item: Extract<AgentTimelineItem, { type: "user_message" }>,
    turnId?: string,
  ): AgentTimelineRow | null {
    const { clientMessageId, messageId } = item;
    if (!clientMessageId) return null;
    let existing = this.timelineStore.getSubmittedUserMessage(agent.id, clientMessageId);
    if (!existing) {
      this.recordSubmittedPromptItem(
        agent,
        { ...item, messageId: clientMessageId },
        {
          ...(messageId ? { providerMessageId: messageId } : {}),
          ...(turnId ? { turnId } : {}),
        },
      );
      existing = this.timelineStore.getSubmittedUserMessage(agent.id, clientMessageId);
    }
    if (!existing || existing.item.type !== "user_message") return null;
    if (messageId) {
      this.rememberProviderMessageId(agent.id, clientMessageId, messageId);
      const enriched = this.timelineStore.enrichSubmittedUserMessage(
        agent.id,
        clientMessageId,
        messageId,
      );
      if (enriched) this.timelineArchive?.put(agent.id, enriched);
    }
    return existing;
  }

  private async appendSystemErrorTimelineMessage(
    agent: ActiveManagedAgent,
    provider: AgentProvider,
    message: string,
    options?: { fromHistory?: boolean },
  ): Promise<void> {
    if (options?.fromHistory) {
      return;
    }

    const normalized = message.trim();
    if (!normalized) {
      return;
    }

    const text = `${SYSTEM_ERROR_PREFIX} ${normalized}`;
    const lastItem = this.timelineStore.getLastItem(agent.id);
    if (lastItem?.type === "assistant_message" && lastItem.text === text) {
      return;
    }

    const item: AgentTimelineItem = { type: "assistant_message", text };
    const row = this.recordTimeline(agent.id, item);
    this.dispatchStream(
      agent.id,
      {
        type: "timeline",
        item,
        provider,
      },
      {
        seq: row.seq,
        epoch: this.timelineStore.getEpoch(agent.id),
        timestamp: row.timestamp,
      },
    );
  }

  private formatTurnFailedMessage(
    event: Extract<AgentStreamEvent, { type: "turn_failed" }>,
  ): string {
    const base = event.error.trim();
    const parts = [base.length > 0 ? base : "Provider run failed"];
    const code = event.code?.trim();
    if (code) {
      parts.push(`code: ${code}`);
    }
    const diagnostic = event.diagnostic?.trim();
    if (diagnostic && diagnostic !== base) {
      parts.push(diagnostic);
    }
    return parts.join("\n\n");
  }

  private recordTimeline(
    agentId: string,
    item: AgentTimelineItem,
    options?: {
      timestamp?: string;
      providerMessageId?: string;
      turnId?: string;
      carried?: boolean;
    },
  ): AgentTimelineRow {
    const row = this.timelineStore.append(agentId, this.redactOutput(item), options);
    this.timelineArchive?.put(agentId, row, options?.carried ? { carried: true } : undefined);
    return row;
  }

  private emitState(agent: ManagedAgent, options?: { persist?: boolean }): void {
    if (agent.lifecycle !== "running" && agent.lifecycle !== "initializing") {
      this.timelineArchive?.markTurnClosed(agent.id, timelineSessionKey(agent.persistence));
    }
    // Keep attention as an edge-triggered unread signal, not a level signal.
    this.checkAndSetAttention(agent);
    if (options?.persist !== false) {
      this.enqueueBackgroundPersist(agent);
    }

    this.syncFeaturesFromSession(agent);

    this.logger.trace(
      {
        agentId: agent.id,
        provider: agent.provider,
        sessionId: agent.persistence?.sessionId ?? undefined,
        turnId: agent.activeForegroundTurnId ?? undefined,
        lifecycle: agent.lifecycle,
        activeForegroundTurnId: agent.activeForegroundTurnId,
        pendingPermissions: agent.pendingPermissions.size,
        persist: options?.persist !== false,
      },
      "agent.manager.emit_state",
    );

    this.dispatch({
      type: "agent_state",
      agent: { ...agent },
    });
  }

  private syncFeaturesFromSession(agent: ManagedAgent): void {
    if ("session" in agent && agent.session?.features) {
      agent.features = agent.session.features;
    }
  }

  private checkAndSetAttention(agent: ManagedAgent): void {
    const previousStatus = this.previousStatuses.get(agent.id);
    const currentStatus = agent.lifecycle;

    // Track the new status
    this.previousStatuses.set(agent.id, currentStatus);

    if (!raisesAttention(agent)) {
      return;
    }

    if (previousStatus !== "error" && currentStatus === "error") {
      this.raiseErrorAttention(agent);
      return;
    }

    if (agent.attention.requiresAttention) {
      return;
    }

    if (previousStatus === "running" && currentStatus === "idle") {
      agent.attention = {
        requiresAttention: true,
        attentionReason: "finished",
        attentionTimestamp: new Date(),
      };
      this.broadcastAgentAttention(agent, "finished");
    }
  }

  // The failed state is only shown while error attention is unread, so every new failure raises
  // it, including one that keeps the lifecycle at "error". An error outranks an unread finish,
  // which would otherwise make the failure look green.
  private raiseErrorAttention(agent: ManagedAgent): void {
    if (!raisesAttention(agent)) {
      return;
    }
    if (agent.attention.requiresAttention && agent.attention.attentionReason !== "finished") {
      return;
    }
    agent.attention = {
      requiresAttention: true,
      attentionReason: "error",
      attentionTimestamp: new Date(),
    };
    this.broadcastAgentAttention(agent, "error");
  }

  private enqueueBackgroundPersist(agent: ManagedAgent): void {
    const task = this.persistSnapshot(agent).catch((err) => {
      this.logger.error({ err, agentId: agent.id }, "Failed to persist agent snapshot");
    });
    this.trackBackgroundTask(task);
  }

  private trackBackgroundTask(task: Promise<void>): void {
    this.backgroundTasks.add(task);
    void task.finally(() => {
      this.backgroundTasks.delete(task);
    });
  }

  private trackAgentRegistrationOperation<T>(result: Promise<T>): Promise<T> {
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    this.agentRegistrationTasks.add(settled);
    void settled.then(() => {
      this.agentRegistrationTasks.delete(settled);
      return undefined;
    });
    return result;
  }

  /**
   * Flush any background persistence work (best-effort).
   */
  async flush(): Promise<void> {
    await this.flushTasks({ includeAgentRegistrations: false });
  }

  /**
   * Flush persistence and agent registrations that crossed the synchronous
   * shutdown barrier. Those registrations own provider sessions until they
   * either install them or close them.
   */
  async flushForShutdown(): Promise<void> {
    await this.flushTasks({ includeAgentRegistrations: true });
  }

  private async flushTasks(options: { includeAgentRegistrations: boolean }): Promise<void> {
    this.agentStreamCoalescer.flushAll();
    this.timelineArchive?.flush();
    // Drain tasks, including tasks spawned while awaiting.
    while (
      this.backgroundTasks.size > 0 ||
      (options.includeAgentRegistrations && this.agentRegistrationTasks.size > 0)
    ) {
      const pending = options.includeAgentRegistrations
        ? [...this.backgroundTasks, ...this.agentRegistrationTasks]
        : [...this.backgroundTasks];
      await Promise.allSettled(pending);
    }
  }

  private broadcastAgentAttention(
    agent: ManagedAgent,
    reason: "finished" | "error" | "permission",
    vaultCommand?: string,
  ): void {
    if (isDelegatedAgent(agent)) {
      return;
    }

    this.onAgentAttention?.({
      agentId: agent.id,
      provider: agent.provider,
      reason,
      ...(vaultCommand === undefined ? {} : { vaultCommand }),
    });
  }

  /**
   * Tells the user's clients that a chat is blocked on the vault. It is a notification only: the
   * request is not a pending permission, because an agent can answer those and a vault request
   * needs the user's proof.
   */
  raiseVaultAttention(agentId: string, command: string): void {
    const agent = this.agents.get(agentId);
    if (!agent || !raisesAttention(agent)) return;
    this.broadcastAgentAttention(agent, "permission", command);
  }

  private redactOutput<T>(value: T): T {
    return this.vault ? redactStrings(value, this.vault.redactor) : value;
  }

  private dispatchStream(
    agentId: string,
    rawEvent: AgentStreamEvent,
    metadata?: {
      seq?: number;
      epoch?: string;
      timestamp?: string;
    },
  ): void {
    const event = this.redactOutput(rawEvent);
    const agent = this.agents.get(agentId);
    this.logger.trace(
      {
        agentId,
        provider: event.provider,
        sessionId: agent?.persistence?.sessionId ?? undefined,
        turnId: getAgentStreamEventTurnId(event),
        metadata,
        event,
      },
      "agent.manager.dispatch_stream",
    );
    this.dispatch({ type: "agent_stream", agentId, event, ...metadata });
    if (this.pluginLifecycle && agent && !agent.internal && event.type !== "timeline") {
      publishAgentStream(
        this.pluginLifecycle,
        describeHookAgent({ ...agent, title: agent.config.title }),
        event,
      );
    }
  }

  private dispatch(event: AgentManagerEvent): void {
    for (const subscriber of this.subscribers) {
      if (
        subscriber.agentId &&
        (event.type === "agent_stream" || event.type === "agent_removed") &&
        subscriber.agentId !== event.agentId
      ) {
        continue;
      }
      if (
        subscriber.agentId &&
        event.type === "background_work" &&
        subscriber.agentId !== event.agentId
      ) {
        continue;
      }
      if (
        subscriber.agentId &&
        event.type === "agent_state" &&
        subscriber.agentId !== event.agent.id
      ) {
        continue;
      }
      if (
        subscriber.agentId &&
        event.type === "provider_subagent" &&
        subscriber.agentId !==
          (event.event.type === "upsert"
            ? event.event.subagent.parentAgentId
            : event.event.parentAgentId)
      ) {
        continue;
      }
      // Global subscribers (no agentId) skip internal agents unless they opted in.
      if (
        !subscriber.agentId &&
        !subscriber.includeInternal &&
        this.eventBelongsToInternalAgent(event)
      ) {
        continue;
      }
      subscriber.callback(event);
    }
  }

  private eventBelongsToInternalAgent(event: AgentManagerEvent): boolean {
    if (event.type === "agent_state") return event.agent.internal === true;
    if (event.type === "agent_stored_state")
      return this.agents.get(event.agentId)?.internal === true;
    if (event.type === "agent_removed") return event.internal;
    if (event.type === "agent_stream") return this.agents.get(event.agentId)?.internal === true;
    if (event.type === "background_work") return this.agents.get(event.agentId)?.internal === true;
    if (event.type !== "provider_subagent") return false;
    const parentAgentId =
      event.event.type === "upsert"
        ? event.event.subagent.parentAgentId
        : event.event.parentAgentId;
    return this.agents.get(parentAgentId)?.internal === true;
  }

  private async normalizeConfig(
    config: AgentSessionConfig,
    options: NormalizeConfigOptions = {},
  ): Promise<AgentSessionConfig> {
    const normalized: AgentSessionConfig = { ...config };

    // Always resolve cwd to absolute path for consistent history file lookup
    if (normalized.cwd) {
      normalized.cwd = resolve(normalized.cwd);
      // Only a session that will run in the directory needs it to still be there. Reading
      // an archived agent's history runs nothing, and must survive the worktree it ran in
      // being removed when its workspace was archived.
      if (options.purpose !== "history") {
        await assertUsableWorkingDirectory(normalized.cwd);
      }
    }

    if (typeof normalized.model === "string") {
      const trimmed = normalized.model.trim();
      normalized.model = trimmed.length > 0 && trimmed !== "default" ? trimmed : undefined;
    }

    const shouldResolveDefaultModel = options.resolveDefaultModel ?? true;
    if (shouldResolveDefaultModel && !normalized.model) {
      const defaultModelId = await this.resolveDefaultModelId(normalized);
      if (defaultModelId) {
        normalized.model = defaultModelId;
      }
    }

    return this.applyProviderConfiguration(normalized);
  }

  private applyProviderConfiguration(config: AgentSessionConfig): AgentSessionConfig {
    const definition = this.providerDefinitions.get(config.provider);
    this.validateToolPolicyServers(config);
    if (config.toolPolicy && !definition?.applyToolPolicy) {
      throw new Error(
        `Provider '${config.provider}' cannot preapprove exact MCP tools for unattended execution`,
      );
    }
    return definition?.applyToolPolicy
      ? definition.applyToolPolicy(config, config.toolPolicy)
      : config;
  }

  private validateToolPolicyServers(config: AgentSessionConfig): void {
    if (!config.toolPolicy) return;
    const serverNames = new Set(Object.keys(config.mcpServers ?? {}));
    for (const grant of config.toolPolicy.preapproved) {
      if (serverNames.has(grant.server)) continue;
      throw new Error(
        `toolPolicy preapproval '${grant.server}.${grant.tool}' requires MCP server '${grant.server}' in the same agent request`,
      );
    }
  }

  private async resolveDefaultModelId(config: AgentSessionConfig): Promise<string | undefined> {
    const client = this.clients.get(config.provider);
    if (!client) {
      return undefined;
    }
    try {
      const catalog = await client.fetchCatalog({
        scope: "workspace",
        cwd: config.cwd,
        force: false,
      });
      return (catalog.models.find((model) => model.isDefault) ?? catalog.models[0])?.id;
    } catch {
      // Provider may not support model listing — leave model undefined.
      return undefined;
    }
  }

  private async prepareSessionConfig(
    config: AgentSessionConfig,
    agentId: string,
    options: {
      env?: Record<string, string>;
      purpose?: AgentResumePurpose;
      background?: boolean;
      labels?: Record<string, string>;
      withoutAppTools?: boolean;
    } = {},
  ): Promise<PreparedSessionConfig> {
    const storedConfig = await this.normalizeConfig(stripInternalPimiMcpServer(config), {
      env: options.env,
      purpose: options.purpose,
    });
    if (options.withoutAppTools) {
      // The caller's own MCP servers stay: an internal query can bring its own bounded tools.
      const launchConfig = { ...storedConfig };
      delete launchConfig.daemonAppendSystemPrompt;
      return { storedConfig, launchConfig, pimiToolPolicy: { enabled: false }, attackRun: false };
    }
    const { pimiToolPolicy, parts } = await this.resolvePimiInstructionParts(storedConfig, options);
    const launchConfig = this.applyDaemonAppendSystemPrompt(
      withRuntimePimiMcpServer({
        config: storedConfig,
        agentId,
        mcpBaseUrl:
          this.pimiToolsEnabled && isPimiToolPolicyEnabled(pimiToolPolicy) ? this.mcpBaseUrl : null,
        mcpAuthToken: this.mcpCallerAuthToken?.(agentId) ?? this.mcpAuthToken,
      }),
      parts,
    );
    return {
      storedConfig,
      launchConfig,
      pimiToolPolicy,
      attackRun: carriesAttackRun(options),
    };
  }

  /**
   * The Pimi instruction parts a launch of this config appends. Launch and the Instructions view
   * both call this, so the view cannot drift from what the agent gets.
   */
  private async resolvePimiInstructionParts(
    storedConfig: AgentSessionConfig,
    options: { purpose?: AgentResumePurpose; background?: boolean },
  ): Promise<{
    pimiToolPolicy: ProviderPimiToolsPolicy | undefined;
    parts: PimiInstructionPart[];
  }> {
    const pimiToolPolicy = this.pimiToolsEnabled
      ? this.resolvePimiToolPolicy(storedConfig.provider)
      : { enabled: false };
    const interactiveChat =
      !storedConfig.internal && !options.background && options.purpose !== "history";
    const visualizeSkillReady =
      interactiveChat &&
      this.clients.get(storedConfig.provider)?.capabilities.readsBundledSkills === true &&
      (await this.isSkillAvailable("pimi-visualize"));
    const guideToolReady =
      this.pimiToolsEnabled && isPimiToolEnabled(pimiToolPolicy, PIMI_VISUALIZATION_GUIDE_TOOL);
    let visualizationInstructions = PIMI_VISUALIZATION_INSTRUCTIONS;
    if (visualizeSkillReady) visualizationInstructions = PIMI_VISUALIZATION_BRIEF;
    else if (guideToolReady) visualizationInstructions = PIMI_VISUALIZATION_TOOL_BRIEF;
    const canRecallMemory = Boolean(
      this.mcpCallerAuthToken && !storedConfig.internal && options.purpose !== "history",
    );
    const parts = buildPimiInstructionParts({
      interactiveChat,
      config: storedConfig,
      hostToolsEnabled: this.pimiToolsEnabled,
      policy: pimiToolPolicy,
      visualizationInstructions,
      canRecallMemory,
      vaultInstructions: canRecallMemory && this.vault ? this.vault.instructions() : [],
    });
    return { pimiToolPolicy, parts };
  }

  /** The host System prompt and Pimi parts of an agent's config, as the next launch would send. */
  async describePimiInstructions(
    config: AgentSessionConfig,
  ): Promise<{ hostPrompt: string; parts: PimiInstructionPart[] }> {
    const { parts } = await this.resolvePimiInstructionParts(config, {});
    return { hostPrompt: this.appendSystemPrompt.trim(), parts };
  }

  private applyDaemonAppendSystemPrompt(
    config: AgentSessionConfig,
    parts: readonly PimiInstructionPart[],
  ): AgentSessionConfig {
    const daemonAppendSystemPrompt = composeDaemonAppendPrompt(this.appendSystemPrompt, parts);
    const next = { ...config };
    delete next.daemonAppendSystemPrompt;

    return daemonAppendSystemPrompt
      ? {
          ...next,
          daemonAppendSystemPrompt,
        }
      : next;
  }

  private async buildLaunchContext(
    agentId: string,
    client: AgentClient,
    cwd: string,
    pimiToolPolicy: ProviderPimiToolsPolicy | undefined,
    env?: Record<string, string>,
    opening?: {
      reason: PluginSessionOpenRequest["reason"];
      purpose: PluginSessionOpenRequest["purpose"];
      workspaceId?: string | null;
      title?: string | null;
      labels?: Record<string, string>;
      /** The session leads a crew, so its tools include `delegate`. */
      crew?: boolean;
    },
  ): Promise<AgentLaunchContext> {
    // A plugin changing during this open must still make the resulting session stale.
    const generation = this.sessionOpenGeneration;
    this.detachPluginTools(agentId);
    let mcpServers: AgentSessionConfig["mcpServers"];
    let mcpServerOwners: Record<string, string> | undefined;
    if (this.pluginLifecycle) {
      const request = {
        agentId,
        provider: client.provider,
        cwd,
        workspaceId: opening?.workspaceId ?? null,
        reason: opening?.reason ?? "resume",
        purpose: opening?.purpose ?? "interactive",
        env: { ...env },
        title: opening?.title ?? null,
        labels: opening?.labels ?? {},
        tools: [],
        mcpServers: {},
      };
      const transformed = await this.pluginLifecycle.before("agent.open.before", request);
      env = transformed.env;
      if (request.purpose === "interactive") {
        this.attachedPluginTools.set(agentId, transformed.tools as AttachedAgentTool[]);
        mcpServers = transformed.mcpServers;
        mcpServerOwners = transformed.mcpServerOwners;
      }
    }
    const context: AgentLaunchContext = {
      agentId,
      mcpServers,
      mcpServerOwners,
      env: {
        ...env,
        ...agentIdentityEnv({ agentId, cwd, opening }),
      },
    };
    const useNativeTools =
      this.pimiToolsEnabled &&
      isPimiToolPolicyEnabled(pimiToolPolicy) &&
      client.capabilities.supportsNativePimiTools;
    if (
      this.pimiToolCatalogFactory &&
      (useNativeTools || this.getPluginTools(agentId).length > 0)
    ) {
      try {
        const toolContext = launchToolContext(agentId, pimiToolPolicy, opening);
        const catalog = await this.pimiToolCatalogFactory(toolContext);
        if (useNativeTools)
          Object.assign(context, await this.nativePimiTools(catalog, toolContext));
      } catch (error) {
        this.detachPluginTools(agentId);
        throw error;
      }
    }
    this.sessionOpenGenerations.set(agentId, generation);
    return context;
  }

  /** A crew lead's native subagents get the lead's tools without `delegate`, which acts as the lead. */
  private async nativePimiTools(
    catalog: PimiToolCatalog,
    toolContext: PimiToolRuntimeContext,
  ): Promise<Pick<AgentLaunchContext, "pimiTools" | "pimiChildTools">> {
    const pimiTools = lazyPimiToolCatalog(catalog);
    if (!this.pimiToolCatalogFactory || !catalog.tools.has(CREW_DELEGATE_TOOL))
      return { pimiTools };
    const subagent = await this.pimiToolCatalogFactory({ ...toolContext, crew: false });
    return { pimiTools, pimiChildTools: lazyPimiToolCatalog(subagent) };
  }

  private resolveProviderLaunchConfig(
    launchConfig: AgentSessionConfig,
    launchContext: AgentLaunchContext,
  ): AgentSessionConfig {
    const savedServerNames = new Set(
      Object.keys(stripInternalPimiMcpServer(launchConfig).mcpServers ?? {}),
    );
    for (const name of Object.keys(launchContext.mcpServers ?? {})) {
      const owner = launchContext.mcpServerOwners?.[name];
      if (name === PIMI_MCP_SERVER_NAME || savedServerNames.has(name)) {
        const existingOwner = savedServerNames.has(name)
          ? "agent saved configuration"
          : "Pimi internal MCP server";
        throw new Error(`MCP server '${name}' from plugin ${owner} collides with ${existingOwner}`);
      }
    }
    const merged =
      Object.keys(launchContext.mcpServers ?? {}).length > 0
        ? {
            ...launchConfig,
            mcpServers: { ...launchConfig.mcpServers, ...launchContext.mcpServers },
          }
        : launchConfig;
    const withMcp = this.applyPackagePolicyToMcpServers(
      launchContext.pimiTools ? stripInternalPimiMcpServer(merged) : merged,
    );
    // A chat that switched providers has a transcript the new provider may need to read.
    const configured =
      launchContext.agentId && this.handoff.controller.hasTranscript(launchContext.agentId)
        ? withTranscriptReadAccess(
            withMcp,
            this.handoff.controller.directory(launchContext.agentId),
            this.providerDefinitions.get(withMcp.provider)?.derivedFromProviderId,
          )
        : withMcp;
    if (!configured.toolPolicy || configured.mcpServers?.[PIMI_MCP_SERVER_NAME]) return configured;
    // If the user disables Pimi tools, don't give the provider an approval entry
    // for a server that is no longer attached when the chat is resumed.
    const grants = configured.toolPolicy.preapproved;
    const preapproved = grants.filter((grant) => grant.server !== PIMI_MCP_SERVER_NAME);
    if (preapproved.length === grants.length) return configured;
    return { ...configured, toolPolicy: preapproved.length ? { preapproved } : undefined };
  }

  listLaunchedMcpServers(): McpPackageSource[] {
    return [...this.launchedMcpServers.values()];
  }

  private applyPackagePolicyToMcpServers(config: AgentSessionConfig): AgentSessionConfig {
    const servers = config.mcpServers;
    if (!servers) return config;
    const policy = this.getPackagePolicy();
    const now = Date.now();
    const rewritten: Record<string, McpServerConfig> = {};
    for (const [name, server] of Object.entries(servers)) {
      if (server.type !== "stdio") {
        rewritten[name] = server;
        continue;
      }
      const argv = [server.command, ...(server.args ?? [])];
      this.launchedMcpServers.set(`${name}\0${argv.join("\0")}`, { name, argv });
      const result = applyPackagePolicy(argv, policy, now);
      if (!result.managed) {
        rewritten[name] = server;
        continue;
      }
      const [command, ...args] = result.argv;
      rewritten[name] = { ...server, command, args };
    }
    return { ...config, mcpServers: rewritten };
  }

  private async requireAvailableClient(options: { provider: AgentProvider }): Promise<AgentClient> {
    const client = this.clients.get(options.provider);
    if (!client) {
      const configuredProviders = this.getConfiguredProviderIds();
      throw new Error(
        `Unknown provider '${options.provider}'. Configured providers: ${formatProviderList(
          configuredProviders,
        )}.`,
      );
    }

    let unavailableReason: string | null = null;
    try {
      const available = await client.isAvailable();
      if (available) {
        return client;
      }
    } catch (error) {
      unavailableReason = error instanceof Error ? error.message : String(error);
    }

    const availableProviders = (await this.listProviderAvailability())
      .filter((entry) => entry.available)
      .map((entry) => entry.provider);
    const providerList = formatProviderList(availableProviders);
    const reason = unavailableReason ? ` Reason: ${unavailableReason}.` : "";
    throw new Error(
      `Provider '${options.provider}' is not available.${reason} Available providers: ${providerList}. Use one of those providers, or install/configure '${options.provider}'.`,
    );
  }

  private requireEnabledProvider(provider: AgentProvider): void {
    if (this.providerEnabled.get(provider) === false) {
      throw new Error(`Provider '${provider}' is disabled`);
    }
  }

  private getConfiguredProviderIds(): AgentProvider[] {
    return Array.from(new Set([...this.providerEnabled.keys(), ...this.clients.keys()]));
  }

  private requireClient(provider: AgentProvider): AgentClient {
    const client = this.clients.get(provider);
    if (!client) {
      throw new Error(`No client registered for provider '${provider}'`);
    }
    return client;
  }

  private async syncNativeArchiveState(
    provider: AgentProvider,
    persistence: AgentPersistenceHandle | null | undefined,
    state: "archive" | "restore",
  ): Promise<void> {
    if (!persistence) return;
    const client = this.clients.get(provider);
    const sync =
      state === "archive" ? client?.archiveNativeSession : client?.unarchiveNativeSession;
    if (!sync) return;
    if (state === "restore") {
      await sync.call(client, persistence);
      return;
    }
    try {
      await sync.call(client, persistence);
    } catch (error) {
      this.logger.warn(
        { error, provider, sessionId: persistence.sessionId },
        "Failed to archive native session (best-effort)",
      );
    }
  }

  private requireAgent(id: string): LiveManagedAgent {
    const normalizedId = validateAgentId(id, "requireAgent");
    const agent = this.agents.get(normalizedId);
    if (!agent) {
      throw new Error(`Unknown agent '${normalizedId}'`);
    }
    return agent;
  }

  private requireSessionAgent(id: string): ActiveManagedAgent {
    const agent = this.requireAgent(id);
    if (agent.session === null) {
      throw new Error(`Agent '${agent.id}' has no managed session`);
    }
    return agent;
  }

  private requirePublicAgent(id: string): LiveManagedAgent {
    const agent = this.requireAgent(id);
    if (agent.internal) {
      throw new Error(`Unknown agent '${agent.id}'`);
    }
    return agent;
  }
}

function matchesImportableSessionQuery(
  session: ImportableProviderSession,
  rawQuery: string | undefined,
): boolean {
  const query = rawQuery?.trim().toLowerCase();
  if (!query) return true;
  const cwdBasename = basename(session.cwd.replaceAll("\\", "/"));
  return [session.title, session.firstPromptPreview, session.lastPromptPreview, cwdBasename].some(
    (value) => value?.toLowerCase().includes(query),
  );
}
