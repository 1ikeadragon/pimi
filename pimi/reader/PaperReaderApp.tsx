// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig, motion } from "motion/react";
import { parseScannablePaper } from "../public/spaces-scannable.js";
import {
  PdfCanvasViewer,
  usePdfDocument,
  type HighlightAnchor,
  type PaperHighlight,
  type PaperHighlightColor,
  type PaperHighlightStyle,
  type PdfJumpRequest,
  type TocEntry,
} from "./PdfCanvasViewer.js";
import { IndentSheet, type ParsedPaper } from "./IndentSheet.js";
import { AskDrawer, type PaperAskContext } from "./AskDrawer.js";
import { NonPdfOriginal, NotesDrawer, ReaderTopbar, TocSidebar } from "./ReaderPanels.js";
import {
  SelectionPopover,
  type ActiveHighlightEdit,
  type SelectionDraft,
} from "./SelectionPopover.js";

export type ReaderMode = "original" | "split" | "scannable";

export interface SpaceCardItem {
  id: string;
  kind: string;
  title?: string;
  filename?: string;
  text?: string;
  excerpt?: string;
  url?: string;
  embedUrl?: string;
  pageCount?: number;
  bytes?: number;
  tags?: string[];
  readingStatus?: string | null;
  note?: string;
  highlights?: PaperHighlight[];
}

export interface PaperContent {
  title?: string;
  text?: string;
  pages?: string[];
  pageCount?: number;
  truncated?: boolean;
}

