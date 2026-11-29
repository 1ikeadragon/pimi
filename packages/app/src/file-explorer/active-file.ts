import {
  collectAllPanes,
  collectAllTabs,
  findPaneById,
  selectExplorerSidebarPaneId,
  useWorkspaceLayoutStore,
  type WorkspaceLayout,
} from "@/stores/workspace-layout-store";

function activeFilePath(layout: WorkspaceLayout | undefined, explorerPaneId: string | null) {
  if (!layout) return null;
  const pane = findPaneById(layout.root, layout.focusedPaneId);
  const candidate =
    pane && pane.id !== explorerPaneId
      ? pane
      : collectAllPanes(layout.root).find((other) => other.id !== explorerPaneId);
  const focusedId = candidate?.focusedTabId;
  const tab = focusedId
    ? collectAllTabs(layout.root).find((item) => item.tabId === focusedId)
    : null;
  return tab?.target.kind === "file" ? tab.target.path : null;
}

/** The file open in the focused editor pane of this workspace, or null when it shows no file. */
export function useActiveEditorFilePath(workspaceKey: string | null): string | null {
  return useWorkspaceLayoutStore((state) =>
    workspaceKey
      ? activeFilePath(
          state.layoutByWorkspace[workspaceKey],
          selectExplorerSidebarPaneId(state, workspaceKey),
        )
      : null,
  );
}

/** The directories above a workspace-relative file path, outermost first ("a/b/c.ts" -> a, a/b). */
export function ancestorDirectories(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}
