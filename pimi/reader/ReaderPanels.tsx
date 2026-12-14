// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  ListTree,
  Minus,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  Type,
  X,
} from "lucide-react";
import type { PaperHighlight, PaperHighlightColor, TocEntry } from "./PdfCanvasViewer.js";
import type { ReaderMode, SpaceCardItem } from "./PaperReaderApp.js";
import { HIGHLIGHT_COLORS } from "./SelectionPopover.js";

export const STATUS_OPTIONS = [
  { value: "__none__", label: "No status", dot: "none" },
  { value: "to-read", label: "To Read", dot: "to-read" },
  { value: "reading", label: "Reading", dot: "reading" },
  { value: "done", label: "Done", dot: "done" },
];

export const SPRING_FAST = { type: "spring" as const, stiffness: 460, damping: 36, mass: 0.7 };
export const SPRING_PANEL = { type: "spring" as const, stiffness: 360, damping: 34, mass: 0.85 };
export const TOC_INITIAL = { width: 0, opacity: 0 };
export const TOC_ANIMATE = { width: 256, opacity: 1 };
export const NOTES_INITIAL = { width: 0, opacity: 0 };
export const NOTES_ANIMATE = { width: 324, opacity: 1 };
export const CHIP_INITIAL = { opacity: 0, scale: 0.88 };
export const CHIP_ANIMATE = { opacity: 1, scale: 1 };
export const CHIP_EXIT = { opacity: 0, scale: 0.85 };
export const CHIP_TRANSITION = { duration: 0.14 };

interface ModeTabItemProps {
  value: ReaderMode;
  label: string;
  active: boolean;
  onSelect: (mode: ReaderMode) => void;
}

function ModeTabIcon({ value }: { value: ReaderMode }) {
  if (value === "original") return <BookOpen size={13} strokeWidth={1.8} />;
  if (value === "split") return <Columns2 size={13} strokeWidth={1.8} />;
  return <FileText size={13} strokeWidth={1.8} />;
}

function ModeTabItem({ value, label, active, onSelect }: ModeTabItemProps) {
  const handleClick = useCallback(() => onSelect(value), [onSelect, value]);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-state={active ? "active" : "inactive"}
      data-reader-mode={value}
      className="pr-mode-tab"
      onClick={handleClick}
    >
      {active && (
        <motion.span layoutId="pr-mode-pill" className="pr-mode-tab-bg" transition={SPRING_FAST} />
      )}
      <span className="pr-mode-tab-content">
        <ModeTabIcon value={value} />
        <span>{label}</span>
      </span>
    </button>
  );
}

interface StatusSelectProps {
  value: string;
  onChange: (status: string) => void;
}

interface StatusOptionRowProps {
  option: (typeof STATUS_OPTIONS)[number];
  selected: boolean;
  onChoose: (value: string) => void;
}

function StatusOptionRow({ option, selected, onChoose }: StatusOptionRowProps) {
  const handleClick = useCallback(() => onChoose(option.value), [onChoose, option.value]);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={selected ? "pr-select-item is-selected" : "pr-select-item"}
      onClick={handleClick}
    >
      <span className={`pr-status-dot pr-status-dot-${option.dot}`} />
      <span>{option.label}</span>
      {selected ? (
        <span className="pr-select-check">
          <Check size={13} strokeWidth={2.2} />
        </span>
      ) : null}
    </button>
  );
}

