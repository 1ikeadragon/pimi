import type { ShortcutKey } from "@/utils/format-shortcut";
import type {
  KeyboardActionId,
  KeyboardFocusScope,
  KeyboardShortcutPayload,
  MessageInputKeyboardActionKind,
} from "@/keyboard/actions";
import {
  chordStringToShortcutKeys,
  isModifierKeyCode,
  type KeyCombo,
  parseChordString,
} from "@/keyboard/shortcut-string";

export type { KeyCombo } from "@/keyboard/shortcut-string";

// --- Public types ---

export interface KeyboardShortcutContext {
  isMac: boolean;
  usesDesktopBindings: boolean;
  focusScope: KeyboardFocusScope;
  commandCenterOpen: boolean;
}

export interface KeyboardShortcutInput {
  key: string;
  code: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat: boolean;
}

export interface KeyboardShortcutMatch {
  action: KeyboardActionId;
  payload: KeyboardShortcutPayload;
  preventDefault: boolean;
  stopPropagation: boolean;
}

export interface KeyboardShortcutHelpRow {
  id: string;
  label: string;
  labelKey: string;
  /** The keys that actually fire this action, or `null` when it has none. */
  chord: ShortcutKey[][] | null;
  note?: string;
  noteKey?: string;
}

export type ShortcutSectionId =
  | "search"
  | "chats-tabs"
  | "panes"
  | "panels"
  | "composer"
  | "agent"
  | "lists"
  | "go-to"
  | "editor";

export interface KeyboardShortcutHelpSection {
  id: ShortcutSectionId;
  title: string;
  titleKey: string;
  rows: KeyboardShortcutHelpRow[];
}

// --- Binding definition types ---

interface KeyboardShortcutPlatformContext {
  isMac: boolean;
  usesDesktopBindings: boolean;
}

interface ShortcutWhen {
  /** true = mac only, false = non-mac only */
  mac?: boolean;
  /** Desktop keyboard conventions on Electron/native; browser conventions otherwise. */
  desktopBindings?: boolean;
  /** false = disabled when a text-editing surface is focused */
  editable?: false;
  /** false = disabled when terminal is focused */
  terminal?: false;
  /** false = disabled in the code editor and its find widget, which own these keys */
  editor?: false;
  /** false = disabled when command center is open */
  commandCenter?: false;
  /** Allowed focus scope or scopes */
  focusScope?: KeyboardFocusScope | readonly KeyboardFocusScope[];
}

type ShortcutPayloadDef =
  | { type: "index" }
  | { type: "delta"; delta: 1 | -1 }
  | { type: "message-input"; kind: MessageInputKeyboardActionKind }
  | { type: "plugin-command"; key: string };

interface ShortcutHelp {
  id: string;
  section: ShortcutSectionId;
  label: string;
  /**
   * Display keys to show instead of the combo. Set this only when the combo
   * cannot express what the row means — the `Digit` wildcard, which stands for
   * any of 1-9, and `Shift+?`, whose Shift is implied by the character itself.
   * Every other row derives its keys from `combo`, so a rebound shortcut shows
   * what it now does rather than what it shipped as.
   */
  defaultDisplayKeys?: ShortcutKey[];
  note?: string;
  /** An i18n key for a row note that is not in `SHORTCUT_HELP_NOTE_KEYS`. */
  noteKey?: string;
}

interface ShortcutBinding {
  id: string;
  action: KeyboardActionId;
  combo: string;
  repeat?: false;
  when?: ShortcutWhen;
  payload?: ShortcutPayloadDef;
  preventDefault?: boolean;
  stopPropagation?: boolean;
  help?: ShortcutHelp;
}

export interface ParsedShortcutBinding extends ShortcutBinding {
  parsedChord: KeyCombo[];
}

export interface ChordState {
  candidateIndices: number[];
  step: number;
  timeoutId: ReturnType<typeof setTimeout> | null;
}

// --- Constants ---

// Sections are listed in this order, most-reached-for first.
const SHORTCUT_HELP_SECTION_ORDER: readonly ShortcutSectionId[] = [
  "search",
  "chats-tabs",
  "panes",
  "panels",
  "composer",
  "agent",
  "lists",
  "go-to",
  "editor",
];

const SHORTCUT_HELP_SECTION_TITLES: Record<ShortcutSectionId, string> = {
  search: "Search",
  "chats-tabs": "Chats and tabs",
  panes: "Panes",
  panels: "Panels",
  composer: "Composer",
  agent: "Agent",
  lists: "Lists",
  "go-to": "Go to",
  editor: "Editor",
};

const SHORTCUT_HELP_SECTION_LABEL_KEYS: Record<ShortcutSectionId, string> = {
  search: "settings.shortcuts.sections.search",
  "chats-tabs": "settings.shortcuts.sections.chatsTabs",
  panes: "settings.shortcuts.sections.panes",
  panels: "settings.shortcuts.sections.panels",
  composer: "settings.shortcuts.sections.composer",
  agent: "settings.shortcuts.sections.agent",
  lists: "settings.shortcuts.sections.lists",
  "go-to": "settings.shortcuts.sections.goTo",
  editor: "settings.shortcuts.sections.editor",
};

// Rows render in this order rather than in binding-definition order, so the shortcut someone opens
// this sheet to find sits at the top of its section. A help id missing here sinks to the bottom.
export const SHORTCUT_HELP_ROW_ORDER: Record<ShortcutSectionId, readonly string[]> = {
  search: [
    "toggle-command-center",
    "command-palette",
    "search-files",
    "search-workspace",
    "replace-in-files",
    "find-in-pane",
    "find-next",
    "find-previous",
    "replace-in-pane",
  ],
  "chats-tabs": [
    "new-agent",
    "new-workspace",
    "workspace-jump-index",
    "workspace-prev",
    "workspace-next",
    "attention-next",
    "focus-chat-list",
    "rename-workspace",
    "pin-workspace",
    "archive-workspace",
    "undo-archive-workspace",
    "workspace-tab-new",
    "workspace-tab-target-agent",
    "workspace-terminal-new",
    "workspace-tab-target-browser",
    "workspace-tab-target-changes",
    "workspace-tab-target-files",
    "workspace-tab-close-current",
    "workspace-tab-jump-index",
    "workspace-tab-prev",
    "workspace-tab-next",
  ],
  panes: [
    "workspace-pane-split-right",
    "workspace-pane-split-down",
    "workspace-pane-focus-left",
    "workspace-pane-focus-right",
    "workspace-pane-focus-up",
    "workspace-pane-focus-down",
    "workspace-pane-move-tab-left",
    "workspace-pane-move-tab-right",
    "workspace-pane-move-tab-up",
    "workspace-pane-move-tab-down",
    "workspace-pane-close",
    "focus-cycle-next",
    "focus-cycle-prev",
  ],
  panels: [
    "toggle-left-sidebar",
    "toggle-right-sidebar",
    "toggle-both-sidebars",
    "toggle-focus",
    "toggle-action-items",
    "toggle-terminal",
    "window-mode",
    "show-shortcuts",
    "toggle-settings",
    "theme-prev",
    "theme-next",
  ],
  composer: [
    "focus-message-input",
    "composer-model-picker",
    "composer-attach",
    "composer-slash",
    "composer-mention",
    "cycle-agent-mode",
    "voice-toggle",
    "dictation-toggle",
    "voice-mute-toggle",
  ],
  agent: [
    "agent-interrupt",
    "permission-allow",
    "permission-allow-always",
    "permission-deny",
    "agent-retry",
    "agent-copy-last-reply",
    "chat-scroll-top",
    "chat-scroll-bottom",
    "chat-scroll-prev-user",
    "chat-scroll-next-user",
  ],
  lists: [
    "list-down",
    "list-up",
    "list-open",
    "list-first",
    "list-last",
    "list-filter",
    "list-archive",
    "list-pin",
    "list-rename",
    "list-select",
    "list-exit",
  ],
  "go-to": [
    "go-chats",
    "go-action-items",
    "go-review",
    "go-terminal",
    "go-files",
    "go-history",
    "go-automations",
    "go-usage",
    "go-settings",
    "go-new-chat",
  ],
  editor: [
    "editor-add-next-occurrence",
    "editor-select-all-occurrences",
    "editor-go-to-line",
    "find-toggle-case",
    "find-toggle-word",
    "find-toggle-regex",
  ],
};

