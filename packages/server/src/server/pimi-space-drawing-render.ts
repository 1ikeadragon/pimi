// Pimi. PolyForm-Noncommercial-1.0.0.
// Zero-dependency server-side diagram builder, patcher, and PNG rasterizer for Pimi Spaces.
// Keeps agent-created/edited diagrams visually faithful to `pimi/public/spaces-drawing.js`
// so both the Spaces canvas (SVG) and vision-capable agents (`read_pimi_space_item` PNG) see
// the exact same layout, shapes, labels, and coupled connectors.
import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import {
  SPACES_ICON_BY_ID,
  resolveSpaceIcon,
  suggestSpaceIcons,
  type SpaceIconDefinition,
  type SpaceIconPrimitive,
} from "@pimi/protocol/spaces-icons";
import { type DrawingElement, parseDrawing } from "./pimi-space-drawing.js";

const PAD = 28;
const ARROW_GAP = 5;
const HEAD = 13;
const MAX_SIDE = 1600;
const SHAPES = new Set(["rect", "ellipse", "diamond", "icon"]);
const STROKES = new Set(["pen", "arrow", "line"]);

export type DrawingColor = DrawingElement["color"];

const PALETTE: Record<DrawingColor, readonly [number, number, number]> = {
  ink: [0x17, 0x17, 0x1a],
  red: [0xd1, 0x34, 0x3a],
  blue: [0x26, 0x5e, 0xab],
  green: [0x17, 0x83, 0x4f],
  amber: [0xb4, 0x61, 0x0c],
  pink: [0xbe, 0x18, 0x5d],
};

// Compact 5x7 uppercase/ASCII bitmap glyphs for crisp server-side label rendering.
const GLYPHS: Record<string, readonly string[]> = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  '"': ["01010", "01010", "00000", "00000", "00000", "00000", "00000"],
  "#": ["01010", "11111", "01010", "01010", "11111", "01010", "00000"],
  $: ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
  "%": ["11001", "11010", "00100", "01000", "10110", "00110", "00000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "'": ["00100", "00100", "00000", "00000", "00000", "00000", "00000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "*": ["00000", "00100", "10101", "01110", "10101", "00100", "00000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  ",": ["00000", "00000", "00000", "00000", "00100", "00100", "01000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "/": ["00001", "00010", "00100", "00100", "01000", "10000", "00000"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  ";": ["00000", "00100", "00100", "00000", "00100", "00100", "01000"],
  "<": ["00010", "00100", "01000", "10000", "01000", "00100", "00010"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  ">": ["01000", "00100", "00010", "00001", "00010", "00100", "01000"],
  "?": ["01110", "10001", "00001", "00110", "00100", "00000", "00100"],
  "@": ["01110", "10001", "10111", "10101", "10110", "10000", "01110"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "[": ["01110", "01000", "01000", "01000", "01000", "01000", "01110"],
  "\\": ["10000", "01000", "00100", "00100", "00010", "00001", "00000"],
  "]": ["01110", "00010", "00010", "00010", "00010", "00010", "01110"],
  "^": ["00100", "01010", "10001", "00000", "00000", "00000", "00000"],
  _: ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  "{": ["00010", "00100", "00100", "01000", "00100", "00100", "00010"],
  "|": ["00100", "00100", "00100", "00100", "00100", "00100", "00100"],
  "}": ["01000", "00100", "00100", "00010", "00100", "00100", "01000"],
  "~": ["00000", "01001", "10110", "00000", "00000", "00000", "00000"],
};

const tenth = (value: number) => Math.round(value * 10) / 10;

interface Point {
  x: number;
  y: number;
}

function center(element: DrawingElement): Point {
  return { x: element.x + element.w / 2, y: element.y + element.h / 2 };
}

function rayExitT(shape: DrawingElement, toward: Point): number {
  const c = center(shape);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const hw = Math.max(shape.w / 2, 1);
  const hh = Math.max(shape.h / 2, 1);
  if (!dx && !dy) return 0;
  if (shape.type === "ellipse") return 1 / Math.hypot(dx / hw, dy / hh);
  if (shape.type === "diamond") return 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  return Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
}

function edge(shape: DrawingElement, toward: Point): Point {
  const c = center(shape);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return c;
  const t = Math.min(rayExitT(shape, toward) + ARROW_GAP / dist, 0.96);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

function strokePoints(element: DrawingElement): Point[] {
  const pts = element.points ?? [
    [0, 0],
    [0, 0],
  ];
  return pts.map(([x, y]) => ({ x: element.x + x, y: element.y + y }));
}

const PARALLEL_GAP = 14;
const parallelSlotCache = new WeakMap<
  Map<string, DrawingElement>,
  Map<string, { index: number; count: number; sign: number }>
>();

function parallelOffsetInfo(
  element: DrawingElement,
  byId: Map<string, DrawingElement>,
): { index: number; count: number; sign: number } | null {
  if (!element.start || !element.end) return null;
  let map = parallelSlotCache.get(byId);
  if (!map) {
    map = new Map();
    const groups = new Map<string, DrawingElement[]>();
    for (const entry of byId.values()) {
      if ((entry.type !== "arrow" && entry.type !== "line") || !entry.start || !entry.end) continue;
      if (!byId.has(entry.start) || !byId.has(entry.end)) continue;
      const key =
        entry.start < entry.end ? `${entry.start}\0${entry.end}` : `${entry.end}\0${entry.start}`;
      const list = groups.get(key) ?? [];
      list.push(entry);
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      if (list.length <= 1) continue;
      const firstKey = list[0].start! < list[0].end! ? list[0].start! : list[0].end!;
      list.forEach((entry, index) => {
        map!.set(entry.id, {
          index,
          count: list.length,
          sign: entry.start === firstKey ? 1 : -1,
        });
      });
    }
    parallelSlotCache.set(byId, map);
  }
  return map.get(element.id) ?? null;
}

type PortSide = "n" | "e" | "s" | "w";

const PORT_NORMALS: Record<PortSide, Point> = {
  n: { x: 0, y: -1 },
  e: { x: 1, y: 0 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
};

function shapePortPoint(shape: DrawingElement, side: PortSide): Point {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  if (side === "n") return { x: cx, y: shape.y - ARROW_GAP };
  if (side === "e") return { x: shape.x + shape.w + ARROW_GAP, y: cy };
  if (side === "s") return { x: cx, y: shape.y + shape.h + ARROW_GAP };
  return { x: shape.x - ARROW_GAP, y: cy };
}

function defaultSideToward(from: Point, to: Point): PortSide {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "e" : "w";
  return dy >= 0 ? "s" : "n";
}

function smartEndSide(startSide: PortSide, a: Point, endShape: DrawingElement): PortSide {
  const cB = center(endShape);
  const dx = cB.x - a.x;
  const dy = cB.y - a.y;
  if (startSide === "n" || startSide === "s") {
    if (Math.abs(dx) > Math.abs(dy) * 0.8 && Math.abs(dx) > endShape.w * 0.45) {
      return dx > 0 ? "w" : "e";
    }
    return dy >= 0 ? "n" : "s";
  }
  if (Math.abs(dy) > Math.abs(dx) * 0.8 && Math.abs(dy) > endShape.h * 0.45) {
    return dy > 0 ? "n" : "s";
  }
  return dx >= 0 ? "w" : "e";
}

function freeNormal(fixedSide: PortSide | null, dx: number, dy: number, towardEnd: boolean): Point {
  const sign = towardEnd ? 1 : -1;
  if (fixedSide === "n" || fixedSide === "s") {
    if (Math.abs(dx) > Math.abs(dy) * 0.65) return { x: (dx >= 0 ? 1 : -1) * sign, y: 0 };
    return { x: 0, y: (dy >= 0 ? 1 : -1) * sign };
  }
  if (fixedSide === "e" || fixedSide === "w") {
    if (Math.abs(dy) > Math.abs(dx) * 0.65) return { x: 0, y: (dy >= 0 ? 1 : -1) * sign };
    return { x: (dx >= 0 ? 1 : -1) * sign, y: 0 };
  }
  return Math.abs(dx) >= Math.abs(dy)
    ? { x: (dx >= 0 ? 1 : -1) * sign, y: 0 }
    : { x: 0, y: (dy >= 0 ? 1 : -1) * sign };
}

interface ConnectorCurve {
  a: Point;
  cp1: Point;
  cp2: Point;
  b: Point;
  curved: boolean;
}

function cubicPoint(a: Point, cp1: Point, cp2: Point, b: Point, t: number): Point {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * a.x + 3 * mt2 * t * cp1.x + 3 * mt * t2 * cp2.x + t2 * t * b.x,
    y: mt2 * mt * a.y + 3 * mt2 * t * cp1.y + 3 * mt * t2 * cp2.y + t2 * t * b.y,
  };
}

function sampleCubic(a: Point, cp1: Point, cp2: Point, b: Point, steps = 16): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) pts.push(cubicPoint(a, cp1, cp2, b, i / steps));
  return pts;
}

function buildArrowCubic(a: Point, b: Point, nA: Point, nB: Point): ConnectorCurve {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (dist < 10) return { a, cp1: a, cp2: b, b, curved: false };
  const handle = Math.min(Math.max(dist * 0.42, Math.min(dist * 0.55, 46)), 165);
  return {
    a,
    cp1: { x: a.x + nA.x * handle, y: a.y + nA.y * handle },
    cp2: { x: b.x + nB.x * handle, y: b.y + nB.y * handle },
    b,
    curved: true,
  };
}

function straightConnectorEnds(
  element: DrawingElement,
  start: DrawingElement | undefined,
  end: DrawingElement | undefined,
  points: Point[],
  byId: Map<string, DrawingElement>,
): [Point, Point] {
  if (start && end) {
    const cA = center(start);
    const cB = center(end);
    const dx = cB.x - cA.x;
    const dy = cB.y - cA.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.001) return [cA, cB];
    const gapT = ARROW_GAP / dist;
    const bareA = rayExitT(start, cB);
    const bareB = rayExitT(end, cA);
    let tA = bareA + gapT;
    let tB = bareB + gapT;
    if (tA + tB >= 0.96) {
      if (bareA + bareB < 0.96) {
        const slack = (0.96 - bareA - bareB) / 2;
        tA = bareA + slack;
        tB = bareB + slack;
      } else {
        tA = 0.25;
        tB = 0.25;
      }
    }
    let a: Point = { x: cA.x + dx * tA, y: cA.y + dy * tA };
    let b: Point = { x: cB.x - dx * tB, y: cB.y - dy * tB };
    const parallel = parallelOffsetInfo(element, byId);
    if (parallel) {
      const offset = (parallel.index - (parallel.count - 1) / 2) * PARALLEL_GAP * parallel.sign;
      const nx = -dy / dist;
      const ny = dx / dist;
      a = { x: a.x + nx * offset, y: a.y + ny * offset };
      b = { x: b.x + nx * offset, y: b.y + ny * offset };
    }
    return [a, b];
  }
  let a = start ? center(start) : points[0];
  let b = end ? center(end) : points[points.length - 1];
  if (start) a = edge(start, b);
  if (end) b = edge(end, a);
  return [a, b];
}