export function StatusSelect({ value, onChange }: StatusSelectProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const currentMeta = STATUS_OPTIONS.find((opt) => opt.value === value) ?? STATUS_OPTIONS[0];

  const handleToggle = useCallback(() => setOpen((v) => !v), []);
  const handleChoose = useCallback(
    (next: string) => {
      setOpen(false);
      onChange(next === "__none__" ? "" : next);
    },
    [onChange],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="pr-status-wrap">
      <button
        type="button"
        id="pr-status-select"
        className="pr-status-trigger"
        data-state={open ? "open" : "closed"}
        aria-label="Reading status"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleToggle}
      >
        <span className={`pr-status-dot pr-status-dot-${currentMeta.dot}`} />
        <span>{currentMeta.label}</span>
        <span className="pr-select-chevron" aria-hidden="true">
          <ChevronDown size={13.5} strokeWidth={1.85} />
        </span>
      </button>
      {open ? (
        <div
          className="pr-select-content pr-status-menu"
          role="listbox"
          aria-label="Reading status"
        >
          <div className="pr-select-viewport">
            {STATUS_OPTIONS.map((opt) => (
              <StatusOptionRow
                key={opt.value}
                option={opt}
                selected={opt.value === value}
                onChoose={handleChoose}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const APPEARANCE_TINTS = [
  {
    id: "theme",
    label: "Auto",
    dotStyle: { background: "linear-gradient(135deg, #ffffff 50%, #1c1d21 50%)" },
  },
  { id: "paper", label: "Warm", dotStyle: { background: "#fbf7ef" } },
  { id: "sage", label: "Sage", dotStyle: { background: "#eef4ee" } },
  { id: "slate", label: "Mist", dotStyle: { background: "#eef2f7" } },
  { id: "dark", label: "Night", dotStyle: { background: "#1d1f24" } },
];

function AppearanceSwatchButton({
  tint,
  selected,
  onSelect,
}: {
  tint: (typeof APPEARANCE_TINTS)[number];
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const handleClick = useCallback(() => onSelect(tint.id), [onSelect, tint.id]);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={selected ? "pr-appearance-swatch-btn is-active" : "pr-appearance-swatch-btn"}
      onClick={handleClick}
    >
      <span className="pr-appearance-swatch-dot" style={tint.dotStyle} />
      <span className="pr-appearance-swatch-label">{tint.label}</span>
    </button>
  );
}

interface AppearancePopoverProps {
  mode: ReaderMode;
  supportsScannable: boolean;
  paperTint: string;
  fontScale: number;
  focusMode: boolean;
  foldClauses: boolean;
  onChangeTint: (tint: string) => void;
  onChangeScale: (delta: number) => void;
  onToggleFocus: () => void;
  onToggleFold: () => void;
}

function AppearancePopover({
  mode,
  supportsScannable,
  paperTint,
  fontScale,
  focusMode,
  foldClauses,
  onChangeTint,
  onChangeScale,
  onToggleFocus,
  onToggleFold,
}: AppearancePopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const handleToggle = useCallback(() => setOpen((prev) => !prev), []);
  const handleDecrease = useCallback(() => onChangeScale(-0.08), [onChangeScale]);
  const handleIncrease = useCallback(() => onChangeScale(0.08), [onChangeScale]);

  return (
    <div ref={rootRef} className="pr-appearance-wrap">
      <button
        type="button"
        id="pr-appearance-trigger"
        className={
          open ? "pr-header-btn pr-icon-only-btn is-active" : "pr-header-btn pr-icon-only-btn"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Reader appearance"
        title="Appearance & reading options"
        onClick={handleToggle}
      >
        <Type size={14.5} strokeWidth={1.85} />
      </button>

      {open ? (
        <div className="pr-appearance-menu" role="dialog" aria-label="Reader appearance">
          <div className="pr-appearance-section">
            <span className="pr-appearance-heading">Page tone</span>
            <div className="pr-appearance-swatches" role="radiogroup" aria-label="Page tone">
              {APPEARANCE_TINTS.map((tint) => (
                <AppearanceSwatchButton
                  key={tint.id}
                  tint={tint}
                  selected={paperTint === tint.id}
                  onSelect={onChangeTint}
                />
              ))}
            </div>
          </div>

          {supportsScannable && mode !== "original" ? (
            <div className="pr-appearance-section">
              <span className="pr-appearance-heading">Text size</span>
              <div className="pr-appearance-stepper">
                <button
                  type="button"
                  className="pr-appearance-step-btn"
                  aria-label="Decrease text size"
                  onClick={handleDecrease}
                >
                  <Minus size={13} strokeWidth={2} />
                </button>
                <span className="pr-appearance-scale">{Math.round(fontScale * 100)}%</span>
                <button
                  type="button"
                  className="pr-appearance-step-btn"
                  aria-label="Increase text size"
                  onClick={handleIncrease}
                >
                  <Plus size={13} strokeWidth={2} />
                </button>
              </div>
            </div>
          ) : null}

          <div className="pr-appearance-section">
            <span className="pr-appearance-heading">Reading aids</span>
            <div className="pr-appearance-toggles">
              <button
                type="button"
                className={focusMode ? "pr-appearance-toggle is-active" : "pr-appearance-toggle"}
                aria-pressed={focusMode}
                onClick={onToggleFocus}
              >
                <Eye size={13.5} strokeWidth={1.8} />
                <span>Focus spotlight</span>
              </button>
              {supportsScannable && mode !== "original" ? (
                <button
                  type="button"
                  className={
                    foldClauses ? "pr-appearance-toggle is-active" : "pr-appearance-toggle"
                  }
                  aria-pressed={foldClauses}
                  onClick={onToggleFold}
                >
                  <ListTree size={13.5} strokeWidth={1.8} />
                  <span>Clause breaks</span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface TopbarQuickActionsProps {
  url?: string;
  copied: boolean;
  onCopy: () => void;
  onOpenExternal?: (url: string) => void;
  onRemove: () => void;
}

function TopbarQuickActions({
  url,
  copied,
  onCopy,
  onOpenExternal,
  onRemove,
}: TopbarQuickActionsProps) {
  const handleOpenExternal = useCallback(() => {
    if (!url) return;
    if (onOpenExternal) onOpenExternal(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  }, [onOpenExternal, url]);

  return (
    <div className="pr-quick-actions">
      <button
        type="button"
        id="pr-copy"
        className="pr-header-btn pr-icon-only-btn"
        aria-label={copied ? "Reference copied" : "Copy reference"}
        title={copied ? "Copied!" : "Copy space reference"}
        onClick={onCopy}
      >
        {copied ? <Check size={14.5} strokeWidth={2.2} /> : <Copy size={14.5} strokeWidth={1.75} />}
      </button>

      {url ? (
        <button
          type="button"
          id="pr-open-source"
          className="pr-header-btn pr-icon-only-btn"
          data-space-url={url}
          aria-label="Open original source"
          title="Open original source"
          onClick={handleOpenExternal}
        >
          <ExternalLink size={14.5} strokeWidth={1.75} />
        </button>
      ) : null}

      <button
        type="button"
        id="pr-remove"
        className="pr-header-btn pr-icon-only-btn"
        aria-label="Remove item"
        title="Remove from Spaces"
        onClick={onRemove}
      >
        <Trash2 size={14.5} strokeWidth={1.75} />
      </button>
    </div>
  );
}

interface ReaderTopbarProps {
  titleDraft: string;
  metaText: string;
  url?: string;
  copied: boolean;
  showTocToggle: boolean;
  tocOpen: boolean;
  supportsScannable: boolean;
  showSplitTab: boolean;
  mode: ReaderMode;
  statusValue: string;
  paperTint: string;
  fontScale: number;
  focusMode: boolean;
  foldClauses: boolean;
  askDrawerOpen: boolean;
  notesDrawerOpen: boolean;
  hasNote: boolean;
  highlightCount: number;
  onToggleToc: () => void;
  onTitleChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTitleBlur: () => void;
  onTitleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onModeSwitch: (next: ReaderMode) => void;
  onStatusChange: (status: string) => void;
  onChangeTint: (tint: string) => void;
  onChangeScale: (delta: number) => void;
  onToggleFocus: () => void;
  onToggleFold: () => void;
  onToggleNotes: () => void;
  onAskPaper: () => void;
  onCopy: () => void;
  onOpenExternal?: (url: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function ReaderTopbar({
  titleDraft,
  metaText,
  url,
  copied,
  showTocToggle,
  tocOpen,
  supportsScannable,
  showSplitTab,
  mode,
  statusValue,
  paperTint,
  fontScale,
  focusMode,
  foldClauses,
  askDrawerOpen,
  notesDrawerOpen,
  hasNote,
  highlightCount,
  onToggleToc,
  onTitleChange,
  onTitleBlur,
  onTitleKeyDown,
  onModeSwitch,
  onStatusChange,
  onChangeTint,
  onChangeScale,
  onToggleFocus,
  onToggleFold,
  onToggleNotes,
  onAskPaper,
  onCopy,
  onOpenExternal,
  onRemove,
  onClose,
}: ReaderTopbarProps) {
  return (
    <header className="pr-topbar">
      <div className="pr-topbar-left">
        <button
          type="button"
          id="pr-close"
          className="pr-header-btn pr-back-btn"
          aria-label="Back to Spaces"
          title="Back to Spaces (Esc)"
          onClick={onClose}
        >
          <ArrowLeft size={15} strokeWidth={1.85} />
          <span className="pr-btn-label">Spaces</span>
        </button>

        {showTocToggle && (
          <button
            type="button"
            id="pr-toggle-toc"
            className={
              tocOpen
                ? "pr-header-btn pr-icon-only-btn is-active"
                : "pr-header-btn pr-icon-only-btn"
            }
            aria-label="Toggle table of contents"
            aria-pressed={tocOpen}
            title={tocOpen ? "Hide contents" : "Show contents"}
            onClick={onToggleToc}
          >
            <PanelLeft size={15} strokeWidth={1.75} />
          </button>
        )}

        <div className="pr-title-stack">
          <input
            id="pr-title-input"
            className="pr-title-input"
            type="text"
            aria-label="Title"
            value={titleDraft}
            placeholder="Untitled item"
            onChange={onTitleChange}
            onBlur={onTitleBlur}
            onKeyDown={onTitleKeyDown}
          />
          {metaText ? <span className="pr-meta-text">{metaText}</span> : null}
        </div>
      </div>

      <div className="pr-topbar-right">
        {supportsScannable && (
          <div className="pr-mode-tabs" role="tablist" aria-label="Reading mode">
            <ModeTabItem
              value="original"
              label="Original"
              active={mode === "original"}
              onSelect={onModeSwitch}
            />
            {showSplitTab && (
              <ModeTabItem
                value="split"
                label="Split"
                active={mode === "split"}
                onSelect={onModeSwitch}
              />
            )}
            <ModeTabItem
              value="scannable"
              label="Reader"
              active={mode === "scannable"}
              onSelect={onModeSwitch}
            />
          </div>
        )}

        <AppearancePopover
          mode={mode}
          supportsScannable={supportsScannable}
          paperTint={paperTint}
          fontScale={fontScale}
          focusMode={focusMode}
          foldClauses={foldClauses}
          onChangeTint={onChangeTint}
          onChangeScale={onChangeScale}
          onToggleFocus={onToggleFocus}
          onToggleFold={onToggleFold}
        />

        <StatusSelect value={statusValue} onChange={onStatusChange} />

        <button
          type="button"
          id="pr-ask-agent"
          className={
            askDrawerOpen ? "pr-header-btn pr-ask-btn is-active" : "pr-header-btn pr-ask-btn"
          }
          aria-pressed={askDrawerOpen}
          title="Ask Pimi about this paper"
          onClick={onAskPaper}
        >
          <Sparkles size={14} strokeWidth={1.85} />
          <span className="pr-btn-label">Ask</span>
        </button>

        <button
          type="button"
          id="pr-toggle-notes"
          className={
            notesDrawerOpen ? "pr-header-btn pr-notes-btn is-active" : "pr-header-btn pr-notes-btn"
          }
          aria-pressed={notesDrawerOpen}
          title={
            notesDrawerOpen ? "Hide notes, highlights & tags" : "Show notes, highlights & tags"
          }
          onClick={onToggleNotes}
        >
          <PanelRight size={14.5} strokeWidth={1.75} />
          <span className="pr-btn-label">Notes</span>
          {(hasNote || highlightCount > 0) && <span className="pr-notes-pip" />}
        </button>

        <TopbarQuickActions
          url={url}
          copied={copied}
          onCopy={onCopy}
          onOpenExternal={onOpenExternal}
          onRemove={onRemove}
        />
      </div>
    </header>
  );
}

interface TocRowProps {
  entry: TocEntry;
  isActive: boolean;
  onSelect: (entry: TocEntry) => void;
}

function TocRow({ entry, isActive, onSelect }: TocRowProps) {
  const handleClick = useCallback(() => onSelect(entry), [entry, onSelect]);
  return (
    <button
      type="button"
      className={`pr-toc-item pr-toc-lvl-${entry.level}${isActive ? " is-active" : ""}`}
      onClick={handleClick}
    >
      {isActive && (
        <motion.span
          layoutId="pr-toc-active"
          className="pr-toc-active-bar"
          transition={SPRING_FAST}
        />
      )}
      <span className="pr-toc-title">{entry.title}</span>
      {entry.pageNumber ? <span className="pr-toc-page">{entry.pageNumber}</span> : null}
    </button>
  );
}

interface TocSidebarProps {
  open: boolean;
  totalCount: number;
  entries: TocEntry[];
  activeTocId: string;
  tocQuery: string;
  paperLoading: boolean;
  onQueryChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSelect: (entry: TocEntry) => void;
  onClose?: () => void;
}

export function TocSidebar({
  open,
  totalCount,
  entries,
  activeTocId,
  tocQuery,
  paperLoading,
  onQueryChange,
  onSelect,
  onClose,
}: TocSidebarProps) {
  if (!open) return null;
  return (
    <aside className="pr-toc-rail" aria-label="Table of contents">
      <div className="pr-toc-inner">
        <div className="pr-toc-head">
          <span className="pr-drawer-label">
            <ListTree size={13.5} strokeWidth={1.8} />
            <span>Contents</span>
          </span>
          <div className="pr-toc-head-actions">
            {totalCount > 0 && <span className="pr-toc-count">{totalCount}</span>}
            {onClose ? (
              <button
                type="button"
                className="pr-icon-btn pr-toc-close-btn"
                aria-label="Close contents"
                title="Hide contents"
                onClick={onClose}
              >
                <X size={13} strokeWidth={1.8} />
              </button>
            ) : null}
          </div>
        </div>

        {totalCount > 10 && (
          <div className="pr-toc-search">
            <Search size={13} strokeWidth={1.8} />
            <input
              type="search"
              value={tocQuery}
              placeholder="Filter sections…"
              aria-label="Filter table of contents"
              onChange={onQueryChange}
            />
          </div>
        )}

        <nav className="pr-toc-list">
          {entries.length === 0 ? (
            <p className="pr-toc-empty">
              {paperLoading ? "Detecting sections…" : "No sections found"}
            </p>
          ) : (
            entries.map((entry) => (
              <TocRow
                key={entry.id}
                entry={entry}
                isActive={entry.id === activeTocId}
                onSelect={onSelect}
              />
            ))
          )}
        </nav>
      </div>
    </aside>
  );
}

interface TagChipProps {
  tag: string;
  onRemove: (tag: string) => void;
}

function TagChip({ tag, onRemove }: TagChipProps) {
  const handleRemove = useCallback(() => onRemove(tag), [tag, onRemove]);
  return (
    <motion.span
      layout
      initial={CHIP_INITIAL}
      animate={CHIP_ANIMATE}
      exit={CHIP_EXIT}
      transition={CHIP_TRANSITION}
      className="pr-tag-chip"
    >
      <span>#{tag}</span>
      <button
        type="button"
        className="pr-tag-remove"
        aria-label={`Remove tag ${tag}`}
        onClick={handleRemove}
      >
        <X size={11.5} strokeWidth={2.2} />
      </button>
    </motion.span>
  );
}

type AnnotationFilter = "all" | "notes" | PaperHighlightColor;

function formatAnnotationsMarkdown(highlights: PaperHighlight[]): string {
  const sorted = [...highlights].sort((a, b) => (a.pageNumber ?? 9999) - (b.pageNumber ?? 9999));
  const byPage = new Map<string, PaperHighlight[]>();
  for (const hl of sorted) {
    const key = hl.pageNumber ? `Page ${hl.pageNumber}` : "General";
    const list = byPage.get(key) ?? [];
    list.push(hl);
    byPage.set(key, list);
  }
  const sections: string[] = [];
  for (const [pageLabel, list] of byPage.entries()) {
    const lines: string[] = [`### ${pageLabel}`];
    for (const hl of list) {
      lines.push(`> ${hl.quote}`);
      if (hl.note?.trim()) lines.push(`\n${hl.note.trim()}`);
      lines.push("");
    }
    sections.push(lines.join("\n").trimEnd());
  }
  return sections.join("\n\n");
}

interface HighlightCardProps {
  highlight: PaperHighlight;
  onJump: (highlight: PaperHighlight) => void;
  onAsk: (highlight: PaperHighlight) => void;
  onUpdate: (id: string, patch: Partial<Pick<PaperHighlight, "color" | "style" | "note">>) => void;
  onRemove: (id: string) => void;
}

function HighlightCard({ highlight, onJump, onAsk, onUpdate, onRemove }: HighlightCardProps) {
  const [editingNote, setEditingNote] = useState(false);
  const [draft, setDraft] = useState(highlight.note ?? "");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (document.activeElement !== textareaRef.current) {
      setDraft(highlight.note ?? "");
    }
  }, [highlight.note]);

  useEffect(() => {
    if (editingNote) {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    }
  }, [editingNote]);

  const handleJump = useCallback(() => onJump(highlight), [highlight, onJump]);
  const handleAsk = useCallback(() => onAsk(highlight), [highlight, onAsk]);
  const handleRemove = useCallback(() => onRemove(highlight.id), [highlight.id, onRemove]);
  const handleOpenNote = useCallback(() => setEditingNote(true), []);
  const handleCloseNote = useCallback(() => setEditingNote(false), []);
  const handleNoteChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      setDraft(val);
      onUpdate(highlight.id, { note: val });
    },
    [highlight.id, onUpdate],
  );
  const handleNoteKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      setEditingNote(false);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setEditingNote(false);
    }
  }, []);

  const hasNote = Boolean(draft.trim());
  const isUnderline = highlight.style === "underline";
  let noteRegion: React.ReactNode = null;
  if (editingNote) {
    noteRegion = (
      <div className="pr-hl-note-editor">
        <textarea
          ref={textareaRef}
          className="pr-hl-note-input"
          value={draft}
          rows={3}
          placeholder="Write a note on this highlight…"
          onChange={handleNoteChange}
          onBlur={handleCloseNote}
          onKeyDown={handleNoteKeyDown}
        />
      </div>
    );
  } else if (hasNote) {
    noteRegion = (
      <button
        type="button"
        className="pr-hl-note-body"
        title="Click to edit note"
        onClick={handleOpenNote}
      >
        <StickyNote size={11.5} strokeWidth={1.9} />
        <span>{draft.trim()}</span>
      </button>
    );
  }

  return (
    <div
      className={`pr-hl-card pr-hl-card-${highlight.color}${isUnderline ? " is-underline" : ""}`}
    >
      <button
        type="button"
        className="pr-hl-quote"
        title={highlight.pageNumber ? `Jump to page ${highlight.pageNumber}` : "Jump to highlight"}
        onClick={handleJump}
      >
        {highlight.quote}
      </button>

      {noteRegion}

      <div className="pr-hl-meta">
        <button
          type="button"
          className="pr-hl-page"
          title={highlight.pageNumber ? `Jump to page ${highlight.pageNumber}` : undefined}
          onClick={handleJump}
        >
          {highlight.pageNumber ? `p. ${highlight.pageNumber}` : "Note"}
        </button>
        <div className="pr-hl-actions">
          {!editingNote && !hasNote ? (
            <button
              type="button"
              className="pr-hl-action-btn"
              title="Attach a note to this highlight"
              onClick={handleOpenNote}
            >
              <StickyNote size={11.5} strokeWidth={1.85} />
              <span>Note</span>
            </button>
          ) : null}
          <button
            type="button"
            className="pr-hl-action-btn pr-hl-ask"
            title="Ask Pimi agent about this highlight"
            onClick={handleAsk}
          >
            <Sparkles size={11.5} strokeWidth={1.9} />
            <span>Ask</span>
          </button>
          <button
            type="button"
            className="pr-hl-action-btn"
            aria-label="Delete highlight"
            title="Delete highlight"
            onClick={handleRemove}
          >
            <Trash2 size={11.5} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </div>
  );
}

function ColorFilterDot({
  id,
  label,
  active,
  onToggle,
}: {
  id: PaperHighlightColor;
  label: string;
  active: boolean;
  onToggle: (id: PaperHighlightColor) => void;
}) {
  const handleClick = useCallback(() => onToggle(id), [id, onToggle]);
  return (
    <button
      type="button"
      className={`pr-sel-dot pr-sel-dot-${id} pr-hl-filter-dot${active ? " is-active" : ""}`}
      aria-label={`Filter ${label}`}
      title={`Filter ${label}`}
      onClick={handleClick}
    />
  );
}

function AnnotationFilterBar({
  filter,
  notedCount,
  onSetAll,
  onSetNotes,
  onToggleColor,
}: {
  filter: AnnotationFilter;
  notedCount: number;
  onSetAll: () => void;
  onSetNotes: () => void;
  onToggleColor: (id: PaperHighlightColor) => void;
}) {
  return (
    <div className="pr-hl-filter-bar" role="group" aria-label="Filter annotations">
      <button
        type="button"
        className={filter === "all" ? "pr-hl-filter-pill is-active" : "pr-hl-filter-pill"}
        onClick={onSetAll}
      >
        All
      </button>
      <button
        type="button"
        className={filter === "notes" ? "pr-hl-filter-pill is-active" : "pr-hl-filter-pill"}
        onClick={onSetNotes}
      >
        Notes{notedCount ? ` (${notedCount})` : ""}
      </button>
      <div className="pr-hl-filter-dots">
        {HIGHLIGHT_COLORS.map((c) => (
          <ColorFilterDot
            key={c.id}
            id={c.id}
            label={c.label}
            active={filter === c.id}
            onToggle={onToggleColor}
          />
        ))}
      </div>
    </div>
  );
}

interface NotesDrawerProps {
  open: boolean;
  tags: string[];
  tagDraft: string;
  autoTagging: boolean;
  highlights: PaperHighlight[];
  noteDraft: string;
  noteSaveState: string;
  onAutoTag: () => void;
  onRemoveTag: (tag: string) => void;
  onTagChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTagKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onJumpHighlight: (highlight: PaperHighlight) => void;
  onAskHighlight: (highlight: PaperHighlight) => void;
  onUpdateHighlight: (
    id: string,
    patch: Partial<Pick<PaperHighlight, "color" | "style" | "note">>,
  ) => void;
  onRemoveHighlight: (id: string) => void;
  onNoteChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
}

export function NotesDrawer({
  open,
  tags,
  tagDraft,
  autoTagging,
  highlights,
  noteDraft,
  noteSaveState,
  onAutoTag,
  onRemoveTag,
  onTagChange,
  onTagKeyDown,
  onJumpHighlight,
  onAskHighlight,
  onUpdateHighlight,
  onRemoveHighlight,
  onNoteChange,
}: NotesDrawerProps) {
  const [filter, setFilter] = useState<AnnotationFilter>("all");
  const [query, setQuery] = useState("");
  const [exported, setExported] = useState(false);

  const filteredHighlights = useMemo(() => {
    const q = query.trim().toLowerCase();
    return highlights.filter((hl) => {
      if (filter === "notes" && !hl.note?.trim()) return false;
      if (filter !== "all" && filter !== "notes" && hl.color !== filter) return false;
      if (q) {
        const hay = `${hl.quote} ${hl.note ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [filter, highlights, query]);

  const notedCount = useMemo(
    () => highlights.filter((hl) => Boolean(hl.note?.trim())).length,
    [highlights],
  );

  const handleExportMarkdown = useCallback(() => {
    if (!highlights.length) return;
    const md = formatAnnotationsMarkdown(highlights);
    void (async () => {
      try {
        await navigator.clipboard?.writeText(md);
        setExported(true);
        window.setTimeout(() => setExported(false), 1500);
      } catch {
        // Ignore clipboard errors.
      }
    })();
  }, [highlights]);

  const handleSetAll = useCallback(() => setFilter("all"), []);
  const handleSetNotes = useCallback(() => setFilter("notes"), []);
  const handleToggleColor = useCallback(
    (id: PaperHighlightColor) => setFilter((prev) => (prev === id ? "all" : id)),
    [],
  );

  const handleQueryChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value),
    [],
  );

  if (!open) return null;
  return (
    <aside className="pr-notes-drawer" aria-label="Notes and highlights">
      <div className="pr-notes-inner">
        <div className="pr-drawer-section">
          <div className="pr-drawer-head">
            <span className="pr-drawer-label">
              Highlights &amp; Notes {highlights.length ? `(${highlights.length})` : ""}
            </span>
            {highlights.length > 0 ? (
              <button
                type="button"
                className="pr-autotag-btn"
                title="Copy all highlights & notes as Markdown"
                onClick={handleExportMarkdown}
              >
                {exported ? (
                  <Check size={12.5} strokeWidth={2.2} />
                ) : (
                  <Copy size={12.5} strokeWidth={1.8} />
                )}
                <span>{exported ? "Copied" : "Export MD"}</span>
              </button>
            ) : null}
          </div>

          {highlights.length > 0 ? (
            <>
              <AnnotationFilterBar
                filter={filter}
                notedCount={notedCount}
                onSetAll={handleSetAll}
                onSetNotes={handleSetNotes}
                onToggleColor={handleToggleColor}
              />

              {highlights.length >= 4 ? (
                <div className="pr-toc-search">
                  <Search size={12.5} strokeWidth={1.8} />
                  <input
                    type="search"
                    value={query}
                    placeholder="Search highlights & notes…"
                    aria-label="Search highlights and notes"
                    onChange={handleQueryChange}
                  />
                </div>
              ) : null}

              <div className="pr-hl-list">
                {filteredHighlights.length > 0 ? (
                  filteredHighlights.map((hl) => (
                    <HighlightCard
                      key={hl.id}
                      highlight={hl}
                      onJump={onJumpHighlight}
                      onAsk={onAskHighlight}
                      onUpdate={onUpdateHighlight}
                      onRemove={onRemoveHighlight}
                    />
                  ))
                ) : (
                  <p className="pr-hl-empty">No matching highlights or notes.</p>
                )}
              </div>
            </>
          ) : (
            <p className="pr-hl-empty">
              Select any text in the PDF to highlight (1–5), underline (U), attach a note (N), or
              ask the agent.
            </p>
          )}
        </div>

        <div className="pr-drawer-divider" />

        <div className="pr-drawer-section pr-drawer-notes">
          <div className="pr-drawer-head">
            <span className="pr-drawer-label">Paper Scratchpad</span>
            <span className="pr-save-state">{noteSaveState}</span>
          </div>
          <textarea
            id="pr-note-input"
            className="pr-textarea"
            value={noteDraft}
            placeholder="Overall summary, takeaways, or follow-ups for this paper…"
            onChange={onNoteChange}
          />
        </div>

        <div className="pr-drawer-divider" />

        <div className="pr-drawer-section">
          <div className="pr-drawer-head">
            <span className="pr-drawer-label">Tags</span>
            <button
              type="button"
              id="pr-autotag"
              className="pr-autotag-btn"
              disabled={autoTagging}
              onClick={onAutoTag}
            >
              <Sparkles
                size={13}
                strokeWidth={1.85}
                className={autoTagging ? "pr-spin" : undefined}
              />
              <span>{autoTagging ? "Tagging…" : "Auto-tag"}</span>
            </button>
          </div>

          <div className="pr-tags-list">
            <AnimatePresence initial={false}>
              {tags.map((tag) => (
                <TagChip key={tag} tag={tag} onRemove={onRemoveTag} />
              ))}
            </AnimatePresence>
          </div>

          <input
            id="pr-tag-input"
            type="text"
            className="pr-input"
            value={tagDraft}
            placeholder="Add tag & press Enter…"
            aria-label="Add tag"
            onChange={onTagChange}
            onKeyDown={onTagKeyDown}
          />
        </div>
      </div>
    </aside>
  );
}

interface NonPdfOriginalProps {
  item: SpaceCardItem;
  displayTitle: string;
  arxivUrl: string | null;
  onOpenExternal?: (url: string) => void;
}

export function NonPdfOriginal({
  item,
  displayTitle,
  arxivUrl,
  onOpenExternal,
}: NonPdfOriginalProps) {
  const handleOpenExternal = useCallback(() => {
    if (!item.url) return;
    if (onOpenExternal) onOpenExternal(item.url);
    else window.open(item.url, "_blank", "noopener,noreferrer");
  }, [item.url, onOpenExternal]);

  if (arxivUrl) {
    return (
      <iframe
        className="pr-arxiv-frame"
        src={arxivUrl}
        title={displayTitle}
        sandbox="allow-scripts allow-popups"
        referrerPolicy="no-referrer"
      />
    );
  }
  if (item.kind === "note") {
    return <div className="pr-note-doc">{item.text || ""}</div>;
  }
  return (
    <div className="pr-link-doc">
      <h2 className="pr-link-doc-title">{displayTitle}</h2>
      {item.url ? (
        <button
          type="button"
          className="pr-link-doc-url"
          data-space-url={item.url}
          onClick={handleOpenExternal}
        >
          <span>{item.url}</span>
          <ExternalLink size={13} strokeWidth={1.75} />
        </button>
      ) : null}
      {item.excerpt ? <p className="pr-link-doc-excerpt">{item.excerpt}</p> : null}
    </div>
  );
}