const SHORTCUT_HELP_LABEL_KEYS: Record<string, string> = {
  "agent-copy-last-reply": "settings.shortcuts.help.copyLastReply",
  "chat-scroll-top": "settings.shortcuts.help.chatScrollTop",
  "chat-scroll-bottom": "settings.shortcuts.help.chatScrollBottom",
  "chat-scroll-prev-user": "settings.shortcuts.help.chatScrollPrevUser",
  "chat-scroll-next-user": "settings.shortcuts.help.chatScrollNextUser",
  "toggle-action-items": "settings.shortcuts.help.actionItems",
  "composer-slash": "settings.shortcuts.help.composerSlash",
  "go-chats": "settings.shortcuts.help.goChats",
  "go-action-items": "settings.shortcuts.help.goActionItems",
  "go-review": "settings.shortcuts.help.goReview",
  "go-files": "settings.shortcuts.help.goFiles",
  "go-history": "settings.shortcuts.help.goHistory",
  "go-automations": "settings.shortcuts.help.goAutomations",
  "go-settings": "settings.shortcuts.help.goSettings",
  "go-new-chat": "settings.shortcuts.help.goNewChat",
  "list-down": "settings.shortcuts.help.listDown",
  "list-up": "settings.shortcuts.help.listUp",
  "list-open": "settings.shortcuts.help.listOpen",
  "list-first": "settings.shortcuts.help.listFirst",
  "list-last": "settings.shortcuts.help.listLast",
  "list-filter": "settings.shortcuts.help.listFilter",
  "list-exit": "settings.shortcuts.help.listExit",
  "attention-next": "settings.shortcuts.help.attentionNext",
  "focus-chat-list": "settings.shortcuts.help.focusChatList",
  "rename-workspace": "settings.shortcuts.help.renameChat",
  "focus-cycle-next": "settings.shortcuts.help.focusCycleNext",
  "focus-cycle-prev": "settings.shortcuts.help.focusCyclePrev",
  "new-agent": "settings.shortcuts.help.openProject",
  "new-workspace": "settings.shortcuts.help.newWorkspace",
  "switch-project": "settings.shortcuts.help.switchProject",
  "archive-workspace": "settings.shortcuts.help.archiveWorkspace",
  "workspace-tab-new": "settings.shortcuts.help.newTab",
  "workspace-tab-target-agent": "workspace.tabs.actions.newAgent",
  "workspace-tab-target-browser": "workspace.tabs.actions.newBrowser",
  "workspace-tab-target-changes": "workspace.tabs.actions.changes",
  "workspace-tab-target-files": "workspace.tabs.actions.files",
  "workspace-tab-close-current": "settings.shortcuts.help.closeCurrentTab",
  "workspace-jump-index": "settings.shortcuts.help.jumpToWorkspace",
  "workspace-tab-jump-index": "settings.shortcuts.help.jumpToTab",
  "workspace-prev": "settings.shortcuts.help.previousWorkspace",
  "workspace-next": "settings.shortcuts.help.nextWorkspace",
  "workspace-tab-prev": "settings.shortcuts.help.previousTab",
  "workspace-tab-next": "settings.shortcuts.help.nextTab",
  "workspace-pane-split-right": "settings.shortcuts.help.splitPaneRight",
  "workspace-pane-split-down": "settings.shortcuts.help.splitPaneDown",
  "workspace-pane-focus-left": "settings.shortcuts.help.focusPaneLeft",
  "workspace-pane-focus-right": "settings.shortcuts.help.focusPaneRight",
  "workspace-pane-focus-up": "settings.shortcuts.help.focusPaneUp",
  "workspace-pane-focus-down": "settings.shortcuts.help.focusPaneDown",
  "workspace-pane-move-tab-left": "settings.shortcuts.help.moveTabLeft",
  "workspace-pane-move-tab-right": "settings.shortcuts.help.moveTabRight",
  "workspace-pane-move-tab-up": "settings.shortcuts.help.moveTabUp",
  "workspace-pane-move-tab-down": "settings.shortcuts.help.moveTabDown",
  "workspace-pane-close": "settings.shortcuts.help.closePane",
  "workspace-terminal-new": "settings.shortcuts.help.newTerminal",
  "search-files": "settings.shortcuts.help.searchFiles",
  "toggle-command-center": "settings.shortcuts.help.toggleCommandCenter",
  "show-shortcuts": "settings.shortcuts.help.showKeyboardShortcuts",
  "toggle-left-sidebar": "settings.shortcuts.help.toggleLeftSidebar",
  "toggle-right-sidebar": "settings.shortcuts.help.toggleRightSidebar",
  "toggle-both-sidebars": "settings.shortcuts.help.toggleBothSidebars",
  "toggle-settings": "settings.shortcuts.help.toggleSettings",
  "toggle-focus": "settings.shortcuts.help.toggleFocusMode",
  "theme-prev": "settings.shortcuts.help.previousTheme",
  "theme-next": "settings.shortcuts.help.nextTheme",
  "command-palette": "settings.shortcuts.help.commandPalette",
  "search-workspace": "settings.shortcuts.help.searchInFiles",
  "replace-in-files": "settings.shortcuts.help.replaceInFiles",
  "find-in-pane": "settings.shortcuts.help.find",
  "find-next": "settings.shortcuts.help.findNext",
  "find-previous": "settings.shortcuts.help.findPrevious",
  "replace-in-pane": "settings.shortcuts.help.replaceInFile",
  "editor-add-next-occurrence": "settings.shortcuts.help.addNextOccurrence",
  "editor-select-all-occurrences": "settings.shortcuts.help.selectAllOccurrences",
  "editor-go-to-line": "settings.shortcuts.help.goToLine",
  "find-toggle-case": "settings.shortcuts.help.toggleMatchCase",
  "find-toggle-word": "settings.shortcuts.help.toggleWholeWord",
  "find-toggle-regex": "settings.shortcuts.help.toggleRegex",
  "focus-message-input": "settings.shortcuts.help.focusMessageInput",
  "cycle-agent-mode": "settings.shortcuts.help.cycleAgentMode",
  "voice-toggle": "settings.shortcuts.help.toggleVoiceMode",
  "dictation-toggle": "settings.shortcuts.help.startStopDictation",
  "agent-interrupt": "settings.shortcuts.help.interruptAgent",
  "voice-mute-toggle": "settings.shortcuts.help.muteUnmuteVoiceMode",
};

const SHORTCUT_HELP_NOTE_KEYS: Record<string, string> = {
  "show-shortcuts": "settings.shortcuts.helpNotes.showKeyboardShortcuts",
};

// --- Binding definitions ---

