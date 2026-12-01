import { AnnotationLimitError } from "@/composer/chips/model";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { useToast } from "@/contexts/toast-context";
import {
  registerAnnotationSource,
  type AnnotationEditorOutcome,
  type AnnotationEditSession,
} from "./edit-session";
import type { AnnotationCapture, AnnotationTextSelector } from "./model";
import {
  ANNOTATION_HIGHLIGHT_NAME,
  AnnotationHighlightStyle,
  AnnotationNoteEditor,
  AnnotationToolbar,
  type AnnotationEditorHandle,
} from "./popover.web";
import {
  isPointNearRect,
  isSelectionRectVisible,
  observeSelectionActions,
  resolveSelectionActionPosition,
  type SelectionActionPosition,
  type SelectionActions,
  type SelectionEdges,
  type SelectionPoint,
} from "./selection-actions.web";
import {
  AnnotationTargetUnavailableError,
  addAnnotationToChat,
  focusAnnotationTarget,
  removeAnnotation,
  saveAnnotationNote,
} from "./target";
import { captureTextSelector, resolveSelectorRange } from "./text-selector.web";
import type { MarkdownPreviewAnnotationProps } from "./markdown-preview-selection";

interface ToolbarSelection {
  capture: AnnotationCapture;
  range: Range;
  selector: AnnotationTextSelector | undefined;
  position: SelectionActionPosition;
}

interface PreviewEditing {
  session: AnnotationEditSession;
  selector: AnnotationTextSelector | undefined;
  range: Range;
}

type Surface =
  | { kind: "idle" }
  | { kind: "toolbar"; selection: ToolbarSelection }
  | { kind: "editing"; editing: PreviewEditing };

interface SourceSpan {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

const IDLE: Surface = { kind: "idle" };
const WRAPPER_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  minHeight: 0,
  minWidth: 0,
};

function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lastBreak = -1;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastBreak = i;
    }
  }
  return { line, column: clamped - lastBreak };
}

function buildSpan(text: string, from: number, to: number): SourceSpan {
  const start = offsetToLineColumn(text, from);
  const end = offsetToLineColumn(text, Math.max(from, to));
  return {
    startLine: start.line,
    startColumn: start.column,
    endLine: end.line,
    endColumn: end.column,
  };
}

/**
 * Strips common inline markdown syntax (`**`, `*`, `_`, `` ` ``, `[label](url)`) while retaining
 * each surviving character's original index in `source` so rendered selections map back to source lines.
 */
function buildPlainProjection(source: string): { text: string; offsets: number[] } {
  const chars: string[] = [];
  const offsets: number[] = [];
  let inSpace = false;
  const pushChar = (ch: string, index: number) => {
    if (/\s/.test(ch)) {
      if (chars.length === 0 || inSpace) return;
      chars.push(" ");
      offsets.push(index);
      inSpace = true;
      return;
    }
    chars.push(ch);
    offsets.push(index);
    inSpace = false;
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "[" && source.indexOf("](", i + 1) !== -1) {
      const mid = source.indexOf("](", i + 1);
      const close = source.indexOf(")", mid + 2);
      if (close !== -1 && !source.slice(i + 1, mid).includes("\n")) {
        for (let j = i + 1; j < mid; j++) pushChar(source[j]!, j);
        i = close + 1;
        continue;
      }
    }
    if (ch === "`" || ch === "*" || ch === "_" || ch === "~") {
      i += 1;
      continue;
    }
    pushChar(ch, i);
    i += 1;
  }
  return { text: chars.join(""), offsets };
}

/** Resolves a rendered markdown selection back to line/column coordinates in the raw source. */
export function locateMarkdownQuote(sourceText: string, rawQuote: string): SourceSpan {
  const normalizedSource = sourceText.replace(/\r\n?/g, "\n");
  const normalizedQuote = rawQuote.replace(/\r\n?/g, "\n").trim();
  if (!normalizedSource || !normalizedQuote) {
    return { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 };
  }

  const exactIndex = normalizedSource.indexOf(normalizedQuote);
  if (exactIndex !== -1) {
    return buildSpan(normalizedSource, exactIndex, exactIndex + normalizedQuote.length);
  }

  const compactQuote = normalizedQuote.replace(/\s+/g, " ");
  const projected = buildPlainProjection(normalizedSource);
  const projectedIndex = projected.text.indexOf(compactQuote);
  if (projectedIndex !== -1 && projected.offsets.length > 0) {
    const startOffset = projected.offsets[projectedIndex] ?? 0;
    const endPos = Math.min(projectedIndex + compactQuote.length - 1, projected.offsets.length - 1);
    const endOffset = (projected.offsets[endPos] ?? startOffset) + 1;
    return buildSpan(normalizedSource, startOffset, endOffset);
  }

  // Fallback: match the first non-empty line of the quote in the source.
  const firstLine = normalizedQuote
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length >= 4);
  if (firstLine) {
    const lineIdx = normalizedSource.indexOf(firstLine);
    if (lineIdx !== -1) {
      return buildSpan(normalizedSource, lineIdx, lineIdx + firstLine.length);
    }
    const projLineIdx = projected.text.indexOf(firstLine.replace(/\s+/g, " "));
    if (projLineIdx !== -1) {
      const startOffset = projected.offsets[projLineIdx] ?? 0;
      const endPos = Math.min(
        projLineIdx + firstLine.replace(/\s+/g, " ").length - 1,
        projected.offsets.length - 1,
      );
      const endOffset = (projected.offsets[endPos] ?? startOffset) + 1;
      return buildSpan(normalizedSource, startOffset, endOffset);
    }
  }

  return { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 };
}

