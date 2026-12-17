import { ATTACK_RUN_LABEL, getParentAddressFromLabels } from "@pimi/protocol/agent-labels";
import type { ProviderSubagentDescriptorPayload } from "@pimi/protocol/messages";
import type { Agent } from "@/stores/session-store";
import { isVisibleChatAgent, selectWorkspaceChat } from "@/chats/workspace-chat";
import {
  managedSubagentStatusBucket,
  providerSubagentStatusBucket,
  SUBAGENT_STATUS_ORDER,
  type SubagentStatusBucket,
} from "./status";
import { resolveRowLabel } from "./track-presentation";
import { isWorkspaceRootAgent } from "./workspace-root-policy";

/** One child as the sidebar lineage draws it. Only fields the row paints, so equality stays cheap. */
export type SidebarLineageWorker =
  | {
      kind: "agent";
      serverId: string;
      agentId: string;
      provider: Agent["provider"];
      title: string | null;
      bucket: SubagentStatusBucket;
    }
  | {
      kind: "provider";
      serverId: string;
      workspaceId: string;
      parentAgentId: string;
      subagentId: string;
      provider: ProviderSubagentDescriptorPayload["provider"];
      title: string | null;
      bucket: SubagentStatusBucket;
    };

/** An additional user-opened agent chat living in another tab of the same workspace. */
export type SidebarWorkspaceTabAgent = Extract<SidebarLineageWorker, { kind: "agent" }>;

/** A workspace's extra agent tabs and the subagent children its chats started. */
export interface SidebarLineage {
  serverId: string;
  /** The chat's primary agent. */
  agentId: string;
  /** Additional root agent chats created in tabs of this workspace (e.g. via + → New Agent). */
  tabs: SidebarWorkspaceTabAgent[];
  workers: SidebarLineageWorker[];
}

interface SessionAgents {
  agents: ReadonlyMap<string, Agent>;
}

/** The slice of the provider-subagent store the lineage reads. */
export interface ProviderSubagentsSnapshot {
  descriptors: ReadonlyMap<string, ProviderSubagentDescriptorPayload>;
  hiddenFromTrack: ReadonlySet<string>;
}

export function sidebarLineageWorkspaceKey(serverId: string, workspaceId: string): string {
  return `${serverId}:${workspaceId}`;
}

interface WorkspaceEntry {
  serverId: string;
  primaryAgentId: string;
  tabs: Array<{ createdAt: number; agent: SidebarWorkspaceTabAgent }>;
  workers: Array<{ createdAt: number; worker: SidebarLineageWorker }>;
}

/**
 * Every workspace with either additional root agent tabs or subagent children, keyed by
 * `sidebarLineageWorkspaceKey`. One pass over the agents and provider descriptors.
 *
 * Additional root agent tabs (opened via `+` -> New Agent inside a workspace) are surfaced
 * directly so they never become unreachable orphans, while subagents sit under Lineage.
 */
export function buildSidebarLineageIndex(
  sessions: Readonly<Record<string, SessionAgents>>,
  providers: ProviderSubagentsSnapshot,
): Map<string, SidebarLineage> {
  const entries = new Map<string, WorkspaceEntry>();
  collectSiblingRootAgents(sessions, entries);
  collectManagedChildren(sessions, entries);
  collectProviderChildren(sessions, providers, entries);
  return finalizeWorkspaceEntries(entries);
}

function getOrCreateWorkspaceEntry(
  entries: Map<string, WorkspaceEntry>,
  serverId: string,
  workspaceId: string,
  primaryAgentId: string,
): WorkspaceEntry {
  const key = sidebarLineageWorkspaceKey(serverId, workspaceId);
  let entry = entries.get(key);
  if (!entry) {
    entry = { serverId, primaryAgentId, tabs: [], workers: [] };
    entries.set(key, entry);
  }
  return entry;
}

function collectSiblingRootAgents(
  sessions: Readonly<Record<string, SessionAgents>>,
  entries: Map<string, WorkspaceEntry>,
): void {
  for (const [serverId, session] of Object.entries(sessions)) {
    for (const agent of session.agents.values()) {
      if (!agent.workspaceId || !isVisibleChatAgent(agent) || agent.labels[ATTACK_RUN_LABEL]) {
        continue;
      }
      const parent = agent.parentAgentId ? session.agents.get(agent.parentAgentId) : undefined;
      if (!isWorkspaceRootAgent(agent, parent)) continue;
      const primary = selectWorkspaceChat(sessions, serverId, agent.workspaceId);
      if (!primary || primary.agentId === agent.id) continue;
      const entry = getOrCreateWorkspaceEntry(
        entries,
        serverId,
        agent.workspaceId,
        primary.agentId,
      );
      entry.tabs.push({
        createdAt: agent.createdAt.getTime(),
        agent: {
          kind: "agent",
          serverId: agent.serverId,
          agentId: agent.id,
          provider: agent.provider,
          title: agent.title,
          bucket: managedSubagentStatusBucket(agent),
        },
      });
    }
  }
}

/** The root agent a managed child is listed under, or null when the lineage leaves the child out. */
function lineageParent(
  sessions: Readonly<Record<string, SessionAgents>>,
  serverId: string,
  agent: Agent,
): Agent | null {
  if (!isVisibleChatAgent(agent)) return null;
  const address = getParentAddressFromLabels(agent.labels, serverId);
  if (!address) return null;
  const parent = sessions[address.serverId]?.agents.get(address.agentId);
  if (!parent || !isVisibleChatAgent(parent) || !parent.workspaceId) return null;
  const grandparent = parent.parentAgentId
    ? sessions[parent.serverId]?.agents.get(parent.parentAgentId)
    : undefined;
  if (!isWorkspaceRootAgent(parent, grandparent)) return null;
  return parent;
}

