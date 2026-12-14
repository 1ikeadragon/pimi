// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Sparkles, StickyNote, Trash2, Underline, X } from "lucide-react";
import type {
  HighlightAnchor,
  PaperHighlight,
  PaperHighlightColor,
  PaperHighlightRect,
  PaperHighlightStyle,
} from "./PdfCanvasViewer.js";

export interface SelectionDraft {
  quote: string;
  pageNumber?: number;
  rects?: PaperHighlightRect[];
  x: number;
  y: number;
  bottomY: number;
}

export interface ActiveHighlightEdit {
  highlight: PaperHighlight;
  anchor: HighlightAnchor;
}

export const HIGHLIGHT_COLORS: { id: PaperHighlightColor; label: string; key: string }[] = [
  { id: "yellow", label: "Yellow", key: "1" },
  { id: "mint", label: "Green", key: "2" },
  { id: "sky", label: "Blue", key: "3" },
  { id: "rose", label: "Pink", key: "4" },
  { id: "purple", label: "Purple", key: "5" },
];

interface HighlightColorBtnProps {
  id: PaperHighlightColor;
  label: string;
  shortcut: string;
  active?: boolean;
  onPick: (color: PaperHighlightColor) => void;
}

function HighlightColorBtn({ id, label, shortcut, active, onPick }: HighlightColorBtnProps) {
  const handleMouseDown = useCallback((e: React.MouseEvent) => e.preventDefault(), []);
  const handleClick = useCallback(() => onPick(id), [id, onPick]);
  return (
    <button
      type="button"
      className={`pr-sel-dot pr-sel-dot-${id}${active ? " is-active" : ""}`}
      aria-label={`Highlight ${label}`}
      aria-pressed={active}
      title={`${label} (${shortcut})`}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    />
  );
}

/**
 * Normalizes DOM Range client rects into [0..1] page coordinates and merges adjacent
 * fragments on the same line into smooth continuous highlighter ribbons.
 */
function normalizePdfRects(range: Range, pdfPage: HTMLElement): PaperHighlightRect[] | undefined {
  const pageBox = pdfPage.getBoundingClientRect();
  if (pageBox.width <= 20 || pageBox.height <= 20) return undefined;

  const raw: PaperHighlightRect[] = [];
  for (const r of Array.from(range.getClientRects())) {
    if (r.width < 2 || r.height < 2) continue;
    const x = Math.max(0, Math.min(1, (r.left - pageBox.left) / pageBox.width));
    const y = Math.max(0, Math.min(1, (r.top - pageBox.top) / pageBox.height));
    const right = Math.max(0, Math.min(1, (r.right - pageBox.left) / pageBox.width));
    const bottom = Math.max(0, Math.min(1, (r.bottom - pageBox.top) / pageBox.height));
    const w = right - x;
    const h = bottom - y;
    // Skip tiny artifacts and giant container wrapper boxes
    if (w < 0.002 || h < 0.002 || h > 0.14 || (w > 0.96 && h > 0.08)) continue;
    raw.push({ x, y, w, h });
  }
  if (raw.length === 0) return undefined;

  raw.sort((a, b) => (Math.abs(a.y - b.y) > 0.006 ? a.y - b.y : a.x - b.x));

  const merged: PaperHighlightRect[] = [];
  for (const cur of raw) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const prevBottom = prev.y + prev.h;
      const curBottom = cur.y + cur.h;
      const overlapY = Math.min(prevBottom, curBottom) - Math.max(prev.y, cur.y);
      const minH = Math.min(prev.h, cur.h);
      const sameLine = overlapY >= minH * 0.5;
      const gapX = cur.x - (prev.x + prev.w);
      if (sameLine && gapX <= 0.018 && gapX >= -prev.w) {
        const nextX = Math.min(prev.x, cur.x);
        const nextY = Math.min(prev.y, cur.y);
        const nextR = Math.max(prev.x + prev.w, cur.x + cur.w);
        const nextB = Math.max(prevBottom, curBottom);
        prev.x = nextX;
        prev.y = nextY;
        prev.w = nextR - nextX;
        prev.h = nextB - nextY;
        continue;
      }
    }
    merged.push({ ...cur });
    if (merged.length >= 75) break;
  }

  return merged.map((r) => ({
    x: Math.round(r.x * 10000) / 10000,
    y: Math.round(r.y * 10000) / 10000,
    w: Math.round(r.w * 10000) / 10000,
    h: Math.round(r.h * 10000) / 10000,
  }));
}

