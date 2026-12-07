// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  ExternalLink,
  FileText,
  ListTree,
  PanelLeft,
  PanelRight,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { PaperHighlight, TocEntry } from "./PdfCanvasViewer.js";
import type { ReaderMode, SpaceCardItem } from "./PaperReaderApp.js";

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
export const NOTES_ANIMATE = { width: 300, opacity: 1 };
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

interface TopbarQuickActionsProps {
  url?: string;
  copied: boolean;
  onCopy: () => void;
  onRemove: () => void;
}

function TopbarQuickActions({ url, copied, onCopy, onRemove }: TopbarQuickActionsProps) {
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
        <a
          className="pr-header-btn pr-icon-only-btn"
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open original source"
          title="Open original source"
        >
          <ExternalLink size={14.5} strokeWidth={1.75} />
        </a>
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
  notesDrawerOpen: boolean;
  hasNote: boolean;
  highlightCount: number;
  onToggleToc: () => void;
  onTitleChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTitleBlur: () => void;
  onTitleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onModeSwitch: (next: ReaderMode) => void;
  onStatusChange: (status: string) => void;
  onToggleNotes: () => void;
  onAskPaper: () => void;
  onCopy: () => void;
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
  notesDrawerOpen,
  hasNote,
  highlightCount,
  onToggleToc,
  onTitleChange,
  onTitleBlur,
  onTitleKeyDown,
  onModeSwitch,
  onStatusChange,
  onToggleNotes,
  onAskPaper,
  onCopy,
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
          <span>Spaces</span>
        </button>

        {showTocToggle && (
          <button
            type="button"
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

        <StatusSelect value={statusValue} onChange={onStatusChange} />

        <button
          type="button"
          id="pr-ask-agent"
          className="pr-header-btn pr-ask-btn"
          title="Ask Pimi agent about this paper"
          onClick={onAskPaper}
        >
          <Sparkles size={14} strokeWidth={1.85} />
          <span>Ask</span>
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
          <span>Notes</span>
          {(hasNote || highlightCount > 0) && <span className="pr-notes-pip" />}
        </button>

        <TopbarQuickActions url={url} copied={copied} onCopy={onCopy} onRemove={onRemove} />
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
}: TocSidebarProps) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          key="toc-rail"
          className="pr-toc-rail"
          aria-label="Table of contents"
          initial={TOC_INITIAL}
          animate={TOC_ANIMATE}
          exit={TOC_INITIAL}
          transition={SPRING_PANEL}
        >
          <div className="pr-toc-inner">
            <div className="pr-toc-head">
              <span className="pr-drawer-label">
                <ListTree size={13.5} strokeWidth={1.8} />
                <span>Contents</span>
              </span>
              {totalCount > 0 && <span className="pr-toc-count">{totalCount}</span>}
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
        </motion.aside>
      )}
    </AnimatePresence>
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

interface HighlightCardProps {
  highlight: PaperHighlight;
  onJump: (highlight: PaperHighlight) => void;
  onAsk: (highlight: PaperHighlight) => void;
  onRemove: (id: string) => void;
}

function HighlightCard({ highlight, onJump, onAsk, onRemove }: HighlightCardProps) {
  const handleJump = useCallback(() => onJump(highlight), [highlight, onJump]);
  const handleAsk = useCallback(() => onAsk(highlight), [highlight, onAsk]);
  const handleRemove = useCallback(() => onRemove(highlight.id), [highlight.id, onRemove]);
  return (
    <div className={`pr-hl-card pr-hl-card-${highlight.color}`}>
      <button
        type="button"
        className="pr-hl-quote"
        title={highlight.pageNumber ? `Jump to page ${highlight.pageNumber}` : "Jump to highlight"}
        onClick={handleJump}
      >
        {highlight.quote}
      </button>
      <div className="pr-hl-meta">
        <span className="pr-hl-page">
          {highlight.pageNumber ? `p. ${highlight.pageNumber}` : "Highlight"}
        </span>
        <div className="pr-hl-actions">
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
  onRemoveHighlight,
  onNoteChange,
}: NotesDrawerProps) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          key="notes-drawer"
          className="pr-notes-drawer"
          aria-label="Notes and tags"
          initial={NOTES_INITIAL}
          animate={NOTES_ANIMATE}
          exit={NOTES_INITIAL}
          transition={SPRING_PANEL}
        >
          <div className="pr-notes-inner">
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

            <div className="pr-drawer-divider" />

            <div className="pr-drawer-section">
              <div className="pr-drawer-head">
                <span className="pr-drawer-label">Highlights</span>
                <span className="pr-save-state">{highlights.length || ""}</span>
              </div>
              {highlights.length ? (
                <div className="pr-hl-list">
                  {highlights.map((hl) => (
                    <HighlightCard
                      key={hl.id}
                      highlight={hl}
                      onJump={onJumpHighlight}
                      onAsk={onAskHighlight}
                      onRemove={onRemoveHighlight}
                    />
                  ))}
                </div>
              ) : (
                <p className="pr-hl-empty">
                  Select any text in the paper to highlight it or ask the agent.
                </p>
              )}
            </div>

            <div className="pr-drawer-divider" />

            <div className="pr-drawer-section pr-drawer-notes">
              <div className="pr-drawer-head">
                <span className="pr-drawer-label">Notes</span>
                <span className="pr-save-state">{noteSaveState}</span>
              </div>
              <textarea
                id="pr-note-input"
                className="pr-textarea"
                value={noteDraft}
                placeholder="Jot takeaways, questions, or follow-ups for this paper…"
                onChange={onNoteChange}
              />
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

interface NonPdfOriginalProps {
  item: SpaceCardItem;
  displayTitle: string;
  arxivUrl: string | null;
}

export function NonPdfOriginal({ item, displayTitle, arxivUrl }: NonPdfOriginalProps) {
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
        <a className="pr-link-doc-url" href={item.url} target="_blank" rel="noreferrer">
          <span>{item.url}</span>
          <ExternalLink size={13} strokeWidth={1.75} />
        </a>
      ) : null}
      {item.excerpt ? <p className="pr-link-doc-excerpt">{item.excerpt}</p> : null}
    </div>
  );
}
