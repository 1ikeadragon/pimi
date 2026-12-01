import { useCallback, useEffect, useMemo } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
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
const EMPTY_GOALS: AggregatedGoal[] = [];

export function goalDetailQueryKey(serverId: string, goalId: string) {
  return [...goalsQueryBaseKey, "detail", serverId, goalId] as const;
}

function getClient(serverId: string) {
  return useSessionStore.getState().sessions[serverId]?.client ?? null;
}

function normalizeGoalPath(value: string | null | undefined): string {
  return (value ?? "").replace(/\/+$/, "");
}

function dirKey(serverId: string, directory: string): string {
  return `${serverId}\0${directory}`;
}

function buildGoalIndex(byServer: Record<string, AggregatedGoal[]>): {
  allGoals: AggregatedGoal[];
  activeByDirKey: Record<string, AggregatedGoal>;
} {
  const allGoals: AggregatedGoal[] = [];
  for (const list of Object.values(byServer)) {
    for (const goal of list) allGoals.push(goal);
  }
  allGoals.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const activeByDirKey: Record<string, AggregatedGoal> = {};
  for (const goal of allGoals) {
    if (!isActiveGoalStatus(goal.status)) continue;
    const cwd = normalizeGoalPath(goal.cwd);
    if (cwd) {
      const k = dirKey(goal.serverId, cwd);
      if (!activeByDirKey[k]) activeByDirKey[k] = goal;
    }
    const workDir = normalizeGoalPath(goal.workDir);
    if (workDir) {
      const k = dirKey(goal.serverId, workDir);
      if (!activeByDirKey[k]) activeByDirKey[k] = goal;
    }
  }
  return { allGoals, activeByDirKey };
}

interface GoalStoreState {
  byServer: Record<string, AggregatedGoal[]>;
  allGoals: AggregatedGoal[];
  activeByDirKey: Record<string, AggregatedGoal>;
  loadingServers: Record<string, boolean>;
  setServerGoals: (serverId: string, goals: AggregatedGoal[]) => void;
  setServerLoading: (serverId: string, loading: boolean) => void;
  upsertGoal: (serverId: string, serverName: string, summary: GoalSummary) => void;
  removeGoal: (serverId: string, goalId: string) => void;
  dropOfflineServers: (onlineIds: Set<string>) => void;
}

const useGoalStore = create<GoalStoreState>((set) => ({
  byServer: {},
  allGoals: EMPTY_GOALS,
  activeByDirKey: {},
  loadingServers: {},
  setServerGoals: (serverId, goals) =>
    set((state) => {
      const byServer = { ...state.byServer, [serverId]: goals };
      const { allGoals, activeByDirKey } = buildGoalIndex(byServer);
      const loadingServers = { ...state.loadingServers, [serverId]: false };
      return { byServer, allGoals, activeByDirKey, loadingServers };
    }),
  setServerLoading: (serverId, loading) =>
    set((state) => {
      if (state.loadingServers[serverId] === loading) return state;
      return { loadingServers: { ...state.loadingServers, [serverId]: loading } };
    }),
  upsertGoal: (serverId, serverName, summary) =>
    set((state) => {
      const existing = state.byServer[serverId] ?? EMPTY_GOALS;
      const entry: AggregatedGoal = { ...summary, serverId, serverName };
      const idx = existing.findIndex((g) => g.id === summary.id);
      const nextList =
        idx >= 0 ? existing.map((g, i) => (i === idx ? entry : g)) : [entry, ...existing];
      const byServer = { ...state.byServer, [serverId]: nextList };
      const { allGoals, activeByDirKey } = buildGoalIndex(byServer);
      return { byServer, allGoals, activeByDirKey };
    }),
  removeGoal: (serverId, goalId) =>
    set((state) => {
      const existing = state.byServer[serverId];
      if (!existing || !existing.some((g) => g.id === goalId)) return state;
      const byServer = {
        ...state.byServer,
        [serverId]: existing.filter((g) => g.id !== goalId),
      };
      const { allGoals, activeByDirKey } = buildGoalIndex(byServer);
      return { byServer, allGoals, activeByDirKey };
    }),
  dropOfflineServers: (onlineIds) =>
    set((state) => {
      let changed = false;
      const byServer: Record<string, AggregatedGoal[]> = {};
      for (const [id, list] of Object.entries(state.byServer)) {
        if (onlineIds.has(id)) byServer[id] = list;
        else changed = true;
      }
      if (!changed) return state;
      const { allGoals, activeByDirKey } = buildGoalIndex(byServer);
      return { byServer, allGoals, activeByDirKey };
    }),
}));

