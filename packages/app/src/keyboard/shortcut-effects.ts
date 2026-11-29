import { openChat } from "@/chats/open-chat";
import { pickNextAttentionTarget } from "@/keyboard/attention-target";
import { cycleFocusRegion, focusChatListRow } from "@/keyboard/focus-regions";
import type { ShortcutEffectAction } from "@/keyboard/shortcut-effect-actions";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { usePanelStore } from "@/stores/panel-store";
import type { SidebarShortcutWorkspaceTarget } from "@/utils/sidebar-shortcuts";

export interface ShortcutEffectContext {
  active: SidebarShortcutWorkspaceTarget | null;
  isMobile: boolean;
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

const EFFECTS: Record<
  ShortcutEffectAction,
  (ctx: ShortcutEffectContext, delta: 1 | -1) => boolean
> = {
  "workspace.navigate.attention": openNextAttentionChat,
  "sidebar.focus": focusChatList,
  "focus.cycle": (ctx, delta) => cycleFocusRegion(delta, ctx.active),
};

/** Returns false when there was nothing to act on, so the key is not consumed. */
export function runShortcutEffect(
  action: ShortcutEffectAction,
  delta: 1 | -1,
  ctx: ShortcutEffectContext,
): boolean {
  return EFFECTS[action](ctx, delta);
}