function connectorCurve(
  element: DrawingElement,
  byId: Map<string, DrawingElement>,
): ConnectorCurve {
  const points = strokePoints(element);
  const start = element.start ? byId.get(element.start) : undefined;
  const end = element.end ? byId.get(element.end) : undefined;
  if (element.type === "line") {
    const [a, b] = straightConnectorEnds(element, start, end, points, byId);
    return { a, cp1: a, cp2: b, b, curved: false };
  }
  if (start && end) {
    const startSide: PortSide = element.startPort ?? defaultSideToward(center(start), center(end));
    let a = shapePortPoint(start, startSide);
    const endSide: PortSide = element.endPort ?? smartEndSide(startSide, a, end);
    let b = shapePortPoint(end, endSide);
    const parallel = parallelOffsetInfo(element, byId);
    if (parallel) {
      const offset = (parallel.index - (parallel.count - 1) / 2) * PARALLEL_GAP * parallel.sign;
      const shift = (pt: Point, side: PortSide): Point =>
        side === "n" || side === "s"
          ? { x: pt.x + offset, y: pt.y }
          : { x: pt.x, y: pt.y + offset };
      a = shift(a, startSide);
      b = shift(b, endSide);
    }
    return buildArrowCubic(a, b, PORT_NORMALS[startSide], PORT_NORMALS[endSide]);
  }
  if (start) {
    const b = points[points.length - 1];
    const startSide: PortSide = element.startPort ?? defaultSideToward(center(start), b);
    const a = shapePortPoint(start, startSide);
    return buildArrowCubic(
      a,
      b,
      PORT_NORMALS[startSide],
      freeNormal(startSide, b.x - a.x, b.y - a.y, false),
    );
  }
  if (end) {
    const a = points[0];
    const endSide: PortSide = element.endPort ?? defaultSideToward(center(end), a);
    const b = shapePortPoint(end, endSide);
    return buildArrowCubic(
      a,
      b,
      freeNormal(endSide, b.x - a.x, b.y - a.y, true),
      PORT_NORMALS[endSide],
    );
  }
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 16 || Math.abs(dy) < 16) return { a, cp1: a, cp2: b, b, curved: false };
  return buildArrowCubic(a, b, freeNormal(null, dx, dy, true), freeNormal(null, dx, dy, false));
}

