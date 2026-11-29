interface ActiveChat {
  serverId: string;
  workspaceId: string;
}

const CHAT_ROW = "[data-testid^='sidebar-workspace-row-']";
const LIST_ROW = `${CHAT_ROW}, [data-list-row]`;

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0;
}

function firstVisible(selector: string, root: ParentNode = document): HTMLElement | null {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    if (visible(element)) return element;
  }
  return null;
}

function focusElement(element: HTMLElement): boolean {
  // A plain container takes focus only once it has a tab index.
  if (element.tabIndex < 0 && !element.hasAttribute("tabindex")) {
    element.tabIndex = -1;
  }
  element.focus();
  return document.activeElement === element;
}

/** Focus the open chat's row in the sidebar, or the first row. */
export function focusChatListRow(active: ActiveChat | null): boolean {
  const activeRow = active
    ? firstVisible(`[data-testid='sidebar-workspace-row-${active.serverId}:${active.workspaceId}']`)
    : null;
  const row = activeRow ?? firstVisible(CHAT_ROW);
  return row ? focusElement(row) : false;
}

type Region = "sidebar" | "content" | "composer" | "panel";
const REGIONS: readonly Region[] = ["sidebar", "content", "composer", "panel"];
const CONTENT = ".xterm-helper-textarea, .cm-content, [data-testid='agent-chat-scroll']";
const COMPOSER =
  "[data-testid='message-input-root'] [contenteditable='true'], [data-testid='message-input-root'] textarea";
const PANEL = "[data-testid='workspace-explorer-sidebar']";

function currentRegion(): Region | null {
  const focused = document.activeElement;
  if (!focused || focused === document.body) return null;
  if (focused.closest(CHAT_ROW)) return "sidebar";
  if (focused.closest("[data-testid='message-input-root']")) return "composer";
  if (focused.closest(PANEL)) return "panel";
  if (focused.closest("[data-testid='workspace-pane-main']")) return "content";
  return null;
}

function focusRegion(region: Region, active: ActiveChat | null): boolean {
  if (region === "sidebar") return focusChatListRow(active);
  if (region === "composer") {
    const input = firstVisible(COMPOSER);
    return input ? focusElement(input) : false;
  }
  if (region === "panel") {
    const panel = firstVisible(PANEL);
    if (!panel) return false;
    return focusElement(firstVisible("button, [tabindex='0'], input", panel) ?? panel);
  }
  const content = firstVisible(CONTENT);
  return content ? focusElement(content) : false;
}

/** F6: move focus to the next region that is on screen. At most four region lookups. */
export function cycleFocusRegion(delta: 1 | -1, active: ActiveChat | null): boolean {
  const current = currentRegion();
  // With focus nowhere, F6 starts at the sidebar and Shift+F6 at the right panel.
  let start = delta === 1 ? -1 : 0;
  if (current) start = REGIONS.indexOf(current);
  for (let step = 1; step <= REGIONS.length; step++) {
    const index = (start + delta * step + REGIONS.length * 2) % REGIONS.length;
    if (focusRegion(REGIONS[index], active)) return true;
  }
  return false;
}

function listRows(): { rows: HTMLElement[]; index: number } {
  const focused = document.activeElement?.closest<HTMLElement>(LIST_ROW) ?? null;
  const rows = [...document.querySelectorAll<HTMLElement>(LIST_ROW)].filter(visible);
  return { rows, index: focused ? rows.indexOf(focused) : -1 };
}

/** j / k: move focus one row. Reads the rows on screen once per press. */
export function moveListFocus(delta: 1 | -1): boolean {
  const { rows, index } = listRows();
  const next = rows[Math.min(rows.length - 1, Math.max(0, index + delta))];
  if (!next) return false;
  focusElement(next);
  next.scrollIntoView({ block: "nearest" });
  return true;
}

export function focusListEdge(edge: "first" | "last"): boolean {
  const { rows } = listRows();
  const row = edge === "first" ? rows[0] : rows[rows.length - 1];
  if (!row) return false;
  focusElement(row);
  row.scrollIntoView({ block: "nearest" });
  return true;
}

export function openFocusedListRow(): boolean {
  const row = document.activeElement?.closest<HTMLElement>(LIST_ROW);
  if (!row) return false;
  row.click();
  return true;
}

/** Presses the copy button under the last reply on screen, so the button shows its tick. */
export function copyLastReply(): boolean {
  const scroller = firstVisible("[data-testid='agent-chat-scroll']");
  const buttons = scroller?.querySelectorAll<HTMLElement>("[data-testid='turn-copy-reply']");
  const last = buttons?.[buttons.length - 1];
  if (!last) return false;
  last.click();
  return true;
}

const USER_MESSAGE = "[data-testid='user-message']";

/** Scroll the chat on screen. The user-message steps read the mounted messages once per press. */
export function scrollChat(to: "top" | "bottom" | "prev-user" | "next-user"): boolean {
  const scroller = firstVisible("[data-testid='agent-chat-scroll']");
  if (!scroller) return false;
  if (to === "top" || to === "bottom") {
    scroller.scrollTo({ top: to === "top" ? 0 : scroller.scrollHeight });
    return true;
  }
  const top = scroller.getBoundingClientRect().top;
  const offsets = [...scroller.querySelectorAll<HTMLElement>(USER_MESSAGE)].map(
    (message) => message.getBoundingClientRect().top - top,
  );
  const target =
    to === "prev-user"
      ? offsets.findLast((offset) => offset < -4)
      : offsets.find((offset) => offset > 4);
  if (target === undefined) return false;
  scroller.scrollBy({ top: target });
  return true;
}
