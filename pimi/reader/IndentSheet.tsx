// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as pdfjsLib from "pdfjs-dist";
import { Eye, IndentIncrease } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { REFERENCE_PATTERN } from "../public/spaces-scannable.js";
import { InlinePdfFigure } from "./PdfCanvasViewer.js";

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
  jumpRequest: { sectionId?: string; page?: number; nonce: number } | null;
  portalContainer?: HTMLElement;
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

interface TintDotProps {
  id: string;
  label: string;
  active: boolean;
  portalContainer?: HTMLElement;
  onSelect: (id: string) => void;
}

function TintDot({ id, label, active, portalContainer, onSelect }: TintDotProps) {
  const handleClick = useCallback(() => onSelect(id), [id, onSelect]);
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          type="button"
          className={`pr-tint-dot pr-tint-${id}`}
          aria-label={label}
          aria-pressed={active}
          onClick={handleClick}
        />
      </Tooltip.Trigger>
      <Tooltip.Portal container={portalContainer}>
        <Tooltip.Content className="pr-tooltip" sideOffset={6}>
          {label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

interface EditorialParaProps {
  paraKey: string;
  lines: ParsedLine[];
  pageAnchor?: number;
  isCaption?: boolean;
  focused: boolean;
  onFocusPara: (key: string) => void;
}

function EditorialPara({
  paraKey,
  lines,
  pageAnchor,
  isCaption,
  focused,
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
    <div className={paraClass} data-page-anchor={pageAnchor} tabIndex={0} onClick={handleClick}>
      {keyedLines.map(({ line, key }) => (
        <p
          key={key}
          className={
            `indent-line indent-depth-${line.indent} indent-role-${line.role}` +
            (line.continuation ? " indent-cont" : "")
          }
        >
          {renderEditorialText(line.text)}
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
  jumpRequest,
  portalContainer,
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
                    pageAnchor={!showPageBreak ? pageAnchor : undefined}
                    isCaption={Boolean(blk.figureLabel)}
                    focused={focusedParaKey === paraKey}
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
              portalContainer={portalContainer}
              onSelect={onChangeTint}
            />
          ))}
        </div>

        <span className="pr-bar-divider" aria-hidden="true" />

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              className="pr-chip-toggle"
              data-action="fold"
              aria-pressed={foldClauses}
              onClick={onToggleFold}
            >
              <IndentIncrease size={13.5} strokeWidth={1.75} />
              <span>Clauses</span>
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalContainer}>
            <Tooltip.Content className="pr-tooltip" sideOffset={8}>
              Indent conditional &amp; contrast clauses (verbatim text)
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              className="pr-chip-toggle"
              data-action="focus"
              aria-pressed={focusMode}
              onClick={onToggleFocus}
            >
              <Eye size={13.5} strokeWidth={1.75} />
              <span>Focus</span>
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalContainer}>
            <Tooltip.Content className="pr-tooltip" sideOffset={8}>
              Softly dim surrounding paragraphs while reading
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <span className="pr-bar-divider" aria-hidden="true" />

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              className="pr-size-btn"
              aria-label="Smaller text"
              onClick={handleSmaller}
            >
              A−
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalContainer}>
            <Tooltip.Content className="pr-tooltip" sideOffset={8}>
              Smaller text
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              className="pr-size-btn"
              aria-label="Larger text"
              onClick={handleLarger}
            >
              A+
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalContainer}>
            <Tooltip.Content className="pr-tooltip" sideOffset={8}>
              Larger text
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </div>
    </div>
  );
}