function collectManagedChildren(
  sessions: Readonly<Record<string, SessionAgents>>,
  entries: Map<string, WorkspaceEntry>,
): void {
  for (const [serverId, session] of Object.entries(sessions)) {
    for (const agent of session.agents.values()) {
      const parent = lineageParent(sessions, serverId, agent);
      if (!parent || !parent.workspaceId) continue;
      const primary = selectWorkspaceChat(sessions, parent.serverId, parent.workspaceId);
      const entry = getOrCreateWorkspaceEntry(
        entries,
        parent.serverId,
        parent.workspaceId,
        primary?.agentId ?? parent.id,
      );
      entry.workers.push({
        createdAt: agent.createdAt.getTime(),
        worker: {
          kind: "agent",
          serverId: agent.serverId,
          agentId: agent.id,
          provider: agent.provider,
          title: agent.title,
          bucket: managedSubagentStatusBucket(agent),
        },
      });
    }
  }
}

function collectProviderChildren(
  sessions: Readonly<Record<string, SessionAgents>>,
  providers: ProviderSubagentsSnapshot,
  entries: Map<string, WorkspaceEntry>,
): void {
  for (const [key, descriptor] of providers.descriptors) {
    // Nested provider children live in their own parent's track, as they do in the panel.
    if (descriptor.parentSubagentId || providers.hiddenFromTrack.has(key)) continue;
    const bucket = providerSubagentStatusBucket(descriptor.status);
    const serverId = key.slice(0, key.indexOf("\0"));
    const parent = sessions[serverId]?.agents.get(descriptor.parentAgentId);
    if (!parent || !isVisibleChatAgent(parent) || !parent.workspaceId) continue;
    const grandparent = parent.parentAgentId
      ? sessions[parent.serverId]?.agents.get(parent.parentAgentId)
      : undefined;
    if (!isWorkspaceRootAgent(parent, grandparent)) continue;
    const primary = selectWorkspaceChat(sessions, parent.serverId, parent.workspaceId);
    const entry = getOrCreateWorkspaceEntry(
      entries,
      parent.serverId,
      parent.workspaceId,
      primary?.agentId ?? parent.id,
    );
    entry.workers.push({
      createdAt: Date.parse(descriptor.createdAt),
      worker: {
        kind: "provider",
        serverId,
        workspaceId: parent.workspaceId,
        parentAgentId: descriptor.parentAgentId,
        subagentId: descriptor.id,
        provider: descriptor.provider,
        title: resolveRowLabel(descriptor.description) ?? resolveRowLabel(descriptor.title),
        bucket,
      },
    });
  }
}

function finalizeWorkspaceEntries(
  entries: ReadonlyMap<string, WorkspaceEntry>,
): Map<string, SidebarLineage> {
  const result = new Map<string, SidebarLineage>();
  for (const [workspaceKey, entry] of entries) {
    result.set(workspaceKey, {
      serverId: entry.serverId,
      agentId: entry.primaryAgentId,
      tabs: entry.tabs
        .sort((left, right) => left.createdAt - right.createdAt)
        .map(({ agent }) => agent),
      workers: entry.workers
        .sort(
          (left, right) =>
            SUBAGENT_STATUS_ORDER[left.worker.bucket] -
              SUBAGENT_STATUS_ORDER[right.worker.bucket] || left.createdAt - right.createdAt,
        )
        .map(({ worker }) => worker),
    });
  }
  return result;
}

/**
 * The session store notifies on every stream tick, and every workspace row runs its selector on
 * each one. The index is rebuilt only when an agent map or the provider descriptors are replaced,
 * and shared by all rows, so a row's selector is a few identity checks and a map lookup.
 */
let cachedMaps: Array<ReadonlyMap<string, Agent>> = [];
let cachedServerIds: string[] = [];
let cachedProviders: ProviderSubagentsSnapshot | null = null;
let cachedIndex: Map<string, SidebarLineage> | null = null;

function getSidebarLineageIndex(
  sessions: Readonly<Record<string, SessionAgents>>,
  providers: ProviderSubagentsSnapshot,
): Map<string, SidebarLineage> {
  const serverIds = Object.keys(sessions);
  const unchanged =
    cachedIndex !== null &&
    cachedProviders?.descriptors === providers.descriptors &&
    cachedProviders.hiddenFromTrack === providers.hiddenFromTrack &&
    serverIds.length === cachedServerIds.length &&
    serverIds.every(
      (serverId, index) =>
        cachedServerIds[index] === serverId && cachedMaps[index] === sessions[serverId]?.agents,
    );
  if (unchanged && cachedIndex) return cachedIndex;
  cachedServerIds = serverIds;
  cachedMaps = serverIds.map((serverId) => sessions[serverId]?.agents ?? new Map());
  cachedProviders = providers;
  cachedIndex = buildSidebarLineageIndex(sessions, providers);
  return cachedIndex;
}

export function selectSidebarLineage(
  sessions: Readonly<Record<string, SessionAgents>>,
  providers: ProviderSubagentsSnapshot,
  workspaceKey: string,
): SidebarLineage | null {
  return getSidebarLineageIndex(sessions, providers).get(workspaceKey) ?? null;
}
