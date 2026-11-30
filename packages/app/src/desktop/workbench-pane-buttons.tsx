// Pimi. PolyForm-Noncommercial-1.0.0.
import { useCallback } from "react";
import { MessageSquare, SquareTerminal } from "lucide-react-native";
import { withUnistyles } from "react-native-unistyles";
import { ToolbarButton, paneContentToolbarIconSize } from "@/components/ui/pane-content-toolbar";
import { extraMutedIconColorMapping } from "@/components/ui/icon-button-chrome";
import { useToast } from "@/contexts/toast-context";
import { useTranslation } from "@/i18n/use-translation";
import { useKeyboardActionDispatcher } from "@/keyboard/keyboard-action-dispatcher-context";
import { findPaneById, useWorkspaceLayoutStore } from "@/stores/workspace-layout-store";
import { IDE_TERMINAL_PANE_ID } from "@/stores/workspace-workbench";

const ThemedChatIcon = withUnistyles(MessageSquare);
const ThemedTerminalIcon = withUnistyles(SquareTerminal);

/** IDE Mode: shows or hides the Chat pane. Sits in the editor pane's tab bar beside its menu. */
export function WorkbenchChatButton({ workspaceKey }: { workspaceKey: string }) {
  const open = useWorkspaceLayoutStore((state) => {
    const layout = state.layoutByWorkspace[workspaceKey];
    const paneId = state.sidePaneIdByWorkspace[workspaceKey];
    const pane = layout && paneId ? findPaneById(layout.root, paneId) : null;
    return Boolean(pane && !pane.hidden);
  });
  const { t } = useTranslation();
  const toast = useToast();
  const toggle = useCallback(() => {
    if (useWorkspaceLayoutStore.getState().toggleWorkbenchChat(workspaceKey) === "unsaved") {
      toast.show(t("ideMode.unsavedPane"));
    }
  }, [t, toast, workspaceKey]);
  return (
    <ToolbarButton
      testID="pimi-ide-chat-toggle"
      label={t(open ? "ideMode.hideChat" : "ideMode.showChat")}
      selected={open}
      onPress={toggle}
    >
      <ThemedChatIcon
        size={paneContentToolbarIconSize(false)}
        strokeWidth={1.5}
        uniProps={extraMutedIconColorMapping}
      />
    </ToolbarButton>
  );
}

/**
 * IDE Mode: shows or hides the terminal panel under the editor. With no terminal yet it starts
 * one, which opens the panel.
 */
export function WorkbenchTerminalButton({ workspaceKey }: { workspaceKey: string }) {
  const { t } = useTranslation();
  const dispatcher = useKeyboardActionDispatcher();
  const state = useWorkspaceLayoutStore((store) => {
    const layout = store.layoutByWorkspace[workspaceKey];
    const pane = layout ? findPaneById(layout.root, IDE_TERMINAL_PANE_ID) : null;
    if (!pane?.tabIds.length) return "empty";
    return pane.hidden ? "hidden" : "shown";
  });
  const toggle = useCallback(() => {
    if (useWorkspaceLayoutStore.getState().toggleWorkbenchTerminal(workspaceKey) === "empty") {
      dispatcher.dispatch({ id: "workspace.terminal.new", scope: "workspace" });
    }
  }, [dispatcher, workspaceKey]);
  const label = {
    empty: t("ideMode.newTerminal"),
    hidden: t("ideMode.showTerminal"),
    shown: t("ideMode.hideTerminal"),
  }[state];
  return (
    <ToolbarButton
      testID="ide-terminal-toggle"
      label={label}
      selected={state === "shown"}
      onPress={toggle}
    >
      <ThemedTerminalIcon
        size={paneContentToolbarIconSize(false)}
        strokeWidth={1.5}
        uniProps={extraMutedIconColorMapping}
      />
    </ToolbarButton>
  );
}