export function connectorEnds(
  element: DrawingElement,
  byId: Map<string, DrawingElement>,
): [Point, Point] {
  const { a, b } = connectorCurve(element, byId);
  return [a, b];
}

function elementBounds(element: DrawingElement, byId: Map<string, DrawingElement>) {
  if (element.type === "pen" || STROKES.has(element.type)) {
    let pts: Point[];
    if (element.type === "pen") {
      pts = strokePoints(element);
    } else {
      const curve = connectorCurve(element, byId);
      pts = curve.curved
        ? sampleCubic(curve.a, curve.cp1, curve.cp2, curve.b, 16)
        : [curve.a, curve.b];
    }
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: element.x, y: element.y, w: element.w, h: element.h };
}

export function normalizeDrawingElements(elements: DrawingElement[]): DrawingElement[] {
  if (!elements.length) return [];
  const cloned = elements.map((entry) => ({
    ...entry,
    ...(entry.points ? { points: entry.points.map(([px, py]): [number, number] => [px, py]) } : {}),
  }));
  const byId = new Map(cloned.map((entry) => [entry.id, entry]));
  const boxes = cloned.map((entry) => elementBounds(entry, byId));
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const dx = Math.round(PAD - minX);
  const dy = Math.round(PAD - minY);
  if (dx || dy) {
    for (const entry of cloned) {
      entry.x = tenth(entry.x + dx);
      entry.y = tenth(entry.y + dy);
    }
  }
  // Keep connector anchor points synchronized with their coupled shapes so bounds/freeze stay exact.
  const updatedById = new Map(cloned.map((entry) => [entry.id, entry]));
  for (const entry of cloned) {
    if ((entry.type === "arrow" || entry.type === "line") && (entry.start || entry.end)) {
      const [a, b] = connectorEnds(entry, updatedById);
      entry.x = tenth(a.x);
      entry.y = tenth(a.y);
      entry.points = [
        [0, 0],
        [tenth(b.x - a.x), tenth(b.y - a.y)],
      ];
    }
  }
  return cloned;
}

// ---- High-level diagram builder & patcher --------------------------------------------------

export interface DiagramNodeInput {
  id: string;
  label?: string;
  type?: "rect" | "ellipse" | "diamond" | "icon";
  icon?: string;
  color?: DrawingColor;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface DiagramEdgeInput {
  id?: string;
  from: string;
  to: string;
  label?: string;
  type?: "arrow" | "line";
  color?: DrawingColor;
}

export interface DiagramElementInput {
  id?: string;
  type: DrawingElement["type"];
  icon?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  points?: [number, number][];
  text?: string;
  color?: DrawingColor;
  start?: string;
  end?: string;
}

export interface DiagramElementPatch {
  id: string;
  type?: DrawingElement["type"];
  icon?: string | null;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  points?: [number, number][];
  text?: string | null;
  color?: DrawingColor;
  /** Shape id to couple start to, or `null` to decouple the start end. */
  start?: string | null;
  /** Shape id to couple end to, or `null` to decouple the end end. */
  end?: string | null;
}

function resolveRequiredIcon(raw: string): SpaceIconDefinition {
  const icon = resolveSpaceIcon(raw);
  if (icon) return icon;
  const suggestions = suggestSpaceIcons(raw, 5).map((entry) => entry.id);
  const hint = suggestions.length ? ` Closest matches: ${suggestions.join(", ")}.` : "";
  throw new Error(
    `Unknown architecture icon "${raw}".${hint} Call list_pimi_space_icons to browse available icons.`,
  );
}

function sanitizeId(raw: string | undefined, fallbackPrefix: string, used: Set<string>): string {
  const cleaned = raw?.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
  if (cleaned && !used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }
  let candidate = `${fallbackPrefix}_${randomUUID().slice(0, 8)}`;
  while (used.has(candidate)) candidate = `${fallbackPrefix}_${randomUUID().slice(0, 8)}`;
  used.add(candidate);
  return candidate;
}

function estimateNodeSize(type: "rect" | "ellipse" | "diamond" | "icon", label?: string) {
  const text = label?.trim() ?? "";
  if (type === "icon") {
    if (!text) return { w: 76, h: 76 };
    const lines = text.split("\n");
    const longest = Math.max(...lines.map((l) => l.length));
    const w = Math.min(240, Math.max(132, Math.ceil(longest * 11.8 + 34)));
    const wrappedLines = lines.reduce(
      (sum, l) => sum + Math.max(1, Math.ceil((l.length * 11.8) / Math.max(w - 22, 60))),
      0,
    );
    const h = Math.max(108, 66 + wrappedLines * 22 + 16);
    return { w, h };
  }
  if (!text) return type === "diamond" ? { w: 130, h: 86 } : { w: 140, h: 64 };
  const lines = text.split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  const w = Math.min(280, Math.max(130, Math.ceil(longest * 9.5 + 36)));
  const wrappedLines = lines.reduce(
    (sum, l) => sum + Math.max(1, Math.ceil((l.length * 9.5) / Math.max(w - 24, 60))),
    0,
  );
  const baseH = Math.max(60, wrappedLines * 24 + 26);
  if (type === "diamond") return { w: Math.round(w * 1.2), h: Math.round(baseH * 1.35) };
  if (type === "ellipse") return { w: Math.round(w * 1.1), h: Math.round(baseH * 1.1) };
  return { w, h: baseH };
}

function estimateTextSize(text: string) {
  const lines = text.split("\n");
  const longest = Math.max(1, ...lines.map((l) => l.length));
  return { w: Math.ceil(longest * 9.5 + 8), h: lines.length * 22 };
}

function coerceStrokeElement(
  raw: DiagramElementInput,
  id: string,
  color: DrawingColor,
): DrawingElement {
  const defaultPoints: [number, number][] =
    raw.type === "pen"
      ? [
          [0, 0],
          [1, 1],
        ]
      : [
          [0, 0],
          [tenth(raw.w ?? 120), tenth(raw.h ?? 0)],
        ];
  const points: [number, number][] =
    raw.points && raw.points.length >= 2
      ? raw.points.map(([px, py]) => [tenth(px), tenth(py)])
      : defaultPoints;
  if (raw.type === "pen") {
    return {
      id,
      type: "pen",
      x: tenth(raw.x ?? 0),
      y: tenth(raw.y ?? 0),
      w: 0,
      h: 0,
      points,
      color,
    };
  }
  return {
    id,
    type: raw.type as "arrow" | "line",
    x: tenth(raw.x ?? 0),
    y: tenth(raw.y ?? 0),
    w: 0,
    h: 0,
    points,
    ...(raw.text?.trim() ? { text: raw.text } : {}),
    color,
    ...(raw.start ? { start: raw.start } : {}),
    ...(raw.end ? { end: raw.end } : {}),
  };
}

function coerceIconElement(raw: DiagramElementInput, id: string): DrawingElement {
  if (!raw.icon) {
    throw new Error('Elements with type="icon" must specify an `icon` id (e.g. "aws:lambda").');
  }
  const iconDef = resolveRequiredIcon(raw.icon);
  const label = raw.text?.trim() || iconDef.shortLabel;
  const est = estimateNodeSize("icon", label);
  return {
    id,
    type: "icon",
    icon: iconDef.id,
    x: tenth(raw.x ?? 0),
    y: tenth(raw.y ?? 0),
    w: tenth(raw.w ?? est.w),
    h: tenth(raw.h ?? est.h),
    ...(label ? { text: label } : {}),
    color: raw.color ?? iconDef.defaultColor,
  };
}

export function coerceDrawingElement(
  raw: DiagramElementInput,
  usedIds: Set<string>,
): DrawingElement {
  const effectiveType: DrawingElement["type"] = raw.icon ? "icon" : raw.type;
  const id = sanitizeId(raw.id, effectiveType, usedIds);
  if (STROKES.has(effectiveType)) {
    return coerceStrokeElement(raw, id, raw.color ?? "ink");
  }
  if (effectiveType === "text") {
    const text = raw.text?.trim() || "Text";
    const est = estimateTextSize(text);
    return {
      id,
      type: "text",
      x: tenth(raw.x ?? 0),
      y: tenth(raw.y ?? 0),
      w: tenth(raw.w ?? est.w),
      h: tenth(raw.h ?? est.h),
      text,
      color: raw.color ?? "ink",
    };
  }
  if (effectiveType === "icon") {
    return coerceIconElement(raw, id);
  }
  const shapeType = effectiveType as "rect" | "ellipse" | "diamond";
  const est = estimateNodeSize(shapeType, raw.text);
  return {
    id,
    type: shapeType,
    x: tenth(raw.x ?? 0),
    y: tenth(raw.y ?? 0),
    w: tenth(raw.w ?? est.w),
    h: tenth(raw.h ?? est.h),
    ...(raw.text?.trim() ? { text: raw.text } : {}),
    color: raw.color ?? "ink",
  };
}

function assignNodeLayers(
  nodes: DiagramNodeInput[],
  edges: DiagramEdgeInput[],
): Map<string, number> {
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const link of edges) {
    if (outgoing.has(link.from) && inDegree.has(link.to) && link.from !== link.to) {
      outgoing.get(link.from)!.push(link.to);
      inDegree.set(link.to, (inDegree.get(link.to) ?? 0) + 1);
    }
  }
  const layer = new Map<string, number>();
  const queue = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  if (!queue.length) queue.push(nodes[0].id);
  for (const root of queue) layer.set(root, 0);
  let cursor = 0;
  const maxSteps = nodes.length * nodes.length + 10;
  while (cursor < queue.length && cursor < maxSteps) {
    const current = queue[cursor++];
    const curLayer = layer.get(current) ?? 0;
    for (const next of outgoing.get(current) ?? []) {
      const nextLayer = curLayer + 1;
      if (nextLayer > (layer.get(next) ?? -1) && nextLayer < nodes.length) {
        layer.set(next, nextLayer);
        queue.push(next);
      }
    }
  }
  for (const node of nodes) {
    if (!layer.has(node.id)) layer.set(node.id, 0);
  }
  return layer;
}

