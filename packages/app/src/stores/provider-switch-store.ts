import { create } from "zustand";

interface ProviderSwitchStoreState {
  pendingKeys: ReadonlySet<string>;
}

function makeKey(serverId: string, agentId: string): string {
  return `${serverId}:${agentId}`;
}

/**
 * Tracks in-flight in-place provider switches per `(serverId, agentId)` so composer controls
 * and timeline switch-back buttons stay synchronized and never leak pending state across tabs.
 */
export const useProviderSwitchStore = create<ProviderSwitchStoreState>(() => ({
  pendingKeys: new Set<string>(),
}));

export function useIsAgentSwitchingProvider(
  serverId: string | null | undefined,
  agentId: string | null | undefined,
): boolean {
  return useProviderSwitchStore((state) =>
    serverId && agentId ? state.pendingKeys.has(makeKey(serverId, agentId)) : false,
  );
}

/**
 * Runs an in-place provider switch if none is already in flight for `(serverId, agentId)`.
 * Returns `false` if a switch was already pending.
 */
export async function runAgentProviderSwitch(input: {
  serverId: string;
  agentId: string;
  run: () => Promise<void>;
}): Promise<boolean> {
  const key = makeKey(input.serverId, input.agentId);
  if (useProviderSwitchStore.getState().pendingKeys.has(key)) {
    return false;
  }
  useProviderSwitchStore.setState((state) => {
    const next = new Set(state.pendingKeys);
    next.add(key);
    return { pendingKeys: next };
  });
  try {
    await input.run();
    return true;
  } finally {
    useProviderSwitchStore.setState((state) => {
      if (!state.pendingKeys.has(key)) return state;
      const next = new Set(state.pendingKeys);
      next.delete(key);
      return { pendingKeys: next };
    });
  }
}
