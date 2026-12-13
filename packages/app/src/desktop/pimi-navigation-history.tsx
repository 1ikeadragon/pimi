import { router, useUnstableGlobalHref, type Href } from "expo-router";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { create } from "zustand";
import type { PimiDestination, PimiWorkspaceSection } from "@pimi/protocol/pimi-task";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { DensityIcon } from "@/components/ui/density-icon";
import {
  navigateToWorkspace,
  type ActiveWorkspaceSelection,
} from "@/stores/navigation-active-workspace-store";
import {
  collectAllTabs,
  findPaneById,
  useWorkspaceLayoutStore,
} from "@/stores/workspace-layout-store";
import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import { getDesktopHost } from "./host";

type Visit =
  | { kind: "section"; section: PimiWorkspaceSection }
  | { kind: "workspace"; workspace: ActiveWorkspaceSelection; agentId: string | null }
  | { kind: "route"; href: string };

interface HistoryEntry {
  visit: Visit;
  key: string;
  recordedAt: number;
}

interface PendingRestore {
  target: HistoryEntry;
  index: number;
  timer: ReturnType<typeof setTimeout>;
  softTimer: ReturnType<typeof setTimeout> | null;
}

interface NavigationHistoryState {
  entries: HistoryEntry[];
  index: number;
}

const SECTION_DESTINATIONS: Record<PimiWorkspaceSection, PimiDestination> = {
  memory: { view: "memory" },
  spaces: { view: "spaces" },
};
const HISTORY_LIMIT = 100;
const RESTORE_TIMEOUT_MS = 1_200;
const WORKSPACE_HYDRATE_COALESCE_MS = 1_000;
const SOFT_MATCH_SETTLE_MS = 180;
const NO_KEYS: [] = [];

const usePimiNavigationHistoryStore = create<NavigationHistoryState>(() => ({
  entries: [],
  index: -1,
}));

let pendingRestore: PendingRestore | null = null;

function clearPendingRestore(): void {
  if (!pendingRestore) return;
  clearTimeout(pendingRestore.timer);
  if (pendingRestore.softTimer) clearTimeout(pendingRestore.softTimer);
  pendingRestore = null;
}

function sameWorkspace(a: Visit, b: Visit): boolean {
  return (
    a.kind === "workspace" &&
    b.kind === "workspace" &&
    a.workspace.serverId === b.workspace.serverId &&
    a.workspace.workspaceId === b.workspace.workspaceId
  );
}

function restoreVisit(visit: Visit): void {
  const host = getDesktopHost();
  if (visit.kind === "section") {
    host?.showPimiWorkspace?.(SECTION_DESTINATIONS[visit.section]);
    return;
  }
  host?.dismissPimiWorkspace?.();
  if (visit.kind === "route") {
    router.navigate(visit.href as Href);
  } else {
    navigateToWorkspace({
      ...visit.workspace,
      target: visit.agentId ? { kind: "agent", agentId: visit.agentId } : undefined,
    });
  }
}

function moveHistory(step: -1 | 1): void {
  const { entries, index } = usePimiNavigationHistoryStore.getState();
  const next = index + step;
  const entry = entries[next];
  if (!entry) return;

  clearPendingRestore();
  const timer = setTimeout(() => {
    clearPendingRestore();
  }, RESTORE_TIMEOUT_MS);
  pendingRestore = { target: entry, index: next, timer, softTimer: null };
  usePimiNavigationHistoryStore.setState({ index: next });
  restoreVisit(entry.visit);
}

function recordHistoryVisit(visit: Visit, visitKey: string): void {
  const now = Date.now();
  if (pendingRestore) {
    if (pendingRestore.target.key === visitKey) {
      clearPendingRestore();
      return;
    }
    // Restoring a workspace whose focused agent settles slightly differently (e.g. closed tab):
    // give a brief window for exact match, then accept the landed visit without truncating forward.
    if (sameWorkspace(visit, pendingRestore.target.visit)) {
      if (pendingRestore.softTimer) clearTimeout(pendingRestore.softTimer);
      const targetIndex = pendingRestore.index;
      pendingRestore.softTimer = setTimeout(() => {
        clearPendingRestore();
        usePimiNavigationHistoryStore.setState((state) => {
          if (state.index !== targetIndex || !state.entries[targetIndex]) return state;
          const nextEntries = [...state.entries];
          nextEntries[targetIndex] = { visit, key: visitKey, recordedAt: Date.now() };
          return { entries: nextEntries };
        });
      }, SOFT_MATCH_SETTLE_MS);
    }
    return;
  }

  usePimiNavigationHistoryStore.setState((state) => {
    const current = state.entries[state.index];
    if (current?.key === visitKey) return state;

    // Coalesce initial workspace layout hydration (agentId: null -> focused agentId) into one entry.
    if (
      current &&
      current.visit.kind === "workspace" &&
      current.visit.agentId === null &&
      sameWorkspace(current.visit, visit) &&
      now - current.recordedAt <= WORKSPACE_HYDRATE_COALESCE_MS
    ) {
      const nextEntries = [...state.entries];
      nextEntries[state.index] = { visit, key: visitKey, recordedAt: now };
      return { entries: nextEntries };
    }

    const nextEntries = [
      ...state.entries.slice(0, state.index + 1),
      { visit, key: visitKey, recordedAt: now },
    ].slice(-HISTORY_LIMIT);
    return {
      entries: nextEntries,
      index: nextEntries.length - 1,
    };
  });
}