function computeNodePositions(
  nodes: DiagramNodeInput[],
  layer: Map<string, number>,
  sizes: Map<string, { w: number; h: number }>,
  direction: "LR" | "TB",
  hasTitle: boolean,
): Map<string, { x: number; y: number }> {
  const byLayer = new Map<number, DiagramNodeInput[]>();
  for (const node of nodes) {
    const l = layer.get(node.id) ?? 0;
    const list = byLayer.get(l) ?? [];
    list.push(node);
    byLayer.set(l, list);
  }
  const layerKeys = [...byLayer.keys()].sort((a, b) => a - b);
  const primaryGap = 90;
  const secondaryGap = 48;
  const isLR = direction === "LR";
  const layerSpans = layerKeys.map((k) => {
    const group = byLayer.get(k)!;
    const span = group.reduce(
      (sum, n) => sum + (isLR ? sizes.get(n.id)!.h : sizes.get(n.id)!.w),
      0,
    );
    return span + secondaryGap * Math.max(0, group.length - 1);
  });
  const maxSpan = Math.max(0, ...layerSpans);
  const placedPos = new Map<string, { x: number; y: number }>();
  let primaryOffset = hasTitle ? 64 : 0;

  for (let i = 0; i < layerKeys.length; i++) {
    const group = byLayer.get(layerKeys[i])!;
    let secondaryOffset = Math.round((maxSpan - layerSpans[i]) / 2);
    let maxPrimary = 0;
    for (const node of group) {
      const size = sizes.get(node.id)!;
      const autoX = isLR ? primaryOffset : secondaryOffset;
      const autoY = isLR ? secondaryOffset + (hasTitle ? 52 : 0) : primaryOffset;
      placedPos.set(node.id, { x: node.x ?? autoX, y: node.y ?? autoY });
      secondaryOffset += (isLR ? size.h : size.w) + secondaryGap;
      maxPrimary = Math.max(maxPrimary, isLR ? size.w : size.h);
    }
    primaryOffset += maxPrimary + primaryGap;
  }
  return placedPos;
}

interface ResolvedDiagramNodeMeta {
  type: "rect" | "ellipse" | "diamond" | "icon";
  iconDef?: SpaceIconDefinition;
  label?: string;
  size: { w: number; h: number };
}

function resolveDiagramNodeMeta(node: DiagramNodeInput): ResolvedDiagramNodeMeta {
  const iconDef = node.icon ? resolveRequiredIcon(node.icon) : undefined;
  if (node.type === "icon" && !iconDef) {
    throw new Error(`Node "${node.id}" has type="icon" but no \`icon\` id was provided.`);
  }
  const type: ResolvedDiagramNodeMeta["type"] = iconDef ? "icon" : (node.type ?? "rect");
  const label = node.label?.trim() || iconDef?.shortLabel;
  const est = estimateNodeSize(type, label);
  return { type, iconDef, label, size: { w: node.w ?? est.w, h: node.h ?? est.h } };
}

