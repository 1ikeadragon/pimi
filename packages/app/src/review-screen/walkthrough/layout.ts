import type {
  WalkthroughEdge,
  WalkthroughEdgeKind,
  WalkthroughFileEdge,
  WalkthroughFileNode,
  WalkthroughSymbolNode,
} from "@pimi/protocol/review-walkthrough";

export type WalkthroughGranularity = "symbols" | "files";

export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
  kind: "symbol" | "file";
  symbol?: WalkthroughSymbolNode;
  file?: WalkthroughFileNode;
}

export interface LayoutEdge {
  id: string;
  from: string;
  to: string;
  kind: WalkthroughEdgeKind | WalkthroughFileEdge["kind"];
  label?: string;
  isCyclic: boolean;
  isCrossFile: boolean;
  path: string;
  arrowPath: string;
  labelX: number;
  labelY: number;
}

export interface WalkthroughGraphLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
  nodeById: Map<string, LayoutNode>;
}

const PAD_X = 48;
const PAD_Y = 44;
const COL_GAP = 112;
const ROW_GAP = 22;
const SYMBOL_WIDTH = 248;
const FILE_WIDTH = 256;
const ARROW_HEAD = 9;

function measureSymbolHeight(node: WalkthroughSymbolNode): number {
  let h = 58; // header + file path subtitle
  if (node.kind === "schema") {
    const shownFields = Math.min(
      5,
      node.fields.filter((f) => f.status !== "unchanged").length || node.fields.length,
    );
    if (shownFields > 0) h += 10 + shownFields * 18;
    else if (node.output?.afterType || node.output?.beforeType) h += 24;
  } else {
    const hasIn = node.inputs.length > 0;
    const hasOut = Boolean(node.output?.afterType || node.output?.beforeType);
    if (hasIn) h += 22;
    if (hasOut) h += 22;
  }
  return Math.max(76, Math.min(184, h));
}

function measureFileHeight(file: WalkthroughFileNode): number {
  let h = 72;
  if (file.exports.length > 0) h += 22;
  if (file.schemaChangeCount > 0 || file.signatureChangeCount > 0) h += 22;
  return h;
}

