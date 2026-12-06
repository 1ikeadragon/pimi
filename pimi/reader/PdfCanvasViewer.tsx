// Pimi. PolyForm-Noncommercial-1.0.0.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

export interface TocEntry {
  id: string;
  title: string;
  level: number;
  pageNumber?: number | null;
  sectionId?: string;
}

interface PdfCanvasViewerProps {
  pdfUrl: string;
  jumpRequest: { page: number; nonce: number } | null;
  onOutlineLoaded?: (entries: TocEntry[]) => void;
  onPageCount?: (count: number) => void;
  onActivePageChange?: (page: number) => void;
}

interface PdfPageCanvasProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  targetWidth: number;
  defaultAspect: number;
  registerPageEl: (pageNumber: number, el: HTMLDivElement | null) => void;
}

const PdfPageCanvas = React.memo(function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  targetWidth,
  defaultAspect,
  registerPageEl,
}: PdfPageCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(pageNumber <= 3);
  const [rendered, setRendered] = useState(false);
  const [aspect, setAspect] = useState(defaultAspect);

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

    (async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const nextAspect = baseViewport.height / baseViewport.width;
        if (Math.abs(nextAspect - aspect) > 0.01) setAspect(nextAspect);

        const scale = targetWidth / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const renderViewport = page.getViewport({ scale: scale * dpr });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(baseViewport.width * scale)}px`;
        canvas.style.height = `${Math.floor(baseViewport.height * scale)}px`;

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        renderTask = page.render({ canvasContext: ctx, viewport: renderViewport, canvas });
        await renderTask.promise;
        if (!cancelled) setRendered(true);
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
      } catch {
        // Ignore cancellation errors.
      }
    };
  }, [pdfDoc, pageNumber, targetWidth, visible, aspect]);

  const pageStyle = useMemo<React.CSSProperties>(
    () => ({
      width: `${Math.floor(targetWidth)}px`,
      minHeight: `${Math.max(240, Math.round(targetWidth * aspect))}px`,
    }),
    [targetWidth, aspect],
  );

  return (
    <div ref={setRef} className="pr-pdf-page" data-page-number={pageNumber} style={pageStyle}>
      <canvas ref={canvasRef} className={rendered ? "pr-pdf-canvas is-ready" : "pr-pdf-canvas"} />
      {!rendered && <div className="pr-pdf-page-skeleton">Page {pageNumber}</div>}
      <span className="pr-pdf-page-badge">{pageNumber}</span>
    </div>
  );
});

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

export function PdfCanvasViewer({
  pdfUrl,
  jumpRequest,
  onOutlineLoaded,
  onPageCount,
  onActivePageChange,
}: PdfCanvasViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pageElsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [defaultAspect, setDefaultAspect] = useState(1.294);
  const [containerWidth, setContainerWidth] = useState(640);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdfDoc(null);
    setCurrentPage(1);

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
    if (!jumpRequest?.page) return;
    const scroller = scrollRef.current;
    const el = pageElsRef.current.get(jumpRequest.page);
    if (!scroller || !el) return;
    const sRect = scroller.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const top = Math.max(0, scroller.scrollTop + eRect.top - sRect.top - 16);
    scroller.scrollTo({ top, behavior: "smooth" });
    setCurrentPage(jumpRequest.page);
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

  const handleZoomOut = useCallback(
    () => setZoom((z) => Math.max(0.65, Math.round((z - 0.12) * 100) / 100)),
    [],
  );
  const handleZoomIn = useCallback(
    () => setZoom((z) => Math.min(2.0, Math.round((z + 0.12) * 100) / 100)),
    [],
  );
  const handleZoomReset = useCallback(() => setZoom(1), []);

  const baseWidth = Math.max(260, Math.min(860, containerWidth - 40));
  const targetWidth = Math.round(baseWidth * zoom);
  const pages = useMemo(
    () => (numPages > 0 ? Array.from({ length: numPages }, (_, i) => i + 1) : []),
    [numPages],
  );

  let pageMeta = "PDF";
  if (numPages > 0) pageMeta = `Page ${currentPage} of ${numPages}`;
  else if (loading) pageMeta = "Loading PDF…";

  return (
    <div className="pr-pdf-shell">
      <div className="pr-pane-bar">
        <span className="pr-pane-meta">{pageMeta}</span>
        <div className="pr-pane-controls">
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                className="pr-icon-btn"
                aria-label="Zoom out"
                onClick={handleZoomOut}
              >
                <ZoomOut size={14} strokeWidth={1.75} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content className="pr-tooltip" sideOffset={6}>
                Zoom out
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          <span className="pr-zoom-readout">{Math.round(zoom * 100)}%</span>

          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                className="pr-icon-btn"
                aria-label="Zoom in"
                onClick={handleZoomIn}
              >
                <ZoomIn size={14} strokeWidth={1.75} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content className="pr-tooltip" sideOffset={6}>
                Zoom in
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>

          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                className="pr-icon-btn"
                aria-label="Fit width"
                onClick={handleZoomReset}
              >
                <Maximize2 size={13.5} strokeWidth={1.75} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content className="pr-tooltip" sideOffset={6}>
                Fit width
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>
      </div>

      <div ref={scrollRef} className="pr-pdf-scroll" onScroll={handleScroll}>
        {loading && <div className="pr-sheet-status">Rendering paper…</div>}
        {error && <div className="pr-sheet-status">Could not display PDF: {error}</div>}
        {pdfDoc && (
          <div className="pr-pdf-stack">
            {pages.map((pg) => (
              <PdfPageCanvas
                key={pg}
                pdfDoc={pdfDoc}
                pageNumber={pg}
                targetWidth={targetWidth}
                defaultAspect={defaultAspect}
                registerPageEl={registerPageEl}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
