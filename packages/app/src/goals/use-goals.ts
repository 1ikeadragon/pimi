import { useCallback, useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  GoalCreateInput,
  GoalState,
  GoalSteerPatch,
  GoalSummary,
} from "@pimi/protocol/goal/types";
import { useFetchQuery } from "@/data/query";
import { isActiveGoalStatus } from "@/goals/goal-status";
import { useHostRuntimeConnectionStatuses, useHosts } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";

export interface AggregatedGoal extends GoalSummary {
  serverId: string;
  serverName: string;
}

export const goalsQueryBaseKey = ["pimi", "goals"] as const;

export function goalDetailQueryKey(serverId: string, goalId: string) {
  return [...goalsQueryBaseKey, "detail", serverId, goalId] as const;
}

function getClient(serverId: string) {
  return useSessionStore.getState().sessions[serverId]?.client ?? null;
}

function useGoalSync(onlineKey: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const releases: Array<() => void> = [];
    for (const serverId of onlineKey ? onlineKey.split("|") : []) {
      const client = getClient(serverId);
      if (!client) continue;
      const observation = client.observeEvents(["goal.changed"]);
      const invalidate = (goalId?: string) => {
        void queryClient.invalidateQueries({ queryKey: goalsQueryBaseKey });
        if (goalId) {
          void queryClient.invalidateQueries({ queryKey: goalDetailQueryKey(serverId, goalId) });
        }
      };
      observation.subscribe({
        snapshot: () => invalidate(),
        update: (message) => {
          if (message.type === "goal.changed") {
            invalidate(message.payload.goalId);
          }
        },
      });
      releases.push(() => {
        void observation.release().catch(() => undefined);
      });
    }
    return () => {
      for (const release of releases) release();
    };
  }, [onlineKey, queryClient]);
}

export function useGoals() {
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((h) => h.serverId), [hosts]);
  const statuses = useHostRuntimeConnectionStatuses(serverIds);
  const onlineHosts = useMemo(
    () => hosts.filter((h) => statuses.get(h.serverId) === "online"),
    [hosts, statuses],
  );
  const onlineKey = useMemo(
    () =>
      onlineHosts
        .map((h) => h.serverId)
        .sort()
        .join("|"),
    [onlineHosts],
  );

  useGoalSync(onlineKey);

  const query = useFetchQuery({
    queryKey: [...goalsQueryBaseKey, "list", onlineKey],
    dataShape: "list",
    staleTimeMs: 5_000,
    enabled: onlineHosts.length > 0,
    queryFn: async (): Promise<AggregatedGoal[]> => {
      const results = await Promise.all(
        onlineHosts.map(async (host) => {
          const client = getClient(host.serverId);
          if (!client) return [];
          try {
            const response = await client.goalList();
            const list: AggregatedGoal[] = [];
            for (const goal of response.goals) {
              list.push({
                ...goal,
                serverId: host.serverId,
                serverName: host.label,
              });
            }
            return list;
          } catch {
            return [];
          }
        }),
      );
      return results.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
  });

  return {
    goals: query.data ?? [],
    isLoading: onlineHosts.length > 0 && query.isLoading,
    isError: query.isError,
    onlineHosts,
    refetch: query.refetch,
  };
}

function normalizeGoalPath(value: string | null | undefined): string {
  return (value ?? "").replace(/\/+$/, "");
}

/** Returns the active Goal Mode run for a workspace directory on a host, if any. */
export function useWorkspaceActiveGoal(
  serverId: string | null | undefined,
  directory: string | null | undefined,
): AggregatedGoal | null {
  const { goals } = useGoals();
  return useMemo(() => {
    const dir = normalizeGoalPath(directory);
    if (!serverId || !dir) return null;
    for (const goal of goals) {
      if (goal.serverId !== serverId || !isActiveGoalStatus(goal.status)) continue;
      if (normalizeGoalPath(goal.cwd) === dir || normalizeGoalPath(goal.workDir) === dir) {
        return goal;
      }
    }
    return null;
  }, [directory, goals, serverId]);
}

export function useGoalDetail(serverId: string | undefined, goalId: string | undefined) {
  const enabled = Boolean(serverId && goalId);
  const query = useFetchQuery({
    queryKey: goalDetailQueryKey(serverId ?? "", goalId ?? ""),
    dataShape: "value",
    staleTimeMs: 5_000,
    enabled,
    queryFn: async (): Promise<GoalState> => {
      const client = serverId ? getClient(serverId) : null;
      if (!client || !goalId) {
        throw new Error("Host is not connected");
      }
      const response = await client.goalGet({ goalId });
      return response.goal;
    },
  });

  return {
    goal: query.data ?? null,
    isLoading: enabled && query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useGoalMutations() {
  const queryClient = useQueryClient();

  const invalidate = useCallback(
    (serverId: string, goalId?: string) => {
      void queryClient.invalidateQueries({ queryKey: goalsQueryBaseKey });
      if (goalId) {
        void queryClient.invalidateQueries({ queryKey: goalDetailQueryKey(serverId, goalId) });
      }
    },
    [queryClient],
  );

  const requireClient = useCallback((serverId: string) => {
    const client = getClient(serverId);
    if (!client) throw new Error("Selected host is not connected");
    return client;
  }, []);

  const createGoal = useCallback(
    async (serverId: string, input: GoalCreateInput): Promise<GoalState> => {
      const res = await requireClient(serverId).goalCreate({ input });
      invalidate(serverId, res.goal.id);
      return res.goal;
    },
    [invalidate, requireClient],
  );

  const pauseGoal = useCallback(
    async (serverId: string, goalId: string): Promise<GoalState> => {
      const res = await requireClient(serverId).goalPause({ goalId });
      invalidate(serverId, goalId);
      return res.goal;
    },
    [invalidate, requireClient],
  );

  const resumeGoal = useCallback(
    async (serverId: string, goalId: string): Promise<GoalState> => {
      const res = await requireClient(serverId).goalResume({ goalId });
      invalidate(serverId, goalId);
      return res.goal;
    },
    [invalidate, requireClient],
  );

  const stopGoal = useCallback(
    async (serverId: string, goalId: string): Promise<GoalState> => {
      const res = await requireClient(serverId).goalStop({ goalId });
      invalidate(serverId, goalId);
      return res.goal;
    },
    [invalidate, requireClient],
  );

  const steerGoal = useCallback(
    async (serverId: string, goalId: string, patch: GoalSteerPatch): Promise<GoalState> => {
      const res = await requireClient(serverId).goalSteer({ goalId, patch });
      invalidate(serverId, goalId);
      return res.goal;
    },
    [invalidate, requireClient],
  );

  const finalizeGoal = useCallback(
    async (serverId: string, goalId: string, branchName?: string): Promise<GoalState> => {
      const res = await requireClient(serverId).goalFinalize({ goalId, branchName });
      invalidate(serverId, goalId);
      return res.goal;
    },
    [invalidate, requireClient],
  );

  const deleteGoal = useCallback(
    async (serverId: string, goalId: string): Promise<void> => {
      await requireClient(serverId).goalDelete({ goalId });
      invalidate(serverId, goalId);
    },
    [invalidate, requireClient],
  );

  return {
    createGoal,
    pauseGoal,
    resumeGoal,
    stopGoal,
    steerGoal,
    finalizeGoal,
    deleteGoal,
  };
}
