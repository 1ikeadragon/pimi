import { useEffect, useMemo } from "react";
import { useToast } from "@/contexts/toast-api-context";
import { listenToDesktopEvent } from "@/desktop/electron/events";
import { getDesktopHost } from "@/desktop/host";
import { openPathInIde } from "@/desktop/open-in-ide";
import { useRecentFiles } from "@/desktop/recent-files";
import { useIsLocalDaemon } from "@/hooks/use-is-local-daemon";
import { useStableEvent } from "@/hooks/use-stable-event";
import { i18n } from "@/i18n/i18next";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { useSessionStore } from "@/stores/session-store";

const MAX_RECENT_PROJECTS = 10;

interface MenuCommand {
  command: "open-file" | "open-recent";
  id?: string;
}

interface RecentEntry {
  id: string;
  label: string;
  kind: "project" | "file";
}

// Item ids carry the host and path: "project:<serverId>\n<path>" and "file:<serverId>\n<path>".
function encodeId(kind: RecentEntry["kind"], serverId: string, path: string): string {
  return `${kind}:${serverId}\n${path}`;
}

function decodeId(id: string): { kind: string; serverId: string; path: string } | null {
  const colon = id.indexOf(":");
  const newline = id.indexOf("\n");
  if (colon < 0 || newline < colon) return null;
  return {
    kind: id.slice(0, colon),
    serverId: id.slice(colon + 1, newline),
    path: id.slice(newline + 1),
  };
}

function baseName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1) ?? path
  );
}

type Sessions = ReturnType<typeof useSessionStore.getState>["sessions"];

function recentProjects(sessions: Sessions): RecentEntry[] {
  const projects = new Map<string, { entry: RecentEntry; used: number }>();
  for (const [serverId, session] of Object.entries(sessions)) {
    for (const workspace of session.workspaces?.values() ?? []) {
      if (workspace.background || workspace.archivingAt) continue;
      const path = workspace.projectRootPath || workspace.workspaceDirectory;
      const key = `${serverId}\n${path}`;
      const used = (workspace.lastUserMessageAt ?? workspace.createdAt)?.getTime() ?? 0;
      const known = projects.get(key);
      if (known && known.used >= used) continue;
      const name = workspace.projectCustomName || workspace.projectDisplayName || baseName(path);
      projects.set(key, {
        entry: {
          id: encodeId("project", serverId, path),
          label: `${name}  —  ${path}`,
          kind: "project",
        },
        used,
      });
    }
  }
  return [...projects.values()]
    .sort((a, b) => b.used - a.used)
    .slice(0, MAX_RECENT_PROJECTS)
    .map((item) => item.entry);
}

function entriesKey(entries: RecentEntry[]): string {
  return entries.map((entry) => `${entry.id}\n${entry.label}`).join("\n\n");
}

// `state.sessions` is replaced on every stream commit, and the session store runs this selector
// each time. It rebuilds the list only when a host's workspace map was replaced, and returns the
// previous array while the list reads the same, so the menu is sent only when it changes.
function createRecentProjectsSelector(): (state: { sessions: Sessions }) => RecentEntry[] {
  let seen: [string, unknown][] = [];
  let result: RecentEntry[] = [];
  let resultKey = "";
  return ({ sessions }) => {
    const serverIds = Object.keys(sessions);
    if (
      serverIds.length === seen.length &&
      serverIds.every(
        (serverId, index) =>
          seen[index][0] === serverId && seen[index][1] === sessions[serverId].workspaces,
      )
    ) {
      return result;
    }
    seen = serverIds.map((serverId) => [serverId, sessions[serverId].workspaces]);
    const next = recentProjects(sessions);
    const nextKey = entriesKey(next);
    if (nextKey !== resultKey) {
      result = next;
      resultKey = nextKey;
    }
    return result;
  };
}

const selectRecentProjects = createRecentProjectsSelector();

function useRecentEntries(): RecentEntry[] {
  const projects = useSessionStore(selectRecentProjects);
  const files = useRecentFiles((state) => state.files);
  return useMemo(() => {
    const recentFiles = files.map<RecentEntry>((file) => ({
      id: encodeId("file", file.serverId, file.path),
      label: `${baseName(file.path)}  —  ${file.path}`,
      kind: "file",
    }));
    return [...projects, ...recentFiles];
  }, [files, projects]);
}

/**
 * Runs the File menu's commands that need the window: Open File…, Open Recent, and keeps the
 * menu's recent list (projects from the registry, then files opened in the editor) current.
 */
export function DesktopMenuCommands() {
  const toast = useToast();
  const selection = useActiveWorkspaceSelection();
  const firstServerId = useSessionStore((state) => Object.keys(state.sessions)[0] ?? null);
  const serverId = selection?.serverId ?? firstServerId;
  const isLocal = useIsLocalDaemon(serverId ?? "");
  const entries = useRecentEntries();

  useEffect(() => {
    void getDesktopHost()?.menu?.setRecent?.(entries);
  }, [entries]);

  const open = useStableEvent(async (target: { serverId: string; path: string }) => {
    const result = await openPathInIde({ ...target, openNewChat: true });
    if (result === "unsaved") toast.show(i18n.t("ideMode.unsavedLayout"));
    if (result === "unreachable" || result === "outside") {
      toast.show(i18n.t("ideMode.unreachable", { path: target.path }), { variant: "error" });
    }
  });

  const handle = useStableEvent(async (message: MenuCommand | null) => {
    if (message?.command === "open-recent" && message.id) {
      const target = decodeId(message.id);
      if (target) await open(target);
      return;
    }
    if (message?.command !== "open-file" || !serverId) return;
    const dialog = getDesktopHost()?.dialog;
    if (!isLocal || typeof dialog?.open !== "function") {
      // A remote host has no native picker for its files: search its files instead.
      useKeyboardShortcutsStore.getState().setCommandCenterOpen(true, "files");
      return;
    }
    const picked = await dialog.open({ directory: false, multiple: false });
    if (typeof picked === "string") await open({ serverId, path: picked });
  });

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void listenToDesktopEvent<MenuCommand>("menu-command", (message) => void handle(message)).then(
      (stop) => {
        if (cancelled) stop();
        else unlisten = stop;
        return undefined;
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [handle]);

  return null;
}
