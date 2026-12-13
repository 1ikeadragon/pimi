// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Eye, Maximize2, Minimize2, StickyNote, ZoomIn, ZoomOut } from "lucide-react";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

export type PaperHighlightColor = "yellow" | "mint" | "sky" | "rose" | "purple";
export type PaperHighlightStyle = "highlight" | "underline";

export interface PaperHighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PaperHighlight {
  id: string;
  quote: string;
  color: PaperHighlightColor;
  style?: PaperHighlightStyle;
  pageNumber?: number;
  note?: string;
  rects?: PaperHighlightRect[];
  createdAt?: string;
}

export interface HighlightAnchor {
  x: number;
  y: number;
  bottomY: number;
  openNote?: boolean;
}

export interface TocEntry {
  id: string;
  title: string;
  level: number;
  pageNumber?: number | null;
  sectionId?: string;
}

export interface PdfDocumentState {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  numPages: number;
  defaultAspect: number;
  loading: boolean;
  error: string | null;
}

async function resolveOutlineDestPage(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  dest: unknown,
): Promise<number | null> {
  try {
    const resolved = typeof dest === "string" ? await pdfDoc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || !resolved[0]) return null;
    const ref = resolved[0];
    if (typeof ref === "number") return ref + 1;
    const idx = await pdfDoc.getPageIndex(ref);
    return idx + 1;
  } catch {
    return null;
  }
}

async function flattenOutline(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  items: Awaited<ReturnType<pdfjsLib.PDFDocumentProxy["getOutline"]>>,
  level = 0,
  out: TocEntry[] = [],
): Promise<TocEntry[]> {
  if (!items || !items.length) return out;
  for (const item of items) {
    const title = (item.title || "").replace(/\s+/g, " ").trim();
    if (title) {
      const pageNumber = await resolveOutlineDestPage(pdfDoc, item.dest);
      out.push({
        id: `pdf-toc-${out.length}`,
        title,
        level: Math.min(2, level),
        pageNumber,
      });
    }
    if (item.items?.length && out.length < 240) {
      await flattenOutline(pdfDoc, item.items, level + 1, out);
    }
    if (out.length >= 240) break;
  }
  return out;
}