function buildNodesAndEdges(
  nodes: DiagramNodeInput[],
  edges: DiagramEdgeInput[],
  direction: "LR" | "TB",
  hasTitle: boolean,
  usedIds: Set<string>,
): { elements: DrawingElement[]; nodeIdMap: Map<string, string> } {
  const nodeIdMap = new Map<string, string>();
  const elements: DrawingElement[] = [];
  if (!nodes.length) return { elements, nodeIdMap };

  const nodeMeta = new Map<string, ResolvedDiagramNodeMeta>();
  const sizes = new Map<string, { w: number; h: number }>();
  for (const node of nodes) {
    const meta = resolveDiagramNodeMeta(node);
    nodeMeta.set(node.id, meta);
    sizes.set(node.id, meta.size);
  }
  const layer = assignNodeLayers(nodes, edges);
  const placedPos = computeNodePositions(nodes, layer, sizes, direction, hasTitle);

  for (const node of nodes) {
    const { type, iconDef, label, size } = nodeMeta.get(node.id)!;
    const pos = placedPos.get(node.id)!;
    const actualId = sanitizeId(node.id, type, usedIds);
    nodeIdMap.set(node.id, actualId);
    elements.push({
      id: actualId,
      type,
      ...(iconDef ? { icon: iconDef.id } : {}),
      x: tenth(pos.x),
      y: tenth(pos.y),
      w: tenth(size.w),
      h: tenth(size.h),
      ...(label ? { text: label } : {}),
      color: node.color ?? iconDef?.defaultColor ?? "ink",
    });
  }

  for (const link of edges) {
    const startId = nodeIdMap.get(link.from);
    const endId = nodeIdMap.get(link.to);
    if (!startId || !endId || startId === endId) continue;
    elements.push({
      id: sanitizeId(link.id, link.type ?? "arrow", usedIds),
      type: link.type ?? "arrow",
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      points: [
        [0, 0],
        [0, 0],
      ],
      ...(link.label?.trim() ? { text: link.label.trim() } : {}),
      color: link.color ?? "ink",
      start: startId,
      end: endId,
    });
  }

  return { elements, nodeIdMap };
}

/**
 * Builds validated, normalized DrawingElements from high-level nodes + edges (with clean layered
 * auto-layout when coordinates are omitted) and/or raw elements.
 */
export function buildDiagramElements(input: {
  title?: string;
  direction?: "LR" | "TB";
  nodes?: DiagramNodeInput[];
  edges?: DiagramEdgeInput[];
  elements?: DiagramElementInput[];
}): DrawingElement[] {
  const usedIds = new Set<string>();
  const direction = input.direction ?? "LR";
  const hasTitle = Boolean(input.title?.trim());
  const { elements, nodeIdMap } = buildNodesAndEdges(
    input.nodes ?? [],
    input.edges ?? [],
    direction,
    hasTitle,
    usedIds,
  );

  for (const raw of input.elements ?? []) {
    const mappedStart = raw.start ? (nodeIdMap.get(raw.start) ?? raw.start) : undefined;
    const mappedEnd = raw.end ? (nodeIdMap.get(raw.end) ?? raw.end) : undefined;
    elements.push(coerceDrawingElement({ ...raw, start: mappedStart, end: mappedEnd }, usedIds));
  }

  if (hasTitle && elements.length) {
    const title = input.title!.trim();
    const titleSize = estimateTextSize(title);
    const byId = new Map(elements.map((e) => [e.id, e]));
    const boxes = elements.map((e) => elementBounds(e, byId));
    elements.unshift({
      id: sanitizeId("title", "text", usedIds),
      type: "text",
      x: tenth(Math.min(...boxes.map((b) => b.x))),
      y: tenth(Math.min(...boxes.map((b) => b.y)) - titleSize.h - 20),
      w: tenth(titleSize.w),
      h: tenth(titleSize.h),
      text: title,
      color: "ink",
    });
  }

  const normalized = normalizeDrawingElements(elements);
  const parsed = parseDrawing(JSON.stringify({ elements: normalized }));
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.elements;
}

function freezeConnectorForRemoval(
  entry: DrawingElement,
  removeSet: Set<string>,
  byId: Map<string, DrawingElement>,
): void {
  if (entry.type !== "arrow" && entry.type !== "line") return;
  const startRemoved = Boolean(entry.start && removeSet.has(entry.start));
  const endRemoved = Boolean(entry.end && removeSet.has(entry.end));
  if (!startRemoved && !endRemoved) return;
  const [a, b] = connectorEnds(entry, byId);
  entry.x = tenth(a.x);
  entry.y = tenth(a.y);
  entry.points = [
    [0, 0],
    [tenth(b.x - a.x), tenth(b.y - a.y)],
  ];
  if (startRemoved) {
    delete entry.start;
    delete entry.startPort;
  }
  if (endRemoved) {
    delete entry.end;
    delete entry.endPort;
  }
}

function applyIconPatch(target: DrawingElement, update: DiagramElementPatch): void {
  if (update.type !== undefined) target.type = update.type;
  if (update.icon === null) {
    delete target.icon;
    if (target.type === "icon") target.type = "rect";
    return;
  }
  if (update.icon !== undefined) {
    const iconDef = resolveRequiredIcon(update.icon);
    target.type = "icon";
    target.icon = iconDef.id;
    return;
  }
  if (update.type !== undefined && update.type !== "icon") {
    delete target.icon;
  }
}

function applyElementPatch(
  target: DrawingElement,
  update: DiagramElementPatch,
  byId: Map<string, DrawingElement>,
): void {
  const isConnector = target.type === "arrow" || target.type === "line";
  if (isConnector && (update.start === null || update.end === null)) {
    const [a, b] = connectorEnds(target, byId);
    target.x = tenth(a.x);
    target.y = tenth(a.y);
    target.points = [
      [0, 0],
      [tenth(b.x - a.x), tenth(b.y - a.y)],
    ];
  }
  applyIconPatch(target, update);
  if (update.x !== undefined) target.x = tenth(update.x);
  if (update.y !== undefined) target.y = tenth(update.y);
  if (update.w !== undefined) target.w = tenth(update.w);
  if (update.h !== undefined) target.h = tenth(update.h);
  if (update.points !== undefined) {
    target.points = update.points.map(([px, py]) => [tenth(px), tenth(py)]);
  }
  if (update.color !== undefined) target.color = update.color;
  if (update.text === null) delete target.text;
  else if (update.text !== undefined) target.text = update.text;
  if (update.start === null) {
    delete target.start;
    delete target.startPort;
  } else if (update.start !== undefined) target.start = update.start;
  if (update.end === null) {
    delete target.end;
    delete target.endPort;
  } else if (update.end !== undefined) target.end = update.end;
}

/**
 * Surgically patches an existing diagram's elements (add, update, couple/decouple, remove).
 */
