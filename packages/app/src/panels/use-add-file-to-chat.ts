import { revealWorkspaceTab } from "@/workspace-tabs/navigation";
import { useCallback } from "react";
import { createWorkspaceFileAttachment } from "@/attachments/workspace-file";
import { resolveFocusedChatTarget } from "@/composer/focused-chat-target";
import { useDraftStore } from "@/stores/draft-store";
import { useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";

export function useAddFileToChat(input: { serverId: string; workspaceId?: string | null }) {
  const workspaceKey = input.workspaceId
    ? buildWorkspaceTabPersistenceKey({ serverId: input.serverId, workspaceId: input.workspaceId })
    : null;
  const canAddToChat = useWorkspaceLayoutStore((state) => {
    if (!workspaceKey) return false;
    return (
      resolveFocusedChatTarget({
        serverId: input.serverId,
        layout: state.layoutByWorkspace[workspaceKey],
      }) !== null
    );
  });
  const addFile = useCallback(
    async (filePath: string) => {
      if (!workspaceKey) {
        return;
      }
      const focusedChat = resolveFocusedChatTarget({
        serverId: input.serverId,
        layout: useWorkspaceLayoutStore.getState().layoutByWorkspace[workspaceKey],
      });
      if (!focusedChat) {
        return;
      }
      await useDraftStore.getState().attachWorkspaceFile({
        draftKey: focusedChat.draftKey,
        attachment: createWorkspaceFileAttachment({ path: filePath }),
      });
      revealWorkspaceTab(workspaceKey, focusedChat.tabId);
    },
    [input.serverId, workspaceKey],
  );
  return { addFile, canAddToChat };
}