async function extractPdfJsPagesText(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  maxPages = 120,
): Promise<{ text: string; pages: string[]; pageCount: number }> {
  const limit = Math.min(pdfDoc.numPages, maxPages);
  const pages: string[] = [];
  for (let p = 1; p <= limit; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = "";
    let lastY: number | null = null;
    for (const rawItem of content.items) {
      if (!("str" in rawItem)) continue;
      const y = Array.isArray(rawItem.transform) ? Math.round(rawItem.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = rawItem.str;
      } else {
        currentLine +=
          currentLine && rawItem.str && !currentLine.endsWith(" ")
            ? ` ${rawItem.str}`
            : rawItem.str;
      }
      if (rawItem.hasEOL && currentLine.trim()) {
        lines.push(currentLine.trim());
        currentLine = "";
        lastY = null;
      } else if (y !== null) {
        lastY = y;
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pages.push(lines.join("\n"));
  }
  return {
    text: pages.filter(Boolean).join("\n\n"),
    pages,
    pageCount: pdfDoc.numPages,
  };
}

/**
 * Estimates the vertical crop band [topRatio, bottomRatio] (in 0..1 page coordinates from top)
 * containing the actual graphic/chart for a given figure label (e.g. "Figure 1") so we render
 * ONLY the crisp figure/diagram — never the page title or body paragraphs!
 */
async function detectFigureCropBand(
  page: pdfjsLib.PDFPageProxy,
  label: string,
): Promise<{ topRatio: number; bottomRatio: number }> {
  try {
    const vp = page.getViewport({ scale: 1 });
    const h = vp.height || 792;
    const content = await page.getTextContent();

    // Group text items into horizontal lines (Y measured from top of page).
    const rows = new Map<number, { yTop: number; text: string; width: number }>();
    for (const raw of content.items) {
      if (!("str" in raw) || !raw.str.trim()) continue;
      const pdfY = Array.isArray(raw.transform) ? raw.transform[5] : 0;
      const yTop = h - pdfY;
      const bucket = Math.round(yTop / 4) * 4;
      const existing = rows.get(bucket);
      const w = "width" in raw && typeof raw.width === "number" ? raw.width : 0;
      if (existing) {
        existing.text += ` ${raw.str}`;
        existing.width += w;
      } else {
        rows.set(bucket, { yTop, text: raw.str, width: w });
      }
    }

    const sorted = [...rows.values()].sort((a, b) => a.yTop - b.yTop);
    const labelRegex = new RegExp(`\\b${label.replace(/\s+/g, "\\s+")}\\b`, "i");
    const captionLine = sorted.find((r) => labelRegex.test(r.text));
    if (!captionLine) return { topRatio: 0.08, bottomRatio: 0.9 };

    // Bottom of the figure is right above the caption line.
    const bottomY = Math.max(80, captionLine.yTop - 10);

    // Walk upward from caption to find the last full-width prose line above the figure.
    let topY = h * 0.07;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const r = sorted[i];
      if (r.yTop >= bottomY - 24) continue;
      const words = r.text.trim().split(/\s+/);
      const isProseLine = words.length >= 9 && r.width > vp.width * 0.52;
      if (isProseLine) {
        topY = r.yTop + 14;
        break;
      }
    }

    // Sanity check: ensure we have a meaningful figure region (at least 14% of page height).
    if (bottomY - topY < h * 0.14) {
      topY = Math.max(h * 0.06, bottomY - h * 0.42);
    }
    return {
      topRatio: Math.max(0.03, topY / h),
      bottomRatio: Math.min(0.96, bottomY / h),
    };
  } catch {
    return { topRatio: 0.08, bottomRatio: 0.9 };
  }
}

export function usePdfDocument(
  pdfUrl: string | null,
  options: {
    extractTextIfNeeded?: boolean;
    onOutlineLoaded?: (entries: TocEntry[]) => void;
    onPageCount?: (count: number) => void;
    onTextExtracted?: (paper: { text: string; pages: string[]; pageCount: number }) => void;
  },
): PdfDocumentState {
  const { extractTextIfNeeded, onOutlineLoaded, onPageCount, onTextExtracted } = options;
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [defaultAspect, setDefaultAspect] = useState(1.294);
  const [loading, setLoading] = useState(Boolean(pdfUrl));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfUrl) {
      setPdfDoc(null);
      setNumPages(0);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdfDoc(null);

    const task = pdfjsLib.getDocument({
      url: pdfUrl,
      disableAutoFetch: false,
      disableStream: false,
    });

    (async () => {
      try {
        const doc = await task.promise;
        if (cancelled) {
          if (typeof doc?.destroy === "function") {
            void Promise.resolve(doc.destroy()).catch(() => {});
          }
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setLoading(false);
        onPageCount?.(doc.numPages);

        try {
          const p1 = await doc.getPage(1);
          if (!cancelled) {
            const vp = p1.getViewport({ scale: 1 });
            setDefaultAspect(vp.height / vp.width);
          }
        } catch {
          // Keep default Letter aspect ratio.
        }

        try {
          const outline = await doc.getOutline();
          if (!cancelled && outline && outline.length > 0) {
            const flat = await flattenOutline(doc, outline);
            if (!cancelled && flat.length > 0) onOutlineLoaded?.(flat);
          }
        } catch {
          // Outline optional; fallback TOC handles outline-less PDFs.
        }
      } catch (err: unknown) {
        if (cancelled) return;
        setLoading(false);
        setError(err instanceof Error ? err.message : "Failed to render PDF");
      }
    })();

    return () => {
      cancelled = true;
      if (typeof task?.destroy === "function") {
        void Promise.resolve(task.destroy()).catch(() => {});
      }
    };
  }, [pdfUrl, onOutlineLoaded, onPageCount]);

  useEffect(() => {
    if (!pdfDoc || !extractTextIfNeeded || !onTextExtracted) return;
    let cancelled = false;
    void extractPdfJsPagesText(pdfDoc)
      .then((extracted) => {
        if (!cancelled && extracted.text.trim()) onTextExtracted(extracted);
        return null;
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, extractTextIfNeeded, onTextExtracted]);

  return { pdfDoc, numPages, defaultAspect, loading, error };
}

function PdfHighlightRectBox({
  rect,
  color,
  highlightStyle,
  isActive,
  isPulsing,
}: {
  rect: PaperHighlightRect;
  color: PaperHighlightColor;
  highlightStyle?: PaperHighlightStyle;
  isActive: boolean;
  isPulsing: boolean;
}) {
  const style = useMemo<React.CSSProperties>(
    () => ({
      left: `${rect.x * 100}%`,
      top: `${rect.y * 100}%`,
      width: `${rect.w * 100}%`,
      height: `${rect.h * 100}%`,
    }),
    [rect.x, rect.y, rect.w, rect.h],
  );
  const baseClass =
    highlightStyle === "underline"
      ? `pr-pdf-hl-rect pr-pdf-hl-underline pr-hl-u-${color}`
      : `pr-pdf-hl-rect pr-hl-${color}`;
  const className = baseClass + (isActive ? " is-active" : "") + (isPulsing ? " is-pulsing" : "");
  return <span className={className} style={style} />;
}

interface MarginNotePinProps {
  highlight: PaperHighlight;
  topPct: number;
  isActive: boolean;
  onSelect: (hl: PaperHighlight, anchor: HighlightAnchor) => void;
}

function MarginNotePin({ highlight, topPct, isActive, onSelect }: MarginNotePinProps) {
  const style = useMemo<React.CSSProperties>(() => ({ top: `${topPct}%` }), [topPct]);
  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const box = e.currentTarget.getBoundingClientRect();
      onSelect(highlight, {
        x: box.left - 8,
        y: box.top,
        bottomY: box.bottom,
        openNote: true,
      });
    },
    [highlight, onSelect],
  );
  const preview = (highlight.note ?? "").trim();
  const title = preview ? `Note: ${preview}` : "Open note";
  return (
    <button
      type="button"
      className={`pr-pdf-margin-note pr-margin-note-${highlight.color}${isActive ? " is-active" : ""}`}
      style={style}
      title={title}
      aria-label={title}
      onClick={handleClick}
    >
      <StickyNote size={12.5} strokeWidth={2} />
      {preview ? <span className="pr-pdf-margin-preview">{preview}</span> : null}
    </button>
  );
}

