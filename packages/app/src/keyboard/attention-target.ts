import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useSessionStore } from "@/stores/session-store";
import { deriveEffectiveWorkspaceStatus } from "@/workspace-status";
import { resolveWorkspaceMapKeyByIdentity } from "@/utils/workspace-identity";
import type { SidebarShortcutWorkspaceTarget } from "@/utils/sidebar-shortcuts";

// Waiting on the user first, then failed, then finished and unread, then running.
const RANK: Record<string, number> = { needs_input: 0, failed: 1, attention: 2, running: 3 };

function rankOf(target: SidebarShortcutWorkspaceTarget): number | null {
  const session = useSessionStore.getState().sessions[target.serverId];
  if (!session) return null;
  const key = resolveWorkspaceMapKeyByIdentity({
    workspaces: session.workspaces,
    workspaceId: target.workspaceId,
  });
  const workspace = key ? session.workspaces.get(key) : null;
  if (!workspace) return null;
  const { status } = deriveEffectiveWorkspaceStatus({
    serverId: target.serverId,
    workspace,
    pendingCreateAttempts: useCreateFlowStore.getState().pendingByDraftId,
    workspaceAgentActivity: session.workspaceAgentActivity,
  });
  return RANK[status] ?? null;
}

/**
 * The next chat that needs the user, in rank order then sidebar order. Pressing
 * the key again from that chat moves to the one after it and wraps. Runs only on
 * the key press: one status read per visible sidebar chat.
 */
export function pickNextAttentionTarget(
  targets: ReadonlyArray<SidebarShortcutWorkspaceTarget>,
  current: SidebarShortcutWorkspaceTarget | null,
): SidebarShortcutWorkspaceTarget | null {
  const ranked = targets
    .map((target, index) => ({ target, index, rank: rankOf(target) }))
    .filter((entry): entry is typeof entry & { rank: number } => entry.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.index - b.index);
  if (ranked.length === 0) return null;
  const at = current
    ? ranked.findIndex(
        (entry) =>
          entry.target.serverId === current.serverId &&
          entry.target.workspaceId === current.workspaceId,
      )
    : -1;
  const next = ranked[(at + 1) % ranked.length]?.target ?? null;
  if (next && current && ranked.length === 1 && at === 0) return null;
  return next;
}
