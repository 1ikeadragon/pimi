import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { DaemonClient } from "@pimi/client/internal/daemon-client";
import type { CheckoutBlameResult } from "@pimi/protocol/messages";
import { Button } from "@/components/ui/button";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { usePimiWorkbenchMode } from "@/desktop/use-pimi-workbench";
import { usePaneContext, usePaneFocus } from "@/panels/pane-context";
import { useSessionStore } from "@/stores/session-store";
import { useWorkspaceDirectory, useWorkspaceFields } from "@/stores/session-store-hooks";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { BlameLabel, useBlameActions } from "./blame-card";
import type { FileEditorStatus } from "./model";

const DEBOUNCE_MS = 150;
const MAX_CACHED_FILES = 16;

interface FileBlameCache {
  scope: string;
  content: string;
  lines: Map<number, CheckoutBlameResult>;
}

// Outlives the panel, so switching back to a file shows its results at once instead of an empty
// label until each line is fetched again. Least recently used files go first.
const fileCaches = new Map<string, FileBlameCache>();

function fileCache(file: string, scope: string, content: string): FileBlameCache {
  const existing = fileCaches.get(file);
  const cache =
    existing && existing.scope === scope && existing.content === content
      ? existing
      : { scope, content, lines: new Map() };
  fileCaches.delete(file);
  fileCaches.set(file, cache);
  if (fileCaches.size > MAX_CACHED_FILES) {
    const oldest = fileCaches.keys().next().value;
    if (oldest !== undefined) fileCaches.delete(oldest);
  }
  return cache;
}

const labels = {
  uncommitted: "Not committed yet",
  untracked: "Untracked file",
  not_git: "Not a Git repository",
  stale: "File changed · waiting for reload",
  unavailable: "Git blame unavailable",
  changed: "Working tree changed",
};

/** Read-only attribution; dirty buffers must never inherit a saved line's author. */
export function FileLineBlame({
  path,
  content,
  status,
  line,
  inline = false,
}: {
  path: string;
  content: string;
  status: FileEditorStatus;
  line: number;
  inline?: boolean;
}) {
  const { serverId, workspaceId } = usePaneContext();
  const { isWorkspaceFocused } = usePaneFocus();
  const visible = useRetainedPanelActive();
  const mode = usePimiWorkbenchMode(buildWorkspaceTabPersistenceKey({ serverId, workspaceId }));
  const client = useSessionStore((state) => state.sessions[serverId]?.client ?? null);
  const cwd = useWorkspaceDirectory(serverId, workspaceId);
  const head = useWorkspaceFields(
    serverId,
    workspaceId,
    (workspace) => workspace.gitRuntime?.headSha,
  );
  const [retry, setRetry] = useState(0);
  const enabled = mode === "editor" && visible && isWorkspaceFocused && status === "clean";
  const fetched = useLineBlame({ enabled, client, cwd, path, content, line, head, retry });
  // An edited buffer has moved its lines, so a saved line's author would be someone else's.
  const result = status === "clean" ? fetched : null;
  const actions = useBlameActions(path, result);
  const handleRetry = useCallback(() => setRetry((value) => value + 1), []);
  if (mode !== "editor") return null;
  const label = blameLabel(Boolean(client && cwd), result);
  return (
    <View style={[styles.row, !inline && styles.footer]} testID="file-editor-blame">
      <BlameLabel label={label} result={result} actions={actions} />
      {status === "clean" && (result?.status === "unavailable" || result?.status === "stale") ? (
        <Button
          variant="ghost"
          size="sm"
          onPress={handleRetry}
          accessibilityLabel="Retry Git blame"
        >
          Retry
        </Button>
      ) : null}
    </View>
  );
}

interface LineBlameInput {
  enabled: boolean;
  client: DaemonClient | null;
  cwd: string | null;
  path: string;
  content: string;
  line: number;
  head: string | null | undefined;
  retry: number;
}

/**
 * Per-line results for the current file content and HEAD. Cursor moves read the cache
 * synchronously, so a revisited line renders instantly and nothing refetches until the content
 * or HEAD changes. Null until this line's own fetch lands: another line's author is never shown.
 */
function useLineBlame(input: LineBlameInput): CheckoutBlameResult | null {
  // The cache is mutated in place and re-read on each render (tick); memoizing the reads would
  // keep returning the result from before a store landed.
  "use no memo";
  const { enabled, client, cwd, path, content, line, head, retry } = input;
  const hash = useRef<{ content: string; value: Promise<string> } | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((value) => value + 1), []);
  const scope = `${cwd}\0${path}\0${head ?? ""}\0${retry}`;
  const file = `${cwd}\0${path}`;
  const cache = fileCache(file, scope, content);
  const cached = cache.lines.get(line) ?? null;
  const needsFetch = enabled && Boolean(client && cwd) && cached === null;

  useEffect(() => {
    if (!needsFetch || !client || !cwd) return;
    const abort = new AbortController();
    const target = cache;
    const store = (result: CheckoutBlameResult) => {
      if (abort.signal.aborted) return;
      target.lines.set(line, result);
      refresh();
    };
    const timer = setTimeout(() => {
      // The server shares one whole-file blame per file, so concurrent requests are cheap.
      void (async () => {
        if (hash.current?.content !== content) {
          hash.current = { content, value: hashContent(content) };
        }
        const contentHash = await hash.current.value;
        if (abort.signal.aborted) return;
        store(await client.getLineBlame({ cwd, path, line, contentHash, signal: abort.signal }));
      })().catch(() => store({ status: "unavailable" }));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [needsFetch, cache, client, cwd, path, content, line, scope, refresh]);

  void tick;
  return cached;
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    minWidth: 0,
    gap: theme.spacing[2],
  },
  footer: {
    minHeight: 25,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
  },
}));

async function hashContent(content: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function blameLabel(connected: boolean, result: CheckoutBlameResult | null): string {
  if (!connected) return "Git blame unavailable";
  // Nothing (but a line-height placeholder) until this line has a result of its own.
  if (!result) return "\u00A0";
  if (result.status !== "committed") return labels[result.status];
  return `${result.author} · ${new Date(
    result.authoredAt,
  ).toLocaleDateString()} · ${result.sha.slice(0, 8)} · ${result.summary}`;
}
