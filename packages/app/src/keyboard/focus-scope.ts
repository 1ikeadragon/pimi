import type { KeyboardFocusScope } from "@/keyboard/actions";

// Rows the list keys (j, k, Enter) move between. Checked after text fields, so
// an input inside a row still types.
const LIST_ROW = "[data-testid^='sidebar-workspace-row-'], [data-list-row]";

function isElement(value: unknown): value is Element {
  return typeof Element !== "undefined" && value instanceof Element;
}

function getFocusCandidateElements(target: EventTarget | null): Element[] {
  const candidates: Element[] = [];
  const pushUnique = (element: Element | null) => {
    if (!element || candidates.includes(element)) {
      return;
    }
    candidates.push(element);
  };

  if (isElement(target)) {
    pushUnique(target);
  }

  if (typeof Node !== "undefined" && target instanceof Node) {
    pushUnique(isElement(target.parentElement) ? target.parentElement : null);
  }

  if (typeof document !== "undefined" && isElement(document.activeElement)) {
    pushUnique(document.activeElement);
  }

  return candidates;
}

export function resolveKeyboardFocusScope(input: {
  target: EventTarget | null;
  commandCenterOpen: boolean;
}): KeyboardFocusScope {
  const { target, commandCenterOpen } = input;
  const candidates = getFocusCandidateElements(target);
  if (candidates.length === 0) {
    return commandCenterOpen ? "command-center" : "other";
  }

  if (
    candidates.some((element) =>
      Boolean(element.closest("[data-testid='terminal-surface']") || element.closest(".xterm")),
    )
  ) {
    return "terminal";
  }

  if (
    commandCenterOpen &&
    candidates.some((element) =>
      Boolean(
        element.closest("[data-testid='command-center-panel']") ||
        element.closest("[data-testid='command-center-input']"),
      ),
    )
  ) {
    return "command-center";
  }

  if (
    candidates.some((element) => Boolean(element.closest("[data-testid='message-input-root']")))
  ) {
    return "message-input";
  }

  // The code editor and the find widgets that belong to it. Keys the editor owns (Cmd+D, Cmd+Shift+G)
  // resolve here instead of in the global table. A surface outside `.cm-editor` joins by carrying the
  // attribute.
  if (
    candidates.some((element) =>
      Boolean(element.closest(".cm-editor") || element.closest("[data-keyboard-scope='editor']")),
    )
  ) {
    return commandCenterOpen ? "command-center" : "editor";
  }

  if (
    candidates.some((element) => {
      const editable = element as HTMLElement;
      if (editable.isContentEditable) {
        return true;
      }
      const tag = element.tagName.toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select";
    })
  ) {
    return commandCenterOpen ? "command-center" : "editable";
  }

  if (!commandCenterOpen && candidates.some((element) => Boolean(element.closest(LIST_ROW)))) {
    return "list";
  }

  return commandCenterOpen ? "command-center" : "other";
}