function lineRects(range: Range): DOMRect[] {
  return Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
}

function highlightRegistry(): HighlightRegistry | null {
  const supported =
    typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;
  return supported ? CSS.highlights : null;
}

function observePreviewHighlight(input: {
  root: HTMLElement;
  selector: AnnotationTextSelector | undefined;
  range: Range;
  onUnavailable(): void;
}): () => void {
  const { root, selector, range, onUnavailable } = input;
  const registry = highlightRegistry();
  let highlight: Highlight | null = null;
  let stopped = false;
  let frame = 0;

  function dispose() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    if (!highlight || !registry) return;
    highlight.delete(range);
    if (highlight.size === 0 && registry.get(ANNOTATION_HIGHLIGHT_NAME) === highlight) {
      registry.delete(ANNOTATION_HIGHLIGHT_NAME);
    }
  }

  function repair() {
    if (stopped) return;
    if (!selector) {
      if (range.collapsed || !range.startContainer.isConnected || !range.endContainer.isConnected) {
        dispose();
        onUnavailable();
      }
      return;
    }
    const repaired = resolveSelectorRange([root], selector);
    if (!repaired) {
      dispose();
      onUnavailable();
      return;
    }
    range.setStart(repaired.startContainer, repaired.startOffset);
    range.setEnd(repaired.endContainer, repaired.endOffset);
  }

  const observer = new MutationObserver(() => {
    const detached =
      range.collapsed || !range.startContainer.isConnected || !range.endContainer.isConnected;
    if (!detached) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(repair);
  });

  if (registry) {
    const existing = registry.get(ANNOTATION_HIGHLIGHT_NAME);
    highlight = existing ?? new Highlight();
    highlight.add(range);
    if (!existing) registry.set(ANNOTATION_HIGHLIGHT_NAME, highlight);
  }
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return dispose;
}

function capturePreviewSelection(input: {
  root: HTMLElement;
  file: MarkdownPreviewAnnotationProps["file"];
  sourceText: string;
  pointer: SelectionPoint | null;
}): ToolbarSelection | null {
  const { root, file, sourceText, pointer } = input;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const rawRange = selection.getRangeAt(0);
  if (!root.contains(rawRange.startContainer) || !root.contains(rawRange.endContainer)) {
    return null;
  }
  const quote = selection.toString();
  if (!quote.trim()) return null;

  const range = rawRange.cloneRange();
  const selector = captureTextSelector([root], range) ?? undefined;
  const bounds: SelectionEdges = root.getBoundingClientRect();
  const clips = [bounds, { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
  const lines = lineRects(range);
  const visible = lines.filter((line) => isSelectionRectVisible(line, clips));
  if (visible.length === 0) return null;
  const lastLine = visible[visible.length - 1] ?? lines[lines.length - 1];
  if (!lastLine) return null;
  const pointerOnText = pointer !== null && lines.some((line) => isPointNearRect(pointer, line));
  const span = locateMarkdownQuote(sourceText, quote);

  return {
    range,
    selector,
    capture: {
      quote,
      selector,
      source: {
        kind: "file",
        serverId: file.serverId,
        workspaceId: file.workspaceId,
        path: file.path,
        ...span,
      },
    },
    position: resolveSelectionActionPosition({
      bounds,
      lastLine,
      pointer: pointerOnText ? pointer : null,
    }),
  };
}

function PreviewAnnotationEditor({
  editing,
  root,
  frameRef,
  onClose,
}: {
  editing: PreviewEditing;
  root: RefObject<HTMLDivElement | null>;
  frameRef: RefObject<HTMLDivElement | null>;
  onClose(outcome: AnnotationEditorOutcome): void;
}) {
  const handle = useRef<AnnotationEditorHandle>(null);
  const { selector, range } = editing;
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    return observePreviewHighlight({
      root: element,
      selector,
      range,
      onUnavailable: () => handle.current?.dismiss(),
    });
  }, [root, selector, range]);

  const anchor = useCallback(() => {
    const lines = lineRects(range);
    const last = lines[lines.length - 1];
    if (!last) return null;
    const top = Math.min(...lines.map((line) => line.top));
    return { x: last.left, y: top, width: last.width, height: last.bottom - top };
  }, [range]);
  const bounds = useCallback(() => root.current?.getBoundingClientRect() ?? null, [root]);

  return (
    <AnnotationNoteEditor
      session={editing.session}
      anchor={anchor}
      bounds={bounds}
      frameRef={frameRef}
      handleRef={handle}
      onClose={onClose}
    />
  );
}