const SHORTCUT_BINDINGS: readonly ShortcutBinding[] = [
  // --- Open project ---
  // Open project moved from Cmd+Shift+O to Cmd+O. The binding ids intentionally
  // keep their original "cmd-shift-o" / "ctrl-shift-o" names: user shortcut
  // overrides are keyed by binding id, so renaming them would silently drop a
  // user's customized Open project shortcut on upgrade.
  {
    id: "agent-new-cmd-shift-o-mac",
    action: "agent.new",
    combo: "Cmd+O",
    when: { mac: true },
    help: {
      id: "new-agent",
      section: "chats-tabs",
      label: "Open project",
    },
  },
  {
    id: "agent-new-ctrl-shift-o-non-mac",
    action: "agent.new",
    combo: "Ctrl+O",
    when: { mac: false, terminal: false },
    help: {
      id: "new-agent",
      section: "chats-tabs",
      label: "Open project",
    },
  },

  // --- New workspace ---
  {
    id: "workspace-new-cmd-n-mac",
    action: "workspace.new",
    combo: "Cmd+N",
    when: { mac: true, commandCenter: false },
    help: {
      id: "new-workspace",
      section: "chats-tabs",
      label: "New workspace",
    },
  },
  {
    id: "workspace-new-ctrl-n-non-mac",
    action: "workspace.new",
    combo: "Ctrl+N",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "new-workspace",
      section: "chats-tabs",
      label: "New workspace",
    },
  },

  // --- Search files (switch project on the New Workspace screen) ---
  {
    id: "workspace-project-pick-cmd-p-mac",
    action: "command-center.files",
    combo: "Cmd+P",
    when: { mac: true, commandCenter: false },
    help: {
      id: "search-files",
      section: "search",
      label: "Search files",
    },
  },
  {
    id: "workspace-project-pick-ctrl-p-non-mac",
    action: "command-center.files",
    combo: "Ctrl+P",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "search-files",
      section: "search",
      label: "Search files",
    },
  },

  // --- Archive workspace ---
  {
    // COMPAT(workspaceArchiveShortcutOverride): added in v0.1.106; remove after
    // 2027-01-11 with a stored-override migration. Keeps existing custom chords.
    id: "worktree-archive-cmd-shift-backspace-mac",
    action: "workspace.archive",
    combo: "Cmd+Shift+Backspace",
    when: { mac: true, commandCenter: false },
    help: {
      id: "archive-workspace",
      section: "chats-tabs",
      label: "Archive workspace",
    },
  },
  {
    // COMPAT(workspaceArchiveShortcutOverride): added in v0.1.106; remove after
    // 2027-01-11 with a stored-override migration. Keeps existing custom chords.
    id: "worktree-archive-ctrl-shift-backspace-non-mac",
    action: "workspace.archive",
    combo: "Ctrl+Shift+Backspace",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "archive-workspace",
      section: "chats-tabs",
      label: "Archive workspace",
    },
  },

  // --- Undo archive workspace ---
  // Only claims the key while an archive can be undone; otherwise text undo runs as usual.
  {
    id: "workspace-archive-undo-cmd-z-mac",
    action: "workspace.archive.undo",
    combo: "Cmd+Z",
    when: { mac: true, commandCenter: false, editable: false, terminal: false },
    help: {
      id: "undo-archive-workspace",
      section: "chats-tabs",
      label: "Undo archive workspace",
    },
  },
  {
    id: "workspace-archive-undo-ctrl-z-non-mac",
    action: "workspace.archive.undo",
    combo: "Ctrl+Z",
    when: {
      mac: false,
      commandCenter: false,
      editable: false,
      terminal: false,
    },
    help: {
      id: "undo-archive-workspace",
      section: "chats-tabs",
      label: "Undo archive workspace",
    },
  },

  // --- Pin workspace ---
  {
    // Pin chat moved from Cmd+Shift+P, which is now the command palette. The ids keep their
    // original names so saved overrides survive.
    id: "workspace-pin-cmd-shift-p-mac",
    action: "workspace.pin",
    combo: "Cmd+Alt+P",
    when: { mac: true, commandCenter: false },
    help: {
      id: "pin-workspace",
      section: "chats-tabs",
      label: "Pin chat",
    },
  },
  {
    id: "workspace-pin-ctrl-shift-p-non-mac",
    action: "workspace.pin",
    combo: "Ctrl+Alt+P",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "pin-workspace",
      section: "chats-tabs",
      label: "Pin chat",
    },
  },

  // --- Tab management ---
  {
    id: "workspace-tab-new-cmd-t-mac",
    action: "workspace.tab.menu.open",
    combo: "Cmd+T",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-tab-new",
      section: "chats-tabs",
      label: "New tab",
    },
  },
  {
    id: "workspace-tab-new-ctrl-t-non-mac",
    action: "workspace.tab.menu.open",
    combo: "Ctrl+T",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-tab-new",
      section: "chats-tabs",
      label: "New tab",
    },
  },
  {
    id: "workspace-tab-target-agent-cmd-shift-a-mac",
    action: "workspace.tab.target.agent",
    combo: "Cmd+Shift+A",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-tab-target-agent",
      section: "chats-tabs",
      label: "New agent",
    },
  },
  {
    id: "workspace-tab-target-agent-ctrl-shift-a-non-mac",
    action: "workspace.tab.target.agent",
    combo: "Ctrl+Shift+A",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-tab-target-agent",
      section: "chats-tabs",
      label: "New agent",
    },
  },
  {
    id: "workspace-tab-target-browser-cmd-shift-b-mac",
    action: "workspace.tab.target.browser",
    combo: "Cmd+Shift+B",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-tab-target-browser",
      section: "chats-tabs",
      label: "New browser",
    },
  },
  {
    id: "workspace-tab-target-browser-ctrl-shift-b-non-mac",
    action: "workspace.tab.target.browser",
    combo: "Ctrl+Shift+B",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-tab-target-browser",
      section: "chats-tabs",
      label: "New browser",
    },
  },
  {
    // First match wins, so this sits ahead of Changes: from a focused browser page, Cmd+Shift+G is
    // Find previous. The key only acts while that pane's Find is open.
    id: "pane-find-previous-browser-mac",
    action: "pane.find.previous",
    combo: "Cmd+Shift+G",
    when: { mac: true, commandCenter: false, focusScope: "browser" },
  },
  {
    // Keep the binding id stable so saved overrides from the former Cmd+Shift+C default survive.
    id: "workspace-tab-target-changes-cmd-shift-c-mac",
    action: "workspace.tab.target.changes",
    combo: "Cmd+Shift+G",
    when: { mac: true, commandCenter: false, editor: false },
    help: {
      id: "workspace-tab-target-changes",
      section: "chats-tabs",
      label: "Changes",
    },
  },
  {
    // Keep the binding id stable so saved overrides from the former Ctrl+Shift+C default survive.
    id: "workspace-tab-target-changes-ctrl-shift-c-non-mac",
    action: "workspace.tab.target.changes",
    combo: "Ctrl+Shift+G",
    when: { mac: false, commandCenter: false, terminal: false, editor: false },
    help: {
      id: "workspace-tab-target-changes",
      section: "chats-tabs",
      label: "Changes",
    },
  },
  {
    id: "workspace-tab-target-files-cmd-shift-e-mac",
    action: "workspace.tab.target.files",
    combo: "Cmd+Shift+E",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-tab-target-files",
      section: "chats-tabs",
      label: "Files",
    },
  },
  {
    id: "workspace-tab-target-files-ctrl-shift-e-non-mac",
    action: "workspace.tab.target.files",
    combo: "Ctrl+Shift+E",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-tab-target-files",
      section: "chats-tabs",
      label: "Files",
    },
  },
  {
    id: "workspace-tab-close-current-cmd-w-mac",
    action: "workspace.tab.close.current",
    combo: "Cmd+W",
    when: { mac: true, desktopBindings: true, commandCenter: false },
    help: {
      id: "workspace-tab-close-current",
      section: "chats-tabs",
      label: "Close current tab",
    },
  },
  {
    id: "workspace-tab-close-current-ctrl-w-non-mac",
    action: "workspace.tab.close.current",
    combo: "Ctrl+W",
    when: {
      mac: false,
      desktopBindings: true,
      commandCenter: false,
      terminal: false,
    },
    help: {
      id: "workspace-tab-close-current",
      section: "chats-tabs",
      label: "Close current tab",
    },
  },
  {
    id: "workspace-tab-close-current-alt-shift-w-web",
    action: "workspace.tab.close.current",
    combo: "Alt+Shift+W",
    when: { desktopBindings: false, commandCenter: false },
    help: {
      id: "workspace-tab-close-current",
      section: "chats-tabs",
      label: "Close current tab",
    },
  },

  // --- Workspace index jump ---
  {
    id: "workspace-navigate-index-cmd-digit-mac",
    action: "workspace.navigate.index",
    combo: "Cmd+Digit",
    when: { mac: true, desktopBindings: true, commandCenter: false },
    payload: { type: "index" },
    help: {
      id: "workspace-jump-index",
      section: "chats-tabs",
      label: "Jump to workspace",
      defaultDisplayKeys: ["mod", "1-9"],
    },
  },
  {
    id: "workspace-navigate-index-ctrl-digit-non-mac",
    action: "workspace.navigate.index",
    combo: "Ctrl+Digit",
    when: {
      mac: false,
      desktopBindings: true,
      commandCenter: false,
      terminal: false,
    },
    payload: { type: "index" },
    help: {
      id: "workspace-jump-index",
      section: "chats-tabs",
      label: "Jump to workspace",
      defaultDisplayKeys: ["mod", "1-9"],
    },
  },
  {
    id: "workspace-navigate-index-alt-digit-web",
    action: "workspace.navigate.index",
    combo: "Alt+Digit",
    when: { desktopBindings: false, commandCenter: false },
    payload: { type: "index" },
    help: {
      id: "workspace-jump-index",
      section: "chats-tabs",
      label: "Jump to workspace",
      defaultDisplayKeys: ["alt", "1-9"],
    },
  },

  // --- Tab index jump ---
  {
    id: "workspace-tab-navigate-index-cmd-alt-digit-mac-desktop",
    action: "workspace.tab.navigate.index",
    combo: "Cmd+Alt+Digit",
    when: { mac: true, desktopBindings: true, commandCenter: false },
    payload: { type: "index" },
    help: {
      id: "workspace-tab-jump-index",
      section: "chats-tabs",
      label: "Jump to tab",
      defaultDisplayKeys: ["mod", "alt", "1-9"],
    },
  },
  {
    id: "workspace-tab-navigate-index-alt-digit-desktop",
    action: "workspace.tab.navigate.index",
    combo: "Alt+Digit",
    when: { mac: false, desktopBindings: true, commandCenter: false },
    payload: { type: "index" },
    help: {
      id: "workspace-tab-jump-index",
      section: "chats-tabs",
      label: "Jump to tab",
      defaultDisplayKeys: ["alt", "1-9"],
    },
  },
  {
    id: "workspace-tab-navigate-index-alt-shift-digit-web",
    action: "workspace.tab.navigate.index",
    combo: "Alt+Shift+Digit",
    when: { desktopBindings: false, commandCenter: false },
    payload: { type: "index" },
    help: {
      id: "workspace-tab-jump-index",
      section: "chats-tabs",
      label: "Jump to tab",
      defaultDisplayKeys: ["alt", "shift", "1-9"],
    },
  },

  // --- Workspace relative navigation ---
  {
    id: "workspace-navigate-relative-cmd-left-mac",
    action: "workspace.navigate.relative",
    combo: "Cmd+[",
    when: { mac: true, desktopBindings: true, commandCenter: false, editor: false },
    payload: { type: "delta", delta: -1 },
    help: {
      id: "workspace-prev",
      section: "chats-tabs",
      label: "Previous workspace",
    },
  },
  {
    id: "workspace-navigate-relative-ctrl-left-non-mac",
    action: "workspace.navigate.relative",
    combo: "Ctrl+[",
    when: {
      mac: false,
      desktopBindings: true,
      commandCenter: false,
      terminal: false,
      editor: false,
    },
    payload: { type: "delta", delta: -1 },
    help: {
      id: "workspace-prev",
      section: "chats-tabs",
      label: "Previous workspace",
    },
  },
  {
    id: "workspace-navigate-relative-cmd-right-mac",
    action: "workspace.navigate.relative",
    combo: "Cmd+]",
    when: { mac: true, desktopBindings: true, commandCenter: false, editor: false },
    payload: { type: "delta", delta: 1 },
    help: {
      id: "workspace-next",
      section: "chats-tabs",
      label: "Next workspace",
    },
  },
  {
    id: "workspace-navigate-relative-ctrl-right-non-mac",
    action: "workspace.navigate.relative",
    combo: "Ctrl+]",
    when: {
      mac: false,
      desktopBindings: true,
      commandCenter: false,
      terminal: false,
      editor: false,
    },
    payload: { type: "delta", delta: 1 },
    help: {
      id: "workspace-next",
      section: "chats-tabs",
      label: "Next workspace",
    },
  },
  {
    id: "workspace-navigate-relative-alt-left-web",
    action: "workspace.navigate.relative",
    combo: "Alt+[",
    when: { desktopBindings: false, commandCenter: false },
    payload: { type: "delta", delta: -1 },
    help: {
      id: "workspace-prev",
      section: "chats-tabs",
      label: "Previous workspace",
    },
  },
  {
    id: "workspace-navigate-relative-alt-right-web",
    action: "workspace.navigate.relative",
    combo: "Alt+]",
    when: { desktopBindings: false, commandCenter: false },
    payload: { type: "delta", delta: 1 },
    help: {
      id: "workspace-next",
      section: "chats-tabs",
      label: "Next workspace",
    },
  },

  // --- Tab relative navigation ---
  {
    id: "workspace-tab-prev-ctrl-shift-tab",
    action: "workspace.tab.navigate.relative",
    combo: "Ctrl+Shift+Tab",
    when: { commandCenter: false },
    payload: { type: "delta", delta: -1 },
    help: { id: "workspace-tab-prev", section: "chats-tabs", label: "Previous tab" },
  },
  {
    id: "workspace-tab-next-ctrl-tab",
    action: "workspace.tab.navigate.relative",
    combo: "Ctrl+Tab",
    when: { commandCenter: false },
    payload: { type: "delta", delta: 1 },
    help: { id: "workspace-tab-next", section: "chats-tabs", label: "Next tab" },
  },
  {
    id: "workspace-tab-prev-cmd-shift-bracket-mac",
    action: "workspace.tab.navigate.relative",
    combo: "Cmd+Shift+[",
    when: { mac: true, commandCenter: false },
    payload: { type: "delta", delta: -1 },
    help: { id: "workspace-tab-prev", section: "chats-tabs", label: "Previous tab" },
  },
  {
    id: "workspace-tab-next-cmd-shift-bracket-mac",
    action: "workspace.tab.navigate.relative",
    combo: "Cmd+Shift+]",
    when: { mac: true, commandCenter: false },
    payload: { type: "delta", delta: 1 },
    help: { id: "workspace-tab-next", section: "chats-tabs", label: "Next tab" },
  },
  {
    id: "attention-next",
    action: "workspace.navigate.attention",
    combo: "Mod+Shift+J",
    when: { commandCenter: false },
    help: { id: "attention-next", section: "chats-tabs", label: "Next chat that needs you" },
  },
  {
    id: "sidebar-focus-cmd-0-mac",
    action: "sidebar.focus",
    combo: "Cmd+0",
    when: { mac: true, commandCenter: false },
    help: { id: "focus-chat-list", section: "chats-tabs", label: "Focus the chat list" },
  },
  {
    id: "sidebar-focus-ctrl-0-non-mac",
    action: "sidebar.focus",
    combo: "Ctrl+0",
    when: { mac: false, commandCenter: false, terminal: false },
    help: { id: "focus-chat-list", section: "chats-tabs", label: "Focus the chat list" },
  },
  {
    id: "workspace-rename-f2",
    action: "workspace.rename",
    combo: "F2",
    repeat: false,
    when: { commandCenter: false, terminal: false },
    help: { id: "rename-workspace", section: "chats-tabs", label: "Rename chat" },
  },
  {
    id: "focus-cycle-next-f6",
    action: "focus.cycle",
    combo: "F6",
    when: { commandCenter: false, terminal: false },
    payload: { type: "delta", delta: 1 },
    help: { id: "focus-cycle-next", section: "panes", label: "Focus next region" },
  },
  {
    id: "focus-cycle-prev-shift-f6",
    action: "focus.cycle",
    combo: "Shift+F6",
    when: { commandCenter: false, terminal: false },
    payload: { type: "delta", delta: -1 },
    help: { id: "focus-cycle-prev", section: "panes", label: "Focus previous region" },
  },

  {
    id: "list-down-j",
    action: "list.move",
    combo: "J",
    when: { commandCenter: false, focusScope: "list" },
    payload: { type: "delta", delta: 1 },
    help: { id: "list-down", section: "lists", label: "Move down" },
  },
  {
    id: "list-down-arrow",
    action: "list.move",
    combo: "ArrowDown",
    when: { commandCenter: false, focusScope: "list" },
    payload: { type: "delta", delta: 1 },
    help: { id: "list-down", section: "lists", label: "Move down" },
  },
  {
    id: "list-up-k",
    action: "list.move",
    combo: "K",
    when: { commandCenter: false, focusScope: "list" },
    payload: { type: "delta", delta: -1 },
    help: { id: "list-up", section: "lists", label: "Move up" },
  },
  {
    id: "list-up-arrow",
    action: "list.move",
    combo: "ArrowUp",
    when: { commandCenter: false, focusScope: "list" },
    payload: { type: "delta", delta: -1 },
    help: { id: "list-up", section: "lists", label: "Move up" },
  },
  {
    id: "list-open-o",
    action: "list.open",
    combo: "O",
    repeat: false,
    when: { commandCenter: false, focusScope: "list" },
    help: { id: "list-open", section: "lists", label: "Open" },
  },
  {
    id: "list-first-g-g",
    action: "list.edge",
    combo: "G G",
    when: { commandCenter: false, focusScope: "list" },
    payload: { type: "delta", delta: -1 },
    help: { id: "list-first", section: "lists", label: "First row" },
  },
  {
    id: "list-last-shift-g",
    action: "list.edge",
    combo: "Shift+G",
    when: { commandCenter: false, focusScope: "list" },
    payload: { type: "delta", delta: 1 },
    help: { id: "list-last", section: "lists", label: "Last row" },
  },
  {
    id: "list-filter-slash",
    action: "command-center.toggle",
    combo: "/",
    repeat: false,
    when: { commandCenter: false, focusScope: "list" },
    help: { id: "list-filter", section: "lists", label: "Search" },
  },
  {
    id: "list-exit-escape",
    action: "list.exit",
    combo: "Escape",
    repeat: false,
    when: { commandCenter: false, focusScope: "list" },
    help: { id: "list-exit", section: "lists", label: "Back to the composer" },
  },

  {
    id: "go-chats-g-c",
    action: "sidebar.focus",
    combo: "G C",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-chats", section: "go-to", label: "Chat list" },
  },
  {
    id: "go-action-items-g-i",
    action: "panel.action-items",
    combo: "G I",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-action-items", section: "go-to", label: "Action items" },
  },
  {
    id: "go-review-g-r",
    action: "workspace.tab.target.changes",
    combo: "G R",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-review", section: "go-to", label: "Changes" },
  },
  {
    id: "go-files-g-f",
    action: "workspace.tab.target.files",
    combo: "G F",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-files", section: "go-to", label: "Files" },
  },
  {
    id: "go-history-g-h",
    action: "go.history",
    combo: "G H",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-history", section: "go-to", label: "History" },
  },
  {
    id: "go-automations-g-a",
    action: "go.automations",
    combo: "G A",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-automations", section: "go-to", label: "Automations" },
  },
  {
    id: "go-settings-g-s",
    action: "go.settings",
    combo: "G S",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-settings", section: "go-to", label: "Settings" },
  },
  {
    id: "go-new-chat-g-n",
    action: "workspace.navigate.attention",
    combo: "G N",
    when: { commandCenter: false, focusScope: ["other", "list"] },
    help: { id: "go-new-chat", section: "go-to", label: "Next chat that needs you" },
  },

  {
    id: "action-items-cmd-i-mac",
    action: "panel.action-items",
    combo: "Cmd+I",
    repeat: false,
    when: { mac: true, commandCenter: false, editor: false },
    help: { id: "toggle-action-items", section: "panels", label: "Action items" },
  },
  {
    id: "action-items-ctrl-i-non-mac",
    action: "panel.action-items",
    combo: "Ctrl+I",
    repeat: false,
    when: { mac: false, commandCenter: false, editor: false, terminal: false },
    help: { id: "toggle-action-items", section: "panels", label: "Action items" },
  },
  {
    id: "composer-slash-from-anywhere",
    action: "message-input.action",
    combo: "/",
    repeat: false,
    when: { commandCenter: false, focusScope: "other" },
    payload: { type: "message-input", kind: "focus" },
    // Not consumed: the composer takes focus and the slash is typed into it.
    preventDefault: false,
    help: { id: "composer-slash", section: "composer", label: "Slash command" },
  },

  {
    id: "chat-scroll-top-cmd-up-mac",
    action: "chat.scroll.edge",
    combo: "Cmd+ArrowUp",
    when: { mac: true, commandCenter: false, editable: false, terminal: false },
    payload: { type: "delta", delta: -1 },
    help: { id: "chat-scroll-top", section: "agent", label: "Jump to the top of the chat" },
  },
  {
    id: "chat-scroll-top-ctrl-home-non-mac",
    action: "chat.scroll.edge",
    combo: "Ctrl+Home",
    when: { mac: false, commandCenter: false, editable: false, terminal: false },
    payload: { type: "delta", delta: -1 },
    help: { id: "chat-scroll-top", section: "agent", label: "Jump to the top of the chat" },
  },
  {
    id: "chat-scroll-bottom-cmd-down-mac",
    action: "chat.scroll.edge",
    combo: "Cmd+ArrowDown",
    when: { mac: true, commandCenter: false, editable: false, terminal: false },
    payload: { type: "delta", delta: 1 },
    help: { id: "chat-scroll-bottom", section: "agent", label: "Jump to the latest message" },
  },
  {
    id: "chat-scroll-bottom-ctrl-end-non-mac",
    action: "chat.scroll.edge",
    combo: "Ctrl+End",
    when: { mac: false, commandCenter: false, editable: false, terminal: false },
    payload: { type: "delta", delta: 1 },
    help: { id: "chat-scroll-bottom", section: "agent", label: "Jump to the latest message" },
  },
  {
    id: "chat-scroll-prev-user-alt-up",
    action: "chat.scroll.user",
    combo: "Alt+ArrowUp",
    when: { commandCenter: false, editable: false, terminal: false },
    payload: { type: "delta", delta: -1 },
    help: { id: "chat-scroll-prev-user", section: "agent", label: "Previous message from you" },
  },
  {
    id: "chat-scroll-next-user-alt-down",
    action: "chat.scroll.user",
    combo: "Alt+ArrowDown",
    when: { commandCenter: false, editable: false, terminal: false },
    payload: { type: "delta", delta: 1 },
    help: { id: "chat-scroll-next-user", section: "agent", label: "Next message from you" },
  },

  {
    id: "agent-copy-last-reply-cmd-shift-c-mac",
    action: "agent.copy-last-reply",
    combo: "Cmd+Shift+C",
    repeat: false,
    when: { mac: true, commandCenter: false, terminal: false, editor: false },
    help: { id: "agent-copy-last-reply", section: "agent", label: "Copy last reply" },
  },
  {
    id: "agent-copy-last-reply-ctrl-shift-c-non-mac",
    action: "agent.copy-last-reply",
    combo: "Ctrl+Shift+C",
    repeat: false,
    when: { mac: false, commandCenter: false, terminal: false, editor: false },
    help: { id: "agent-copy-last-reply", section: "agent", label: "Copy last reply" },
  },

  {
    id: "workspace-tab-navigate-relative-alt-shift-left",
    action: "workspace.tab.navigate.relative",
    combo: "Alt+Shift+[",
    when: { commandCenter: false },
    payload: { type: "delta", delta: -1 },
    help: {
      id: "workspace-tab-prev",
      section: "chats-tabs",
      label: "Previous tab",
    },
  },
  {
    id: "workspace-tab-navigate-relative-alt-shift-right",
    action: "workspace.tab.navigate.relative",
    combo: "Alt+Shift+]",
    when: { commandCenter: false },
    payload: { type: "delta", delta: 1 },
    help: {
      id: "workspace-tab-next",
      section: "chats-tabs",
      label: "Next tab",
    },
  },

  // --- Pane management ---
  {
    id: "workspace-pane-split-right-cmd-backslash",
    action: "workspace.pane.split.right",
    combo: "Cmd+\\",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-split-right",
      section: "panes",
      label: "Split pane right",
    },
  },
  {
    id: "workspace-pane-split-down-cmd-shift-backslash",
    action: "workspace.pane.split.down",
    combo: "Cmd+Shift+\\",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-split-down",
      section: "panes",
      label: "Split pane down",
    },
  },
  {
    id: "workspace-pane-focus-left-cmd-shift-left",
    action: "workspace.pane.focus.left",
    combo: "Cmd+Shift+ArrowLeft",
    when: { mac: true, commandCenter: false, editable: false },
    help: {
      id: "workspace-pane-focus-left",
      section: "panes",
      label: "Focus pane left",
    },
  },
  {
    id: "workspace-pane-focus-right-cmd-shift-right",
    action: "workspace.pane.focus.right",
    combo: "Cmd+Shift+ArrowRight",
    when: { mac: true, commandCenter: false, editable: false },
    help: {
      id: "workspace-pane-focus-right",
      section: "panes",
      label: "Focus pane right",
    },
  },
  {
    id: "workspace-pane-focus-up-cmd-shift-up",
    action: "workspace.pane.focus.up",
    combo: "Cmd+Shift+ArrowUp",
    when: { mac: true, commandCenter: false, editable: false },
    help: {
      id: "workspace-pane-focus-up",
      section: "panes",
      label: "Focus pane up",
    },
  },
  {
    id: "workspace-pane-focus-down-cmd-shift-down",
    action: "workspace.pane.focus.down",
    combo: "Cmd+Shift+ArrowDown",
    when: { mac: true, commandCenter: false, editable: false },
    help: {
      id: "workspace-pane-focus-down",
      section: "panes",
      label: "Focus pane down",
    },
  },
  {
    id: "workspace-pane-move-tab-left-cmd-shift-alt-left",
    action: "workspace.pane.move-tab.left",
    combo: "Cmd+Alt+Shift+ArrowLeft",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-left",
      section: "panes",
      label: "Move tab left",
    },
  },
  {
    id: "workspace-pane-move-tab-right-cmd-shift-alt-right",
    action: "workspace.pane.move-tab.right",
    combo: "Cmd+Alt+Shift+ArrowRight",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-right",
      section: "panes",
      label: "Move tab right",
    },
  },
  {
    id: "workspace-pane-move-tab-up-cmd-shift-alt-up",
    action: "workspace.pane.move-tab.up",
    combo: "Cmd+Alt+Shift+ArrowUp",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-up",
      section: "panes",
      label: "Move tab up",
    },
  },
  {
    id: "workspace-pane-move-tab-down-cmd-shift-alt-down",
    action: "workspace.pane.move-tab.down",
    combo: "Cmd+Alt+Shift+ArrowDown",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-down",
      section: "panes",
      label: "Move tab down",
    },
  },
  {
    id: "workspace-pane-close-cmd-shift-w",
    action: "workspace.pane.close",
    combo: "Cmd+Shift+W",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-pane-close",
      section: "panes",
      label: "Close pane",
    },
  },
  // Windows and Linux. Ctrl+Shift+Arrow selects words there, so pane focus uses
  // Ctrl+Alt+Arrow. The arrow rows also work inside the terminal: they are the
  // keyboard way out of it.
  {
    id: "workspace-pane-split-right-ctrl-backslash",
    action: "workspace.pane.split.right",
    combo: "Ctrl+\\",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-pane-split-right",
      section: "panes",
      label: "Split pane right",
    },
  },
  {
    id: "workspace-pane-split-down-ctrl-shift-backslash",
    action: "workspace.pane.split.down",
    combo: "Ctrl+Shift+\\",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-pane-split-down",
      section: "panes",
      label: "Split pane down",
    },
  },
  {
    id: "workspace-pane-focus-left-ctrl-alt-left",
    action: "workspace.pane.focus.left",
    combo: "Ctrl+Alt+ArrowLeft",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-focus-left",
      section: "panes",
      label: "Focus pane left",
    },
  },
  {
    id: "workspace-pane-focus-right-ctrl-alt-right",
    action: "workspace.pane.focus.right",
    combo: "Ctrl+Alt+ArrowRight",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-focus-right",
      section: "panes",
      label: "Focus pane right",
    },
  },
  {
    id: "workspace-pane-focus-up-ctrl-alt-up",
    action: "workspace.pane.focus.up",
    combo: "Ctrl+Alt+ArrowUp",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-focus-up",
      section: "panes",
      label: "Focus pane up",
    },
  },
  {
    id: "workspace-pane-focus-down-ctrl-alt-down",
    action: "workspace.pane.focus.down",
    combo: "Ctrl+Alt+ArrowDown",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-focus-down",
      section: "panes",
      label: "Focus pane down",
    },
  },
  {
    id: "workspace-pane-move-tab-left-ctrl-alt-shift-left",
    action: "workspace.pane.move-tab.left",
    combo: "Ctrl+Alt+Shift+ArrowLeft",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-left",
      section: "panes",
      label: "Move tab left",
    },
  },
  {
    id: "workspace-pane-move-tab-right-ctrl-alt-shift-right",
    action: "workspace.pane.move-tab.right",
    combo: "Ctrl+Alt+Shift+ArrowRight",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-right",
      section: "panes",
      label: "Move tab right",
    },
  },
  {
    id: "workspace-pane-move-tab-up-ctrl-alt-shift-up",
    action: "workspace.pane.move-tab.up",
    combo: "Ctrl+Alt+Shift+ArrowUp",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-up",
      section: "panes",
      label: "Move tab up",
    },
  },
  {
    id: "workspace-pane-move-tab-down-ctrl-alt-shift-down",
    action: "workspace.pane.move-tab.down",
    combo: "Ctrl+Alt+Shift+ArrowDown",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-move-tab-down",
      section: "panes",
      label: "Move tab down",
    },
  },
  {
    id: "workspace-pane-close-ctrl-shift-w",
    action: "workspace.pane.close",
    combo: "Ctrl+Shift+W",
    when: { mac: false, commandCenter: false },
    help: {
      id: "workspace-pane-close",
      section: "panes",
      label: "Close pane",
    },
  },
  // --- New terminal ---
  {
    id: "workspace-terminal-new-cmd-shift-t-mac",
    action: "workspace.terminal.new",
    combo: "Cmd+Shift+T",
    when: { mac: true, commandCenter: false },
    help: {
      id: "workspace-terminal-new",
      section: "chats-tabs",
      label: "New terminal",
    },
  },
  {
    id: "workspace-terminal-new-ctrl-shift-t-non-mac",
    action: "workspace.terminal.new",
    combo: "Ctrl+Shift+T",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "workspace-terminal-new",
      section: "chats-tabs",
      label: "New terminal",
    },
  },

  // --- Command center ---
  {
    id: "command-center-toggle-cmd-k-mac",
    action: "command-center.toggle",
    combo: "Cmd+K",
    when: { mac: true },
    help: {
      id: "toggle-command-center",
      section: "search",
      label: "Toggle command center",
    },
  },
  {
    id: "command-center-toggle-ctrl-k-non-mac",
    action: "command-center.toggle",
    combo: "Ctrl+K",
    when: { mac: false, terminal: false },
    help: {
      id: "toggle-command-center",
      section: "search",
      label: "Toggle command center",
    },
  },

  // --- Command palette, search and find (VS Code / Cursor parity) ---
  {
    id: "command-palette-mac",
    action: "command-center.commands",
    combo: "Cmd+Shift+P",
    when: { mac: true },
    help: {
      id: "command-palette",
      section: "search",
      label: "Command palette",
    },
  },
  {
    id: "command-palette-non-mac",
    action: "command-center.commands",
    combo: "Ctrl+Shift+P",
    when: { mac: false },
    help: {
      id: "command-palette",
      section: "search",
      label: "Command palette",
    },
  },
  {
    id: "command-palette-f1",
    action: "command-center.commands",
    combo: "F1",
    when: {},
    help: {
      id: "command-palette",
      section: "search",
      label: "Command palette",
    },
  },
  {
    id: "search-workspace-mac",
    action: "search.workspace",
    combo: "Cmd+Shift+F",
    when: { mac: true, commandCenter: false },
    help: {
      id: "search-workspace",
      section: "search",
      label: "Search in files",
    },
  },
  {
    id: "search-workspace-non-mac",
    action: "search.workspace",
    combo: "Ctrl+Shift+F",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "search-workspace",
      section: "search",
      label: "Search in files",
    },
  },
  {
    id: "search-replace-mac",
    action: "search.replace",
    combo: "Cmd+Shift+H",
    when: { mac: true, commandCenter: false },
    help: {
      id: "replace-in-files",
      section: "search",
      label: "Replace in files",
    },
  },
  {
    id: "search-replace-non-mac",
    action: "search.replace",
    combo: "Ctrl+Shift+H",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "replace-in-files",
      section: "search",
      label: "Replace in files",
    },
  },
  {
    id: "pane-find-mac",
    action: "pane.find",
    combo: "Cmd+F",
    when: { mac: true, commandCenter: false },
    help: {
      id: "find-in-pane",
      section: "search",
      label: "Find",
    },
  },
  {
    id: "pane-find-non-mac",
    action: "pane.find",
    combo: "Ctrl+F",
    when: { mac: false, commandCenter: false },
    help: {
      id: "find-in-pane",
      section: "search",
      label: "Find",
    },
  },
  {
    id: "pane-find-next-mac",
    action: "pane.find.next",
    combo: "Cmd+G",
    when: { mac: true, commandCenter: false },
    help: {
      id: "find-next",
      section: "search",
      label: "Find next",
    },
  },
  {
    id: "pane-find-next-non-mac",
    action: "pane.find.next",
    combo: "F3",
    when: { mac: false, commandCenter: false },
    help: {
      id: "find-next",
      section: "search",
      label: "Find next",
    },
  },
  {
    id: "pane-find-next-f3-mac",
    action: "pane.find.next",
    combo: "F3",
    when: { mac: true, commandCenter: false },
  },
  {
    id: "pane-find-previous-mac",
    action: "pane.find.previous",
    combo: "Cmd+Shift+G",
    when: { mac: true, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-previous",
      section: "search",
      label: "Find previous",
    },
  },
  {
    id: "pane-find-previous-non-mac",
    action: "pane.find.previous",
    combo: "Shift+F3",
    when: { mac: false, commandCenter: false },
    help: {
      id: "find-previous",
      section: "search",
      label: "Find previous",
    },
  },
  {
    id: "pane-find-previous-f3-mac",
    action: "pane.find.previous",
    combo: "Shift+F3",
    when: { mac: true, commandCenter: false },
  },
  {
    id: "pane-replace-mac",
    action: "pane.replace",
    combo: "Cmd+Alt+F",
    when: { mac: true, commandCenter: false },
    help: {
      id: "replace-in-pane",
      section: "search",
      label: "Replace in file",
    },
  },
  {
    id: "pane-replace-non-mac",
    action: "pane.replace",
    combo: "Ctrl+H",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "replace-in-pane",
      section: "search",
      label: "Replace in file",
    },
  },
  {
    id: "pane-find-toggle-case-mac",
    action: "pane.find.toggle-case",
    combo: "Cmd+Alt+C",
    when: { mac: true, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-toggle-case",
      section: "editor",
      label: "Toggle case matching",
    },
  },
  {
    id: "pane-find-toggle-case-non-mac",
    action: "pane.find.toggle-case",
    combo: "Alt+C",
    when: { mac: false, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-toggle-case",
      section: "editor",
      label: "Toggle case matching",
    },
  },
  {
    id: "pane-find-toggle-word-mac",
    action: "pane.find.toggle-word",
    combo: "Cmd+Alt+W",
    when: { mac: true, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-toggle-word",
      section: "editor",
      label: "Toggle whole word matching",
    },
  },
  {
    id: "pane-find-toggle-word-non-mac",
    action: "pane.find.toggle-word",
    combo: "Alt+W",
    when: { mac: false, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-toggle-word",
      section: "editor",
      label: "Toggle whole word matching",
    },
  },
  {
    id: "pane-find-toggle-regex-mac",
    action: "pane.find.toggle-regex",
    combo: "Cmd+Alt+R",
    when: { mac: true, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-toggle-regex",
      section: "editor",
      label: "Toggle regular expression matching",
    },
  },
  {
    id: "pane-find-toggle-regex-non-mac",
    action: "pane.find.toggle-regex",
    combo: "Alt+R",
    when: { mac: false, commandCenter: false, focusScope: "editor" },
    help: {
      id: "find-toggle-regex",
      section: "editor",
      label: "Toggle regular expression matching",
    },
  },
  {
    id: "editor-add-next-occurrence-mac",
    action: "editor.add-next-occurrence",
    combo: "Cmd+D",
    when: { mac: true, commandCenter: false, focusScope: "editor" },
    help: {
      id: "editor-add-next-occurrence",
      section: "editor",
      label: "Add next occurrence",
    },
  },
  {
    id: "editor-add-next-occurrence-non-mac",
    action: "editor.add-next-occurrence",
    combo: "Ctrl+D",
    when: { mac: false, commandCenter: false, focusScope: "editor" },
    help: {
      id: "editor-add-next-occurrence",
      section: "editor",
      label: "Add next occurrence",
    },
  },
  {
    id: "editor-select-all-occurrences-mac",
    action: "editor.select-all-occurrences",
    combo: "Cmd+Shift+L",
    when: { mac: true, commandCenter: false, focusScope: "editor" },
    help: {
      id: "editor-select-all-occurrences",
      section: "editor",
      label: "Select all occurrences",
    },
  },
  {
    id: "editor-select-all-occurrences-non-mac",
    action: "editor.select-all-occurrences",
    combo: "Ctrl+Shift+L",
    when: { mac: false, commandCenter: false, focusScope: "editor" },
    help: {
      id: "editor-select-all-occurrences",
      section: "editor",
      label: "Select all occurrences",
    },
  },
  {
    id: "editor-go-to-line",
    action: "editor.go-to-line",
    combo: "Ctrl+G",
    when: { commandCenter: false, focusScope: "editor" },
    help: {
      id: "editor-go-to-line",
      section: "editor",
      label: "Go to line",
    },
  },

  // --- Keyboard shortcuts dialog ---
  // Cmd+/ toggles a comment inside the code editor, so the sheet stays out of it there.
  {
    id: "shortcuts-dialog-toggle-cmd-slash-mac",
    action: "shortcuts.dialog.toggle",
    combo: "Cmd+/",
    repeat: false,
    when: { mac: true, editor: false },
    help: { id: "show-shortcuts", section: "panels", label: "Show keyboard shortcuts" },
  },
  {
    id: "shortcuts-dialog-toggle-ctrl-slash-non-mac",
    action: "shortcuts.dialog.toggle",
    combo: "Ctrl+/",
    repeat: false,
    when: { mac: false, editor: false, terminal: false },
    help: { id: "show-shortcuts", section: "panels", label: "Show keyboard shortcuts" },
  },
  {
    id: "shortcuts-dialog-toggle-question-mark",
    action: "shortcuts.dialog.toggle",
    combo: "Shift+?",
    repeat: false,
    when: { focusScope: ["other", "list"] },
    help: {
      id: "show-shortcuts",
      section: "panels",
      label: "Show keyboard shortcuts",
      defaultDisplayKeys: ["?"],
      note: "Available when focus is not in a text field or terminal.",
    },
  },

  // --- Sidebar toggles ---
  {
    id: "sidebar-toggle-left-mac-cmd-b",
    action: "sidebar.toggle.left",
    combo: "Cmd+B",
    when: { mac: true },
    help: {
      id: "toggle-left-sidebar",
      section: "panels",
      label: "Toggle left sidebar",
    },
  },
  {
    id: "sidebar-toggle-left-ctrl-period-non-mac",
    action: "sidebar.toggle.left",
    combo: "Ctrl+B",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "toggle-left-sidebar",
      section: "panels",
      label: "Toggle left sidebar",
    },
  },
  {
    id: "sidebar-toggle-right-cmd-e-mac",
    action: "sidebar.toggle.right",
    combo: "Cmd+E",
    when: { mac: true, commandCenter: false },
    help: {
      id: "toggle-right-sidebar",
      section: "panels",
      label: "Toggle Explorer sidebar",
    },
  },
  {
    id: "sidebar-toggle-right-ctrl-e-non-mac",
    action: "sidebar.toggle.right",
    combo: "Ctrl+E",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "toggle-right-sidebar",
      section: "panels",
      label: "Toggle Explorer sidebar",
    },
  },
  {
    id: "sidebar-toggle-right-ctrl-backquote",
    action: "sidebar.toggle.right",
    combo: "Ctrl+`",
    when: { commandCenter: false },
  },

  // --- Toggle both sidebars ---
  {
    id: "sidebar-toggle-both-cmd-period-mac",
    action: "sidebar.toggle.both",
    combo: "Cmd+.",
    when: { mac: true, commandCenter: false },
    help: {
      id: "toggle-both-sidebars",
      section: "panels",
      label: "Toggle both sidebars",
    },
  },
  {
    id: "sidebar-toggle-both-ctrl-period-non-mac",
    action: "sidebar.toggle.both",
    combo: "Ctrl+.",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "toggle-both-sidebars",
      section: "panels",
      label: "Toggle both sidebars",
    },
  },

  // --- Settings toggle ---
  {
    id: "settings-toggle-cmd-comma-mac",
    action: "settings.toggle",
    combo: "Cmd+,",
    when: { mac: true, commandCenter: false },
    help: {
      id: "toggle-settings",
      section: "panels",
      label: "Toggle settings",
    },
  },
  {
    id: "settings-toggle-ctrl-comma-non-mac",
    action: "settings.toggle",
    combo: "Ctrl+,",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "toggle-settings",
      section: "panels",
      label: "Toggle settings",
    },
  },

  // --- Focus mode ---
  {
    // Focus mode moved from Cmd+Shift+F, which is now search in files. The ids keep their original
    // names so saved overrides survive.
    id: "view-toggle-focus-cmd-shift-f-mac",
    action: "view.toggle.focus",
    combo: "Cmd+Shift+.",
    when: { mac: true, commandCenter: false },
    help: {
      id: "toggle-focus",
      section: "panels",
      label: "Toggle focus mode",
    },
  },
  {
    id: "view-toggle-focus-ctrl-shift-f-non-mac",
    action: "view.toggle.focus",
    combo: "Ctrl+Shift+.",
    when: { mac: false, commandCenter: false, terminal: false },
    help: {
      id: "toggle-focus",
      section: "panels",
      label: "Toggle focus mode",
    },
  },

  // --- Theme stepping, in Settings → Appearance order. Option+Cmd+arrows on
  // Mac; unbound elsewhere because Ctrl+Alt+arrows belong to panes. ---
  {
    id: "theme-prev-cmd-alt-left-mac",
    action: "theme.step",
    combo: "Cmd+Alt+ArrowLeft",
    when: { mac: true, commandCenter: false },
    payload: { type: "delta", delta: -1 },
    help: {
      id: "theme-prev",
      section: "panels",
      label: "Previous theme",
    },
  },
  {
    id: "theme-prev-ctrl-alt-left-non-mac",
    action: "theme.step",
    combo: "",
    when: { mac: false, commandCenter: false, terminal: false },
    payload: { type: "delta", delta: -1 },
    help: {
      id: "theme-prev",
      section: "panels",
      label: "Previous theme",
    },
  },
  {
    id: "theme-next-cmd-alt-right-mac",
    action: "theme.step",
    combo: "Cmd+Alt+ArrowRight",
    when: { mac: true, commandCenter: false },
    payload: { type: "delta", delta: 1 },
    help: {
      id: "theme-next",
      section: "panels",
      label: "Next theme",
    },
  },
  {
    id: "theme-next-ctrl-alt-right-non-mac",
    action: "theme.step",
    combo: "",
    when: { mac: false, commandCenter: false, terminal: false },
    payload: { type: "delta", delta: 1 },
    help: {
      id: "theme-next",
      section: "panels",
      label: "Next theme",
    },
  },

  // --- Message input ---
  {
    id: "message-input-focus-cmd-l-mac",
    action: "message-input.action",
    combo: "Cmd+L",
    when: { mac: true, commandCenter: false },
    payload: { type: "message-input", kind: "focus" },
    help: {
      id: "focus-message-input",
      section: "composer",
      label: "Focus message input",
    },
  },
  {
    id: "message-input-focus-ctrl-l-non-mac",
    action: "message-input.action",
    combo: "Ctrl+L",
    when: { mac: false, commandCenter: false, terminal: false },
    payload: { type: "message-input", kind: "focus" },
    help: {
      id: "focus-message-input",
      section: "composer",
      label: "Focus message input",
    },
  },
  {
    id: "message-input-mode-cycle-shift-tab",
    action: "message-input.action",
    combo: "Shift+Tab",
    repeat: false,
    when: { commandCenter: false, focusScope: "message-input" },
    payload: { type: "message-input", kind: "mode-cycle" },
    help: {
      id: "cycle-agent-mode",
      section: "composer",
      label: "Cycle agent mode",
    },
  },
  {
    id: "message-input-voice-toggle-cmd-shift-d-mac",
    action: "message-input.action",
    combo: "Cmd+Shift+D",
    repeat: false,
    when: { mac: true, commandCenter: false, terminal: false },
    payload: { type: "message-input", kind: "voice-toggle" },
    help: {
      id: "voice-toggle",
      section: "composer",
      label: "Toggle voice mode",
    },
  },
  {
    id: "message-input-voice-toggle-ctrl-shift-d-non-mac",
    action: "message-input.action",
    combo: "Ctrl+Shift+D",
    repeat: false,
    when: { mac: false, commandCenter: false, terminal: false },
    payload: { type: "message-input", kind: "voice-toggle" },
    help: {
      id: "voice-toggle",
      section: "composer",
      label: "Toggle voice mode",
    },
  },
  {
    id: "message-input-dictation-toggle-cmd-d-mac",
    action: "message-input.action",
    combo: "Cmd+D",
    when: { mac: true, commandCenter: false, terminal: false, editor: false },
    payload: { type: "message-input", kind: "dictation-toggle" },
    help: {
      id: "dictation-toggle",
      section: "composer",
      label: "Start/stop dictation",
    },
  },
  {
    id: "message-input-dictation-toggle-ctrl-d-non-mac",
    action: "message-input.action",
    combo: "Ctrl+D",
    when: { mac: false, commandCenter: false, terminal: false, editor: false },
    payload: { type: "message-input", kind: "dictation-toggle" },
    help: {
      id: "dictation-toggle",
      section: "composer",
      label: "Start/stop dictation",
    },
  },
  {
    id: "agent-interrupt",
    action: "agent.interrupt",
    combo: "Escape",
    when: { commandCenter: false, focusScope: ["message-input", "other"] },
    preventDefault: false,
    stopPropagation: false,
    help: {
      id: "agent-interrupt",
      section: "agent",
      label: "Interrupt agent",
    },
  },
  {
    id: "message-input-dictation-confirm-enter",
    action: "message-input.action",
    combo: "Enter",
    when: { commandCenter: false, terminal: false },
    payload: { type: "message-input", kind: "dictation-confirm" },
  },

  {
    id: "message-input-voice-mute-toggle",
    action: "message-input.action",
    combo: "Space",
    repeat: false,
    when: { commandCenter: false, focusScope: "other" },
    payload: { type: "message-input", kind: "voice-mute-toggle" },
    help: {
      id: "voice-mute-toggle",
      section: "composer",
      label: "Mute/unmute voice mode",
    },
  },
];

