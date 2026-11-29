import { useCallback, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFetchQuery, useReplicaQuery } from "@/data/query";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { usePointerCapabilities } from "@/hooks/pointer-capabilities";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";

// The list changes when the host rewrites a project's habits, once per few prompts typed.
const STARTERS_STALE_MS = 60_000;

/** The host's "Prompt suggestions" setting. On unless the user turned it off. */
export function usePromptSuggestionsEnabled(serverId: string): boolean {
  const { config } = useDaemonConfig(serverId);
  return config?.metadataGeneration.promptSuggestions !== false;
}

/**
 * Whether the composer shows a suggested prompt as ghost text taken with Tab. That needs a
 * keyboard and room; a touch screen or a narrow composer shows it as a chip to tap.
 */
export function useSuggestedPromptIsGhost(isCompactLayout?: boolean): boolean {
  const isCompactFormFactor = useIsCompactFormFactor();
  const { finePointer } = usePointerCapabilities();
  return isWeb && !(isCompactLayout ?? isCompactFormFactor) && finePointer;
}

// Composers on screen per host and chat. Two panes can show one chat, and the host is told the
// chat left the screen only when the last of them goes.
const watchers = new Map<string, number>();

function addWatcher(key: string, delta: 1 | -1): number {
  const count = (watchers.get(key) ?? 0) + delta;
  if (count > 0) watchers.set(key, count);
  else watchers.delete(key);
  return count;
}

/**
 * The prompt the host suggests typing next in one chat. While this is mounted in a visible panel
 * the host knows the chat's composer is on screen, writes a suggestion after each turn and pushes
 * it. `dismiss` tells the host the user has a draft, so it writes none for this turn.
 */
export function useNextPrompt(input: { serverId: string; agentId: string | null }): {
  text: string | null;
  dismiss: () => void;
} {
  const { serverId, agentId } = input;
  const queryClient = useQueryClient();
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const settingOn = usePromptSuggestionsEnabled(serverId);
  const isPanelVisible = useRetainedPanelActive();
  const queryKey = useMemo(() => ["prompt-next", serverId, agentId] as const, [serverId, agentId]);
  const enabled = Boolean(settingOn && agentId && client && isConnected && isPanelVisible);

  const query = useReplicaQuery({
    queryKey,
    enabled,
    pushEvent: "prompt.next.update",
    queryFn: async () => {
      if (!client || !agentId) return null;
      return (await client.promptNextWatch({ agentId })).text;
    },
  });

  useEffect(() => {
    if (!enabled || !client || !agentId) return;
    const observation = client.observePromptNext();
    observation.subscribe({
      // Fires on every (re)connect: pushes missed while offline are gone, so read again.
      snapshot: () => {
        void queryClient.invalidateQueries({ queryKey });
      },
      update: (message) => {
        if (message.type !== "prompt.next.update" || message.payload.agentId !== agentId) return;
        queryClient.setQueryData(queryKey, message.payload.text);
      },
    });
    const watchKey = `${serverId}:${agentId}`;
    addWatcher(watchKey, 1);
    // The read is what tells the host the composer is on screen, so a panel that comes back into
    // view reads again even when its cached answer is fresh.
    void queryClient.refetchQueries({ queryKey }, { cancelRefetch: false });
    return () => {
      void observation.release().catch(() => undefined);
      if (addWatcher(watchKey, -1) === 0) {
        void client.promptNextUnwatch({ agentId }).catch(() => undefined);
      }
    };
  }, [agentId, client, enabled, queryClient, queryKey, serverId]);

  const dismiss = useCallback(() => {
    if (!enabled || !client || !agentId) return;
    queryClient.setQueryData(queryKey, null);
    void client.promptNextDismiss({ agentId }).catch(() => undefined);
  }, [agentId, client, enabled, queryClient, queryKey]);

  return { text: enabled ? (query.data ?? null) : null, dismiss };
}

export interface PromptStarter {
  text: string;
  /** False when the text is only the opening words of a prompt the person finishes. */
  complete: boolean;
}

/** What the user usually opens a chat with on this provider in this project. */
function usePromptStarters(input: {
  serverId: string;
  projectId: string | null;
  provider: string | null;
  enabled?: boolean;
}): { starters: readonly PromptStarter[]; isSettled: boolean } {
  const { serverId, projectId, provider } = input;
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const settingOn = usePromptSuggestionsEnabled(serverId);
  const enabled = Boolean(
    settingOn && projectId && provider && client && isConnected && (input.enabled ?? true),
  );
  const query = useFetchQuery({
    queryKey: ["prompt-starters", serverId, projectId, provider],
    enabled,
    dataShape: "list",
    staleTimeMs: STARTERS_STALE_MS,
    retry: false,
    queryFn: async (): Promise<PromptStarter[]> => {
      if (!client || !projectId || !provider) return [];
      return (await client.promptStartersList({ projectId, provider })).starters;
    },
  });
  return {
    starters: enabled ? (query.data ?? NO_STARTERS) : NO_STARTERS,
    isSettled: !enabled || query.isSuccess || query.isError,
  };
}

const NO_STARTERS: readonly PromptStarter[] = [];

/**
 * The starters as the new chat screen lays them out, each shown once. With a keyboard the first
 * is the composer's ghost text and the rest are chips; on a touch screen all of them are chips.
 */
export function useNewChatStarters(input: {
  serverId: string;
  projectId: string | null;
  /** The new chat's composer state; null until it loads. Starters are for its provider. */
  composerState: { selectedProvider: string | null } | null | undefined;
  enabled: boolean;
}): {
  ghost: string | null;
  ghostIsOpening: boolean;
  chips: readonly PromptStarter[];
  isSettled: boolean;
} {
  const { starters, isSettled } = usePromptStarters({
    serverId: input.serverId,
    projectId: input.projectId,
    provider: input.composerState?.selectedProvider ?? null,
    enabled: input.enabled,
  });
  const isGhost = useSuggestedPromptIsGhost();
  const first = isGhost ? starters[0] : undefined;
  const chips = useMemo(() => (isGhost ? starters.slice(1) : starters), [isGhost, starters]);
  return {
    ghost: first?.text ?? null,
    ghostIsOpening: first ? !first.complete : false,
    chips,
    isSettled,
  };
}

/**
 * Ids of the ready providers whose chats get no prompt suggestions: they have no small model and
 * no model is picked for Prompt suggestions. `refreshKey` changes when the model settings change.
 */
export function useProvidersWithoutSuggestionModel(input: {
  serverId: string;
  refreshKey: string;
}): readonly string[] {
  const { serverId, refreshKey } = input;
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const settingOn = usePromptSuggestionsEnabled(serverId);
  const enabled = Boolean(settingOn && client && isConnected);
  const query = useFetchQuery({
    queryKey: ["prompt-next-models", serverId, refreshKey],
    enabled,
    dataShape: "list",
    staleTimeMs: STARTERS_STALE_MS,
    retry: false,
    queryFn: async (): Promise<string[]> => {
      if (!client) return [];
      return (await client.promptNextModels()).providersWithoutModel;
    },
  });
  return enabled ? (query.data ?? NO_PROVIDERS) : NO_PROVIDERS;
}

const NO_PROVIDERS: readonly string[] = [];