function readPageNumber(el: Element | null): number | undefined {
  if (!(el instanceof HTMLElement)) return undefined;
  const raw = Number(el.dataset.pageNumber);
  return Number.isInteger(raw) && raw > 0 ? raw : undefined;
}

function nodeToElement(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

function extractSelectionDraft(stage: HTMLElement): SelectionDraft | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const quote = sel.toString().replace(/\s+/g, " ").trim();
  if (quote.length < 2) return null;

  const range = sel.getRangeAt(0);
  const commonEl = nodeToElement(range.commonAncestorContainer);
  const startEl = nodeToElement(range.startContainer);
  const anchorEl = commonEl && stage.contains(commonEl) ? commonEl : startEl;
  if (!anchorEl || !stage.contains(anchorEl)) return null;

  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const pdfPage = anchorEl.closest(".pr-pdf-page") ?? startEl?.closest(".pr-pdf-page") ?? null;
  const pageHost =
    pdfPage ?? anchorEl.closest("[data-page-number]") ?? startEl?.closest("[data-page-number]");
  const pageNumber = readPageNumber(pageHost);
  const rects = pdfPage instanceof HTMLElement ? normalizePdfRects(range, pdfPage) : undefined;

  const x = Math.max(168, Math.min(window.innerWidth - 168, rect.left + rect.width / 2));
  return {
    quote: quote.slice(0, 1800),
    pageNumber,
    rects,
    x,
    y: rect.top,
    bottomY: rect.bottom,
  };
}

function computePopoverPosition(
  x: number,
  topY: number,
  bottomY: number,
  expanded: boolean,
): { left: number; top: number; placement: "above" | "below" } {
  const halfW = expanded ? 186 : 168;
  const neededH = expanded ? 236 : 52;
  const left = Math.max(halfW + 12, Math.min(window.innerWidth - halfW - 12, x));
  const fitsAbove = topY - neededH >= 56;
  if (fitsAbove) {
    return { left: Math.round(left), top: Math.round(topY - 10), placement: "above" };
  }
  const clampedBottom = Math.min(window.innerHeight - (expanded ? 228 : 54), bottomY + 10);
  return {
    left: Math.round(left),
    top: Math.round(Math.max(64, clampedBottom)),
    placement: "below",
  };
}

function formatCopyText(
  activeEdit: ActiveHighlightEdit | null,
  draft: SelectionDraft | null,
  noteText: string,
): string {
  if (!activeEdit) return draft?.quote ?? "";
  const trimmed = noteText.trim();
  if (trimmed) return `> ${activeEdit.highlight.quote}\n\n${trimmed}`;
  return activeEdit.highlight.quote;
}

interface InlineNoteCardProps {
  highlight: PaperHighlight;
  noteText: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onNoteChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onNoteKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onClose: () => void;
}

