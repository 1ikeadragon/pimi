import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fetchQueryOptions, useFetchQuery } from "@/data/query";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";

const CHECK_INTERVAL_MS = 30 * 60_000;

export function useHarnessUpdates(serverId: string) {
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  const queryClient = useQueryClient();
  const queryKey = ["provider-harness-updates", serverId] as const;
  const enabled = connected && Boolean(client);
  const query = useFetchQuery({
    dataShape: "value",
    queryKey,
    queryFn: () => client!.checkProviderHarnessUpdates(),
    enabled,
    staleTimeMs: CHECK_INTERVAL_MS,
    refetchInterval: CHECK_INTERVAL_MS,
    retry: false,
  });
  const checkNow = useCallback(async () => {
    if (!enabled || !client) return;
    await queryClient.fetchQuery(
      fetchQueryOptions({
        dataShape: "value",
        queryKey: ["provider-harness-updates", serverId],
        queryFn: () => client.checkProviderHarnessUpdates({ force: true }),
        staleTimeMs: 0,
        retry: false,
      }),
    );
  }, [client, enabled, queryClient, serverId]);
  /** Updates one provider's CLI on the host, then stores the version check the host runs after. */
  const runUpdate = useCallback(
    async (provider: string, onOutput: (chunk: string) => void) => {
      if (!enabled || !client) throw new Error("Host is not connected.");
      const result = await client.runProviderHarnessUpdate(provider, onOutput);
      if (result.updates.length > 0)
        queryClient.setQueryData(queryKey, { updates: result.updates });
      return result;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, enabled, queryClient, serverId],
  );
  return { ...query, enabled, checkNow, runUpdate };
}
