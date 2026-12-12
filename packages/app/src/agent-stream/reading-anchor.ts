interface RowGeometry {
  id: string;
  top: number;
  height: number;
}

// A row must clear the reading line before the next row takes ownership.
const READING_POSITION_OFFSET_PX = 8;
export interface ReadingRowReplacements {
  get(id: string): string | undefined;
}
const NO_REPLACEMENTS: ReadingRowReplacements = new Map();

// Content coordinates survive user scrolling. Layout commits replace the geometry;
// scroll events reuse it, without another DOM measurement pass.
//
// The anchor stores the row's viewport offset (`row.top - scrollTop`) rather than its
// content `top`, so `project` computes `Math.max(0, row.top - viewportOffset)` directly.
// This is invariant to Chromium synchronously clamping `scrollTop` when content shrinks
// above the viewport (preventing double-subtraction upward jumps) and to external
// `scrollTop` resets.
export function createReadingAnchor() {
  let anchor: { id: string; viewportOffset: number } | null = null;
  let geometry: readonly RowGeometry[] = [];
  let viewportHeight = 0;
  const readingRow = (scrollTop: number) =>
    geometry.find((row) => row.top + row.height > scrollTop + READING_POSITION_OFFSET_PX);
  // The row straddling the viewport top grows into the viewport: a visual or image that loads
  // as it scrolls in from above pushes everything the reader sees down. Anchor the first row
  // that starts inside the viewport, so growth above it moves the offset instead. A row taller
  // than the viewport has no such successor and anchors itself.
  const anchorRow = (scrollTop: number) =>
    geometry.find((row) => row.top >= scrollTop && row.top < scrollTop + viewportHeight) ??
    readingRow(scrollTop);
  const getRowId = (replacements = NO_REPLACEMENTS) =>
    anchor ? (replacements.get(anchor.id) ?? anchor.id) : null;
  const project = (
    scrollTop: number,
    row: Pick<RowGeometry, "id" | "top"> | undefined,
    replacements = NO_REPLACEMENTS,
  ) =>
    anchor && row && row.id === getRowId(replacements)
      ? Math.max(0, row.top - anchor.viewportOffset)
      : scrollTop;
  return {
    getRowId,
    getReadingRowId: (scrollTop: number) =>
      readingRow(scrollTop)?.id ?? geometry.at(-1)?.id ?? null,
    // Rows are in top-to-bottom order, so the last one that starts above the viewport's
    // bottom edge is the newest the reader can see, however tall it is.
    getNewestVisibleRowId: (scrollTop: number, viewport: number) => {
      for (let index = geometry.length - 1; index >= 0; index -= 1) {
        const row = geometry[index];
        if (row.top >= scrollTop + viewport) continue;
        return row.top + row.height > scrollTop ? row.id : null;
      }
      return null;
    },
    project,
    reset() {
      anchor = null;
    },
    // A disclosure names the row that owns its trigger. That row keeps its screen offset
    // through the toggle, even when another row sits under the reading line.
    pin(row: Pick<RowGeometry, "id" | "top">, scrollTop: number) {
      anchor = { id: row.id, viewportOffset: row.top - scrollTop };
    },
    scroll(scrollTop: number, freshRows?: readonly RowGeometry[], freshViewport?: number) {
      if (freshRows) geometry = freshRows;
      if (freshViewport !== undefined) viewportHeight = freshViewport;
      const next = anchorRow(scrollTop);
      anchor = next ? { id: next.id, viewportOffset: next.top - scrollTop } : null;
    },
    syncViewport(actualScrollTop: number) {
      if (!anchor) return;
      const row = geometry.find((candidate) => candidate.id === anchor!.id);
      if (row) anchor = { id: row.id, viewportOffset: row.top - actualScrollTop };
    },
    reconcile(
      scrollTop: number,
      viewport: number,
      rows: readonly RowGeometry[],
      replacements = NO_REPLACEMENTS,
      isRowInData: (id: string) => boolean,
    ): number {
      geometry = rows;
      viewportHeight = viewport;
      const anchorId = getRowId(replacements);
      const previous = anchorId === null ? undefined : rows.find((row) => row.id === anchorId);
      // The first virtualized commit can precede its mounted range. Keep the
      // pinned reader until it mounts, rather than adopting an unrelated row.
      // An anchor that left the data (a trim or a replacement dropped it) will never mount,
      // so waiting for it would keep a scrollTop the shrunken content has already clamped.
      if (anchorId !== null && !previous && isRowInData(anchorId)) return scrollTop;
      const correctedTop = project(scrollTop, previous, replacements);
      // A prepend can expose the bottom of an estimated row above the reader.
      // Do not transfer ownership to it until the user moves the reading position.
      const next = previous ?? anchorRow(correctedTop);
      anchor = next ? { id: next.id, viewportOffset: next.top - correctedTop } : null;
      return correctedTop;
    },
  };
}
