// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as pdfjsLib from "pdfjs-dist";
import { Eye, IndentIncrease } from "lucide-react";
import { REFERENCE_PATTERN } from "../public/spaces-scannable.js";
import { InlinePdfFigure, type HighlightAnchor, type PaperHighlight } from "./PdfCanvasViewer.js";

export interface ParsedLine {
  text: string;
  role: string;
  indent: number;
  continuation?: boolean;
}

export interface ParsedBlock {
  pageNumber?: number | null;
  figureLabel?: string | null;
  lines: ParsedLine[];
}

export interface ParsedSection {
  id: string;
  heading: string;
  level?: number;
  pageNumber?: number | null;
  implicit?: boolean;
  blocks: ParsedBlock[];
}

export interface ParsedPaper {
  sections: ParsedSection[];
  sentenceCount: number;
}

interface IndentSheetProps {
  parsed: ParsedPaper;
  loading: boolean;
  truncated?: boolean;
  pdfDoc?: pdfjsLib.PDFDocumentProxy | null;
  focusMode: boolean;
  foldClauses: boolean;
  fontScale: number;
  paperTint: string;
  highlights?: PaperHighlight[];
  onSelectHighlight?: (hl: PaperHighlight, anchor: HighlightAnchor) => void;
  jumpRequest: { sectionId?: string; page?: number; nonce: number } | null;
  onToggleFocus: () => void;
  onToggleFold: () => void;
  onChangeScale: (delta: number) => void;
  onChangeTint: (tint: string) => void;
  onInspectOriginalPage?: (pageNumber: number) => void;
  onActiveSectionChange?: (sectionId: string, pageNumber?: number | null) => void;
  onScrollProgress?: (ratio: number) => void;
}

const PAPER_TINTS = [
  { id: "theme", label: "Match Pimi theme" },
  { id: "paper", label: "Warm paper" },
  { id: "sage", label: "Soft sage" },
  { id: "slate", label: "Cool mist" },
];

function renderEditorialText(text: string): React.ReactNode {
  REFERENCE_PATTERN.lastIndex = 0;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = REFERENCE_PATTERN.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(
      <span key={key++} className="indent-ref">
        {match[1]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length ? parts : text;
}

interface HighlightMarkProps {
  highlight: PaperHighlight;
  text: string;
  onClickMark?: (e: React.MouseEvent<HTMLElement>, hl: PaperHighlight) => void;
}

function HighlightMark({ highlight, text, onClickMark }: HighlightMarkProps) {
  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => onClickMark?.(e, highlight),
    [highlight, onClickMark],
  );
  const notePreview = highlight.note?.trim();
  const baseClass =
    highlight.style === "underline"
      ? `pr-hl-mark pr-hl-mark-underline pr-hl-u-${highlight.color}`
      : `pr-hl-mark pr-hl-${highlight.color}`;
  const markClass = notePreview ? `${baseClass} has-note` : baseClass;
  return (
    <mark
      className={markClass}
      data-highlight-id={highlight.id}
      title={notePreview ? `Note: ${notePreview}` : "Click to edit highlight or add note"}
      onClick={onClickMark ? handleClick : undefined}
    >
      {renderEditorialText(text)}
    </mark>
  );
}

function findHighlightSpans(
  text: string,
  highlights: PaperHighlight[],
): Array<{ start: number; end: number; hl: PaperHighlight }> {
  const lower = text.toLowerCase();
  const spans: Array<{ start: number; end: number; hl: PaperHighlight }> = [];
  for (const hl of highlights) {
    const q = hl.quote.replace(/\s+/g, " ").trim();
    if (q.length < 3) continue;
    const qLower = q.toLowerCase();
    let idx = lower.indexOf(qLower);
    let len = qLower.length;
    if (idx < 0 && qLower.length > 18 && lower.length > 14) {
      const trimmedLine = lower.trim();
      if (trimmedLine.length >= 12 && qLower.includes(trimmedLine)) {
        idx = lower.indexOf(trimmedLine);
        len = trimmedLine.length;
      }
    }
    if (idx < 0) continue;
    const end = idx + len;
    if (spans.some((s) => idx < s.end && end > s.start)) continue;
    spans.push({ start: idx, end, hl });
  }
  spans.sort((a, b) => a.start - b.start);
  return spans;
}

function renderHighlightedText(
  text: string,
  highlights?: PaperHighlight[],
  onClickMark?: (e: React.MouseEvent<HTMLElement>, hl: PaperHighlight) => void,
): React.ReactNode {
  if (!highlights?.length || !text) return renderEditorialText(text);
  const spans = findHighlightSpans(text, highlights);
  if (!spans.length) return renderEditorialText(text);
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const span of spans) {
    if (span.start > pos) {
      out.push(
        <React.Fragment key={`t-${pos}`}>
          {renderEditorialText(text.slice(pos, span.start))}
        </React.Fragment>,
      );
    }
    out.push(
      <HighlightMark
        key={`h-${span.hl.id}-${span.start}`}
        highlight={span.hl}
        text={text.slice(span.start, span.end)}
        onClickMark={onClickMark}
      />,
    );
    pos = span.end;
  }
  if (pos < text.length) {
    out.push(
      <React.Fragment key={`t-${pos}`}>{renderEditorialText(text.slice(pos))}</React.Fragment>,
    );
  }
  return out;
}