export function patchDiagramElements(
  existing: DrawingElement[],
  patch: {
    addElements?: DiagramElementInput[];
    updateElements?: DiagramElementPatch[];
    removeElementIds?: string[];
  },
): DrawingElement[] {
  const next = existing.map((entry) => ({
    ...entry,
    ...(entry.points ? { points: entry.points.map(([px, py]): [number, number] => [px, py]) } : {}),
  }));
  const removeSet = new Set(patch.removeElementIds ?? []);
  if (removeSet.size) {
    const byId = new Map(next.map((entry) => [entry.id, entry]));
    for (const entry of next) {
      if (!removeSet.has(entry.id)) freezeConnectorForRemoval(entry, removeSet, byId);
    }
  }
  const kept = next.filter((entry) => !removeSet.has(entry.id));
  const usedIds = new Set(kept.map((entry) => entry.id));

  for (const raw of patch.addElements ?? []) {
    kept.push(coerceDrawingElement(raw, usedIds));
  }

  const byId = new Map(kept.map((entry) => [entry.id, entry]));
  for (const update of patch.updateElements ?? []) {
    const target = byId.get(update.id);
    if (target) applyElementPatch(target, update, byId);
  }

  const normalized = normalizeDrawingElements(kept);
  const parsed = parseDrawing(JSON.stringify({ elements: normalized }));
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.elements;
}

// ---- Zero-dependency PNG rasterizer --------------------------------------------------------

class RasterCanvas {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;

