import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ReviewWalkthroughSource } from "@pimi/protocol/messages";
import type { ReviewWalkthroughGraph } from "@pimi/protocol/review-walkthrough";
import { useFetchQuery } from "@/data/query";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import type { ReviewSource } from "../types";

export function toWalkthroughSource(source: ReviewSource): ReviewWalkthroughSource {
  if (source.kind === "change_request") {
    return {
      kind: "change_request",
      forgeHost: source.forgeHost,
      owner: source.owner,
      name: source.name,
      number: source.number,
    };
  }
  return {
    kind: "checkout",
    cwd: source.cwd,
    mode: source.compare.mode,
    ...(source.compare.baseRef ? { baseRef: source.compare.baseRef } : {}),
  };
}

export function walkthroughQueryKey(source: ReviewSource) {
  if (source.kind === "change_request") {
    return [
      "reviewWalkthrough",
      source.serverId,
      "change_request",
      source.forgeHost,
      source.owner,
      source.name,
      source.number,
    ] as const;
  }
  return [
    "reviewWalkthrough",
    source.serverId,
    "checkout",
    source.cwd,
    source.compare.mode,
    source.compare.baseRef ?? "",
  ] as const;
}

export function useReviewWalkthrough(source: ReviewSource) {
  const client = useHostRuntimeClient(source.serverId);
  const connected = useHostRuntimeIsConnected(source.serverId);
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => walkthroughQueryKey(source), [source]);
  const wireSource = useMemo(() => toWalkthroughSource(source), [source]);

  const query = useFetchQuery<ReviewWalkthroughGraph, Error>({
    queryKey,
    enabled: Boolean(client && connected),
    dataShape: "value",
    staleTimeMs: 60_000,
    retry: 1,
    queryFn: async () => {
      if (!client) throw new Error("Not connected to host.");
      const res = await client.getReviewWalkthrough({ source: wireSource });
      if (res.error || !res.graph) {
        throw new Error(res.error || "Could not analyze review walkthrough.");
      }
      return res.graph;
    },
  });

  const refresh = useCallback(async () => {
    if (!client) return;
    const res = await client.getReviewWalkthrough({ source: wireSource, refresh: true });
    if (res.graph) {
      queryClient.setQueryData(queryKey, res.graph);
    }
  }, [client, queryClient, queryKey, wireSource]);

  return {
    graph: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error?.message ?? null,
    refresh,
  };
}
