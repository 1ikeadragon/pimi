interface ActiveChat {
  serverId: string;
  workspaceId: string;
}

// Region focus is driven by the DOM, so it exists on web and desktop only.
export function focusChatListRow(_active: ActiveChat | null): boolean {
  return false;
}

export function cycleFocusRegion(_delta: 1 | -1, _active: ActiveChat | null): boolean {
  return false;
}

export function moveListFocus(_delta: 1 | -1): boolean {
  return false;
}

export function focusListEdge(_edge: "first" | "last"): boolean {
  return false;
}

export function openFocusedListRow(): boolean {
  return false;
}

export function copyLastReply(): boolean {
  return false;
}

export function scrollChat(_to: "top" | "bottom" | "prev-user" | "next-user"): boolean {
  return false;
}