  constructor(width: number, height: number) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.rgba = new Uint8Array(this.width * this.height * 4);
    this.rgba.fill(255); // Solid white background (dark marks on white, matching spaces-drawing.js)
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, alpha: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || alpha <= 0) return;
    const idx = (y * this.width + x) * 4;
    const a = Math.min(1, alpha);
    const inv = 1 - a;
    this.rgba[idx] = Math.round(r * a + this.rgba[idx] * inv);
    this.rgba[idx + 1] = Math.round(g * a + this.rgba[idx + 1] * inv);
    this.rgba[idx + 2] = Math.round(b * a + this.rgba[idx + 2] * inv);
    this.rgba[idx + 3] = 255;
  }

  fillRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    color: readonly [number, number, number],
    alpha: number,
  ) {
    const rr = Math.min(r, w / 2, h / 2);
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width - 1, Math.ceil(x + w));
    const y1 = Math.min(this.height - 1, Math.ceil(y + h));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        const dx = Math.max(x + rr - cx, 0, cx - (x + w - rr));
        const dy = Math.max(y + rr - cy, 0, cy - (y + h - rr));
        if (dx * dx + dy * dy <= rr * rr) {
          this.blendPixel(px, py, color[0], color[1], color[2], alpha);
        }
      }
    }
  }

  fillCircle(
    cx: number,
    cy: number,
    r: number,
    color: readonly [number, number, number],
    alpha: number,
  ) {
    const x0 = Math.max(0, Math.floor(cx - r - 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + r + 1));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + r + 1));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
        if (dist <= r + 0.5) {
          const a = dist <= r - 0.5 ? alpha : alpha * Math.max(0, r + 0.5 - dist);
          this.blendPixel(px, py, color[0], color[1], color[2], a);
        }
      }
    }
  }

  drawIconPrimitives(
    primitives: readonly SpaceIconPrimitive[],
    ox: number,
    oy: number,
    iconScale: number,
    color: readonly [number, number, number],
  ) {
    for (const prim of primitives) {
      const sw = Math.max(1.2, (prim.strokeWidth ?? 1.75) * iconScale);
      if (prim.kind === "rect") {
        if (prim.fill === "tint") {
          this.fillRoundedRect(
            ox + prim.x * iconScale,
            oy + prim.y * iconScale,
            prim.w * iconScale,
            prim.h * iconScale,
            (prim.rx ?? 0) * iconScale,
            color,
            0.12,
          );
        }
        this.drawRoundedRect(
          ox + prim.x * iconScale,
          oy + prim.y * iconScale,
          prim.w * iconScale,
          prim.h * iconScale,
          (prim.rx ?? 0) * iconScale,
          sw,
          color,
        );
      } else if (prim.kind === "circle") {
        if (prim.fill === "current" || prim.fill === "tint") {
          this.fillCircle(
            ox + prim.cx * iconScale,
            oy + prim.cy * iconScale,
            prim.r * iconScale,
            color,
            prim.fill === "current" ? 0.95 : 0.14,
          );
        }
        if (prim.fill !== "current") {
          this.drawEllipse(
            ox + prim.cx * iconScale,
            oy + prim.cy * iconScale,
            prim.r * iconScale,
            prim.r * iconScale,
            sw,
            color,
          );
        }
      } else if (prim.kind === "ellipse") {
        this.drawEllipse(
          ox + prim.cx * iconScale,
          oy + prim.cy * iconScale,
          prim.rx * iconScale,
          prim.ry * iconScale,
          sw,
          color,
        );
      } else if (prim.kind === "line") {
        this.drawSegment(
          ox + prim.x1 * iconScale,
          oy + prim.y1 * iconScale,
          ox + prim.x2 * iconScale,
          oy + prim.y2 * iconScale,
          sw,
          color,
        );
      } else if (prim.kind === "polyline") {
        const pts = prim.points.map(([px, py]) => ({
          x: ox + px * iconScale,
          y: oy + py * iconScale,
        }));
        this.drawPolyline(pts, sw, color, Boolean(prim.closed));
      } else if (prim.kind === "path") {
        for (const sub of tessellateSvgPath(prim.d)) {
          const pts = sub.points.map((pt) => ({
            x: ox + pt.x * iconScale,
            y: oy + pt.y * iconScale,
          }));
          this.drawPolyline(pts, sw, color, sub.closed);
        }
      }
    }
  }

  fillRect(x: number, y: number, w: number, h: number, color: readonly [number, number, number]) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width - 1, Math.ceil(x + w));
    const y1 = Math.min(this.height - 1, Math.ceil(y + h));
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        this.blendPixel(px, py, color[0], color[1], color[2], 1);
      }
    }
  }

  drawSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    thickness: number,
    color: readonly [number, number, number],
  ) {
    const radius = Math.max(0.75, thickness / 2);
    const pad = Math.ceil(radius + 1.5);
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - pad));
    const maxX = Math.min(this.width - 1, Math.ceil(Math.max(x0, x1) + pad));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(y0, y1) + pad));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((cx - x0) * dx + (cy - y0) * dy) / len2)) : 0;
        const dist = Math.hypot(cx - (x0 + t * dx), cy - (y0 + t * dy));
        if (dist <= radius + 0.8) {
          const alpha = dist <= radius - 0.5 ? 1 : Math.max(0, (radius + 0.8 - dist) / 1.3);
          this.blendPixel(px, py, color[0], color[1], color[2], alpha);
        }
      }
    }
  }

  drawPolyline(
    pts: Point[],
    thickness: number,
    color: readonly [number, number, number],
    closed = false,
  ) {
    for (let i = 1; i < pts.length; i++) {
      this.drawSegment(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y, thickness, color);
    }
    if (closed && pts.length > 2) {
      const last = pts[pts.length - 1];
      this.drawSegment(last.x, last.y, pts[0].x, pts[0].y, thickness, color);
    }
  }

  drawRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    thickness: number,
    color: readonly [number, number, number],
  ) {
    const cr = Math.min(r, w / 2, h / 2);
    const pts: Point[] = [];
    const arc = (cx: number, cy: number, a0: number, a1: number) => {
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        pts.push({ x: cx + Math.cos(a) * cr, y: cy + Math.sin(a) * cr });
      }
    };
    arc(x + w - cr, y + cr, -Math.PI / 2, 0);
    arc(x + w - cr, y + h - cr, 0, Math.PI / 2);
    arc(x + cr, y + h - cr, Math.PI / 2, Math.PI);
    arc(x + cr, y + cr, Math.PI, Math.PI * 1.5);
    this.drawPolyline(pts, thickness, color, true);
  }

  drawEllipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    thickness: number,
    color: readonly [number, number, number],
  ) {
    const steps = Math.max(24, Math.min(96, Math.round(Math.max(rx, ry) * 0.9)));
    const pts: Point[] = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    this.drawPolyline(pts, thickness, color, true);
  }

  drawGlyph(
    glyph: readonly string[],
    gx: number,
    gy: number,
    pixel: number,
    color: readonly [number, number, number],
  ) {
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if (bits[col] === "1") {
          this.fillRect(gx + col * pixel, gy + row * pixel, pixel - 1, pixel - 1, color);
        }
      }
    }
  }

  drawTextLines(
    lines: string[],
    anchorX: number,
    topY: number,
    align: "start" | "middle",
    scale: number,
    color: readonly [number, number, number],
    halo: boolean,
  ) {
    const pixel = Math.max(1, Math.round(scale * 1.6));
    const charW = 6 * pixel;
    const lineH = Math.round(22 * scale);
    lines.forEach((line, lineIndex) => {
      const upper = line.toUpperCase();
      const totalW = Math.max(0, upper.length * charW - pixel);
      const startX = align === "middle" ? Math.round(anchorX - totalW / 2) : Math.round(anchorX);
      const startY = Math.round(topY + lineIndex * lineH + Math.max(0, (lineH - 7 * pixel) / 2));
      if (halo && upper.trim()) {
        this.fillRect(startX - 4, startY - 3, totalW + 8, 7 * pixel + 6, [255, 255, 255]);
      }
      for (let ci = 0; ci < upper.length; ci++) {
        this.drawGlyph(GLYPHS[upper[ci]] ?? GLYPHS["?"], startX + ci * charW, startY, pixel, color);
      }
    });
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 4, "ascii");
  const body = Buffer.concat([header.subarray(4), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([header, data, crc]);
}

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const signature = Buffer.from("89504e470d0a1a0a", "hex");
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const compressed = deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function wrapBitmapText(text: string, maxWidthPx: number, scale: number): string[] {
  const charW = 6 * Math.max(1, Math.round(scale * 1.6));
  const maxChars = Math.max(4, Math.floor(maxWidthPx / charW));
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (line.trim() && (line + word).trimEnd().length > maxChars) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else {
        line += word;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// Lightweight SVG path tessellator (M/L/H/V/Q/C/Z) for server-side vector icon PNG export.
function tessellateSvgPath(d: string): Array<{ points: Point[]; closed: boolean }> {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[+-]?\d+)?/g) ?? [];
  const subpaths: Array<{ points: Point[]; closed: boolean }> = [];
  let idx = 0;
  let cmd = "";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let current: Point[] = [];
  const nextNum = () => Number(tokens[idx++] ?? 0);
  const flush = (closed: boolean) => {
    if (current.length >= 2) subpaths.push({ points: current, closed });
    current = [];
  };
  while (idx < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[idx]!)) cmd = tokens[idx++]!;
    if (cmd === "M") {
      flush(false);
      cx = nextNum();
      cy = nextNum();
      sx = cx;
      sy = cy;
      current.push({ x: cx, y: cy });
      cmd = "L";
    } else if (cmd === "L") {
      cx = nextNum();
      cy = nextNum();
      current.push({ x: cx, y: cy });
    } else if (cmd === "H") {
      cx = nextNum();
      current.push({ x: cx, y: cy });
    } else if (cmd === "V") {
      cy = nextNum();
      current.push({ x: cx, y: cy });
    } else if (cmd === "Q") {
      const qx = nextNum();
      const qy = nextNum();
      const x = nextNum();
      const y = nextNum();
      for (let s = 1; s <= 10; s++) {
        const t = s / 10;
        const m = 1 - t;
        current.push({
          x: m * m * cx + 2 * m * t * qx + t * t * x,
          y: m * m * cy + 2 * m * t * qy + t * t * y,
        });
      }
      cx = x;
      cy = y;
    } else if (cmd === "C") {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      const x = nextNum();
      const y = nextNum();
      for (let s = 1; s <= 12; s++) {
        const t = s / 12;
        const m = 1 - t;
        current.push({
          x: m * m * m * cx + 3 * m * m * t * x1 + 3 * m * t * t * x2 + t * t * t * x,
          y: m * m * m * cy + 3 * m * m * t * y1 + 3 * m * t * t * y2 + t * t * t * y,
        });
      }
      cx = x;
      cy = y;
    } else if (cmd === "Z" || cmd === "z") {
      flush(true);
      cx = sx;
      cy = sy;
      cmd = "";
    } else {
      idx++;
    }
  }
  flush(false);
  return subpaths;
}