function InlineNoteCard({
  highlight,
  noteText,
  textareaRef,
  onNoteChange,
  onNoteKeyDown,
  onClose,
}: InlineNoteCardProps) {
  return (
    <div className={`pr-inline-note-card pr-note-card-${highlight.color}`}>
      <div className="pr-inline-note-head">
        <span className="pr-inline-note-quote" title={highlight.quote}>
          {highlight.pageNumber ? `p. ${highlight.pageNumber} · ` : ""}
          {highlight.quote}
        </span>
        <button
          type="button"
          className="pr-inline-note-close"
          aria-label="Done"
          title="Done (⌘↵)"
          onClick={onClose}
        >
          <X size={13} strokeWidth={2} />
        </button>
      </div>
      <textarea
        ref={textareaRef}
        className="pr-inline-note-textarea"
        value={noteText}
        placeholder="Write a note on this passage…"
        rows={4}
        onChange={onNoteChange}
        onKeyDown={onNoteKeyDown}
      />
      <div className="pr-inline-note-foot">
        <span className="pr-inline-note-hint">Saved automatically · ⌘↵ to close</span>
        <button type="button" className="pr-inline-note-done" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

interface SelectionActionBarProps {
  activeHl?: PaperHighlight;
  isExpanded: boolean;
  copied: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onPickColor: (color: PaperHighlightColor) => void;
  onToggleUnderline: () => void;
  onNoteButton: () => void;
  onAsk: () => void;
  onCopy: () => void;
  onDelete: () => void;
}

function SelectionActionBar({
  activeHl,
  isExpanded,
  copied,
  onMouseDown,
  onPickColor,
  onToggleUnderline,
  onNoteButton,
  onAsk,
  onCopy,
  onDelete,
}: SelectionActionBarProps) {
  const isUnderline = activeHl?.style === "underline";
  const activeColor = activeHl?.color;
  return (
    <div className="pr-selection-bar" role="toolbar" onMouseDown={onMouseDown}>
      <div className="pr-sel-colors" role="group" aria-label="Highlight color">
        {HIGHLIGHT_COLORS.map((c) => (
          <HighlightColorBtn
            key={c.id}
            id={c.id}
            label={c.label}
            shortcut={c.key}
            active={Boolean(activeHl && !isUnderline && activeColor === c.id)}
            onPick={onPickColor}
          />
        ))}
        <button
          type="button"
          className={`pr-sel-btn pr-sel-icon-btn pr-sel-underline-btn${isUnderline ? " is-active" : ""}`}
          aria-label="Underline"
          aria-pressed={isUnderline}
          title="Underline (U)"
          onMouseDown={onMouseDown}
          onClick={onToggleUnderline}
        >
          <Underline size={13} strokeWidth={2.1} />
        </button>
      </div>

      <span className="pr-bar-divider" aria-hidden="true" />

      <button
        type="button"
        className={`pr-sel-btn${isExpanded ? " is-active" : ""}`}
        title={activeHl ? "Add or edit note" : "Highlight and add note (N)"}
        onMouseDown={onMouseDown}
        onClick={onNoteButton}
      >
        <StickyNote size={13} strokeWidth={1.85} />
        <span>{activeHl?.note?.trim() ? "Note" : "Add Note"}</span>
      </button>

      <button
        type="button"
        className="pr-sel-btn pr-sel-btn-accent"
        title="Ask Pimi Agent about this passage"
        onMouseDown={onMouseDown}
        onClick={onAsk}
      >
        <Sparkles size={13} strokeWidth={1.85} />
        <span>Ask</span>
      </button>

      <button
        type="button"
        className="pr-sel-btn pr-sel-icon-btn"
        aria-label={copied ? "Copied" : "Copy passage"}
        title={copied ? "Copied!" : "Copy"}
        onMouseDown={onMouseDown}
        onClick={onCopy}
      >
        {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.8} />}
      </button>

      {activeHl ? (
        <button
          type="button"
          className="pr-sel-btn pr-sel-icon-btn pr-sel-danger-btn"
          aria-label="Remove highlight"
          title="Remove highlight"
          onMouseDown={onMouseDown}
          onClick={onDelete}
        >
          <Trash2 size={13} strokeWidth={1.85} />
        </button>
      ) : null}
    </div>
  );
}

interface SelectionPopoverProps {
  stageRef: React.RefObject<HTMLDivElement | null>;
  activeEdit: ActiveHighlightEdit | null;
  lastColor: PaperHighlightColor;
  onHighlight: (
    draft: SelectionDraft,
    color: PaperHighlightColor,
    style: PaperHighlightStyle,
    openNoteAfter?: boolean,
  ) => void;
  onUpdateHighlight: (
    id: string,
    patch: Partial<Pick<PaperHighlight, "color" | "style" | "note">>,
  ) => void;
  onRemoveHighlight: (id: string) => void;
  onCloseEdit: () => void;
  onAskAgent: (quote: string, pageNumber?: number, note?: string) => void;
}

export function SelectionPopover({
  stageRef,
  activeEdit,
  lastColor,
  onHighlight,
  onUpdateHighlight,
  onRemoveHighlight,
  onCloseEdit,
  onAskAgent,
}: SelectionPopoverProps) {
  const [draft, setDraft] = useState<SelectionDraft | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [copied, setCopied] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editingIdRef = useRef<string | null>(null);

  const activeHighlightId = activeEdit?.highlight.id ?? null;
  const activeAnchorOpenNote = Boolean(activeEdit?.anchor.openNote);
  const activeHighlightNote = activeEdit?.highlight.note ?? "";

  useEffect(() => {
    if (!activeHighlightId) {
      editingIdRef.current = null;
      setNoteOpen(false);
      return;
    }
    const isNewTarget = editingIdRef.current !== activeHighlightId;
    if (isNewTarget) {
      editingIdRef.current = activeHighlightId;
      setDraft(null);
      setNoteText(activeHighlightNote);
      setNoteOpen(Boolean(activeAnchorOpenNote || activeHighlightNote.trim()));
      setCopied(false);
    } else if (activeAnchorOpenNote) {
      setNoteOpen(true);
    }
  }, [activeAnchorOpenNote, activeHighlightId, activeHighlightNote]);

  useEffect(() => {
    if (!activeHighlightId || !noteOpen) return undefined;
    const t = window.setTimeout(() => {
      const ta = textareaRef.current;
      if (ta && document.activeElement !== ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    }, 24);
    return () => window.clearTimeout(t);
  }, [activeHighlightId, noteOpen]);

  useEffect(() => {
    const refresh = () => {
      const stage = stageRef.current;
      if (!stage) {
        setDraft(null);
        return;
      }
      const next = extractSelectionDraft(stage);
      if (next) {
        onCloseEdit();
        setDraft(next);
      } else {
        setDraft(null);
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      window.setTimeout(refresh, 12);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      window.setTimeout(refresh, 12);
    };
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) setDraft(null);
    };
    const onStageScroll = () => {
      setDraft(null);
    };
    const stageEl = stageRef.current;
    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onSelectionChange);
    stageEl?.addEventListener("scroll", onStageScroll, true);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onSelectionChange);
      stageEl?.removeEventListener("scroll", onStageScroll, true);
    };
  }, [onCloseEdit, stageRef]);

  // Dismiss active highlight editor on outside click or Escape
  useEffect(() => {
    if (!activeEdit) return;
    const onPointerDown = (e: PointerEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      onCloseEdit();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseEdit();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [activeEdit, onCloseEdit]);

  const clearSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setDraft(null);
  }, []);

  // Keyboard shortcuts when text is selected: 1-5 highlight colors, U underline, N highlight + note
  useEffect(() => {
    if (!draft || activeEdit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const colorMatch = HIGHLIGHT_COLORS.find((c) => c.key === e.key);
      if (colorMatch) {
        e.preventDefault();
        onHighlight(draft, colorMatch.id, "highlight", false);
        clearSelection();
        return;
      }
      if (e.key === "u" || e.key === "U") {
        e.preventDefault();
        onHighlight(draft, "rose", "underline", false);
        clearSelection();
        return;
      }
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        onHighlight(draft, lastColor, "highlight", true);
        clearSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeEdit, clearSelection, draft, lastColor, onHighlight]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => e.preventDefault(), []);

  const handlePickColor = useCallback(
    (color: PaperHighlightColor) => {
      if (activeEdit) {
        onUpdateHighlight(activeEdit.highlight.id, { color, style: "highlight" });
        return;
      }
      if (!draft) return;
      onHighlight(draft, color, "highlight", false);
      clearSelection();
    },
    [activeEdit, clearSelection, draft, onHighlight, onUpdateHighlight],
  );

  const handleToggleUnderline = useCallback(() => {
    if (activeEdit) {
      const nextStyle: PaperHighlightStyle =
        activeEdit.highlight.style === "underline" ? "highlight" : "underline";
      onUpdateHighlight(activeEdit.highlight.id, { style: nextStyle });
      return;
    }
    if (!draft) return;
    onHighlight(draft, "rose", "underline", false);
    clearSelection();
  }, [activeEdit, clearSelection, draft, onHighlight, onUpdateHighlight]);

  const handleNoteButton = useCallback(() => {
    if (activeEdit) {
      setNoteOpen((v) => !v);
      return;
    }
    if (!draft) return;
    onHighlight(draft, lastColor, "highlight", true);
    clearSelection();
  }, [activeEdit, clearSelection, draft, lastColor, onHighlight]);

  const handleNoteChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      setNoteText(val);
      if (activeEdit) {
        onUpdateHighlight(activeEdit.highlight.id, { note: val });
      }
    },
    [activeEdit, onUpdateHighlight],
  );

  const handleNoteKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        onCloseEdit();
      }
    },
    [onCloseEdit],
  );

  const handleAsk = useCallback(() => {
    if (activeEdit) {
      onAskAgent(activeEdit.highlight.quote, activeEdit.highlight.pageNumber, noteText.trim());
      onCloseEdit();
      return;
    }
    if (!draft) return;
    onAskAgent(draft.quote, draft.pageNumber);
    clearSelection();
  }, [activeEdit, clearSelection, draft, noteText, onAskAgent, onCloseEdit]);

  const handleCopy = useCallback(() => {
    const text = formatCopyText(activeEdit, draft, noteText);
    if (!text) return;
    void navigator.clipboard?.writeText(text).catch(() => {});
    if (activeEdit) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } else {
      clearSelection();
    }
  }, [activeEdit, clearSelection, draft, noteText]);

  const handleDelete = useCallback(() => {
    if (!activeEdit) return;
    onRemoveHighlight(activeEdit.highlight.id);
    onCloseEdit();
  }, [activeEdit, onCloseEdit, onRemoveHighlight]);

  const isExpanded = Boolean(activeEdit && noteOpen);
  const pos = useMemo(() => {
    if (activeEdit) {
      return computePopoverPosition(
        activeEdit.anchor.x,
        activeEdit.anchor.y,
        activeEdit.anchor.bottomY,
        isExpanded,
      );
    }
    if (draft) {
      return computePopoverPosition(draft.x, draft.y, draft.bottomY, false);
    }
    return null;
  }, [activeEdit, draft, isExpanded]);

  const barStyle = useMemo<React.CSSProperties | undefined>(
    () => (pos ? { left: `${pos.left}px`, top: `${pos.top}px` } : undefined),
    [pos],
  );

  if (!pos || (!draft && !activeEdit)) return null;

  const activeHl = activeEdit?.highlight;
  const activeColor = activeHl?.color;
  const anchorClass =
    `pr-popover-anchor pr-popover-${pos.placement}` +
    (isExpanded ? " is-expanded" : "") +
    (activeColor ? ` pr-popover-tint-${activeColor}` : "");

  return (
    <div
      ref={popoverRef}
      className={anchorClass}
      style={barStyle}
      role="dialog"
      aria-label={activeHl ? "Edit highlight and note" : "Selection actions"}
    >
      <SelectionActionBar
        activeHl={activeHl}
        isExpanded={isExpanded}
        copied={copied}
        onMouseDown={handleMouseDown}
        onPickColor={handlePickColor}
        onToggleUnderline={handleToggleUnderline}
        onNoteButton={handleNoteButton}
        onAsk={handleAsk}
        onCopy={handleCopy}
        onDelete={handleDelete}
      />

      {isExpanded && activeHl ? (
        <InlineNoteCard
          highlight={activeHl}
          noteText={noteText}
          textareaRef={textareaRef}
          onNoteChange={handleNoteChange}
          onNoteKeyDown={handleNoteKeyDown}
          onClose={onCloseEdit}
        />
      ) : null}
    </div>
  );
}
