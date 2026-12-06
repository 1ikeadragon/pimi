// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback } from "react";
import * as Select from "@radix-ui/react-select";
import * as Tabs from "@radix-ui/react-tabs";
import * as Tooltip from "@radix-ui/react-tooltip";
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
import type { TocEntry } from "./PdfCanvasViewer.js";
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
}

function ModeTabIcon({ value }: { value: ReaderMode }) {
  if (value === "original") return <BookOpen size={13} strokeWidth={1.8} />;
  if (value === "split") return <Columns2 size={13} strokeWidth={1.8} />;
  return <FileText size={13} strokeWidth={1.8} />;
}

function ModeTabItem({ value, label, active }: ModeTabItemProps) {
  return (
    <Tabs.Trigger value={value} data-reader-mode={value} className="pr-mode-tab">
      {active && (
        <motion.span layoutId="pr-mode-pill" className="pr-mode-tab-bg" transition={SPRING_FAST} />
      )}
      <span className="pr-mode-tab-content">
        <ModeTabIcon value={value} />
        <span>{label}</span>
      </span>
    </Tabs.Trigger>
  );
}

interface StatusSelectProps {
  value: string;
  portalTarget?: HTMLElement;
  onChange: (status: string) => void;
}

export function StatusSelect({ value, portalTarget, onChange }: StatusSelectProps) {
  const currentMeta = STATUS_OPTIONS.find((opt) => opt.value === value) ?? STATUS_OPTIONS[0];
  const handleValueChange = useCallback(
    (next: string) => {
      onChange(next === "__none__" ? "" : next);
    },
    [onChange],
  );

  return (
    <Select.Root value={value} onValueChange={handleValueChange}>
      <Select.Trigger
        id="pr-status-select"
        className="pr-status-trigger"
        aria-label="Reading status"
      >
        <span className={`pr-status-dot pr-status-dot-${currentMeta.dot}`} />
        <Select.Value>{currentMeta.label}</Select.Value>
        <Select.Icon className="pr-select-chevron">
          <ChevronDown size={13.5} strokeWidth={1.85} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal container={portalTarget}>
        <Select.Content className="pr-select-content" position="popper" sideOffset={6} align="end">
          <Select.Viewport className="pr-select-viewport">
            {STATUS_OPTIONS.map((opt) => (
              <Select.Item key={opt.value} value={opt.value} className="pr-select-item">
                <span className={`pr-status-dot pr-status-dot-${opt.dot}`} />
                <Select.ItemText>{opt.label}</Select.ItemText>
                <Select.ItemIndicator className="pr-select-check">
                  <Check size={13} strokeWidth={2.2} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

interface TopbarQuickActionsProps {
  url?: string;
  copied: boolean;
  portalTarget?: HTMLElement;
  onCopy: () => void;
  onRemove: () => void;
}

function TopbarQuickActions({
  url,
  copied,
  portalTarget,
  onCopy,
  onRemove,
}: TopbarQuickActionsProps) {
  return (
    <div className="pr-quick-actions">
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            id="pr-copy"
            className="pr-header-btn pr-icon-only-btn"
            aria-label={copied ? "Reference copied" : "Copy reference"}
            onClick={onCopy}
          >
            {copied ? (
              <Check size={14.5} strokeWidth={2.2} />
            ) : (
              <Copy size={14.5} strokeWidth={1.75} />
            )}
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal container={portalTarget}>
          <Tooltip.Content className="pr-tooltip" sideOffset={6}>
            {copied ? "Copied!" : "Copy space reference"}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>

      {url ? (
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <a
              className="pr-header-btn pr-icon-only-btn"
              href={url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open original source"
            >
              <ExternalLink size={14.5} strokeWidth={1.75} />
            </a>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalTarget}>
            <Tooltip.Content className="pr-tooltip" sideOffset={6}>
              Open original source
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      ) : null}

      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            id="pr-remove"
            className="pr-header-btn pr-icon-only-btn"
            aria-label="Remove item"
            onClick={onRemove}
          >
            <Trash2 size={14.5} strokeWidth={1.75} />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal container={portalTarget}>
          <Tooltip.Content className="pr-tooltip" sideOffset={6}>
            Remove from Spaces
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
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
  portalTarget?: HTMLElement;
  onToggleToc: () => void;
  onTitleChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTitleBlur: () => void;
  onTitleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onModeSwitch: (next: string) => void;
  onStatusChange: (status: string) => void;
  onToggleNotes: () => void;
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
  portalTarget,
  onToggleToc,
  onTitleChange,
  onTitleBlur,
  onTitleKeyDown,
  onModeSwitch,
  onStatusChange,
  onToggleNotes,
  onCopy,
  onRemove,
  onClose,
}: ReaderTopbarProps) {
  return (
    <header className="pr-topbar">
      <div className="pr-topbar-left">
        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              id="pr-close"
              className="pr-header-btn pr-back-btn"
              aria-label="Back to Spaces"
              onClick={onClose}
            >
              <ArrowLeft size={15} strokeWidth={1.85} />
              <span>Spaces</span>
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalTarget}>
            <Tooltip.Content className="pr-tooltip" sideOffset={6}>
              Back to Spaces (Esc)
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        {showTocToggle && (
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                className={
                  tocOpen
                    ? "pr-header-btn pr-icon-only-btn is-active"
                    : "pr-header-btn pr-icon-only-btn"
                }
                aria-label="Toggle table of contents"
                aria-pressed={tocOpen}
                onClick={onToggleToc}
              >
                <PanelLeft size={15} strokeWidth={1.75} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal container={portalTarget}>
              <Tooltip.Content className="pr-tooltip" sideOffset={6}>
                {tocOpen ? "Hide contents" : "Show contents"}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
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
          <Tabs.Root value={mode} onValueChange={onModeSwitch}>
            <Tabs.List className="pr-mode-tabs" aria-label="Reading mode">
              <ModeTabItem value="original" label="Original" active={mode === "original"} />
              {showSplitTab && (
                <ModeTabItem value="split" label="Split" active={mode === "split"} />
              )}
              <ModeTabItem value="scannable" label="Reader" active={mode === "scannable"} />
            </Tabs.List>
          </Tabs.Root>
        )}

        <StatusSelect value={statusValue} portalTarget={portalTarget} onChange={onStatusChange} />

        <Tooltip.Root>
          <Tooltip.Trigger asChild>
            <button
              type="button"
              id="pr-toggle-notes"
              className={
                notesDrawerOpen
                  ? "pr-header-btn pr-notes-btn is-active"
                  : "pr-header-btn pr-notes-btn"
              }
              aria-pressed={notesDrawerOpen}
              onClick={onToggleNotes}
            >
              <PanelRight size={14.5} strokeWidth={1.75} />
              <span>Notes</span>
              {hasNote && <span className="pr-notes-pip" />}
            </button>
          </Tooltip.Trigger>
          <Tooltip.Portal container={portalTarget}>
            <Tooltip.Content className="pr-tooltip" sideOffset={6}>
              {notesDrawerOpen ? "Hide notes & tags" : "Show notes & tags"}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>

        <TopbarQuickActions
          url={url}
          copied={copied}
          portalTarget={portalTarget}
          onCopy={onCopy}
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

interface NotesDrawerProps {
  open: boolean;
  tags: string[];
  tagDraft: string;
  autoTagging: boolean;
  noteDraft: string;
  noteSaveState: string;
  onAutoTag: () => void;
  onRemoveTag: (tag: string) => void;
  onTagChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTagKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onNoteChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
}

export function NotesDrawer({
  open,
  tags,
  tagDraft,
  autoTagging,
  noteDraft,
  noteSaveState,
  onAutoTag,
  onRemoveTag,
  onTagChange,
  onTagKeyDown,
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