function renderConnectorShape(
  canvas: RasterCanvas,
  el: DrawingElement,
  byId: Map<string, DrawingElement>,
  scale: number,
  strokeW: number,
  color: readonly [number, number, number],
): void {
  const curve = connectorCurve(el, byId);
  const { a, cp1, cp2, b, curved } = curve;
  const pts = curved
    ? sampleCubic(a, cp1, cp2, b, 20).map((p) => ({ x: p.x * scale, y: p.y * scale }))
    : [
        { x: a.x * scale, y: a.y * scale },
        { x: b.x * scale, y: b.y * scale },
      ];
  canvas.drawPolyline(pts, strokeW, color, false);
  const bx = b.x * scale;
  const by = b.y * scale;
  if (el.type === "arrow" && Math.hypot(b.x - a.x, b.y - a.y) > 2) {
    let tx = curved ? b.x - cp2.x : b.x - a.x;
    let ty = curved ? b.y - cp2.y : b.y - a.y;
    if (Math.hypot(tx, ty) < 0.01) {
      tx = b.x - cp1.x;
      ty = b.y - cp1.y;
    }
    if (Math.hypot(tx, ty) < 0.01) {
      tx = b.x - a.x;
      ty = b.y - a.y;
    }
    const angle = Math.atan2(ty, tx);
    const headLen = HEAD * scale;
    const lx = bx - headLen * Math.cos(angle + 0.48);
    const ly = by - headLen * Math.sin(angle + 0.48);
    const rx = bx - headLen * Math.cos(angle - 0.48);
    const ry = by - headLen * Math.sin(angle - 0.48);
    canvas.drawSegment(lx, ly, bx, by, strokeW, color);
    canvas.drawSegment(bx, by, rx, ry, strokeW, color);
  }
}

function renderElementShape(
  canvas: RasterCanvas,
  el: DrawingElement,
  byId: Map<string, DrawingElement>,
  scale: number,
  strokeW: number,
  color: readonly [number, number, number],
): void {
  if (el.type === "rect") {
    canvas.drawRoundedRect(
      el.x * scale,
      el.y * scale,
      el.w * scale,
      el.h * scale,
      10 * scale,
      strokeW,
      color,
    );
    return;
  }
  if (el.type === "ellipse") {
    canvas.drawEllipse(
      (el.x + el.w / 2) * scale,
      (el.y + el.h / 2) * scale,
      (el.w / 2) * scale,
      (el.h / 2) * scale,
      strokeW,
      color,
    );
    return;
  }
  if (el.type === "diamond") {
    const cx = (el.x + el.w / 2) * scale;
    const cy = (el.y + el.h / 2) * scale;
    canvas.drawPolyline(
      [
        { x: cx, y: el.y * scale },
        { x: (el.x + el.w) * scale, y: cy },
        { x: cx, y: (el.y + el.h) * scale },
        { x: el.x * scale, y: cy },
      ],
      strokeW,
      color,
      true,
    );
    return;
  }
  if (el.type === "icon") {
    canvas.fillRoundedRect(
      el.x * scale,
      el.y * scale,
      el.w * scale,
      el.h * scale,
      12 * scale,
      color,
      0.07,
    );
    canvas.drawRoundedRect(
      el.x * scale,
      el.y * scale,
      el.w * scale,
      el.h * scale,
      12 * scale,
      strokeW,
      color,
    );
    const iconDef = el.icon ? SPACES_ICON_BY_ID.get(el.icon) : undefined;
    if (!iconDef) return;
    const hasLabel = Boolean(el.text?.trim());
    const ratio = hasLabel ? 0.44 : 0.56;
    const glyphBox = Math.max(20, Math.min(el.w * ratio, el.h * ratio) * scale);
    const gx = (el.x + el.w / 2) * scale - glyphBox / 2;
    const gy = hasLabel
      ? (el.y + Math.max(10, el.h * 0.14)) * scale
      : (el.y + el.h / 2) * scale - glyphBox / 2;
    canvas.drawIconPrimitives(iconDef.paths, gx, gy, glyphBox / 24, color);
    return;
  }
  if (el.type === "pen") {
    const pts = strokePoints(el).map((p) => ({ x: p.x * scale, y: p.y * scale }));
    canvas.drawPolyline(pts, Math.max(2.2, 2.5 * scale), color, false);
    return;
  }
  if (el.type === "arrow" || el.type === "line") {
    renderConnectorShape(canvas, el, byId, scale, strokeW, color);
  }
}

function renderElementLabel(
  canvas: RasterCanvas,
  el: DrawingElement,
  byId: Map<string, DrawingElement>,
  scale: number,
  color: readonly [number, number, number],
): void {
  if (!el.text?.trim()) return;
  if (el.type === "text") {
    canvas.drawTextLines(
      el.text.split("\n"),
      el.x * scale,
      el.y * scale,
      "start",
      scale,
      color,
      false,
    );
    return;
  }
  if (el.type === "icon") {
    const lines = wrapBitmapText(el.text, Math.max(40, (el.w - 18) * scale), scale);
    const totalH = lines.length * 20 * scale;
    const textTop = Math.max((el.y + el.h * 0.58) * scale, (el.y + el.h - 10) * scale - totalH);
    canvas.drawTextLines(lines, (el.x + el.w / 2) * scale, textTop, "middle", scale, color, false);
    return;
  }
  if (SHAPES.has(el.type)) {
    const lines = wrapBitmapText(el.text, Math.max(40, (el.w - 20) * scale), scale);
    const totalH = lines.length * 22 * scale;
    canvas.drawTextLines(
      lines,
      (el.x + el.w / 2) * scale,
      (el.y + el.h / 2) * scale - totalH / 2,
      "middle",
      scale,
      color,
      false,
    );
    return;
  }
  if (STROKES.has(el.type)) {
    const curve = connectorCurve(el, byId);
    const mid = curve.curved
      ? cubicPoint(curve.a, curve.cp1, curve.cp2, curve.b, 0.5)
      : { x: (curve.a.x + curve.b.x) / 2, y: (curve.a.y + curve.b.y) / 2 };
    const lines = el.text.split("\n");
    const totalH = lines.length * 22 * scale;
    canvas.drawTextLines(
      lines,
      mid.x * scale,
      mid.y * scale - totalH / 2,
      "middle",
      scale,
      color,
      true,
    );
  }
}

/** Renders validated Spaces drawing elements to a clean PNG buffer for agent inspection. */
export function renderDrawingPng(elements: DrawingElement[]): Buffer {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const boxes = elements.map((e) => elementBounds(e, byId));
  const maxX = boxes.length ? Math.max(...boxes.map((b) => b.x + b.w)) : 200;
  const maxY = boxes.length ? Math.max(...boxes.map((b) => b.y + b.h)) : 120;
  const width = Math.max(120, Math.ceil(maxX + PAD));
  const height = Math.max(80, Math.ceil(maxY + PAD));
  const scale = Math.min(1.5, MAX_SIDE / Math.max(width, height));
  const canvas = new RasterCanvas(Math.round(width * scale), Math.round(height * scale));
  const strokeW = Math.max(1.8, 2 * scale);

  for (const el of elements) {
    const color = PALETTE[el.color] ?? PALETTE.ink;
    renderElementShape(canvas, el, byId, scale, strokeW, color);
    renderElementLabel(canvas, el, byId, scale, color);
  }

  return encodePng(canvas.width, canvas.height, canvas.rgba);
}