function findHitHighlight(
  pageHighlights: PaperHighlight[],
  nx: number,
  ny: number,
): { hl: PaperHighlight; rect: PaperHighlightRect } | null {
  const padX = 0.005;
  const padY = 0.005;
  for (const hl of pageHighlights) {
    if (!hl.rects?.length) continue;
    for (const r of hl.rects) {
      if (
        nx >= r.x - padX &&
        nx <= r.x + r.w + padX &&
        ny >= r.y - padY &&
        ny <= r.y + r.h + padY
      ) {
        return { hl, rect: r };
      }
    }
  }
  return null;
}

function computeMarginPins(
  pageHighlights: PaperHighlight[],
): Array<{ hl: PaperHighlight; topPct: number }> {
  const noted = pageHighlights
    .filter((hl) => Boolean(hl.note?.trim()) || !hl.rects?.length)
    .map((hl) => ({
      hl,
      rawTop: hl.rects && hl.rects.length > 0 ? Math.max(2, Math.min(92, hl.rects[0].y * 100)) : 4,
    }))
    .sort((a, b) => a.rawTop - b.rawTop);
  const out: Array<{ hl: PaperHighlight; topPct: number }> = [];
  let lastTop = -10;
  for (const item of noted) {
    const topPct = Math.min(94, Math.max(item.rawTop, lastTop + 4.4));
    out.push({ hl: item.hl, topPct });
    lastTop = topPct;
  }
  return out;
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultAspect: number;
  isActivePage: boolean;
  focusMode: boolean;
  highlights: PaperHighlight[];
  activeHighlightId: string | null;
  pulsingHighlightId: string | null;
  onSelectHighlight?: (hl: PaperHighlight, anchor: HighlightAnchor) => void;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageCanvas = React.memo(function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  targetWidth,
  defaultAspect,
  isActivePage,
  focusMode,
  highlights,
  activeHighlightId,
  pulsingHighlightId,
  onSelectHighlight,
  registerPageEl,
}: PdfPageCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(pageNumber <= 3);
  const [rendered, setRendered] = useState(false);
  const [aspect, setAspect] = useState(defaultAspect);
  const aspectRef = useRef(defaultAspect);
  const [renderedDims, setRenderedDims] = useState<{ w: number; h: number } | null>(null);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      hostRef.current = node;
      registerPageEl(pageNumber, node);
    },
    [pageNumber, registerPageEl],
  );

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setVisible(true);
        }
      },
      { rootMargin: "900px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || targetWidth < 120) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let textLayerTask: { cancel(): void } | null = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const nextAspect = baseViewport.height / baseViewport.width;
        if (Math.abs(nextAspect - aspectRef.current) > 0.01) {
          aspectRef.current = nextAspect;
          setAspect(nextAspect);
        }

        const scale = targetWidth / baseViewport.width;
        const cssViewport = page.getViewport({ scale });
        const cssW = Math.floor(cssViewport.width);
        const cssH = Math.floor(cssViewport.height);
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const renderViewport = page.getViewport({ scale: scale * dpr });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        setRenderedDims({ w: cssW, h: cssH });

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({ canvasContext: ctx, viewport: renderViewport, canvas });
        await renderTask.promise;
        if (cancelled) return;
        setRendered(true);

        const textHost = textLayerRef.current;
        if (textHost && typeof pdfjsLib.TextLayer === "function") {
          textHost.replaceChildren();
          textHost.style.setProperty("--total-scale-factor", String(scale));
          textHost.style.setProperty("--scale-factor", String(scale));
          textHost.style.setProperty("--user-unit", "1");
          if (typeof pdfjsLib.setLayerDimensions === "function") {
            pdfjsLib.setLayerDimensions(textHost, cssViewport);
          } else {
            textHost.style.width = `${cssW}px`;
            textHost.style.height = `${cssH}px`;
          }
          const textLayer = new pdfjsLib.TextLayer({
            textContentSource: page.streamTextContent(),
            container: textHost,
            viewport: cssViewport,
          });
          textLayerTask = textLayer;
          try {
            await textLayer.render();
          } catch {
            // Ignore text layer cancellation errors.
          }
        }
      } catch (err: unknown) {
        if (
          err &&
          typeof err === "object" &&
          "name" in err &&
          err.name === "RenderingCancelledException"
        ) {
          return;
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
        textLayerTask?.cancel();
      } catch {
        // Ignore cancellation errors.
      }
    };
  }, [pdfDoc, pageNumber, targetWidth, visible]);

  const pageStyle = useMemo<React.CSSProperties>(
    () => ({
      width: `${renderedDims?.w ?? Math.floor(targetWidth)}px`,
      height: `${renderedDims?.h ?? Math.max(240, Math.round(targetWidth * aspect))}px`,
    }),
    [renderedDims, targetWidth, aspect],
  );

  const pageClass = "pr-pdf-page" + (focusMode && !isActivePage ? " is-dimmed" : "");

  const pageHighlights = useMemo(
    () => highlights.filter((h) => h.pageNumber === pageNumber),
    [highlights, pageNumber],
  );

  const rectHighlights = useMemo(
    () => pageHighlights.filter((h) => h.rects && h.rects.length > 0),
    [pageHighlights],
  );

  const marginPins = useMemo(() => computeMarginPins(pageHighlights), [pageHighlights]);

  const handlePageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!onSelectHighlight || rectHighlights.length === 0) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) return;
      const el = hostRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      if (box.width <= 10 || box.height <= 10) return;
      const nx = (e.clientX - box.left) / box.width;
      const ny = (e.clientY - box.top) / box.height;
      const hit = findHitHighlight(rectHighlights, nx, ny);
      if (!hit) return;
      const rectTop = box.top + hit.rect.y * box.height;
      const rectBottom = box.top + (hit.rect.y + hit.rect.h) * box.height;
      const rectCenterX = box.left + (hit.rect.x + hit.rect.w / 2) * box.width;
      onSelectHighlight(hit.hl, { x: rectCenterX, y: rectTop, bottomY: rectBottom });
    },
    [onSelectHighlight, rectHighlights],
  );

  return (
    <div className="pr-pdf-page-wrap">
      <div
        ref={setRef}
        className={pageClass}
        data-page-number={pageNumber}
        style={pageStyle}
        onClick={handlePageClick}
      >
        <canvas ref={canvasRef} className={rendered ? "pr-pdf-canvas is-ready" : "pr-pdf-canvas"} />
        {rectHighlights.length > 0 ? (
          <div className="pr-pdf-highlights" aria-hidden="true">
            {rectHighlights.map((hl) =>
              hl.rects?.map((r) => (
                <PdfHighlightRectBox
                  key={`${hl.id}-${r.x}-${r.y}-${r.w}-${r.h}`}
                  rect={r}
                  color={hl.color}
                  highlightStyle={hl.style}
                  isActive={hl.id === activeHighlightId}
                  isPulsing={hl.id === pulsingHighlightId}
                />
              )),
            )}
          </div>
        ) : null}
        <div ref={textLayerRef} className="pr-pdf-text-layer textLayer" />
        {!rendered && <div className="pr-pdf-page-skeleton">Page {pageNumber}</div>}
        <span className="pr-pdf-page-badge">{pageNumber}</span>
      </div>

      {marginPins.length > 0 && onSelectHighlight ? (
        <div className="pr-pdf-margin-rail" aria-label={`Notes on page ${pageNumber}`}>
          {marginPins.map(({ hl, topPct }) => (
            <MarginNotePin
              key={hl.id}
              highlight={hl}
              topPct={topPct}
              isActive={hl.id === activeHighlightId}
              onSelect={onSelectHighlight}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
});

interface InlinePdfFigureProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  label: string;
  onInspectPage?: (pageNumber: number) => void;
}

export const InlinePdfFigure = React.memo(function InlinePdfFigure({
  pdfDoc,
  pageNumber,
  label,
  onInspectPage,
}: InlinePdfFigureProps) {
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(pageNumber <= 2);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setVisible(true);
        }
      },
      { rootMargin: "500px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || pageNumber < 1 || pageNumber > pdfDoc.numPages) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const band = await detectFigureCropBand(page, label);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const containerW = Math.min(680, Math.max(360, cardRef.current?.clientWidth ?? 600));
        const scale = containerW / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const fullViewport = page.getViewport({ scale: scale * dpr });

        // Render full page onto offscreen canvas, then slice ONLY the cropped figure region!
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.floor(fullViewport.width);
        offscreen.height = Math.floor(fullViewport.height);
        const offCtx = offscreen.getContext("2d", { alpha: false });
        if (!offCtx) return;
        offCtx.fillStyle = "#ffffff";
        offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

        renderTask = page.render({
          canvasContext: offCtx,
          viewport: fullViewport,
          canvas: offscreen,
        });
        await renderTask.promise;
        if (cancelled) return;

        const cropTop = Math.floor(offscreen.height * band.topRatio);
        const cropBottom = Math.floor(offscreen.height * band.bottomRatio);
        const cropH = Math.max(80, cropBottom - cropTop);
        const marginX = Math.floor(offscreen.width * 0.05);
        const cropW = Math.max(100, offscreen.width - marginX * 2);

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = cropW;
        canvas.height = cropH;
        canvas.style.width = `${Math.round(cropW / dpr)}px`;
        canvas.style.height = `${Math.round(cropH / dpr)}px`;

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        ctx.drawImage(offscreen, marginX, cropTop, cropW, cropH, 0, 0, cropW, cropH);
        if (!cancelled) setRendered(true);
      } catch {
        // Ignore cancelled or failed figure crop.
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Ignore cancellation errors.
      }
    };
  }, [pdfDoc, pageNumber, label, visible]);

  const handleInspect = useCallback(() => {
    onInspectPage?.(pageNumber);
  }, [onInspectPage, pageNumber]);

  return (
    <button
      ref={cardRef}
      type="button"
      className="pr-inline-figure-clean"
      aria-label={`Inspect ${label} on page ${pageNumber} in Original view`}
      onClick={handleInspect}
    >
      <canvas ref={canvasRef} className={rendered ? "pr-pdf-canvas is-ready" : "pr-pdf-canvas"} />
      {!rendered && <span className="pr-inline-figure-skeleton">Loading {label}…</span>}
    </button>
  );
});