export function MarkdownPreviewAnnotationSelection({
  file,
  sourceText,
  target,
  children,
}: MarkdownPreviewAnnotationProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const editorFrameRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<SelectionActions | null>(null);
  const sourceTextRef = useRef(sourceText);
  sourceTextRef.current = sourceText;
  const [surface, setSurface] = useState<Surface>(IDLE);
  const toast = useToast();
  const { serverId, workspaceId, path } = file;
  const canAnnotate = target !== null;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !canAnnotate) return;
    const observed = observeSelectionActions({
      element: root,
      getActionElements: () => [toolbarRef.current, editorFrameRef.current],
      onSelection(pointer) {
        const selection = capturePreviewSelection({
          root,
          file: { serverId, workspaceId, path },
          sourceText: sourceTextRef.current,
          pointer,
        });
        setSurface((current) => {
          if (current.kind === "editing") return current;
          return selection ? { kind: "toolbar", selection } : IDLE;
        });
      },
      onDismiss() {
        setSurface((current) => (current.kind === "toolbar" ? IDLE : current));
      },
    });
    actionsRef.current = observed;
    function onSelectionChange() {
      observed.selectionChanged();
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", onSelectionChange);
      observed.dispose();
      actionsRef.current = null;
      setSurface((current) => (current.kind === "toolbar" ? IDLE : current));
    };
  }, [canAnnotate, serverId, workspaceId, path]);

  const editing = surface.kind === "editing" ? surface.editing : null;
  const openSession = useRef(editing?.session ?? null);
  openSession.current = editing?.session ?? null;
  useEffect(() => {
    return () => {
      openSession.current?.onClosed("dismissed");
    };
  }, []);

  const openEditor = useCallback(
    (session: AnnotationEditSession): boolean => {
      const root = rootRef.current;
      const { source, selector } = session.attachment;
      if (!root || !root.isConnected || source.kind !== "file" || !selector) return false;
      const sameFile =
        source.serverId === serverId && source.workspaceId === workspaceId && source.path === path;
      if (!sameFile || root.clientHeight === 0) return false;
      const range = resolveSelectorRange([root], selector);
      if (!range) return false;
      const bounds = root.getBoundingClientRect();
      const clips = [
        bounds,
        { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
      ];
      const visible = lineRects(range).filter((line) => isSelectionRectVisible(line, clips));
      if (visible.length === 0) return false;
      setSurface({ kind: "editing", editing: { session, selector, range } });
      return true;
    },
    [serverId, workspaceId, path],
  );

  useEffect(() => registerAnnotationSource(openEditor), [openEditor]);

  const annotate = useCallback(async () => {
    if (surface.kind !== "toolbar" || !target) return;
    const { capture, range, selector } = surface.selection;
    actionsRef.current?.cancel();
    setSurface(IDLE);
    window.getSelection()?.removeAllRanges();
    try {
      const attachment = await addAnnotationToChat(target, capture);
      setSurface({
        kind: "editing",
        editing: {
          selector,
          range,
          session: {
            attachment,
            isNew: true,
            saveNote: (note) => saveAnnotationNote(target, attachment.id, note),
            remove: () => removeAnnotation(target, attachment.id),
            onClosed: (outcome) => {
              if (outcome !== "dismissed") focusAnnotationTarget(target);
            },
          },
        },
      });
    } catch (error) {
      if (
        !(
          error instanceof AnnotationTargetUnavailableError || error instanceof AnnotationLimitError
        )
      ) {
        throw error;
      }
      toast.error(error.message);
    }
  }, [surface, target, toast]);

  const handleAnnotate = useCallback(() => void annotate(), [annotate]);
  const dismissToolbar = useCallback(() => {
    actionsRef.current?.cancel();
    setSurface((current) => (current.kind === "toolbar" ? IDLE : current));
  }, []);

  const closeEditor = useCallback(
    (outcome: AnnotationEditorOutcome) => {
      setSurface((current) => (current.kind === "editing" ? IDLE : current));
      if (!editing) return;
      if (outcome !== "cancelled" || !editing.session.isNew) {
        editing.session.onClosed(outcome);
      }
    },
    [editing],
  );

  return (
    <div ref={rootRef} style={WRAPPER_STYLE} data-testid="markdown-preview-annotation-surface">
      <AnnotationHighlightStyle />
      {children}
      {surface.kind === "toolbar" ? (
        <AnnotationToolbar
          position={surface.selection.position}
          onPress={handleAnnotate}
          onDismiss={dismissToolbar}
          toolbarRef={toolbarRef}
          testID="markdown-preview-annotation-toolbar"
        />
      ) : null}
      {editing ? (
        <PreviewAnnotationEditor
          key={editing.session.attachment.id}
          editing={editing}
          root={rootRef}
          frameRef={editorFrameRef}
          onClose={closeEditor}
        />
      ) : null}
    </div>
  );
}
