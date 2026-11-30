import { useActionItemsNote } from "@/action-items/note-store";
import { openChat } from "@/chats/open-chat";
import { pickNextAttentionTarget } from "@/keyboard/attention-target";
import {
  cycleFocusRegion,
  focusChatListRow,
  focusListEdge,
  moveListFocus,
  copyLastReply,
  openFocusedListRow,
  scrollChat,
} from "@/keyboard/focus-regions";
import type { KeyboardActionDefinition } from "@/keyboard/keyboard-action-dispatcher";
import type { ShortcutEffectAction } from "@/keyboard/shortcut-effect-actions";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { usePanelStore } from "@/stores/panel-store";
import { openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import type { SidebarShortcutWorkspaceTarget } from "@/utils/sidebar-shortcuts";

export interface ShortcutEffectContext {
  active: SidebarShortcutWorkspaceTarget | null;
  isMobile: boolean;
  /** Sends an action to the handler a component registered for it. */
  dispatch: (action: KeyboardActionDefinition) => boolean;
  /** Records the chat a key just opened, so the next key press starts from it. */
  setActive: (target: SidebarShortcutWorkspaceTarget) => void;
}

function focusChatList(ctx: ShortcutEffectContext): boolean {
  if (focusChatListRow(ctx.active)) return true;
  // The sidebar is closed: open it, then focus once its rows exist.
  usePanelStore.getState().openAgentListForLayout({ isCompact: ctx.isMobile });
  setTimeout(() => focusChatListRow(ctx.active), 80);
  return true;
}

function openNextAttentionChat(ctx: ShortcutEffectContext): boolean {
  const target = pickNextAttentionTarget(
    useKeyboardShortcutsStore.getState().sidebarShortcutWorkspaceTargets,
    ctx.active,
  );
  if (!target) return false;
  ctx.setActive(target);
  openChat(target);
  return true;
}

function openActionItems(ctx: ShortcutEffectContext): boolean {
  const workspaceKey = ctx.active ? buildWorkspaceTabPersistenceKey(ctx.active) : null;
  if (!workspaceKey) return false;
  // Desktop shows the list in the floating note over the chat; compact layouts in the Explorer.
  if (ctx.isMobile) {
    openExplorerSidebarView({ isCompact: true, workspaceKey, view: "actionItems" });
  } else {
    useActionItemsNote.getState().toggle(workspaceKey);
  }
  return true;
}

const EFFECTS: Record<
  ShortcutEffectAction,
  (ctx: ShortcutEffectContext, delta: 1 | -1) => boolean
> = {
  "workspace.navigate.attention": openNextAttentionChat,
  "sidebar.focus": focusChatList,
  "focus.cycle": (ctx, delta) => cycleFocusRegion(delta, ctx.active),
  "panel.action-items": openActionItems,
  "chat.scroll.edge": (_ctx, delta) => scrollChat(delta === 1 ? "bottom" : "top"),
  "chat.scroll.user": (_ctx, delta) => scrollChat(delta === 1 ? "next-user" : "prev-user"),
  "agent.copy-last-reply": copyLastReply,
  "list.move": (_ctx, delta) => moveListFocus(delta),
  "list.edge": (_ctx, delta) => focusListEdge(delta === 1 ? "last" : "first"),
  "list.open": openFocusedListRow,
  // Escape leaves the list for the composer.
  "list.exit": (ctx) => ctx.dispatch({ id: "message-input.focus", scope: "message-input" }),
};

/** Returns false when there was nothing to act on, so the key is not consumed. */
export function runShortcutEffect(
  action: ShortcutEffectAction,
  delta: 1 | -1,
  ctx: ShortcutEffectContext,
): boolean {
  return EFFECTS[action](ctx, delta);
}
