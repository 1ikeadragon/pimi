import { useEffect, useMemo, useRef, useState } from "react";
import { getIsElectronRuntimeMac } from "@/constants/layout";
import { isNative } from "@/constants/platform";
import { getDesktopHost } from "@/desktop/host";
import { getHostRuntimeStore, useHosts } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import { isWorkspaceActionableForDesktopBadge } from "@/utils/desktop-badge-state";

type SessionStoreState = ReturnType<typeof useSessionStore.getState>;
type FaviconStatus = "none" | "running" | "attention";
type ColorScheme = "dark" | "light";

/* eslint-disable @typescript-eslint/no-require-imports */
const FAVICON_IMAGES: Record<ColorScheme, Record<FaviconStatus, { uri: string } | number>> = {
  dark: {
    none: require("../../assets/images/favicon-dark.png"),
    running: require("../../assets/images/favicon-dark-running.png"),
    attention: require("../../assets/images/favicon-dark-attention.png"),
  },
  light: {
    none: require("../../assets/images/favicon-light.png"),
    running: require("../../assets/images/favicon-light-running.png"),
    attention: require("../../assets/images/favicon-light-attention.png"),
  },
};
/* eslint-enable @typescript-eslint/no-require-imports */

function selectFaviconStatus(state: SessionStoreState): FaviconStatus {
  let hasAttention = false;
  for (const session of Object.values(state.sessions)) {
    for (const agent of session.agents.values()) {
      if (agent.background || agent.archivedAt) continue;
      if (agent.status === "running") return "running";
      if (!hasAttention && (agent.requiresAttention || agent.pendingPermissions.length > 0)) {
        hasAttention = true;
      }
    }
  }
  return hasAttention ? "attention" : "none";
}

function selectDockBadgeCount(state: SessionStoreState): number | undefined {
  let actionableCount = 0;
  for (const session of Object.values(state.sessions)) {
    for (const workspace of session.workspaces.values()) {
      if (isWorkspaceActionableForDesktopBadge(workspace.status)) {
        actionableCount += 1;
      }
    }
  }
  return actionableCount > 0 ? actionableCount : undefined;
}

function getFaviconUri(status: FaviconStatus, colorScheme: ColorScheme): string {
  const image = FAVICON_IMAGES[colorScheme][status];
  if (typeof image === "object" && "uri" in image) {
    return image.uri;
  }
  const suffix = status === "none" ? "" : `-${status}`;
  return `/assets/images/favicon-${colorScheme}${suffix}.png`;
}

function getOrCreateFaviconLink(): HTMLLinkElement | null {
  if (typeof document === "undefined") return null;

  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/png";
    document.head.appendChild(link);
  }
  return link;
}

function updateFavicon(status: FaviconStatus, colorScheme: ColorScheme) {
  const link = getOrCreateFaviconLink();
  if (!link) return;
  if (getDesktopHost()?.pimiAppearance) {
    link.type = "image/svg+xml";
    link.href = "/pimi-mark.svg";
    return;
  }

  const newHref = getFaviconUri(status, colorScheme);
  if (link.href !== newHref) {
    link.href = newHref;
  }
}

function getSystemColorScheme(): ColorScheme {
  if (isNative || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

async function updateMacDockBadge(count?: number) {
  if (isNative || !getIsElectronRuntimeMac()) return;

  const desktopWindow = getDesktopHost()?.window?.getCurrentWindow?.();
  if (!desktopWindow || typeof desktopWindow.setBadgeCount !== "function") {
    return;
  }

  try {
    await desktopWindow.setBadgeCount(count);
  } catch (error) {
    console.warn("[useFaviconStatus] Failed to update macOS dock badge", error);
  }
}

export function useFaviconStatus() {
  const hosts = useHosts();
  const runtime = getHostRuntimeStore();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  useEffect(() => {
    if (isNative) return;
    const releases = serverIds.map((serverId) => runtime.acquireDirectoryDemand(serverId));
    return () => {
      for (const release of releases) release();
    };
  }, [runtime, serverIds]);

  const status = useSessionStore(selectFaviconStatus);
  const dockBadgeCount = useSessionStore(selectDockBadgeCount);
  const [colorScheme, setColorScheme] = useState<ColorScheme>(getSystemColorScheme);
  const lastDockBadgeCountRef = useRef<number | undefined>(undefined);
  // undefined so the first value is always sent, clearing a stale report after a reload.
  const lastAgentsRunningRef = useRef<boolean | undefined>(undefined);

  // Listen for system color scheme changes
  useEffect(() => {
    if (isNative || typeof window === "undefined") return;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => {
      setColorScheme(e.matches ? "dark" : "light");
    };

    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  // Update favicon, keep-awake state, and dock badge only when the derived primitives change.
  useEffect(() => {
    if (isNative) return;

    updateFavicon(status, colorScheme);

    const agentsRunning = status === "running";
    if (agentsRunning !== lastAgentsRunningRef.current) {
      lastAgentsRunningRef.current = agentsRunning;
      void getDesktopHost()
        ?.window?.getCurrentWindow?.()
        ?.setAgentsRunning?.(agentsRunning)
        ?.catch((error: unknown) => {
          console.warn("[useFaviconStatus] Failed to report running agents for keep-awake", error);
        });
    }

    if (dockBadgeCount !== lastDockBadgeCountRef.current) {
      lastDockBadgeCountRef.current = dockBadgeCount;
      void updateMacDockBadge(dockBadgeCount);
    }
  }, [colorScheme, dockBadgeCount, status]);
}
