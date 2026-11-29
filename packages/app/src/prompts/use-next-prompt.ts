import { useCallback, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFetchQuery, useReplicaQuery } from "@/data/query";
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
 * The prompt the host suggests typing next in one chat. The host writes it after a turn ends and
 * pushes it; `dismiss` tells the host the user started typing, which drops it for this turn.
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
  const queryKey = useMemo(() => ["prompt-next", serverId, agentId] as const, [serverId, agentId]);
  const enabled = Boolean(settingOn && agentId && client && isConnected);

  const query = useReplicaQuery({
    queryKey,
    enabled,
    pushEvent: "prompt.next.update",
    queryFn: async () => {
      if (!client || !agentId) return null;
      return (await client.promptNextGet({ agentId })).text;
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
    return () => {
      void observation.release().catch(() => undefined);
    };
  }, [agentId, client, enabled, queryClient, queryKey]);

  const dismiss = useCallback(() => {
    if (!enabled || !client || !agentId) return;
    queryClient.setQueryData(queryKey, null);
    void client.promptNextDismiss({ agentId }).catch(() => undefined);
  }, [agentId, client, enabled, queryClient, queryKey]);

  return { text: enabled ? (query.data ?? null) : null, dismiss };
}

/** What the user usually opens a chat with in this project, from the host's habit list. */
export function usePromptStarters(input: {
  serverId: string;
  projectId: string | null;
  enabled?: boolean;
}): { starters: readonly string[]; first: string | null; isSettled: boolean } {
  const { serverId, projectId } = input;
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const settingOn = usePromptSuggestionsEnabled(serverId);
  const enabled = Boolean(
    settingOn && projectId && client && isConnected && (input.enabled ?? true),
  );
  const query = useFetchQuery({
    queryKey: ["prompt-starters", serverId, projectId],
    enabled,
    dataShape: "list",
    staleTimeMs: STARTERS_STALE_MS,
    retry: false,
    queryFn: async (): Promise<string[]> => {
      if (!client || !projectId) return [];
      return (await client.promptStartersList({ projectId })).starters;
    },
  });
  const starters = enabled ? (query.data ?? EMPTY) : EMPTY;
  return {
    starters,
    first: starters[0] ?? null,
    isSettled: !enabled || query.isSuccess || query.isError,
  };
}

const EMPTY: readonly string[] = [];