// --- Parse bindings at module load ---

/**
 * The stored value meaning "the user deliberately unassigned this shortcut".
 * Distinct from a missing key, which means "no override, use the default".
 */
export const UNASSIGNED_COMBO = null;

/**
 * Parse a binding's combo string into a chord.
 *
 * An empty combo yields an empty chord, which never matches any event — the
 * matcher skips bindings whose first combo is missing. That is how both a
 * user-unassigned shortcut and a binding authored without a default combo are
 * represented: one state, not two. Authors who want a default-less binding
 * write `combo: ""` and nothing else.
 */
export function parseBindingChord(combo: string): KeyCombo[] {
  if (combo === "") {
    return [];
  }
  return parseChordString(combo);
}

function parseBinding(binding: ShortcutBinding): ParsedShortcutBinding {
  const parsedChord = parseBindingChord(binding.combo);
  const lastCombo = parsedChord.at(-1);
  if (binding.repeat === false && lastCombo) {
    lastCombo.repeat = false;
  }
  return { ...binding, parsedChord };
}

export const DEFAULT_BINDINGS: readonly ParsedShortcutBinding[] =
  SHORTCUT_BINDINGS.map(parseBinding);

// --- Plugin bindings ---

export interface PluginShortcutInput {
  /** `<pluginId>:<itemId>`; also the payload the binding dispatches. */
  key: string;
  /** A chord as plugins write it, such as `mod+shift+m`. */
  shortcut: string;
  label: string;
}