async function fetchServerGoals(serverId: string, serverName: string): Promise<void> {
  const client = getClient(serverId);
  if (!client) return;
  try {
    const response = await client.goalList();
    const list: AggregatedGoal[] = [];
    for (const goal of response.goals) {
      list.push({ ...goal, serverId, serverName });
    }
    useGoalStore.getState().setServerGoals(serverId, list);
  } catch {
    useGoalStore.getState().setServerLoading(serverId, false);
  }
}

interface HostSyncEntry {
  refs: number;
  serverName: string;
  release: () => void;
}

const activeHostSyncs = new Map<string, HostSyncEntry>();

function acquireHostGoalSync(
  serverId: string,
  serverName: string,
  queryClient: QueryClient,
): () => void {
  const existing = activeHostSyncs.get(serverId);
  if (existing) {
    existing.refs += 1;
    existing.serverName = serverName;
    return () => releaseHostGoalSync(serverId);
  }

  const client = getClient(serverId);
  if (!client) {
    return () => undefined;
  }

  let disposed = false;
  const entry: HostSyncEntry = {
    refs: 1,
    serverName,
    release: () => undefined,
  };
  activeHostSyncs.set(serverId, entry);

  useGoalStore.getState().setServerLoading(serverId, true);
  void fetchServerGoals(serverId, serverName);

  const observation = client.observeEvents(["goal.changed"]);
  const unsub = observation.subscribe({
    snapshot: () => {
      if (!disposed) void fetchServerGoals(serverId, entry.serverName);
    },
    update: (message) => {
      if (disposed || message.type !== "goal.changed") return;
      const { goalId, deleted, summary } = message.payload;
      if (deleted) {
        useGoalStore.getState().removeGoal(serverId, goalId);
      } else if (summary) {
        useGoalStore.getState().upsertGoal(serverId, entry.serverName, summary);
      } else {
        void fetchServerGoals(serverId, entry.serverName);
      }
      void queryClient.invalidateQueries({ queryKey: goalDetailQueryKey(serverId, goalId) });
    },
  });

  entry.release = () => {
    disposed = true;
    unsub();
    void observation.release().catch(() => undefined);
  };

  return () => releaseHostGoalSync(serverId);
}

function releaseHostGoalSync(serverId: string): void {
  const entry = activeHostSyncs.get(serverId);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs <= 0) {
    activeHostSyncs.delete(serverId);
    entry.release();
  }
}

/** Mounted once at the app root to keep one `goal.changed` subscription per online host. */
export function useGoalsSyncController(): void {
  const queryClient = useQueryClient();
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
        .map((h) => `${h.serverId}:${h.label}`)
        .sort()
        .join("|"),
    [onlineHosts],
  );

  useEffect(() => {
    const onlineIds = new Set(onlineHosts.map((h) => h.serverId));
    useGoalStore.getState().dropOfflineServers(onlineIds);
    const releases = onlineHosts.map((host) =>
      acquireHostGoalSync(host.serverId, host.label, queryClient),
    );
    return () => {
      for (const release of releases) release();
    };
  }, [onlineHosts, onlineKey, queryClient]);
}

export function useGoals() {
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((h) => h.serverId), [hosts]);
  const statuses = useHostRuntimeConnectionStatuses(serverIds);
  const onlineHosts = useMemo(
    () => hosts.filter((h) => statuses.get(h.serverId) === "online"),
    [hosts, statuses],
  );
  const goals = useGoalStore((state) => state.allGoals);
  const isLoading = useGoalStore((state) =>
    onlineHosts.some((host) => state.loadingServers[host.serverId] === true),
  );

  const refetch = useCallback(async () => {
    await Promise.all(onlineHosts.map((host) => fetchServerGoals(host.serverId, host.label)));
  }, [onlineHosts]);

  return {
    goals,
    isLoading,
    isError: false,
    onlineHosts,
    refetch,
  };
}

/** O(1) keyed lookup for the active Goal Mode run of a workspace directory on a host. */
export function useWorkspaceActiveGoal(
  serverId: string | null | undefined,
  directory: string | null | undefined,
): AggregatedGoal | null {
  const normalized = normalizeGoalPath(directory);
  const key = serverId && normalized ? dirKey(serverId, normalized) : null;
  return useGoalStore((state) => (key ? (state.activeByDirKey[key] ?? null) : null));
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
      const entry = activeHostSyncs.get(serverId);
      void fetchServerGoals(serverId, entry?.serverName ?? serverId);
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
      useGoalStore.getState().removeGoal(serverId, goalId);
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
