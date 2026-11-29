import type { KeyboardActionId } from "@/keyboard/actions";

// Shortcut actions that act on focus, scroll or navigation directly instead of
// going to a handler a component registers.
export const SHORTCUT_EFFECT_ACTIONS = [
  "workspace.navigate.attention",
  "sidebar.focus",
  "focus.cycle",
  "agent.copy-last-reply",
  "chat.scroll.edge",
  "chat.scroll.user",
  "panel.action-items",
  "list.move",
  "list.edge",
  "list.open",
  "list.exit",
] as const satisfies readonly KeyboardActionId[];

export type ShortcutEffectAction = (typeof SHORTCUT_EFFECT_ACTIONS)[number];