interface TintDotProps {
  id: string;
  label: string;
  active: boolean;
  onSelect: (id: string) => void;
}

function TintDot({ id, label, active, onSelect }: TintDotProps) {
  const handleClick = useCallback(() => onSelect(id), [id, onSelect]);
  return (
    <button
      type="button"
      className={`pr-tint-dot pr-tint-${id}`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={handleClick}
    />
  );
}

interface EditorialParaProps {
  paraKey: string;
  lines: ParsedLine[];
  pageNumber?: number | null;
  pageAnchor?: number;
  isCaption?: boolean;
  focused: boolean;
  highlights?: PaperHighlight[];
  onClickMark?: (e: React.MouseEvent<HTMLElement>, hl: PaperHighlight) => void;
  onFocusPara: (key: string) => void;
}

function EditorialPara({
  paraKey,
  lines,
  pageNumber,
  pageAnchor,
  isCaption,
  focused,
  highlights,
  onClickMark,
  onFocusPara,
}: EditorialParaProps) {
  const handleClick = useCallback(() => onFocusPara(paraKey), [paraKey, onFocusPara]);
  const keyedLines = useMemo(
    () => lines.map((line, n) => ({ line, key: `${paraKey}-l${n}-${line.role}` })),
    [lines, paraKey],
  );
  const paraClass =
    "indent-para" + (focused ? " is-focused" : "") + (isCaption ? " indent-para-caption" : "");
  return (
    <div
      className={paraClass}
      data-page-number={pageNumber ?? undefined}
      data-page-anchor={pageAnchor}
      tabIndex={0}
      onClick={handleClick}
    >
      {keyedLines.map(({ line, key }) => (
        <p
          key={key}
          className={
            `indent-line indent-depth-${line.indent} indent-role-${line.role}` +
            (line.continuation ? " indent-cont" : "")
          }
        >
          {renderHighlightedText(line.text, highlights, onClickMark)}
        </p>
      ))}
    </div>
  );
}

export function IndentSheet({
  parsed,
  loading,
  truncated,
  pdfDoc,
  focusMode,
  foldClauses,
  fontScale,
  paperTint,
  highlights,
  onSelectHighlight,
  jumpRequest,
  onToggleFocus,
  onToggleFold,
  onChangeScale,
  onChangeTint,
  onInspectOriginalPage,
  onActiveSectionChange,
  onScrollProgress,
}: IndentSheetProps) {
  const pageRef = useRef<HTMLElement | null>(null);
  const [focusedParaKey, setFocusedParaKey] = useState<string | null>(null);

  useEffect(() => {
    if (!jumpRequest) return;
    const scroller = pageRef.current;
    if (!scroller) return;
    let target: HTMLElement | null = null;
    if (jumpRequest.sectionId) {
      target = scroller.querySelector<HTMLElement>(
        `[data-section-id="${CSS.escape(jumpRequest.sectionId)}"]`,
      );
    }
    if (!target && jumpRequest.page) {
      target = scroller.querySelector<HTMLElement>(`[data-page-anchor="${jumpRequest.page}"]`);
    }
    if (!target) return;
    const sRect = scroller.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const top = Math.max(0, scroller.scrollTop + tRect.top - sRect.top - 22);
    scroller.scrollTo({ top, behavior: "smooth" });
  }, [jumpRequest]);

  const handleScroll = useCallback(() => {
    const scroller = pageRef.current;
    if (!scroller) return;
    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    onScrollProgress?.(Math.min(1, Math.max(0, scroller.scrollTop / maxScroll)));

    const sections = scroller.querySelectorAll<HTMLElement>("[data-section-id]");
    const sTop = scroller.getBoundingClientRect().top + 96;
    let currentEl: HTMLElement | null = null;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= sTop) currentEl = sec;
      else break;
    }
    if (currentEl) {
      const id = currentEl.dataset.sectionId ?? "";
      const pg = currentEl.dataset.pageNumber ? Number(currentEl.dataset.pageNumber) : null;
      if (id) onActiveSectionChange?.(id, pg);
    }
  }, [onActiveSectionChange, onScrollProgress]);

  const handleClickMark = useCallback(
    (e: React.MouseEvent<HTMLElement>, hl: PaperHighlight) => {
      if (!onSelectHighlight) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
      e.stopPropagation();
      const box = e.currentTarget.getBoundingClientRect();
      onSelectHighlight(hl, {
        x: box.left + box.width / 2,
        y: box.top,
        bottomY: box.bottom,
      });
    },
    [onSelectHighlight],
  );

  const handleSmaller = useCallback(() => onChangeScale(-0.08), [onChangeScale]);
  const handleLarger = useCallback(() => onChangeScale(0.08), [onChangeScale]);

  const shellStyle = useMemo(
    () => ({ "--indent-scale": String(fontScale) }) as React.CSSProperties,
    [fontScale],
  );

  const renderedSections = useMemo(() => {
    let lastPage: number | null = null;
    const shownFigurePages = new Set<number>();
    return parsed.sections.map((sec) => {
      const blocks = sec.blocks.map((blk, bIdx) => {
        const showPageBreak =
          Boolean(blk.pageNumber) &&
          blk.pageNumber !== lastPage &&
          (blk.pageNumber ?? 0) > 1 &&
          blk.pageNumber !== sec.pageNumber;
        const pageAnchor =
          blk.pageNumber && blk.pageNumber !== lastPage ? blk.pageNumber : undefined;
        if (blk.pageNumber) lastPage = blk.pageNumber;
        let showInlineFigure = false;
        if (blk.figureLabel && blk.pageNumber && !shownFigurePages.has(blk.pageNumber)) {
          shownFigurePages.add(blk.pageNumber);
          showInlineFigure = true;
        }
        return { blk, bIdx, showPageBreak, pageAnchor, showInlineFigure };
      });
      return { sec, blocks };
    });
  }, [parsed.sections]);

  let bodyNode: React.ReactNode;
  if (loading) {
    bodyNode = <div className="pr-sheet-status">Preparing reader…</div>;
  } else if (!parsed.sentenceCount) {
    bodyNode = (
      <div className="pr-sheet-status">
        No selectable text could be extracted from this PDF. Use Original view to inspect pages and
        diagrams.
      </div>
    );
  } else {
    bodyNode = (
      <article ref={pageRef} className="indent-page" onScroll={handleScroll}>
        {renderedSections.map(({ sec, blocks }) => (
          <section
            key={sec.id}
            className="indent-section"
            data-section-id={sec.id}
            data-page-number={sec.pageNumber ?? undefined}
            data-page-anchor={sec.pageNumber ?? undefined}
          >
            {!sec.implicit && (
              <h3 className={`indent-heading indent-h-level-${sec.level ?? 0}`}>
                <span>{sec.heading}</span>
                {sec.pageNumber ? (
                  <span className="indent-page-num">p. {sec.pageNumber}</span>
                ) : null}
              </h3>
            )}
            {blocks.map(({ blk, bIdx, showPageBreak, pageAnchor, showInlineFigure }) => {
              const paraKey = `${sec.id}-${bIdx}`;
              return (
                <React.Fragment key={paraKey}>
                  {showPageBreak && (
                    <div className="indent-page-break" data-page-anchor={pageAnchor}>
                      Page {blk.pageNumber}
                    </div>
                  )}
                  {showInlineFigure && pdfDoc && blk.pageNumber && blk.figureLabel ? (
                    <InlinePdfFigure
                      pdfDoc={pdfDoc}
                      pageNumber={blk.pageNumber}
                      label={blk.figureLabel}
                      onInspectPage={onInspectOriginalPage}
                    />
                  ) : null}
                  <EditorialPara
                    paraKey={paraKey}
                    lines={blk.lines}
                    pageNumber={blk.pageNumber}
                    pageAnchor={!showPageBreak ? pageAnchor : undefined}
                    isCaption={Boolean(blk.figureLabel)}
                    focused={focusedParaKey === paraKey}
                    highlights={highlights}
                    onClickMark={handleClickMark}
                    onFocusPara={setFocusedParaKey}
                  />
                </React.Fragment>
              );
            })}
          </section>
        ))}
        {truncated && (
          <p className="pr-sheet-status">
            Showing the main body of this document. Switch to Original view for the complete source.
          </p>
        )}
      </article>
    );
  }

  return (
    <div
      className={focusMode ? "pr-indent-shell indent-focus" : "pr-indent-shell"}
      data-tint={paperTint}
      style={shellStyle}
    >
      {bodyNode}

      {/* Floating minimal bottom HUD pill — zero stacked second top bar */}
      <div className="pr-floating-hud">
        <div className="pr-tints" role="group" aria-label="Reading surface tint">
          {PAPER_TINTS.map((tint) => (
            <TintDot
              key={tint.id}
              id={tint.id}
              label={tint.label}
              active={paperTint === tint.id}
              onSelect={onChangeTint}
            />
          ))}
        </div>

        <span className="pr-bar-divider" aria-hidden="true" />

        <button
          type="button"
          className="pr-chip-toggle"
          data-action="fold"
          aria-pressed={foldClauses}
          title="Indent conditional & contrast clauses (verbatim text)"
          onClick={onToggleFold}
        >
          <IndentIncrease size={13.5} strokeWidth={1.75} />
          <span>Clauses</span>
        </button>

        <button
          type="button"
          className="pr-chip-toggle"
          data-action="focus"
          aria-pressed={focusMode}
          title="Softly dim surrounding paragraphs while reading"
          onClick={onToggleFocus}
        >
          <Eye size={13.5} strokeWidth={1.75} />
          <span>Focus</span>
        </button>

        <span className="pr-bar-divider" aria-hidden="true" />

        <button
          type="button"
          className="pr-size-btn"
          aria-label="Smaller text"
          title="Smaller text"
          onClick={handleSmaller}
        >
          A−
        </button>

        <button
          type="button"
          className="pr-size-btn"
          aria-label="Larger text"
          title="Larger text"
          onClick={handleLarger}
        >
          A+
        </button>
      </div>
    </div>
  );
}