const PLUGIN_BINDING_PREFIX = "plugin:";
const MODIFIER_NAMES: Record<string, string> = {
  mod: "Mod",
  ctrl: "Ctrl",
  control: "Ctrl",
  alt: "Alt",
  option: "Alt",
  shift: "Shift",
  cmd: "Cmd",
  meta: "Cmd",
};

/**
 * Turns a plugin's lowercase chord into the app's chord syntax, or throws. A chord step needs a
 * modifier other than Shift: a bare key would fire while the user types.
 */
export function normalizePluginShortcut(shortcut: string): string {
  const steps = shortcut.trim().split(/\s+/);
  const normalized = steps.map((step) => {
    const parts = step.split("+");
    const mapped = parts.map((part, index) => {
      const modifier = MODIFIER_NAMES[part.toLowerCase()];
      if (modifier) return modifier;
      if (index !== parts.length - 1) throw new Error(`Invalid shortcut: ${shortcut}`);
      return part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1);
    });
    if (
      !mapped.some((part) => part === "Mod" || part === "Ctrl" || part === "Alt" || part === "Cmd")
    ) {
      throw new Error(`Shortcut needs Mod, Ctrl, Alt, or Cmd: ${shortcut}`);
    }
    return mapped.join("+");
  });
  const chord = normalized.join(" ");
  parseChordString(chord);
  return chord;
}

