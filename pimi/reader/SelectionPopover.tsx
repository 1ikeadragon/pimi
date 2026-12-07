// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Copy, MessageSquarePlus, Sparkles } from "lucide-react";
import type { PaperHighlightColor, PaperHighlightRect } from "./PdfCanvasViewer.js";

export interface SelectionDraft {
  quote: string;
  pageNumber?: number;
  rects?: PaperHighlightRect[];
  x: number;
  y: number;
}

const HIGHLIGHT_COLORS: { id: PaperHighlightColor; label: string }[] = [
  { id: "yellow", label: "Highlight yellow" },
  { id: "rose", label: "Highlight rose" },
  { id: "mint", label: "Highlight mint" },
  { id: "sky", label: "Highlight sky" },
];

interface HighlightColorBtnProps {
  id: PaperHighlightColor;
  label: string;
  onPick: (color: PaperHighlightColor) => void;
}

function HighlightColorBtn({ id, label, onPick }: HighlightColorBtnProps) {
  const handleMouseDown = useCallback((e: React.MouseEvent) => e.preventDefault(), []);
  const handleClick = useCallback(() => onPick(id), [id, onPick]);
  return (
    <button
      type="button"
      className={`pr-sel-dot pr-sel-dot-${id}`}
      aria-label={label}
      title={label}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    />
  );
}

function normalizePdfRects(range: Range, pdfPage: HTMLElement): PaperHighlightRect[] | undefined {
  const pageBox = pdfPage.getBoundingClientRect();
  if (pageBox.width <= 20 || pageBox.height <= 20) return undefined;
  const normalized: PaperHighlightRect[] = [];
  for (const r of Array.from(range.getClientRects())) {
    if (r.width < 2 || r.height < 2) continue;
    const x = Math.max(0, Math.min(1, (r.left - pageBox.left) / pageBox.width));
    const y = Math.max(0, Math.min(1, (r.top - pageBox.top) / pageBox.height));
    const right = Math.max(0, Math.min(1, (r.right - pageBox.left) / pageBox.width));
    const bottom = Math.max(0, Math.min(1, (r.bottom - pageBox.top) / pageBox.height));
    if (right - x > 0.002 && bottom - y > 0.002) {
      normalized.push({
        x: Math.round(x * 10000) / 10000,
        y: Math.round(y * 10000) / 10000,
        w: Math.round((right - x) * 10000) / 10000,
        h: Math.round((bottom - y) * 10000) / 10000,
      });
    }
    if (normalized.length >= 60) break;
  }
  return normalized.length > 0 ? normalized : undefined;
}

function readPageNumber(el: Element | null): number | undefined {
  if (!(el instanceof HTMLElement)) return undefined;
  const raw = Number(el.dataset.pageNumber);
  return Number.isInteger(raw) && raw > 0 ? raw : undefined;
}

function extractSelectionDraft(stage: HTMLElement): SelectionDraft | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const quote = sel.toString().replace(/\s+/g, " ").trim();
  if (quote.length < 2) return null;

  const range = sel.getRangeAt(0);
  const common = range.commonAncestorContainer;
  const anchorEl =
    common.nodeType === Node.ELEMENT_NODE ? (common as Element) : common.parentElement;
  if (!anchorEl || !stage.contains(anchorEl)) return null;

  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const pdfPage = anchorEl.closest(".pr-pdf-page");
  const pageNumber =
    pdfPage instanceof HTMLElement
      ? readPageNumber(pdfPage)
      : readPageNumber(anchorEl.closest("[data-page-number]"));
  const rects = pdfPage instanceof HTMLElement ? normalizePdfRects(range, pdfPage) : undefined;

  const x = Math.max(140, Math.min(window.innerWidth - 140, rect.left + rect.width / 2));
  const y = Math.max(66, rect.top - 10);
  return { quote: quote.slice(0, 1800), pageNumber, rects, x, y };
}

interface SelectionPopoverProps {
  stageRef: React.RefObject<HTMLDivElement | null>;
  onHighlight: (draft: SelectionDraft, color: PaperHighlightColor) => void;
  onAskAgent: (draft: SelectionDraft) => void;
  onAddToNotes: (draft: SelectionDraft) => void;
}

export function SelectionPopover({
  stageRef,
  onHighlight,
  onAskAgent,
  onAddToNotes,
}: SelectionPopoverProps) {
  const [draft, setDraft] = useState<SelectionDraft | null>(null);

  useEffect(() => {
    const refresh = () => {
      const stage = stageRef.current;
      if (!stage) {
        setDraft(null);
        return;
      }
      setDraft(extractSelectionDraft(stage));
    };
    const onMouseUp = () => window.setTimeout(refresh, 10);
    const onKeyUp = () => window.setTimeout(refresh, 10);
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) setDraft(null);
    };
    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [stageRef]);

  const clearSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    setDraft(null);
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => e.preventDefault(), []);

  const handlePickColor = useCallback(
    (color: PaperHighlightColor) => {
      if (!draft) return;
      onHighlight(draft, color);
      clearSelection();
    },
    [clearSelection, draft, onHighlight],
  );

  const handleAsk = useCallback(() => {
    if (!draft) return;
    onAskAgent(draft);
    clearSelection();
  }, [clearSelection, draft, onAskAgent]);

  const handleAddNote = useCallback(() => {
    if (!draft) return;
    onAddToNotes(draft);
    clearSelection();
  }, [clearSelection, draft, onAddToNotes]);

  const handleCopy = useCallback(() => {
    if (!draft) return;
    void navigator.clipboard?.writeText(draft.quote).catch(() => {});
    clearSelection();
  }, [clearSelection, draft]);

  const barStyle = useMemo<React.CSSProperties | undefined>(
    () =>
      draft ? { left: `${Math.round(draft.x)}px`, top: `${Math.round(draft.y)}px` } : undefined,
    [draft],
  );

  if (!draft) return null;

  return (
    <div
      className="pr-selection-bar"
      role="toolbar"
      aria-label="Selection actions"
      style={barStyle}
      onMouseDown={handleMouseDown}
    >
      <div className="pr-sel-colors" role="group" aria-label="Highlight color">
        {HIGHLIGHT_COLORS.map((c) => (
          <HighlightColorBtn key={c.id} id={c.id} label={c.label} onPick={handlePickColor} />
        ))}
      </div>

      <span className="pr-bar-divider" aria-hidden="true" />

      <button
        type="button"
        className="pr-sel-btn pr-sel-btn-accent"
        title="Ask Pimi Agent about this passage"
        onMouseDown={handleMouseDown}
        onClick={handleAsk}
      >
        <Sparkles size={13} strokeWidth={1.85} />
        <span>Ask Agent</span>
      </button>

      <button
        type="button"
        className="pr-sel-btn"
        title="Save quote to Notes"
        onMouseDown={handleMouseDown}
        onClick={handleAddNote}
      >
        <MessageSquarePlus size={13} strokeWidth={1.8} />
        <span>Note</span>
      </button>

      <button
        type="button"
        className="pr-sel-btn pr-sel-icon-btn"
        aria-label="Copy selection"
        title="Copy selection"
        onMouseDown={handleMouseDown}
        onClick={handleCopy}
      >
        <Copy size={13} strokeWidth={1.8} />
      </button>
    </div>
  );
}