export interface PaperReaderProps {
  item: SpaceCardItem;
  displayTitle: string;
  metaText: string;
  pdfUrl: string | null;
  arxivUrl: string | null;
  isReadablePaper: boolean;
  supportsScannable: boolean;
  initialMode: ReaderMode;
  paper: PaperContent | null;
  paperLoading: boolean;
  scanPrefs: {
    focusMode: boolean;
    foldClauses: boolean;
    fontScale: number;
    paperTint: string;
  };
  notesDrawerOpen: boolean;
  errorText?: string;
  portalContainer?: HTMLElement | null;
  onModeChange: (mode: ReaderMode) => void;
  onToggleNotesDrawer: (open: boolean) => void;
  onUpdateScanPrefs: (patch: Partial<PaperReaderProps["scanPrefs"]>) => void;
  onSaveTitle: (title: string) => Promise<void> | void;
  onSaveStatus: (status: string) => Promise<void> | void;
  onAddTag: (tag: string) => Promise<void> | void;
  onRemoveTag: (tag: string) => Promise<void> | void;
  onAutoTag: () => Promise<void> | void;
  onSaveNote: (note: string) => Promise<void> | void;
  onSaveHighlights: (highlights: PaperHighlight[]) => Promise<void> | void;
  onAskAgent: (prompt: string) => Promise<void> | void;
  onCopyReference: () => Promise<void> | void;
  onOpenExternal?: (url: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

const ROOT_INITIAL = { opacity: 0 };
const ROOT_ANIMATE = { opacity: 1 };
const ROOT_TRANSITION = { duration: 0.16, ease: [0.22, 1, 0.36, 1] as const };
const PROGRESS_TRANSITION = { type: "spring" as const, stiffness: 260, damping: 32 };
const FLEX_FULL_STYLE: React.CSSProperties = { flex: "1 1 0" };
const EMPTY_TAGS: string[] = [];

function buildTocEntries(pdfOutline: TocEntry[], parsedPaper: ParsedPaper): TocEntry[] {
  if (pdfOutline.length > 0) {
    const explicitSections = parsedPaper.sections.filter((sec) => !sec.implicit);
    return pdfOutline.map((entry) => {
      const needle = entry.title.trim().toLowerCase().slice(0, 24);
      const matchByHeading =
        needle.length >= 3
          ? explicitSections.find((sec) => sec.heading.toLowerCase().includes(needle))
          : undefined;
      const matchByPage =
        !matchByHeading && entry.pageNumber
          ? explicitSections.find((sec) => sec.pageNumber === entry.pageNumber)
          : undefined;
      return { ...entry, sectionId: (matchByHeading ?? matchByPage)?.id };
    });
  }
  return parsedPaper.sections
    .filter((sec) => !sec.implicit || parsedPaper.sections.length === 1)
    .map((sec) => ({
      id: sec.id,
      title: sec.heading,
      level: sec.level ?? 0,
      pageNumber: sec.pageNumber ?? null,
      sectionId: sec.id,
    }));
}

function resolveActiveTocId(
  tocEntries: TocEntry[],
  activeSectionId: string,
  activePage: number,
): string {
  if (activeSectionId) {
    const bySec = tocEntries.find(
      (e) => e.sectionId === activeSectionId || e.id === activeSectionId,
    );
    if (bySec) return bySec.id;
  }
  if (activePage > 0 && tocEntries.length > 0) {
    let best = tocEntries[0].id;
    for (const e of tocEntries) {
      if (e.pageNumber && e.pageNumber <= activePage) best = e.id;
    }
    return best;
  }
  return tocEntries[0]?.id ?? "";
}

function needsClientTextExtraction(paperLoading: boolean, paper: PaperContent | null): boolean {
  return !paperLoading && (!paper?.text || paper.text.trim().length < 80);
}

function buildReaderViewFlags(
  mode: ReaderMode,
  isReadablePaper: boolean,
  supportsScannable: boolean,
  tocCount: number,
  viewportWidth: number,
) {
  const showTocToggle = isReadablePaper || tocCount > 0;
  const showSplitTab = isReadablePaper && viewportWidth >= 900;
  const showOriginal = mode === "original" || mode === "split";
  const showIndent = supportsScannable && (mode === "scannable" || mode === "split");
  const showSplitHandle = mode === "split" && showOriginal && showIndent;
  return { showTocToggle, showSplitTab, showOriginal, showIndent, showSplitHandle };
}

export function PaperReaderApp(props: PaperReaderProps) {
  const {
    item,
    displayTitle,
    metaText,
    pdfUrl,
    arxivUrl,
    isReadablePaper,
    supportsScannable,
    initialMode,
    paper,
    paperLoading,
    scanPrefs: initialScanPrefs,
    notesDrawerOpen: initialNotesDrawerOpen,
    errorText,
    onModeChange,
    onToggleNotesDrawer,
    onUpdateScanPrefs,
    onSaveTitle,
    onSaveStatus,
    onAddTag,
    onRemoveTag,
    onAutoTag,
    onSaveNote,
    onSaveHighlights,
    onAskAgent,
    onCopyReference,
    onOpenExternal,
    onRemove,
    onClose,
  } = props;

  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const notePendingRef = useRef(false);
  const hlPendingRef = useRef(false);
  const lastHighlightsItemRef = useRef(item.id);
  const lastItemIdRef = useRef(item.id);

  const [mode, setMode] = useState<ReaderMode>(initialMode);
  const [scanPrefs, setScanPrefs] = useState(initialScanPrefs);
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(initialNotesDrawerOpen);
  const [askDrawerOpen, setAskDrawerOpen] = useState(false);
  const [askAttachment, setAskAttachment] = useState<PaperAskContext | null>(null);
  const [titleDraft, setTitleDraft] = useState(displayTitle);
  const [noteDraft, setNoteDraft] = useState(item.note ?? "");
  const [highlights, setHighlights] = useState<PaperHighlight[]>(item.highlights ?? []);
  const [activeEditState, setActiveEditState] = useState<{
    id: string;
    anchor: HighlightAnchor;
  } | null>(null);
  const [lastHighlightColor, setLastHighlightColor] = useState<PaperHighlightColor>("yellow");
  const [noteSaveState, setNoteSaveState] = useState<"" | "Saving…" | "Saved">("");
  const [tagDraft, setTagDraft] = useState("");
  const [autoTagging, setAutoTagging] = useState(false);
  const [copied, setCopied] = useState(false);

  const [tocOpen, setTocOpen] = useState(() => window.innerWidth >= 1040 && isReadablePaper);
  const [tocQuery, setTocQuery] = useState("");
  const [pdfOutline, setPdfOutline] = useState<TocEntry[]>([]);
  const [clientExtractedPaper, setClientExtractedPaper] = useState<PaperContent | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState<number>(item.pageCount ?? 0);
  const [activePage, setActivePage] = useState<number>(1);
  const [activeSectionId, setActiveSectionId] = useState<string>("");
  const [scrollProgress, setScrollProgress] = useState<number>(0);

  const [pdfJump, setPdfJump] = useState<PdfJumpRequest | null>(null);
  const [indentJump, setIndentJump] = useState<{
    sectionId?: string;
    page?: number;
    nonce: number;
  } | null>(null);

  const [splitRatio, setSplitRatio] = useState(0.5);
  const [pdfMaximized, setPdfMaximized] = useState(false);
  const preMaxLayoutRef = useRef<{
    tocOpen: boolean;
    notesOpen: boolean;
    mode: ReaderMode;
  } | null>(null);
  const splitStageRef = useRef<HTMLDivElement | null>(null);
  const noteTimerRef = useRef<number | null>(null);
  const hlSaveTimerRef = useRef<number | null>(null);

  const needsClientText = needsClientTextExtraction(paperLoading, paper);
  const pdfDocState = usePdfDocument(pdfUrl, {
    extractTextIfNeeded: needsClientText,
    onOutlineLoaded: setPdfOutline,
    onPageCount: setPdfPageCount,
    onTextExtracted: setClientExtractedPaper,
  });

  useEffect(() => {
    const syncWidth = () => {
      const next = rootRef.current?.clientWidth || window.innerWidth;
      if (next > 0) setViewportWidth(next);
    };
    syncWidth();
    window.addEventListener("resize", syncWidth);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(syncWidth) : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);
    return () => {
      window.removeEventListener("resize", syncWidth);
      ro?.disconnect();
    };
  }, []);

  useEffect(() => {
    setTitleDraft(displayTitle);
  }, [displayTitle, item.id]);

  useEffect(() => {
    const itemChanged = lastItemIdRef.current !== item.id;
    if (itemChanged) {
      lastItemIdRef.current = item.id;
      notePendingRef.current = false;
      setNoteDraft(item.note ?? "");
      setNoteSaveState("");
      return;
    }
    if (!notePendingRef.current && !noteTimerRef.current) {
      setNoteDraft(item.note ?? "");
    }
  }, [item.id, item.note]);

  useEffect(() => {
    if (lastHighlightsItemRef.current !== item.id) {
      lastHighlightsItemRef.current = item.id;
      hlPendingRef.current = false;
      setHighlights(item.highlights ?? []);
      return;
    }
    if (!hlPendingRef.current && !hlSaveTimerRef.current) {
      setHighlights(item.highlights ?? []);
    }
  }, [item.id, item.highlights]);

  useEffect(() => {
    setMode(initialMode);
    setScanPrefs(initialScanPrefs);
    setNotesDrawerOpen(initialNotesDrawerOpen);
    // Only reset per-paper view state when switching to a different item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);

  useEffect(() => {
    setPdfOutline([]);
    setClientExtractedPaper(null);
    setActivePage(1);
    setActiveSectionId("");
    setScrollProgress(0);
    setTocQuery("");
    setPdfMaximized(false);
    setActiveEditState(null);
    setAskAttachment(null);
    preMaxLayoutRef.current = null;
    setTocOpen(window.innerWidth >= 1040 && isReadablePaper);
  }, [item.id, isReadablePaper]);

  useEffect(() => {
    return () => {
      if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
      if (hlSaveTimerRef.current) window.clearTimeout(hlSaveTimerRef.current);
    };
  }, []);

  const effectivePaper = useMemo(() => {
    if (paper?.text && paper.text.trim().length >= 80) return paper;
    if (clientExtractedPaper?.text) return clientExtractedPaper;
    return paper;
  }, [paper, clientExtractedPaper]);

  const parsedPaper: ParsedPaper = useMemo(() => {
    if (!effectivePaper) return { sections: [], sentenceCount: 0 };
    return parseScannablePaper(effectivePaper, {
      foldClauses: scanPrefs.foldClauses,
    }) as ParsedPaper;
  }, [effectivePaper, scanPrefs.foldClauses]);

  const tocEntries = useMemo(
    () => buildTocEntries(pdfOutline, parsedPaper),
    [pdfOutline, parsedPaper],
  );

  const filteredToc = useMemo(() => {
    const q = tocQuery.trim().toLowerCase();
    if (!q) return tocEntries;
    return tocEntries.filter((e) => e.title.toLowerCase().includes(q));
  }, [tocEntries, tocQuery]);

  const activeTocId = useMemo(
    () => resolveActiveTocId(tocEntries, activeSectionId, activePage),
    [tocEntries, activeSectionId, activePage],
  );

  const progressAnimate = useMemo(() => {
    let ratio = scrollProgress;
    if (mode !== "scannable" && pdfPageCount > 1) {
      ratio = Math.min(1, Math.max(0, (activePage - 1) / (pdfPageCount - 1)));
    }
    return { scaleX: ratio };
  }, [mode, scrollProgress, activePage, pdfPageCount]);

  const originalPaneStyle = useMemo<React.CSSProperties>(() => {
    if (mode === "split") return { flex: `0 0 ${Math.round(splitRatio * 1000) / 10}%` };
    return FLEX_FULL_STYLE;
  }, [mode, splitRatio]);

  const handleTogglePdfMaximize = useCallback(() => {
    if (!pdfMaximized) {
      preMaxLayoutRef.current = { tocOpen, notesOpen: notesDrawerOpen, mode };
      setPdfMaximized(true);
      setTocOpen(false);
      if (notesDrawerOpen) {
        setNotesDrawerOpen(false);
        onToggleNotesDrawer(false);
      }
      if (mode !== "original") {
        setMode("original");
        onModeChange("original");
      }
      return;
    }
    const prev = preMaxLayoutRef.current;
    preMaxLayoutRef.current = null;
    setPdfMaximized(false);
    if (prev) {
      setTocOpen(prev.tocOpen);
      if (prev.notesOpen !== notesDrawerOpen) {
        setNotesDrawerOpen(prev.notesOpen);
        onToggleNotesDrawer(prev.notesOpen);
      }
      if (prev.mode !== mode) {
        setMode(prev.mode);
        onModeChange(prev.mode);
      }
    }
  }, [mode, notesDrawerOpen, onModeChange, onToggleNotesDrawer, pdfMaximized, tocOpen]);

  const handleCloseToc = useCallback(() => {
    setTocOpen(false);
  }, []);
  const handleToggleToc = useCallback(() => {
    setPdfMaximized(false);
    setTocOpen((v) => !v);
  }, []);
  const handleToggleNotes = useCallback(() => {
    setPdfMaximized(false);
    setNotesDrawerOpen((prev) => {
      const next = !prev;
      if (next) setAskDrawerOpen(false);
      onToggleNotesDrawer(next);
      return next;
    });
  }, [onToggleNotesDrawer]);
  const handleModeSwitch = useCallback(
    (m: ReaderMode) => {
      setPdfMaximized(false);
      setMode(m);
      onModeChange(m);
    },
    [onModeChange],
  );
  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setTitleDraft(e.target.value),
    [],
  );
  const handleTitleBlur = useCallback(() => {
    const next = titleDraft.trim();
    if (next !== (item.title ?? "").trim()) void onSaveTitle(next);
  }, [titleDraft, item.title, onSaveTitle]);
  const handleTitleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  }, []);
  const handleStatusChange = useCallback(
    (status: string) => {
      void onSaveStatus(status);
    },
    [onSaveStatus],
  );
  const handleTocQueryChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setTocQuery(e.target.value),
    [],
  );
  const handleTagChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setTagDraft(e.target.value),
    [],
  );
  const handleRemoveTag = useCallback(
    (tag: string) => {
      void onRemoveTag(tag);
    },
    [onRemoveTag],
  );
  const updateLocalScanPrefs = useCallback(
    (updater: (prev: PaperReaderProps["scanPrefs"]) => Partial<PaperReaderProps["scanPrefs"]>) => {
      setScanPrefs((prev) => {
        const patch = updater(prev);
        onUpdateScanPrefs(patch);
        return { ...prev, ...patch };
      });
    },
    [onUpdateScanPrefs],
  );
  const handleToggleFocus = useCallback(
    () => updateLocalScanPrefs((prev) => ({ focusMode: !prev.focusMode })),
    [updateLocalScanPrefs],
  );
  const handleToggleFold = useCallback(
    () => updateLocalScanPrefs((prev) => ({ foldClauses: !prev.foldClauses })),
    [updateLocalScanPrefs],
  );
  const handleChangeScale = useCallback(
    (delta: number) =>
      updateLocalScanPrefs((prev) => ({
        fontScale: Math.round(Math.min(1.38, Math.max(0.84, prev.fontScale + delta)) * 100) / 100,
      })),
    [updateLocalScanPrefs],
  );
  const handleChangeTint = useCallback(
    (tint: string) => updateLocalScanPrefs(() => ({ paperTint: tint })),
    [updateLocalScanPrefs],
  );
  const handleActiveSectionChange = useCallback((secId: string, pg?: number | null) => {
    setActiveSectionId(secId);
    if (pg) setActivePage(pg);
  }, []);

  const handleInspectOriginalPage = useCallback(
    (pageNumber: number) => {
      const nonce = Date.now();
      setActivePage(pageNumber);
      setPdfJump({ page: pageNumber, nonce });
      if (mode === "scannable") {
        const nextMode: ReaderMode = window.innerWidth >= 960 ? "split" : "original";
        setMode(nextMode);
        onModeChange(nextMode);
      }
    },
    [mode, onModeChange],
  );

  const handleJumpToc = useCallback(
    (entry: TocEntry) => {
      const nonce = Date.now();
      if (entry.sectionId) setActiveSectionId(entry.sectionId);
      if (entry.pageNumber) {
        setActivePage(entry.pageNumber);
        setPdfJump({ page: entry.pageNumber, nonce });
      }
      if (!pdfUrl && arxivUrl && mode === "original" && supportsScannable) {
        const nextMode: ReaderMode = window.innerWidth >= 960 ? "split" : "scannable";
        setMode(nextMode);
        onModeChange(nextMode);
      }
      setIndentJump({
        sectionId: entry.sectionId,
        page: entry.pageNumber ?? undefined,
        nonce,
      });
    },
    [arxivUrl, mode, onModeChange, pdfUrl, supportsScannable],
  );

  const handleTagKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        const cleaned = tagDraft.replace(/^#/, "").trim();
        if (cleaned) {
          setTagDraft("");
          void onAddTag(cleaned);
        }
      }
    },
    [tagDraft, onAddTag],
  );

  const handleAutoTagClick = useCallback(() => {
    if (autoTagging) return;
    setAutoTagging(true);
    void Promise.resolve(onAutoTag()).finally(() => setAutoTagging(false));
  }, [autoTagging, onAutoTag]);

  const handleNoteChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      notePendingRef.current = true;
      setNoteDraft(val);
      setNoteSaveState("Saving…");
      if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
      noteTimerRef.current = window.setTimeout(() => {
        noteTimerRef.current = null;
        void (async () => {
          try {
            await onSaveNote(val);
            if (!noteTimerRef.current) notePendingRef.current = false;
            setNoteSaveState("Saved");
          } catch {
            notePendingRef.current = false;
            setNoteSaveState("");
          }
        })();
      }, 450);
    },
    [onSaveNote],
  );

  const formatAgentPrompt = useCallback(
    (quote?: string, pageNumber?: number, attachedNote?: string) => {
      const pageLabel = pageNumber ? `, p. ${pageNumber}` : "";
      if (quote) {
        const noteBlock = attachedNote?.trim() ? `\nMy note: ${attachedNote.trim()}\n` : "";
        return `Regarding "${displayTitle}" (space:${item.id}${pageLabel}):\n> ${quote}${noteBlock}\n\n`;
      }
      return `Regarding "${displayTitle}" (space:${item.id}${activePage ? `, p. ${activePage}` : ""}): `;
    },
    [activePage, displayTitle, item.id],
  );

  const persistHighlights = useCallback(
    (next: PaperHighlight[], debounced = false) => {
      hlPendingRef.current = true;
      if (hlSaveTimerRef.current) {
        window.clearTimeout(hlSaveTimerRef.current);
        hlSaveTimerRef.current = null;
      }
      const flush = () => {
        void Promise.resolve(onSaveHighlights(next)).finally(() => {
          if (!hlSaveTimerRef.current) hlPendingRef.current = false;
        });
      };
      if (!debounced) {
        flush();
        return;
      }
      hlSaveTimerRef.current = window.setTimeout(() => {
        hlSaveTimerRef.current = null;
        flush();
      }, 320);
    },
    [onSaveHighlights],
  );

  const handleAddHighlight = useCallback(
    (
      draft: SelectionDraft,
      color: PaperHighlightColor,
      style: PaperHighlightStyle,
      openNoteAfter = false,
    ) => {
      setLastHighlightColor(color);
      const entry: PaperHighlight = {
        id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        quote: draft.quote,
        color,
        ...(style === "underline" ? { style } : {}),
        ...(draft.pageNumber ? { pageNumber: draft.pageNumber } : {}),
        ...(draft.rects && draft.rects.length > 0 ? { rects: draft.rects } : {}),
        createdAt: new Date().toISOString(),
      };
      setHighlights((prev) => {
        const next = [entry, ...prev].slice(0, 500);
        persistHighlights(next, false);
        return next;
      });
      if (openNoteAfter) {
        setActiveEditState({
          id: entry.id,
          anchor: { x: draft.x, y: draft.y, bottomY: draft.bottomY, openNote: true },
        });
      }
    },
    [persistHighlights],
  );

  const handleQuickPageNote = useCallback(
    (pageNumber: number, anchor: HighlightAnchor) => {
      const entry: PaperHighlight = {
        id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        quote: `Page ${pageNumber} note`,
        color: lastHighlightColor,
        pageNumber,
        note: "",
        createdAt: new Date().toISOString(),
      };
      setHighlights((prev) => {
        const next = [entry, ...prev].slice(0, 500);
        persistHighlights(next, false);
        return next;
      });
      setActiveEditState({
        id: entry.id,
        anchor: { ...anchor, openNote: true },
      });
    },
    [lastHighlightColor, persistHighlights],
  );

  const handleUpdateHighlight = useCallback(
    (id: string, patch: Partial<Pick<PaperHighlight, "color" | "style" | "note">>) => {
      if (patch.color) setLastHighlightColor(patch.color);
      const isNoteOnly =
        patch.note !== undefined && patch.color === undefined && patch.style === undefined;
      setHighlights((prev) => {
        const next = prev.map((h) => {
          if (h.id !== id) return h;
          const updated: PaperHighlight = { ...h, ...patch };
          if (updated.style === "highlight") delete updated.style;
          if (updated.note !== undefined && updated.note.length === 0) delete updated.note;
          return updated;
        });
        persistHighlights(next, isNoteOnly);
        return next;
      });
    },
    [persistHighlights],
  );

  const handleRemoveHighlight = useCallback(
    (id: string) => {
      setActiveEditState((cur) => (cur?.id === id ? null : cur));
      setHighlights((prev) => {
        const next = prev.filter((h) => h.id !== id);
        persistHighlights(next, false);
        return next;
      });
    },
    [persistHighlights],
  );

  const handleSelectHighlight = useCallback((hl: PaperHighlight, anchor: HighlightAnchor) => {
    setActiveEditState({ id: hl.id, anchor });
  }, []);

  const handleCloseHighlightEdit = useCallback(() => {
    setActiveEditState(null);
  }, []);

  const activeEdit: ActiveHighlightEdit | null = useMemo(() => {
    if (!activeEditState) return null;
    const hl = highlights.find((h) => h.id === activeEditState.id);
    if (!hl) return null;
    return { highlight: hl, anchor: activeEditState.anchor };
  }, [activeEditState, highlights]);

  const handleJumpHighlight = useCallback((hl: PaperHighlight) => {
    if (!hl.pageNumber) return;
    const nonce = Date.now();
    setActivePage(hl.pageNumber);
    setPdfJump({
      page: hl.pageNumber,
      highlightId: hl.id,
      yRatio: hl.rects && hl.rects.length > 0 ? hl.rects[0].y : undefined,
      nonce,
    });
    setIndentJump({ page: hl.pageNumber, nonce });
  }, []);

  const openAskSidebar = useCallback(
    (context: PaperAskContext | null) => {
      setPdfMaximized(false);
      if (notesDrawerOpen) {
        setNotesDrawerOpen(false);
        onToggleNotesDrawer(false);
      }
      if (context) setAskAttachment(context);
      setAskDrawerOpen(true);
    },
    [notesDrawerOpen, onToggleNotesDrawer],
  );

  const handleAskWithQuote = useCallback(
    (quote: string, pageNumber?: number, attachedNote?: string) => {
      openAskSidebar({ quote, pageNumber, note: attachedNote });
    },
    [openAskSidebar],
  );

  const handleAskHighlight = useCallback(
    (hl: PaperHighlight) => {
      openAskSidebar({ quote: hl.quote, pageNumber: hl.pageNumber, note: hl.note });
    },
    [openAskSidebar],
  );

  const handleAskPaper = useCallback(() => {
    if (askDrawerOpen) {
      setAskDrawerOpen(false);
      return;
    }
    openAskSidebar(null);
  }, [askDrawerOpen, openAskSidebar]);

  const handleCloseAskDrawer = useCallback(() => setAskDrawerOpen(false), []);
  const handleClearAskAttachment = useCallback(() => setAskAttachment(null), []);
  const handleSaveAskAnswerToNotes = useCallback(
    (markdown: string) => {
      const next = noteDraft.trim() ? `${noteDraft.trimEnd()}\n\n${markdown}` : markdown;
      notePendingRef.current = true;
      setNoteDraft(next);
      setNoteSaveState("Saving…");
      void (async () => {
        try {
          await onSaveNote(next);
          notePendingRef.current = false;
          setNoteSaveState("Saved");
        } catch {
          notePendingRef.current = false;
          setNoteSaveState("");
        }
      })();
    },
    [noteDraft, onSaveNote],
  );
  const handleHandOffAskToConsole = useCallback(
    (prompt: string) => {
      void onAskAgent(prompt || formatAgentPrompt());
    },
    [formatAgentPrompt, onAskAgent],
  );

  const handleCopyClick = useCallback(() => {
    void (async () => {
      try {
        await onCopyReference();
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      } catch {
        // Clipboard error handled gracefully
      }
    })();
  }, [onCopyReference]);

  const startSplitResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const stage = splitStageRef.current;
    if (!stage) return;
    const handleEl = e.currentTarget;
    try {
      handleEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    const rect = stage.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const next = (ev.clientX - rect.left) / Math.max(1, rect.width);
      setSplitRatio(Math.min(0.72, Math.max(0.28, next)));
    };
    const onUp = () => {
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, []);

  const { showTocToggle, showSplitTab, showOriginal, showIndent, showSplitHandle } =
    buildReaderViewFlags(
      mode,
      isReadablePaper,
      supportsScannable,
      tocEntries.length,
      viewportWidth,
    );
  const tags = item.tags ?? EMPTY_TAGS;
  const statusValue = item.readingStatus || "__none__";
  const hasNote = Boolean(noteDraft.trim());

  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        ref={rootRef}
        className="pr-root"
        initial={ROOT_INITIAL}
        animate={ROOT_ANIMATE}
        transition={ROOT_TRANSITION}
      >
        {isReadablePaper && (
          <div className="pr-progress-track" aria-hidden="true">
            <motion.div
              className="pr-progress-fill"
              animate={progressAnimate}
              transition={PROGRESS_TRANSITION}
            />
          </div>
        )}

        <ReaderTopbar
          titleDraft={titleDraft}
          metaText={metaText}
          url={item.url}
          copied={copied}
          showTocToggle={showTocToggle}
          tocOpen={tocOpen}
          supportsScannable={supportsScannable}
          showSplitTab={showSplitTab}
          mode={mode}
          statusValue={statusValue}
          paperTint={scanPrefs.paperTint}
          fontScale={scanPrefs.fontScale}
          focusMode={scanPrefs.focusMode}
          foldClauses={scanPrefs.foldClauses}
          askDrawerOpen={askDrawerOpen}
          notesDrawerOpen={notesDrawerOpen}
          hasNote={hasNote}
          highlightCount={highlights.length}
          onToggleToc={handleToggleToc}
          onTitleChange={handleTitleChange}
          onTitleBlur={handleTitleBlur}
          onTitleKeyDown={handleTitleKeyDown}
          onModeSwitch={handleModeSwitch}
          onStatusChange={handleStatusChange}
          onChangeTint={handleChangeTint}
          onChangeScale={handleChangeScale}
          onToggleFocus={handleToggleFocus}
          onToggleFold={handleToggleFold}
          onToggleNotes={handleToggleNotes}
          onAskPaper={handleAskPaper}
          onCopy={handleCopyClick}
          onOpenExternal={onOpenExternal}
          onRemove={onRemove}
          onClose={onClose}
        />

        {errorText ? <p className="warning pr-error-banner">{errorText}</p> : null}

        <div className="pr-workspace">
          <TocSidebar
            open={tocOpen && showTocToggle}
            totalCount={tocEntries.length}
            entries={filteredToc}
            activeTocId={activeTocId}
            tocQuery={tocQuery}
            paperLoading={paperLoading}
            onQueryChange={handleTocQueryChange}
            onSelect={handleJumpToc}
            onClose={handleCloseToc}
          />

          <div ref={splitStageRef} className="pr-stage" data-reader-mode={mode}>
            {showOriginal && (
              <div className="pr-pane pr-pane-original" style={originalPaneStyle}>
                {pdfUrl ? (
                  <PdfCanvasViewer
                    docState={pdfDocState}
                    focusMode={scanPrefs.focusMode}
                    paperTint={scanPrefs.paperTint}
                    isMaximized={pdfMaximized}
                    highlights={highlights}
                    activeHighlightId={activeEdit?.highlight.id ?? null}
                    jumpRequest={pdfJump}
                    onSelectHighlight={handleSelectHighlight}
                    onQuickPageNote={handleQuickPageNote}
                    onToggleFocus={handleToggleFocus}
                    onToggleMaximize={handleTogglePdfMaximize}
                    onActivePageChange={setActivePage}
                  />
                ) : (
                  <NonPdfOriginal
                    item={item}
                    displayTitle={displayTitle}
                    arxivUrl={arxivUrl}
                    onOpenExternal={onOpenExternal}
                  />
                )}
              </div>
            )}

            {showSplitHandle && (
              <div
                className="pr-split-handle"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize split panes"
                onPointerDown={startSplitResize}
              />
            )}

            {showIndent && (
              <div className="pr-pane pr-pane-indent">
                <IndentSheet
                  parsed={parsedPaper}
                  loading={paperLoading}
                  truncated={paper?.truncated}
                  pdfDoc={pdfDocState.pdfDoc}
                  focusMode={scanPrefs.focusMode}
                  foldClauses={scanPrefs.foldClauses}
                  fontScale={scanPrefs.fontScale}
                  paperTint={scanPrefs.paperTint}
                  highlights={highlights}
                  onSelectHighlight={handleSelectHighlight}
                  jumpRequest={indentJump}
                  onToggleFocus={handleToggleFocus}
                  onToggleFold={handleToggleFold}
                  onChangeScale={handleChangeScale}
                  onChangeTint={handleChangeTint}
                  onInspectOriginalPage={pdfUrl ? handleInspectOriginalPage : undefined}
                  onActiveSectionChange={handleActiveSectionChange}
                  onScrollProgress={setScrollProgress}
                />
              </div>
            )}
          </div>

          <AskDrawer
            open={askDrawerOpen}
            itemId={item.id}
            displayTitle={displayTitle}
            activePage={activePage}
            attachment={askAttachment}
            fallbackPaperText={effectivePaper?.text}
            fallbackPages={effectivePaper?.pages}
            onClearAttachment={handleClearAskAttachment}
            onSaveToNotes={handleSaveAskAnswerToNotes}
            onHandOffToConsole={handleHandOffAskToConsole}
            onClose={handleCloseAskDrawer}
          />

          <NotesDrawer
            open={notesDrawerOpen}
            tags={tags}
            tagDraft={tagDraft}
            autoTagging={autoTagging}
            highlights={highlights}
            noteDraft={noteDraft}
            noteSaveState={noteSaveState}
            onAutoTag={handleAutoTagClick}
            onRemoveTag={handleRemoveTag}
            onTagChange={handleTagChange}
            onTagKeyDown={handleTagKeyDown}
            onJumpHighlight={handleJumpHighlight}
            onAskHighlight={handleAskHighlight}
            onUpdateHighlight={handleUpdateHighlight}
            onRemoveHighlight={handleRemoveHighlight}
            onNoteChange={handleNoteChange}
          />
        </div>

        <SelectionPopover
          stageRef={splitStageRef}
          activeEdit={activeEdit}
          lastColor={lastHighlightColor}
          onHighlight={handleAddHighlight}
          onUpdateHighlight={handleUpdateHighlight}
          onRemoveHighlight={handleRemoveHighlight}
          onCloseEdit={handleCloseHighlightEdit}
          onAskAgent={handleAskWithQuote}
        />
      </motion.div>
    </MotionConfig>
  );
}