export interface PdfJumpRequest {
  page: number;
  highlightId?: string;
  yRatio?: number;
  nonce: number;
}

interface PdfCanvasViewerProps {
  docState: PdfDocumentState;
  focusMode: boolean;
  paperTint?: string;
  isMaximized?: boolean;
  highlights: PaperHighlight[];
  activeHighlightId?: string | null;
  jumpRequest: PdfJumpRequest | null;
  onSelectHighlight?: (hl: PaperHighlight, anchor: HighlightAnchor) => void;
  onQuickPageNote?: (pageNumber: number, anchor: HighlightAnchor) => void;
  onToggleFocus: () => void;
  onToggleMaximize?: () => void;
  onActivePageChange?: (page: number) => void;
}

export function PdfCanvasViewer({
  docState,
  focusMode,
  paperTint = "paper",
  isMaximized = false,
  highlights,
  activeHighlightId = null,
  jumpRequest,
  onSelectHighlight,
  onQuickPageNote,
  onToggleFocus,
  onToggleMaximize,
  onActivePageChange,
}: PdfCanvasViewerProps) {
  const { pdfDoc, numPages, defaultAspect, loading, error } = docState;
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lampRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [currentPage, setCurrentPage] = useState(1);
  const [containerWidth, setContainerWidth] = useState(640);
  const [zoom, setZoom] = useState(1);
  const [pulsingHighlightId, setPulsingHighlightId] = useState<string | null>(null);

  const registerPageEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) pageElsRef.current.set(pageNumber, el);
    else pageElsRef.current.delete(pageNumber);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 120) setContainerWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
    setZoom(1);
  }, [pdfDoc]);

  useEffect(() => {
    if (!jumpRequest?.page) return;
    const scroller = scrollRef.current;
    const el = pageElsRef.current.get(jumpRequest.page);
    if (!scroller || !el) return;
    const sRect = scroller.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const yOffset =
      typeof jumpRequest.yRatio === "number"
        ? Math.max(0, eRect.height * jumpRequest.yRatio - sRect.height * 0.28)
        : -16;
    const top = Math.max(0, scroller.scrollTop + eRect.top - sRect.top + yOffset);
    scroller.scrollTo({ top, behavior: "smooth" });
    setCurrentPage(jumpRequest.page);
    if (jumpRequest.highlightId) {
      setPulsingHighlightId(jumpRequest.highlightId);
      const timer = window.setTimeout(() => setPulsingHighlightId(null), 1500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [jumpRequest]);

  const handleScroll = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller || numPages === 0) return;
    const sRect = scroller.getBoundingClientRect();
    const probeY = sRect.top + Math.min(180, sRect.height * 0.25);
    let bestPage = currentPage;
    let bestDist = Infinity;
    for (const [pg, el] of pageElsRef.current.entries()) {
      const r = el.getBoundingClientRect();
      if (r.top <= probeY && r.bottom >= probeY) {
        bestPage = pg;
        break;
      }
      const dist = Math.abs(r.top - probeY);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = pg;
      }
    }
    if (bestPage !== currentPage) {
      setCurrentPage(bestPage);
      onActivePageChange?.(bestPage);
    }
  }, [currentPage, numPages, onActivePageChange]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!focusMode) return;
      const wrap = scrollWrapRef.current;
      const lamp = lampRef.current;
      if (!wrap || !lamp) return;
      const rect = wrap.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pct = Math.max(12, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
      lamp.style.setProperty("--focus-y", `${Math.round(pct * 10) / 10}%`);
    },
    [focusMode],
  );

  const handleZoomOut = useCallback(
    () => setZoom((z) => Math.max(0.65, Math.round((z - 0.12) * 100) / 100)),
    [],
  );
  const handleZoomIn = useCallback(
    () => setZoom((z) => Math.min(2.0, Math.round((z + 0.12) * 100) / 100)),
    [],
  );
  const handleZoomReset = useCallback(() => setZoom(1), []);

  useEffect(() => {
    if (!pdfDoc) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        handleZoomReset();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleZoomIn, handleZoomOut, handleZoomReset, pdfDoc]);

  const handleQuickPageNoteClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (!onQuickPageNote) return;
      const box = e.currentTarget.getBoundingClientRect();
      onQuickPageNote(currentPage, {
        x: box.left + box.width / 2,
        y: box.top - 10,
        bottomY: box.bottom,
        openNote: true,
      });
    },
    [currentPage, onQuickPageNote],
  );

  const maxBaseWidth = isMaximized ? Math.max(980, containerWidth - 64) : 880;
  const baseWidth = Math.max(280, Math.min(maxBaseWidth, containerWidth - 64));
  const targetWidth = Math.round(baseWidth * zoom);
  const pages = useMemo(
    () => (numPages > 0 ? Array.from({ length: numPages }, (_, i) => i + 1) : []),
    [numPages],
  );

  return (
    <div className="pr-pdf-shell">
      <div ref={scrollWrapRef} className="pr-pdf-viewport" onPointerMove={handlePointerMove}>
        <div ref={scrollRef} className="pr-pdf-scroll" onScroll={handleScroll}>
          {loading && <div className="pr-sheet-status">Rendering paper…</div>}
          {error && <div className="pr-sheet-status">Could not display PDF: {error}</div>}
          {pdfDoc && (
            <div className="pr-pdf-stack" data-pdf-tint={paperTint}>
              {pages.map((pg) => (
                <PdfPageCanvas
                  key={pg}
                  pdfDoc={pdfDoc}
                  pageNumber={pg}
                  targetWidth={targetWidth}
                  defaultAspect={defaultAspect}
                  isActivePage={pg === currentPage}
                  focusMode={focusMode}
                  highlights={highlights}
                  activeHighlightId={activeHighlightId}
                  pulsingHighlightId={pulsingHighlightId}
                  onSelectHighlight={onSelectHighlight}
                  registerPageEl={registerPageEl}
                />
              ))}
            </div>
          )}
        </div>

        {/* Soft feathery reading spotlight — updates CSS var via ref (0 React re-renders) */}
        {focusMode && pdfDoc && (
          <div ref={lampRef} className="pr-pdf-focus-lamp" aria-hidden="true" />
        )}

        {/* Floating minimal bottom HUD pill */}
        {pdfDoc && (
          <div className="pr-floating-hud">
            <span className="pr-hud-page">
              {currentPage} / {numPages}
            </span>

            <span className="pr-bar-divider" aria-hidden="true" />

            <button
              type="button"
              className="pr-icon-btn"
              aria-label="Zoom out"
              title="Zoom out"
              onClick={handleZoomOut}
            >
              <ZoomOut size={14} strokeWidth={1.75} />
            </button>

            <button
              type="button"
              className="pr-zoom-readout-btn"
              aria-label="Reset zoom to 100%"
              title="Reset zoom to 100%"
              onClick={handleZoomReset}
            >
              {Math.round(zoom * 100)}%
            </button>

            <button
              type="button"
              className="pr-icon-btn"
              aria-label="Zoom in"
              title="Zoom in"
              onClick={handleZoomIn}
            >
              <ZoomIn size={14} strokeWidth={1.75} />
            </button>

            <span className="pr-bar-divider" aria-hidden="true" />

            <button
              type="button"
              className="pr-chip-toggle"
              data-action="pdf-focus"
              aria-pressed={focusMode}
              title="Soft reading spotlight"
              onClick={onToggleFocus}
            >
              <Eye size={13.5} strokeWidth={1.75} />
              <span>Focus</span>
            </button>

            {onQuickPageNote ? (
              <button
                type="button"
                className="pr-chip-toggle"
                data-action="pdf-quick-note"
                title={`Add a note anchored to page ${currentPage}`}
                onClick={handleQuickPageNoteClick}
              >
                <StickyNote size={13.5} strokeWidth={1.75} />
                <span>Note</span>
              </button>
            ) : null}

            {onToggleMaximize ? (
              <button
                type="button"
                className={isMaximized ? "pr-icon-btn is-active" : "pr-icon-btn"}
                aria-label={isMaximized ? "Restore panels" : "Maximize PDF view"}
                aria-pressed={isMaximized}
                title={isMaximized ? "Restore panels" : "Full-width reading"}
                onClick={onToggleMaximize}
              >
                {isMaximized ? (
                  <Minimize2 size={13.5} strokeWidth={1.75} />
                ) : (
                  <Maximize2 size={13.5} strokeWidth={1.75} />
                )}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