let pluginBindings: readonly ParsedShortcutBinding[] = [];
let allBindings: readonly ParsedShortcutBinding[] = DEFAULT_BINDINGS;
const pluginBindingListeners = new Set<() => void>();

/** Built-in bindings, then plugin bindings: on a shared chord the built-in listed first wins. */
export function getDefaultBindings(): readonly ParsedShortcutBinding[] {
  return allBindings;
}

export function subscribePluginShortcutBindings(listener: () => void): () => void {
  pluginBindingListeners.add(listener);
  return () => {
    pluginBindingListeners.delete(listener);
  };
}

/** A chord with `Mod` written as the key it means on this platform, so `Mod+K` equals `Cmd+K`. */
function platformChordKey(chord: readonly KeyCombo[], isMac: boolean): string {
  return JSON.stringify(
    chord.map(({ mod, ...combo }) => {
      if (!mod) return combo;
      return isMac ? { ...combo, meta: true } : { ...combo, ctrl: true };
    }),
  );
}

export function setPluginShortcutBindings(
  inputs: readonly PluginShortcutInput[],
  platform: { isMac: boolean },
): void {
  const builtIn = new Set(
    DEFAULT_BINDINGS.filter(
      (binding) =>
        binding.parsedChord.length > 0 &&
        (binding.when?.mac === undefined || binding.when.mac === platform.isMac),
    ).map((binding) => platformChordKey(binding.parsedChord, platform.isMac)),
  );
  const next: ParsedShortcutBinding[] = [];
  for (const input of inputs) {
    try {
      const combo = normalizePluginShortcut(input.shortcut);
      const binding = parseBinding({
        id: `${PLUGIN_BINDING_PREFIX}${input.key}`,
        action: "plugin.command",
        combo,
        payload: { type: "plugin-command", key: input.key },
        preventDefault: true,
        stopPropagation: true,
        when: { commandCenter: false },
        help: {
          id: `${PLUGIN_BINDING_PREFIX}${input.key}`,
          section: "panels",
          label: input.label,
        },
      });
      if (builtIn.has(platformChordKey(binding.parsedChord, platform.isMac))) {
        binding.help = {
          ...(binding.help as ShortcutHelp),
          noteKey: "settings.shortcuts.pluginConflict",
        };
      }
      next.push(binding);
    } catch (error) {
      console.warn(`[Plugins] Ignoring shortcut for ${input.key}`, error);
    }
  }
  const unchanged =
    next.length === pluginBindings.length &&
    next.every(
      (binding, index) =>
        binding.id === pluginBindings[index].id &&
        binding.combo === pluginBindings[index].combo &&
        binding.help?.label === pluginBindings[index].help?.label &&
        binding.help?.noteKey === pluginBindings[index].help?.noteKey,
    );
  if (unchanged) return;
  pluginBindings = next;
  allBindings = next.length === 0 ? DEFAULT_BINDINGS : [...DEFAULT_BINDINGS, ...next];
  for (const listener of pluginBindingListeners) listener();
}