function orderColumnsByBarycenter(
  columns: LayoutNode[][],
  inNeighbors: Map<string, string[]>,
  outNeighbors: Map<string, string[]>,
): void {
  const rankMap = new Map<string, number>();
  const refreshRanks = () => {
    for (const col of columns) {
      col.forEach((node, idx) => rankMap.set(node.id, idx));
    }
  };
  refreshRanks();

  const sortCol = (col: LayoutNode[], neighborMap: Map<string, string[]>) => {
    const score = new Map<string, number>();
    col.forEach((node, idx) => {
      const neighbors = (neighborMap.get(node.id) ?? []).filter((id) => rankMap.has(id));
      if (neighbors.length === 0) {
        score.set(node.id, idx);
        return;
      }
      const avg = neighbors.reduce((sum, id) => sum + (rankMap.get(id) ?? 0), 0) / neighbors.length;
      score.set(node.id, avg);
    });
    col.sort((a, b) => {
      const diff = (score.get(a.id) ?? 0) - (score.get(b.id) ?? 0);
      if (Math.abs(diff) > 0.01) return diff;
      const fa = a.symbol?.filePath ?? a.file?.path ?? "";
      const fb = b.symbol?.filePath ?? b.file?.path ?? "";
      return fa.localeCompare(fb) || a.id.localeCompare(b.id);
    });
  };

  for (let pass = 0; pass < 4; pass++) {
    for (let c = 1; c < columns.length; c++) {
      sortCol(columns[c]!, inNeighbors);
      refreshRanks();
    }
    for (let c = columns.length - 2; c >= 0; c--) {
      sortCol(columns[c]!, outNeighbors);
      refreshRanks();
    }
  }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function buildCurvedEdgeGeometry(
  from: LayoutNode,
  to: LayoutNode,
  fromPortOffset: number,
  toPortOffset: number,
  isCyclic: boolean,
): { path: string; arrowPath: string; labelX: number; labelY: number } {
  const sameOrBackward = to.x <= from.x;
  let ax: number;
  let ay: number;
  let bx: number;
  let by: number;
  let cp1x: number;
  let cp1y: number;
  let cp2x: number;
  let cp2y: number;

  if (sameOrBackward || isCyclic) {
    // Smooth top/bottom loopback arc for cyclic or same-layer dependencies
    const goUp = from.y <= to.y;
    ax = from.x + from.w / 2 + fromPortOffset * 0.4;
    ay = goUp ? from.y - 3 : from.y + from.h + 3;
    bx = to.x + to.w / 2 + toPortOffset * 0.4;
    by = goUp ? to.y - 3 : to.y + to.h + 3;
    const arch = Math.max(44, Math.min(110, Math.abs(bx - ax) * 0.25 + 42));
    const dir = goUp ? -1 : 1;
    cp1x = ax;
    cp1y = ay + dir * arch;
    cp2x = bx;
    cp2y = by + dir * arch;
  } else {
    // Classic Obsidian / Sugiyama left-to-right smooth horizontal S-curve
    ax = from.x + from.w + 2;
    ay = from.y + from.h / 2 + fromPortOffset;
    bx = to.x - 4;
    by = to.y + to.h / 2 + toPortOffset;
    const dx = Math.max(36, bx - ax);
    const handle = Math.min(148, Math.max(38, dx * 0.46));
    cp1x = ax + handle;
    cp1y = ay;
    cp2x = bx - handle;
    cp2y = by;
  }

  let tx = bx - cp2x;
  let ty = by - cp2y;
  if (Math.hypot(tx, ty) < 0.01) {
    tx = bx - ax;
    ty = by - ay;
  }
  const angle = Math.atan2(ty, tx);
  const lx = bx - ARROW_HEAD * Math.cos(angle + 0.46);
  const ly = by - ARROW_HEAD * Math.sin(angle + 0.46);
  const rx = bx - ARROW_HEAD * Math.cos(angle - 0.46);
  const ry = by - ARROW_HEAD * Math.sin(angle - 0.46);

  // Exact cubic midpoint at t = 0.5
  const labelX = 0.125 * ax + 0.375 * cp1x + 0.375 * cp2x + 0.125 * bx;
  const labelY = 0.125 * ay + 0.375 * cp1y + 0.375 * cp2y + 0.125 * by;

  return {
    path: `M${round1(ax)} ${round1(ay)}C${round1(cp1x)} ${round1(cp1y)} ${round1(cp2x)} ${round1(cp2y)} ${round1(bx)} ${round1(by)}`,
    arrowPath: `M${round1(lx)} ${round1(ly)}L${round1(bx)} ${round1(by)}L${round1(rx)} ${round1(ry)}`,
    labelX: round1(labelX),
    labelY: round1(labelY),
  };
}

function routeLayoutEdges(
  nodeById: Map<string, LayoutNode>,
  rawEdges: Array<{
    id: string;
    from: string;
    to: string;
    kind: LayoutEdge["kind"];
    label?: string;
    isCyclic: boolean;
    isCrossFile: boolean;
  }>,
): LayoutEdge[] {
  const outCounts = new Map<string, number>();
  const inCounts = new Map<string, number>();
  const valid = rawEdges.filter(
    (e) => e.from !== e.to && nodeById.has(e.from) && nodeById.has(e.to),
  );
  for (const e of valid) {
    outCounts.set(e.from, (outCounts.get(e.from) ?? 0) + 1);
    inCounts.set(e.to, (inCounts.get(e.to) ?? 0) + 1);
  }
  const outSeen = new Map<string, number>();
  const inSeen = new Map<string, number>();

  return valid.map((e) => {
    const fromNode = nodeById.get(e.from)!;
    const toNode = nodeById.get(e.to)!;
    const oIdx = outSeen.get(e.from) ?? 0;
    outSeen.set(e.from, oIdx + 1);
    const iIdx = inSeen.get(e.to) ?? 0;
    inSeen.set(e.to, iIdx + 1);
    const oTot = outCounts.get(e.from) ?? 1;
    const iTot = inCounts.get(e.to) ?? 1;
    const oSpread = Math.min(14, (fromNode.h * 0.52) / Math.max(1, oTot));
    const iSpread = Math.min(14, (toNode.h * 0.52) / Math.max(1, iTot));
    const fromOffset = (oIdx - (oTot - 1) / 2) * oSpread;
    const toOffset = (iIdx - (iTot - 1) / 2) * iSpread;

    const geom = buildCurvedEdgeGeometry(fromNode, toNode, fromOffset, toOffset, e.isCyclic);
    return {
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.kind,
      label: e.label,
      isCyclic: e.isCyclic,
      isCrossFile: e.isCrossFile,
      path: geom.path,
      arrowPath: geom.arrowPath,
      labelX: geom.labelX,
      labelY: geom.labelY,
    };
  });
}

function layoutColumns(
  rawNodes: LayoutNode[],
  rawEdges: Array<{
    id: string;
    from: string;
    to: string;
    kind: LayoutEdge["kind"];
    label?: string;
    isCyclic: boolean;
    isCrossFile: boolean;
  }>,
): WalkthroughGraphLayout {
  if (rawNodes.length === 0) {
    return { nodes: [], edges: [], width: 400, height: 240, nodeById: new Map() };
  }

  // Group into compacted horizontal columns by topological layer
  const byLayer = new Map<number, LayoutNode[]>();
  for (const node of rawNodes) {
    const list = byLayer.get(node.layer) ?? [];
    list.push(node);
    byLayer.set(node.layer, list);
  }
  const layerKeys = [...byLayer.keys()].sort((a, b) => a - b);
  const columns = layerKeys.map((k) => byLayer.get(k)!);

  const inNeighbors = new Map<string, string[]>();
  const outNeighbors = new Map<string, string[]>();
  for (const e of rawEdges) {
    const out = outNeighbors.get(e.from) ?? [];
    out.push(e.to);
    outNeighbors.set(e.from, out);
    const inc = inNeighbors.get(e.to) ?? [];
    inc.push(e.from);
    inNeighbors.set(e.to, inc);
  }
  orderColumnsByBarycenter(columns, inNeighbors, outNeighbors);

  const colHeights = columns.map(
    (col) => col.reduce((sum, n) => sum + n.h, 0) + ROW_GAP * Math.max(0, col.length - 1),
  );
  const maxColHeight = Math.max(160, ...colHeights);

  let curX = PAD_X;
  for (let c = 0; c < columns.length; c++) {
    const col = columns[c]!;
    const colW = Math.max(...col.map((n) => n.w));
    let curY = PAD_Y + Math.round((maxColHeight - colHeights[c]!) / 2);
    for (const node of col) {
      node.x = curX;
      node.y = curY;
      curY += node.h + ROW_GAP;
    }
    curX += colW + COL_GAP;
  }

  const width = Math.max(480, curX - COL_GAP + PAD_X);
  const height = Math.max(300, maxColHeight + PAD_Y * 2 + 40);
  const nodeById = new Map(rawNodes.map((n) => [n.id, n]));
  const edges = routeLayoutEdges(nodeById, rawEdges);

  return { nodes: rawNodes, edges, width, height, nodeById };
}

export function layoutSymbolWalkthrough(
  symbols: WalkthroughSymbolNode[],
  edges: WalkthroughEdge[],
): WalkthroughGraphLayout {
  const nodes: LayoutNode[] = symbols.map((sym) => ({
    id: sym.id,
    x: 0,
    y: 0,
    w: SYMBOL_WIDTH,
    h: measureSymbolHeight(sym),
    layer: sym.layer,
    kind: "symbol",
    symbol: sym,
  }));
  return layoutColumns(
    nodes,
    edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.kind,
      label: e.label,
      isCyclic: e.isCyclic,
      isCrossFile: e.isCrossFile,
    })),
  );
}

export function layoutFileWalkthrough(
  files: WalkthroughFileNode[],
  fileEdges: WalkthroughFileEdge[],
): WalkthroughGraphLayout {
  const nodes: LayoutNode[] = files.map((file) => ({
    id: file.path,
    x: 0,
    y: 0,
    w: FILE_WIDTH,
    h: measureFileHeight(file),
    layer: file.layer,
    kind: "file",
    file,
  }));
  return layoutColumns(
    nodes,
    fileEdges.map((e) => ({
      id: e.id,
      from: e.fromFile,
      to: e.toFile,
      kind: e.kind,
      label: e.symbols.length ? e.symbols.slice(0, 2).join(", ") : e.kind.replace("_", " "),
      isCyclic: e.isCyclic,
      isCrossFile: true,
    })),
  );
}
