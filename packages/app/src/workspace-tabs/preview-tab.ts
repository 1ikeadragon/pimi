import { create } from "zustand";
import { collectAllTabs, useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { workspaceTabTargetsEqual } from "@/workspace-tabs/identity";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";

/**
 * VS Code's preview tab: a file opened by a single click shares one italic tab per workspace, and
 * the next single click replaces it. Editing it, double-clicking it or its tree row pins it.
 * Not persisted: tabs restored on launch are all pinned.
 */
interface PreviewTabState {
  previewByWorkspace: Record<string, string | null>;
  setPreview: (workspaceKey: string, tabId: string | null) => void;
  pin: (workspaceKey: string, tabId: string) => void;
}

export const usePreviewTabStore = create<PreviewTabState>()((set) => ({
  previewByWorkspace: {},
  setPreview: (workspaceKey, tabId) =>
    set((state) =>
      state.previewByWorkspace[workspaceKey] === tabId
        ? state
        : { previewByWorkspace: { ...state.previewByWorkspace, [workspaceKey]: tabId } },
    ),
  pin: (workspaceKey, tabId) =>
    set((state) =>
      state.previewByWorkspace[workspaceKey] === tabId
        ? { previewByWorkspace: { ...state.previewByWorkspace, [workspaceKey]: null } }
        : state,
    ),
}));

export function useIsPreviewTab(workspaceKey: string | null, tabId: string): boolean {
  return usePreviewTabStore((state) =>
    workspaceKey ? state.previewByWorkspace[workspaceKey] === tabId : false,
  );
}

export function pinTab(workspaceKey: string | null, tabId: string): void {
  if (workspaceKey) usePreviewTabStore.getState().pin(workspaceKey, tabId);
}

/** Pins the open tab showing this target, if it is the preview. */
export function pinTabForTarget(workspaceKey: string | null, target: WorkspaceTabTarget): void {
  if (!workspaceKey) return;
  const layout = useWorkspaceLayoutStore.getState().layoutByWorkspace[workspaceKey];
  const tab = layout
    ? collectAllTabs(layout.root).find((item) => workspaceTabTargetsEqual(item.target, target))
    : null;
  if (tab) usePreviewTabStore.getState().pin(workspaceKey, tab.tabId);
}