export type ShortcutOverrides = Record<string, string | null>;

/** Keep number-group actions bound to all nine indices when recording a new modifier. */
export function normalizeCapturedShortcutCombo(bindingId: string, combo: string): string {
  const binding = allBindings.find((candidate) => candidate.id === bindingId);
  if (binding?.payload?.type !== "index") return combo;
  return combo.replace(/(^|\+)[1-9]$/, "$1Digit");
}

/** Index navigation needs a final number; earlier combos may be any chord prefix. */
export function isShortcutCaptureComplete(bindingId: string, combos: readonly string[]): boolean {
  const lastCombo = combos.at(-1);
  if (!lastCombo) return false;
  const binding = allBindings.find((candidate) => candidate.id === bindingId);
  return binding?.payload?.type !== "index" || /(^|\+)(Digit|[1-9])$/.test(lastCombo);
}

export function buildEffectiveBindings(
  overrides: ShortcutOverrides,
  base: readonly ParsedShortcutBinding[] = allBindings,
): ParsedShortcutBinding[] {
  return base.map(function (binding) {
    const override = overrides[binding.id];
    if (override === UNASSIGNED_COMBO) {
      return { ...binding, combo: "", parsedChord: [] };
    }
    // Storage is unvalidated JSON, so anything can turn up here.
    if (typeof override !== "string") {
      return binding;
    }
    let parsedChord: KeyCombo[];
    try {
      parsedChord = parseBindingChord(override);
    } catch {
      return binding;
    }
    const lastCombo = parsedChord.at(-1);
    if (binding.repeat === false && lastCombo) {
      lastCombo.repeat = false;
    }
    const when = withoutDefaultComboGuard(binding.when);
    if (!binding.help?.defaultDisplayKeys) {
      return { ...binding, combo: override, parsedChord, when };
    }
    const { defaultDisplayKeys: _defaultDisplayKeys, ...help } = binding.help;
    return { ...binding, combo: override, parsedChord, when, help };
  });
}

/**
 * `editable: false` is a statement about a binding's *default* combo, not
 * about its action: the pane-focus defaults carry it so that Cmd+Shift+Arrow
 * keeps selecting text in a field instead of moving pane focus. An override
 * replaces that combo, so the guard no longer describes anything and has to
 * go, the same way `defaultDisplayKeys` does — otherwise the combo the user
 * picked in Settings silently refuses to fire wherever they are typing.
 *
 * The other guards stay. Platform, command center, terminal and focus scope
 * are properties of the action and of where it makes sense, and none of them
 * change because the keys did.
 */
function withoutDefaultComboGuard(when: ShortcutWhen | undefined): ShortcutWhen | undefined {
  if (when?.editable !== false) return when;
  const { editable: _editable, ...rest } = when;
  return rest;
}

// --- Matching engine ---

function parseDigit(event: KeyboardShortcutInput): number | null {
  const code = event.code;
  if (code.startsWith("Digit")) {
    const value = Number(code.slice("Digit".length));
    return Number.isFinite(value) && value >= 1 && value <= 9 ? value : null;
  }
  if (code.startsWith("Numpad")) {
    const value = Number(code.slice("Numpad".length));
    return Number.isFinite(value) && value >= 1 && value <= 9 ? value : null;
  }
  const key = event.key;
  if (key >= "1" && key <= "9") {
    return Number(key);
  }
  return null;
}

function matchesKeyOrCode(combo: KeyCombo, event: KeyboardShortcutInput): boolean {
  if (combo.key === undefined) {
    return event.code === combo.code;
  }
  const eventKey = event.key.toLowerCase();
  if (eventKey === combo.key) return true;
  if (combo.shift === true && combo.shiftedKey !== undefined && eventKey === combo.shiftedKey) {
    return true;
  }
  // Recording an unsupported letter (for example Cyrillic и on KeyB)
  // stores its physical A-Z key. Dispatch must accept that same key without
  // giving Latin layouts such as Dvorak a second physical-key binding.
  if (/^[a-z]$/.test(combo.key) && /^\p{Letter}$/u.test(event.key) && !/^[a-z]$/.test(eventKey)) {
    return event.code === combo.code;
  }
  // macOS rewrites event.key when Option is held (Option+T -> "†",
  // Option+[ -> "“"), so Alt-bound letter / bracket bindings can only
  // match by event.code. Stay key-first for non-Alt bindings so Dvorak
  // keeps its logical-character matching (e.g. Cmd+V on physical Period
  // must paste, not trigger Cmd+.).
  if (combo.alt === true && event.code === combo.code) return true;
  return combo.codeFallback === true && event.code === combo.code;
}

function matchesCombo(combo: KeyCombo, event: KeyboardShortcutInput, isMac: boolean): boolean {
  if (combo.mod) {
    if (isMac) {
      if (!event.metaKey) return false;
      if (!!combo.ctrl !== event.ctrlKey) return false;
    } else {
      if (!event.ctrlKey) return false;
      if (!!combo.meta !== event.metaKey) return false;
    }
  } else {
    if (!!combo.meta !== event.metaKey) return false;
    if (!!combo.ctrl !== event.ctrlKey) return false;
  }
  if (!!combo.alt !== event.altKey) return false;
  if (!!combo.shift !== event.shiftKey) return false;
  if (combo.repeat === false && event.repeat) return false;

  if (combo.code === "Digit") {
    return parseDigit(event) !== null;
  }
  return matchesKeyOrCode(combo, event);
}

export function matchesKeyboardShortcutContext(
  when: ShortcutWhen | undefined,
  context: KeyboardShortcutContext,
): boolean {
  if (!when) return true;
  if (when.mac !== undefined && when.mac !== context.isMac) return false;
  if (when.desktopBindings !== undefined && when.desktopBindings !== context.usesDesktopBindings)
    return false;
  if (
    when.editable === false &&
    (context.focusScope === "message-input" ||
      context.focusScope === "editable" ||
      context.focusScope === "editor")
  ) {
    return false;
  }
  if (when.editor === false && context.focusScope === "editor") return false;
  if (when.terminal === false && context.focusScope === "terminal") return false;
  if (when.commandCenter === false && context.commandCenterOpen) return false;
  if (
    when.focusScope !== undefined &&
    !(typeof when.focusScope === "string"
      ? context.focusScope === when.focusScope
      : when.focusScope.includes(context.focusScope))
  ) {
    return false;
  }
  return true;
}

function resolvePayload(
  def: ShortcutPayloadDef | undefined,
  event: KeyboardShortcutInput,
): KeyboardShortcutPayload {
  if (!def) return null;
  switch (def.type) {
    case "index": {
      const index = parseDigit(event);
      return index ? { index } : null;
    }
    case "delta":
      return { delta: def.delta };
    case "message-input":
      return { kind: def.kind };
    case "plugin-command":
      return { pluginCommand: def.key };
    default:
      throw new Error("unreachable");
  }
}

const CHORD_TIMEOUT_MS = 1500;

function clearChordTimeout(timeoutId: ReturnType<typeof setTimeout> | null): void {
  if (timeoutId !== null) {
    clearTimeout(timeoutId);
  }
}

function createChordTimeout(onChordReset: () => void): ReturnType<typeof setTimeout> {
  return setTimeout(onChordReset, CHORD_TIMEOUT_MS);
}

function resetChordState(input: ChordState): ChordState {
  clearChordTimeout(input.timeoutId);
  return {
    candidateIndices: [],
    step: 0,
    timeoutId: null,
  };
}

function helpMatchesPlatform(
  when: ShortcutWhen | undefined,
  context: KeyboardShortcutPlatformContext,
): boolean {
  if (when?.mac !== undefined && when.mac !== context.isMac) return false;
  if (when?.desktopBindings !== undefined && when.desktopBindings !== context.usesDesktopBindings)
    return false;
  return true;
}

// --- Public API ---

function buildMatchFromBinding(
  binding: ParsedShortcutBinding,
  event: KeyboardShortcutInput,
): KeyboardShortcutMatch {
  return {
    action: binding.action,
    payload: resolvePayload(binding.payload, event),
    preventDefault: binding.preventDefault ?? true,
    stopPropagation: binding.stopPropagation ?? true,
  };
}