function useVisit(pathname: string, section: PimiWorkspaceSection | null) {
  const href = useUnstableGlobalHref();
  const workspace = useMemo(() => parseHostWorkspaceRouteFromPathname(pathname), [pathname]);
  const workspaceKey = workspace && `${workspace.serverId}:${workspace.workspaceId}`;
  const agentId = useWorkspaceLayoutStore((state) => {
    const layout = workspaceKey ? state.layoutByWorkspace[workspaceKey] : null;
    if (!layout) return null;
    const pane = findPaneById(layout.root, layout.focusedPaneId);
    const target = pane?.focusedTabId
      ? collectAllTabs(layout.root).find((tab) => tab.tabId === pane.focusedTabId)?.target
      : null;
    return target?.kind === "agent" ? target.agentId : null;
  });
  return useMemo<Visit | null>(() => {
    if (section) return { kind: "section", section };
    if (workspace) return { kind: "workspace", workspace, agentId };
    if (pathname === "/" || /^\/h\/[^/]+\/?$/.test(pathname)) return null;
    return { kind: "route", href };
  }, [agentId, href, pathname, section, workspace]);
}

/**
 * Mounted once at the console root so navigation history survives inline-chrome ↔ titlebar
 * transitions (e.g. Chat → Review, Chat → Spaces, Chat → Autoresearch, Agent → IDE).
 */
export function usePimiNavigationHistoryTracker(
  pathname: string,
  section: PimiWorkspaceSection | null,
): void {
  const visit = useVisit(pathname, section);
  const visitKey = visit ? JSON.stringify(visit) : null;
  const previousPath = useRef(pathname);

  useEffect(() => {
    const pathChanged = previousPath.current !== pathname;
    previousPath.current = pathname;
    if (!visit || !visitKey || (pathChanged && section)) return;
    recordHistoryVisit(visit, visitKey);
  }, [pathname, section, visit, visitKey]);
}

const subscribeWorkspaceSection = (listener: () => void) =>
  getDesktopHost()?.pimiWorkspaceSection?.subscribe(listener) ?? (() => {});
const getWorkspaceSectionSnapshot = () => getDesktopHost()?.pimiWorkspaceSection?.get() ?? null;

export function PimiNavigationHistory() {
  const section = useSyncExternalStore(
    subscribeWorkspaceSection,
    getWorkspaceSectionSnapshot,
    () => null,
  );
  const canGoBack = usePimiNavigationHistoryStore((state) => state.index > 0) || section !== null;
  const canGoForward = usePimiNavigationHistoryStore(
    (state) => state.index >= 0 && state.index < state.entries.length - 1,
  );

  // A card open in Spaces takes the first back press, so back never leaves the section with it open.
  const back = useCallback(async () => {
    if (
      await getDesktopHost()
        ?.closePimiWorkspaceDialog?.()
        .catch(() => false)
    )
      return;
    moveHistory(-1);
  }, []);
  const forward = useCallback(() => moveHistory(1), []);

  return (
    <View style={styles.buttons}>
      <HeaderToggleButton
        onPress={back}
        disabled={!canGoBack}
        tooltipLabel="Go back"
        tooltipKeys={NO_KEYS}
        tooltipSide="bottom"
        accessibilityLabel="Go back"
        testID="pimi-history-back"
      >
        <DensityIcon icon={ChevronLeft} size="sm" color="foregroundMuted" />
      </HeaderToggleButton>
      <HeaderToggleButton
        onPress={forward}
        disabled={!canGoForward}
        tooltipLabel="Go forward"
        tooltipKeys={NO_KEYS}
        tooltipSide="bottom"
        accessibilityLabel="Go forward"
        testID="pimi-history-forward"
      >
        <DensityIcon icon={ChevronRight} size="sm" color="foregroundMuted" />
      </HeaderToggleButton>
    </View>
  );
}

const styles = StyleSheet.create({ buttons: { flexDirection: "row", alignItems: "center" } });