function resolveInitialChordStep(input: {
  event: KeyboardShortcutInput;
  context: KeyboardShortcutContext;
  chordState: ChordState;
  onChordReset: () => void;
  bindings: readonly ParsedShortcutBinding[];
}): {
  match: KeyboardShortcutMatch | null;
  nextChordState: ChordState;
  preventDefault: boolean;
} {
  const { event, context, chordState, onChordReset, bindings } = input;
  const advancingCandidateIndices: number[] = [];
  let singleComboMatch: KeyboardShortcutMatch | null = null;

  for (const [index, binding] of bindings.entries()) {
    const firstCombo = binding.parsedChord[0];
    if (!firstCombo) {
      continue;
    }
    if (!matchesCombo(firstCombo, event, context.isMac)) {
      continue;
    }
    if (!matchesKeyboardShortcutContext(binding.when, context)) {
      continue;
    }
    if (binding.parsedChord.length > 1) {
      advancingCandidateIndices.push(index);
      continue;
    }
    if (!singleComboMatch) {
      singleComboMatch = buildMatchFromBinding(binding, event);
    }
  }

  if (advancingCandidateIndices.length > 0) {
    return {
      match: null,
      nextChordState: {
        candidateIndices: advancingCandidateIndices,
        step: 1,
        timeoutId: createChordTimeout(onChordReset),
      },
      preventDefault: true,
    };
  }

  return {
    match: singleComboMatch,
    nextChordState: resetChordState(chordState),
    preventDefault: false,
  };
}

function resolveAdvancingChordStep(input: {
  event: KeyboardShortcutInput;
  context: KeyboardShortcutContext;
  chordState: ChordState;
  onChordReset: () => void;
  bindings: readonly ParsedShortcutBinding[];
}): {
  match: KeyboardShortcutMatch | null;
  nextChordState: ChordState;
  preventDefault: boolean;
} {
  const { event, context, chordState, onChordReset, bindings } = input;
  const matchingCandidateIndices: number[] = [];
  let completedMatch: KeyboardShortcutMatch | null = null;

  for (const index of chordState.candidateIndices) {
    const binding = bindings[index];
    if (!binding) {
      continue;
    }
    const combo = binding.parsedChord[chordState.step];
    if (!combo) {
      continue;
    }
    if (!matchesCombo(combo, event, context.isMac)) {
      continue;
    }
    if (!matchesKeyboardShortcutContext(binding.when, context)) {
      continue;
    }
    if (chordState.step + 1 === binding.parsedChord.length) {
      completedMatch = buildMatchFromBinding(binding, event);
      break;
    }
    matchingCandidateIndices.push(index);
  }

  if (completedMatch) {
    return {
      match: completedMatch,
      nextChordState: resetChordState(chordState),
      preventDefault: false,
    };
  }

  if (matchingCandidateIndices.length > 0) {
    clearChordTimeout(chordState.timeoutId);
    return {
      match: null,
      nextChordState: {
        candidateIndices: matchingCandidateIndices,
        step: chordState.step + 1,
        timeoutId: createChordTimeout(onChordReset),
      },
      preventDefault: true,
    };
  }

  return {
    match: null,
    nextChordState: resetChordState(chordState),
    preventDefault: false,
  };
}

export function resolveKeyboardShortcut(input: {
  event: KeyboardShortcutInput;
  context: KeyboardShortcutContext;
  chordState: ChordState;
  onChordReset: () => void;
  bindings?: readonly ParsedShortcutBinding[];
}): {
  match: KeyboardShortcutMatch | null;
  nextChordState: ChordState;
  preventDefault: boolean;
} {
  const { event, context, chordState, onChordReset, bindings = allBindings } = input;
  // Pressing a modifier emits its own keydown before the combo that holds it,
  // so a chord waiting on `Ctrl+J` sees a bare `Control` first. That keydown
  // matches no combo, and resolving it would drop the chord back to its first
  // step. It decides nothing: leave the chord where it is.
  if (isModifierKeyCode(event.code)) {
    return { match: null, nextChordState: chordState, preventDefault: false };
  }
  if (chordState.step === 0) {
    return resolveInitialChordStep({
      event,
      context,
      chordState,
      onChordReset,
      bindings,
    });
  }
  return resolveAdvancingChordStep({
    event,
    context,
    chordState,
    onChordReset,
    bindings,
  });
}

export function getBindingIdForAction(
  actionId: string,
  platform: { isMac: boolean; usesDesktopBindings: boolean },
): string | null {
  for (const binding of allBindings) {
    if (binding.help?.id !== actionId) {
      continue;
    }
    if (!helpMatchesPlatform(binding.when, platform)) {
      continue;
    }
    return binding.id;
  }
  return null;
}

/**
 * The keys to display for one binding, derived from the combo that actually
 * fires so a rebound shortcut never advertises the keys it shipped with.
 *
 * `help.defaultDisplayKeys` wins where it is set, but only on the shipped
 * binding. Effective bindings discard it when an override replaces the combo,
 * so rebound rows still derive the keys that now fire.
 * `parsedChord` is the single source of truth for "has no keys": it is derived
 * from `combo`, so it covers both a user-unassigned shortcut and a binding
 * authored without a default.
 */
function displayChordForBinding(binding: ParsedShortcutBinding): ShortcutKey[][] | null {
  if (binding.parsedChord.length === 0) {
    return null;
  }
  const displayKeys = binding.help?.defaultDisplayKeys;
  if (displayKeys) {
    return [displayKeys];
  }
  return chordStringToShortcutKeys(binding.combo);
}

export function getDefaultKeysForAction(
  actionId: string,
  platform: { isMac: boolean; usesDesktopBindings: boolean },
  bindings: readonly ParsedShortcutBinding[] = allBindings,
): ShortcutKey[][] | null {
  for (const binding of bindings) {
    if (binding.help?.id !== actionId) {
      continue;
    }
    if (!helpMatchesPlatform(binding.when, platform)) {
      continue;
    }
    return displayChordForBinding(binding);
  }
  return null;
}

/**
 * The keys to display for a shortcut: the user's override if they set one,
 * the default otherwise, and `null` when the shortcut has no keys at all —
 * either the user unassigned it or it ships without a default combo.
 *
 * The single resolver behind every display surface (hint badges, the command
 * palette, and the settings rows). It validates an override the same way
 * matching does, so what is shown is always what actually fires.
 */
export function resolveShortcutKeysForAction(
  actionId: string,
  overrides: ShortcutOverrides,
  platform: { isMac: boolean; usesDesktopBindings: boolean },
): ShortcutKey[][] | null {
  const bindingId = getBindingIdForAction(actionId, platform);
  if (bindingId === null) {
    return null;
  }

  const defaultChord = getDefaultKeysForAction(actionId, platform);

  const override = overrides[bindingId];
  if (override === UNASSIGNED_COMBO || override === "") {
    return null;
  }
  // Storage is unvalidated JSON: a missing key and a corrupt value both mean
  // "fall back to the default".
  if (typeof override !== "string") {
    return defaultChord;
  }
  try {
    parseBindingChord(override);
  } catch {
    // Matching falls back to the default for an unparseable override, so the
    // display has to as well or it would advertise keys that do nothing.
    return defaultChord;
  }
  return chordStringToShortcutKeys(override);
}

/**
 * The `KeyboardEvent.key` whose hold reveals the sidebar workspace-jump number
 * badges, or `null` when no badges should appear.
 *
 * It must match the modifier of the active `workspace.navigate.index` binding
 * for this runtime, otherwise the badges appear for a modifier that does not
 * actually jump. That binding is parameterized — its key is the `Digit`
 * wildcard, which stands for any of 1-9 — so the badges are only honest when
 * the effective binding is still a single combo built on that wildcard.
 * Anything else (unassigned, rebound to one concrete digit, or a multi-step
 * chord) yields `null`, because the 1-9 badges would be advertising more than
 * the shortcut delivers.
 */
export function getWorkspaceIndexJumpModifierKey(
  platform: { isMac: boolean; usesDesktopBindings: boolean },
  bindings: readonly ParsedShortcutBinding[] = allBindings,
): "Alt" | "Meta" | "Control" | null {
  const binding = bindings.find(function (candidate) {
    return (
      candidate.action === "workspace.navigate.index" &&
      helpMatchesPlatform(candidate.when, platform)
    );
  });
  if (!binding || binding.parsedChord.length !== 1) {
    return null;
  }

  const combo = binding.parsedChord[0];
  if (!combo || combo.code !== "Digit") {
    return null;
  }
  // Exactly one modifier: holding it is what reveals the badges, so a combo
  // needing a second one would show badges the user cannot act on.
  const modifiers = [combo.mod, combo.meta, combo.ctrl, combo.alt, combo.shift];
  if (modifiers.filter(Boolean).length !== 1) {
    return null;
  }

  if (combo.mod) return platform.isMac ? "Meta" : "Control";
  if (combo.meta) return "Meta";
  if (combo.ctrl) return "Control";
  if (combo.alt) return "Alt";
  return null;
}

export function buildKeyboardShortcutHelpSections(
  input: KeyboardShortcutPlatformContext,
  bindings: readonly ParsedShortcutBinding[] = allBindings,
): KeyboardShortcutHelpSection[] {
  const seenRows = new Set<string>();
  const rowsBySection = new Map<ShortcutSectionId, KeyboardShortcutHelpRow[]>(
    SHORTCUT_HELP_SECTION_ORDER.map((sectionId) => [sectionId, []]),
  );

  for (const binding of bindings) {
    const help = binding.help;
    if (!help) {
      continue;
    }
    if (!helpMatchesPlatform(binding.when, input)) {
      continue;
    }
    const rowKey = `${help.section}:${help.id}`;
    if (seenRows.has(rowKey)) {
      continue;
    }
    seenRows.add(rowKey);

    const rows = rowsBySection.get(help.section);
    if (!rows) {
      continue;
    }
    rows.push({
      id: help.id,
      label: help.label,
      labelKey: SHORTCUT_HELP_LABEL_KEYS[help.id] ?? help.label,
      chord: displayChordForBinding(binding),
      ...(help.note ? { note: help.note } : {}),
      ...(help.noteKey || SHORTCUT_HELP_NOTE_KEYS[help.id]
        ? { noteKey: help.noteKey ?? SHORTCUT_HELP_NOTE_KEYS[help.id] }
        : {}),
    });
  }

  return SHORTCUT_HELP_SECTION_ORDER.flatMap((sectionId) => {
    const rows = rowsBySection.get(sectionId) ?? [];
    if (rows.length === 0) {
      return [];
    }
    const order = SHORTCUT_HELP_ROW_ORDER[sectionId];
    const rank = (row: KeyboardShortcutHelpRow) => {
      const index = order.indexOf(row.id);
      return index === -1 ? order.length : index;
    };
    rows.sort((left, right) => rank(left) - rank(right));
    return [
      {
        id: sectionId,
        title: SHORTCUT_HELP_SECTION_TITLES[sectionId],
        titleKey: SHORTCUT_HELP_SECTION_LABEL_KEYS[sectionId],
        rows,
      },
    ];
  });
}
