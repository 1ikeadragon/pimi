// Pimi. PolyForm-Noncommercial-1.0.0.
// Drawings on the Spaces canvas. A drawing is a list of elements in its own coordinates (the
// server validates the same shape in pimi-space-drawing.ts). The page renders them as SVG; the
// saved PNG for agents is painted from the same path data with Canvas 2D, so the page needs no
// blob: or data: images.

import { SPACES_ICON_BY_ID } from "./spaces-icons.js";

export const PAD = 28;
export const SHAPES = new Set(["rect", "ellipse", "diamond", "icon"]);
export const CONNECTABLE = new Set(["rect", "ellipse", "diamond", "icon", "text"]);
export const STROKES = new Set(["pen", "arrow", "line"]);
export const FONT_SIZE = 16;
export const LINE_HEIGHT = 22;
const LABEL_INSET = 10;
const ARROW_GAP = 5;
const PARALLEL_GAP = 14;
const HEAD = 13;
const SVG = "http://www.w3.org/2000/svg";
// The PNG is read by agents, so it is always dark marks on white whatever the page theme is.
const PRINT = {
  ink: "#17171a",
  red: "#d1343a",
  blue: "#265eab",
  green: "#17834f",
  amber: "#b4610c",
  pink: "#be185d",
};
const MAX_IMAGE_SIDE = 2048;

let measure;
let cachedFont = "";
let measuredFont = "";
const wrapCache = new Map();
const MAX_WRAP_CACHE = 400;

function font() {
  if (!cachedFont) {
    cachedFont = `${FONT_SIZE}px ${getComputedStyle(document.body).fontFamily}`;
  }
  return cachedFont;
}
function textWidth(text) {
  measure ??= document.createElement("canvas").getContext("2d");
  const currentFont = font();
  if (measuredFont !== currentFont) {
    measure.font = currentFont;
    measuredFont = currentFont;
  }
  return measure.measureText(text).width;
}

/** The size free text takes: one line per newline, no wrapping. */
export function textBox(text) {
  const lines = text.split("\n");
  return {
    w: Math.ceil(Math.max(8, ...lines.map(textWidth))),
    h: lines.length * LINE_HEIGHT,
  };
}

/** Breaks a label into lines that fit `width`, keeping the author's newlines. */
function wrap(text, width) {
  const key = `${Math.round(width)}\0${text}`;
  const cached = wrapCache.get(key);
  if (cached) return cached;
  const lines = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      const next = line + word;
      if (line.trim() && textWidth(next.trimEnd()) > width) {
        lines.push(line.trimEnd());
        line = word.trimStart();
      } else line = next;
    }
    lines.push(line.trimEnd());
  }
  if (wrapCache.size >= MAX_WRAP_CACHE) wrapCache.clear();
  wrapCache.set(key, lines);
  return lines;
}

const round = (value) => Math.round(value * 10) / 10;

function strokePoints(element) {
  return element.points.map(([x, y]) => ({ x: element.x + x, y: element.y + y }));
}

function center(element) {
  return { x: element.x + element.w / 2, y: element.y + element.h / 2 };
}

// Parametric distance `t` along the ray from `shape`'s centre to `toward` where it exits the outline.
function rayExitT(shape, toward) {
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

// Where the ray from a shape's centre toward `toward` leaves its outline, clamped so closely
// placed or overlapping shapes never invert the connector direction.
export function edge(shape, toward, maxT = 0.96) {
  const c = center(shape);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return c;
  const exitT = rayExitT(shape, toward);
  const gapT = ARROW_GAP / dist;
  const t = Math.min(exitT + gapT, maxT);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

const parallelSlotCache = new WeakMap();

function parallelOffsetInfo(element, byId) {
  if (!element.start || !element.end) return null;
  let map = parallelSlotCache.get(byId);
  if (!map) {
    map = new Map();
    const groups = new Map();
    for (const entry of byId.values()) {
      if ((entry.type !== "arrow" && entry.type !== "line") || !entry.start || !entry.end) continue;
      if (!byId.has(entry.start) || !byId.has(entry.end)) continue;
      const key =
        entry.start < entry.end ? `${entry.start}\0${entry.end}` : `${entry.end}\0${entry.start}`;
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(entry);
    }
    for (const list of groups.values()) {
      if (list.length <= 1) continue;
      const firstKey = list[0].start < list[0].end ? list[0].start : list[0].end;
      list.forEach((entry, index) => {
        map.set(entry.id, {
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

const PORT_NORMALS = {
  n: { x: 0, y: -1 },
  e: { x: 1, y: 0 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
};

function shapePortPoint(shape, side) {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  if (side === "n") return { x: cx, y: shape.y - ARROW_GAP };
  if (side === "e") return { x: shape.x + shape.w + ARROW_GAP, y: cy };
  if (side === "s") return { x: cx, y: shape.y + shape.h + ARROW_GAP };
  return { x: shape.x - ARROW_GAP, y: cy };
}

/** Picks the N/E/S/W port side of `shape` closest to `point`. */
export function nearestPortSide(shape, point) {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  const hw = Math.max(shape.w / 2, 1);
  const hh = Math.max(shape.h / 2, 1);
  const nx = (point.x - cx) / hw;
  const ny = (point.y - cy) / hh;
  if (Math.abs(nx) >= Math.abs(ny)) return nx >= 0 ? "e" : "w";
  return ny >= 0 ? "s" : "n";
}

function defaultSideToward(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "e" : "w";
  return dy >= 0 ? "s" : "n";
}

function smartEndSide(startSide, a, endShape) {
  const cB = center(endShape);
  const dx = cB.x - a.x;
  const dy = cB.y - a.y;
  if (startSide === "n" || startSide === "s") {
    if (Math.abs(dx) > Math.abs(dy) * 0.8 && Math.abs(dx) > endShape.w * 0.45) {
      return dx > 0 ? "w" : "e";
    }
    return dy >= 0 ? "n" : "s";
  }
  if (startSide === "e" || startSide === "w") {
    if (Math.abs(dy) > Math.abs(dx) * 0.8 && Math.abs(dy) > endShape.h * 0.45) {
      return dy > 0 ? "n" : "s";
    }
    return dx >= 0 ? "w" : "e";
  }
  return defaultSideToward(cB, a);
}

function freeArrivalNormal(startSide, dx, dy) {
  if (startSide === "n" || startSide === "s") {
    if (Math.abs(dx) > Math.abs(dy) * 0.65) return { x: dx >= 0 ? -1 : 1, y: 0 };
    return { x: 0, y: dy >= 0 ? -1 : 1 };
  }
  if (startSide === "e" || startSide === "w") {
    if (Math.abs(dy) > Math.abs(dx) * 0.65) return { x: 0, y: dy >= 0 ? -1 : 1 };
    return { x: dx >= 0 ? -1 : 1, y: 0 };
  }
  return Math.abs(dx) >= Math.abs(dy)
    ? { x: dx >= 0 ? -1 : 1, y: 0 }
    : { x: 0, y: dy >= 0 ? -1 : 1 };
}

function freeExitNormal(endSide, dx, dy) {
  if (endSide === "n" || endSide === "s") {
    if (Math.abs(dx) > Math.abs(dy) * 0.65) return { x: dx >= 0 ? 1 : -1, y: 0 };
    return { x: 0, y: dy >= 0 ? 1 : -1 };
  }
  if (endSide === "e" || endSide === "w") {
    if (Math.abs(dy) > Math.abs(dx) * 0.65) return { x: 0, y: dy >= 0 ? 1 : -1 };
    return { x: dx >= 0 ? 1 : -1, y: 0 };
  }
  return Math.abs(dx) >= Math.abs(dy)
    ? { x: dx >= 0 ? 1 : -1, y: 0 }
    : { x: 0, y: dy >= 0 ? 1 : -1 };
}

function applyParallelPortOffset(a, b, startSide, endSide, element, byId) {
  const parallel = parallelOffsetInfo(element, byId);
  if (!parallel) return [a, b];
  const offset = (parallel.index - (parallel.count - 1) / 2) * PARALLEL_GAP * parallel.sign;
  const shiftPoint = (pt, side) =>
    side === "n" || side === "s" ? { x: pt.x + offset, y: pt.y } : { x: pt.x, y: pt.y + offset };
  return [shiftPoint(a, startSide), shiftPoint(b, endSide)];
}

/** Evaluates a point on the cubic Bezier curve `a -> cp1 -> cp2 -> b` at parameter `t` in [0, 1]. */
export function cubicPoint(a, cp1, cp2, b, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * a.x + 3 * mt2 * t * cp1.x + 3 * mt * t2 * cp2.x + t2 * t * b.x,
    y: mt2 * mt * a.y + 3 * mt2 * t * cp1.y + 3 * mt * t2 * cp2.y + t2 * t * b.y,
  };
}

function sampleCubic(a, cp1, cp2, b, steps = 16) {
  const pts = [];
  for (let i = 0; i <= steps; i++) pts.push(cubicPoint(a, cp1, cp2, b, i / steps));
  return pts;
}

/**
 * Computes the smooth Obsidian-style cubic Bezier geometry `{ a, cp1, cp2, b, curved }` for a
 * connector. Straight `line` marks stay straight; `arrow` marks sweep smoothly from port normals.
 */
export function connectorCurve(element, byId) {
  const points = strokePoints(element);
  const start = element.start && byId.get(element.start);
  const end = element.end && byId.get(element.end);

  if (element.type === "line") {
    const [a, b] = straightConnectorEnds(element, start, end, points, byId);
    return { a, cp1: a, cp2: b, b, curved: false };
  }

  let startSide = element.startPort && start ? element.startPort : null;
  let endSide = element.endPort && end ? element.endPort : null;

  if (start && end) {
    const cA = center(start);
    const cB = center(end);
    startSide ||= defaultSideToward(cA, cB);
    const rawA = shapePortPoint(start, startSide);
    endSide ||= smartEndSide(startSide, rawA, end);
    const rawB = shapePortPoint(end, endSide);
    const [a, b] = applyParallelPortOffset(rawA, rawB, startSide, endSide, element, byId);
    return buildArrowCubic(a, b, PORT_NORMALS[startSide], PORT_NORMALS[endSide]);
  }

  if (start) {
    const rawEnd = points.at(-1);
    startSide ||= defaultSideToward(center(start), rawEnd);
    const a = shapePortPoint(start, startSide);
    const nB = freeArrivalNormal(startSide, rawEnd.x - a.x, rawEnd.y - a.y);
    return buildArrowCubic(a, rawEnd, PORT_NORMALS[startSide], nB);
  }

  if (end) {
    const rawStart = points[0];
    endSide ||= defaultSideToward(center(end), rawStart);
    const b = shapePortPoint(end, endSide);
    const nA = freeExitNormal(endSide, b.x - rawStart.x, b.y - rawStart.y);
    return buildArrowCubic(rawStart, b, nA, PORT_NORMALS[endSide]);
  }

  const a = points[0];
  const b = points.at(-1);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 16 || Math.abs(dy) < 16) {
    return { a, cp1: a, cp2: b, b, curved: false };
  }
  const nA = freeExitNormal(null, dx, dy);
  const nB = freeArrivalNormal(null, dx, dy);
  return buildArrowCubic(a, b, nA, nB);
}

function buildArrowCubic(a, b, nA, nB) {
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

function straightConnectorEnds(element, start, end, points, byId) {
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
    let a = { x: cA.x + dx * tA, y: cA.y + dy * tA };
    let b = { x: cB.x - dx * tB, y: cB.y - dy * tB };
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
  let b = end ? center(end) : points.at(-1);
  if (start) a = edge(start, b);
  if (end) b = edge(end, a);
  return [a, b];
}

/** The two ends of a connector, following the shapes it is attached to. */
export function connectorEnds(element, byId) {
  const { a, b } = connectorCurve(element, byId);
  return [a, b];
}

function connectorStrokePoints(element, byId) {
  const curve = connectorCurve(element, byId);
  return curve.curved
    ? sampleCubic(curve.a, curve.cp1, curve.cp2, curve.b, 16)
    : [curve.a, curve.b];
}

function connectorCurvePath(curve) {
  const { a, cp1, cp2, b, curved } = curve;
  if (!curved) return `M${round(a.x)} ${round(a.y)}L${round(b.x)} ${round(b.y)}`;
  return `M${round(a.x)} ${round(a.y)}C${round(cp1.x)} ${round(cp1.y)} ${round(cp2.x)} ${round(cp2.y)} ${round(b.x)} ${round(b.y)}`;
}

/** Handle positions and coupling status for a connector (`arrow` or `line`). */
export function connectorHandles(element, byId) {
  const [start, end] = connectorEnds(element, byId);
  return {
    start,
    end,
    startBound: Boolean(element.start && byId.has(element.start)),
    endBound: Boolean(element.end && byId.has(element.end)),
  };
}

/** The box an element covers, connectors at their attached position. */
export function bounds(element, byId) {
  if (element.type === "pen" || STROKES.has(element.type)) {
    const points =
      element.type === "pen" ? strokePoints(element) : connectorStrokePoints(element, byId);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  return { x: element.x, y: element.y, w: element.w, h: element.h };
}

export function indexElements(elements) {
  return new Map(elements.map((element) => [element.id, element]));
}

/** The box around every element, or null for an empty drawing. */
export function contentBounds(elements) {
  if (!elements.length) return null;
  const byId = indexElements(elements);
  const boxes = elements.map((element) => bounds(element, byId));
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
    h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
  };
}

/** SVG path data for an element's outline or stroke; Path2D reads the same string. */
export function pathData(element, byId) {
  const { x, y, w, h } = element;
  if (element.type === "rect" || element.type === "icon") {
    const r = Math.min(element.type === "icon" ? 12 : 10, w / 2, h / 2);
    return `M${round(x + r)} ${round(y)}H${round(x + w - r)}Q${round(x + w)} ${round(y)} ${round(x + w)} ${round(y + r)}V${round(y + h - r)}Q${round(x + w)} ${round(y + h)} ${round(x + w - r)} ${round(y + h)}H${round(x + r)}Q${round(x)} ${round(y + h)} ${round(x)} ${round(y + h - r)}V${round(y + r)}Q${round(x)} ${round(y)} ${round(x + r)} ${round(y)}Z`;
  }
  if (element.type === "ellipse") {
    const rx = round(w / 2);
    const ry = round(h / 2);
    const cy = round(y + h / 2);
    return `M${round(x)} ${cy}A${rx} ${ry} 0 1 0 ${round(x + w)} ${cy}A${rx} ${ry} 0 1 0 ${round(x)} ${cy}Z`;
  }
  if (element.type === "diamond") {
    const cx = round(x + w / 2);
    const cy = round(y + h / 2);
    return `M${cx} ${round(y)}L${round(x + w)} ${cy}L${cx} ${round(y + h)}L${round(x)} ${cy}Z`;
  }
  if (element.type === "pen") {
    // Quadratic curves through the midpoints smooth the pointer's polyline.
    const points = strokePoints(element);
    let d = `M${round(points[0].x)} ${round(points[0].y)}`;
    for (let index = 1; index < points.length - 1; index++) {
      const point = points[index];
      const next = points[index + 1];
      d += `Q${round(point.x)} ${round(point.y)} ${round((point.x + next.x) / 2)} ${round((point.y + next.y) / 2)}`;
    }
    const last = points.at(-1);
    return `${d}L${round(last.x)} ${round(last.y)}`;
  }
  const curve = connectorCurve(element, byId);
  let d = connectorCurvePath(curve);
  const { a, cp1, cp2, b, curved } = curve;
  if (element.type === "arrow" && Math.hypot(b.x - a.x, b.y - a.y) > 2) {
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
    const wing = (side) => ({
      x: b.x - HEAD * Math.cos(angle + side * 0.48),
      y: b.y - HEAD * Math.sin(angle + side * 0.48),
    });
    const left = wing(1);
    const right = wing(-1);
    d += `M${round(left.x)} ${round(left.y)}L${round(b.x)} ${round(b.y)}L${round(right.x)} ${round(right.y)}`;
  }
  return d;
}

/** Lines of text and where the first line's top centre (or top left) sits. */
function textLayout(element, byId) {
  if (element.type === "text") {
    return { lines: element.text.split("\n"), x: element.x, y: element.y, align: "start" };
  }
  if (STROKES.has(element.type)) {
    const curve = connectorCurve(element, byId);
    const mid = curve.curved
      ? cubicPoint(curve.a, curve.cp1, curve.cp2, curve.b, 0.5)
      : { x: (curve.a.x + curve.b.x) / 2, y: (curve.a.y + curve.b.y) / 2 };
    const lines = element.text.split("\n");
    return {
      lines,
      x: mid.x,
      y: mid.y - (lines.length * LINE_HEIGHT) / 2,
      align: "middle",
    };
  }
  if (element.type === "icon") {
    const lines = wrap(element.text, Math.max(element.w - LABEL_INSET * 2, 24));
    const lineH = 19;
    const totalH = lines.length * lineH;
    const top = Math.max(element.y + element.h * 0.56, element.y + element.h - 10 - totalH);
    return {
      lines,
      x: element.x + element.w / 2,
      y: top,
      align: "middle",
      lineHeight: lineH,
    };
  }
  const lines = wrap(element.text, Math.max(element.w - LABEL_INSET * 2, 20));
  return {
    lines,
    x: element.x + element.w / 2,
    y: element.y + element.h / 2 - (lines.length * LINE_HEIGHT) / 2,
    align: "middle",
  };
}

function svgNode(name, attributes) {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function primitiveClass(prim) {
  if (prim.fill === "current") return "draw-icon-solid";
  if (prim.fill === "tint") return "draw-stroke draw-icon-tint";
  return "draw-stroke";
}

function appendIconPrimitives(container, iconDef) {
  for (const prim of iconDef.paths) {
    const cls = primitiveClass(prim);
    const sw = prim.strokeWidth ?? 1.75;
    if (prim.kind === "path") {
      container.append(svgNode("path", { d: prim.d, class: cls, "stroke-width": sw }));
    } else if (prim.kind === "rect") {
      container.append(
        svgNode("rect", {
          x: prim.x,
          y: prim.y,
          width: prim.w,
          height: prim.h,
          rx: prim.rx ?? 0,
          class: cls,
          "stroke-width": sw,
        }),
      );
    } else if (prim.kind === "circle") {
      container.append(
        svgNode("circle", { cx: prim.cx, cy: prim.cy, r: prim.r, class: cls, "stroke-width": sw }),
      );
    } else if (prim.kind === "ellipse") {
      container.append(
        svgNode("ellipse", {
          cx: prim.cx,
          cy: prim.cy,
          rx: prim.rx,
          ry: prim.ry,
          class: cls,
          "stroke-width": sw,
        }),
      );
    } else if (prim.kind === "line") {
      container.append(
        svgNode("line", {
          x1: prim.x1,
          y1: prim.y1,
          x2: prim.x2,
          y2: prim.y2,
          class: "draw-stroke",
          "stroke-width": sw,
        }),
      );
    } else if (prim.kind === "polyline") {
      container.append(
        svgNode(prim.closed ? "polygon" : "polyline", {
          points: prim.points.map(([px, py]) => `${px},${py}`).join(" "),
          class: cls,
          "stroke-width": sw,
        }),
      );
    }
  }
}

/** Standalone crisp SVG preview for the Architecture Icon Picker drawer. */
export function createIconPreviewSvg(iconDef, size = 28) {
  const svg = svgNode("svg", {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    class: "spaces-icon-preview-svg draw-" + iconDef.defaultColor,
    "aria-hidden": "true",
  });
  appendIconPrimitives(svg, iconDef);
  return svg;
}

/** One element as an SVG group. */
export function elementNode(element, byId) {
  const group = svgNode("g", { class: "draw-" + element.color });
  if (element.type === "icon") {
    group.append(
      svgNode("path", {
        d: pathData(element, byId),
        class: "draw-stroke draw-icon-card",
      }),
    );
    const iconDef = element.icon ? SPACES_ICON_BY_ID.get(element.icon) : null;
    if (iconDef) {
      const titleNode = svgNode("title", {});
      titleNode.textContent = iconDef.name;
      group.append(titleNode);
      const hasLabel = Boolean(element.text?.trim());
      const glyphSize = Math.max(
        22,
        Math.min(
          hasLabel ? element.w * 0.44 : element.w * 0.56,
          hasLabel ? element.h * 0.44 : element.h * 0.56,
        ),
      );
      const gx = element.x + (element.w - glyphSize) / 2;
      const gy = hasLabel
        ? element.y + Math.max(10, element.h * 0.13)
        : element.y + (element.h - glyphSize) / 2;
      const inner = svgNode("g", {
        transform: `translate(${round(gx)} ${round(gy)}) scale(${round(glyphSize / 24)})`,
      });
      appendIconPrimitives(inner, iconDef);
      group.append(inner);
      if (iconDef.badge && element.w >= 64 && element.h >= 64) {
        const badge = svgNode("text", {
          x: round(element.x + element.w - 7),
          y: round(element.y + 6),
          "text-anchor": "end",
          class: "draw-icon-badge",
        });
        badge.textContent = iconDef.badge;
        group.append(badge);
      }
    }
  } else if (element.type !== "text") {
    group.append(
      svgNode("path", {
        d: pathData(element, byId),
        class: element.type === "pen" ? "draw-stroke draw-pen" : "draw-stroke",
      }),
    );
  }
  if (element.text?.trim()) {
    const layout = textLayout(element, byId);
    const lh = layout.lineHeight ?? LINE_HEIGHT;
    let textClass = "draw-text";
    if (element.type === "icon") textClass = "draw-text draw-icon-label";
    else if (STROKES.has(element.type)) textClass = "draw-text draw-halo";
    const text = svgNode("text", {
      x: round(layout.x),
      y: round(layout.y + (lh - (element.type === "icon" ? 13.5 : FONT_SIZE)) / 2),
      "text-anchor": layout.align,
      class: textClass,
    });
    layout.lines.forEach((line, index) => {
      const span = svgNode("tspan", { x: round(layout.x), dy: index ? lh : 0 });
      span.textContent = line || " ";
      text.append(span);
    });
    group.append(text);
  }
  return group;
}

/** All 4 corner resize handles for a selected shape. */
export function resizeHandles(shape) {
  const pad = 6;
  return [
    { id: "nw", x: round(shape.x - pad), y: round(shape.y - pad) },
    { id: "ne", x: round(shape.x + shape.w + pad), y: round(shape.y - pad) },
    { id: "sw", x: round(shape.x - pad), y: round(shape.y + shape.h + pad) },
    { id: "se", x: round(shape.x + shape.w + pad), y: round(shape.y + shape.h + pad) },
  ];
}

/** 4 quick-connect port handles outside the N/E/S/W midpoints of a connectable element. */
export function quickConnectPorts(shape) {
  const gap = 16;
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  return [
    { id: "n", x: round(cx), y: round(shape.y - gap) },
    { id: "e", x: round(shape.x + shape.w + gap), y: round(cy) },
    { id: "s", x: round(cx), y: round(shape.y + shape.h + gap) },
    { id: "w", x: round(shape.x - gap), y: round(cy) },
  ];
}

function overlayNodes(byId, options) {
  const nodes = [];
  for (const guide of options.guides ?? []) {
    nodes.push(
      svgNode("line", {
        x1: round(guide.x1),
        y1: round(guide.y1),
        x2: round(guide.x2),
        y2: round(guide.y2),
        class: "draw-guide",
      }),
    );
  }
  const snapTarget = options.snapTargetId ? byId.get(options.snapTargetId) : null;
  if (snapTarget && CONNECTABLE.has(snapTarget.type)) {
    if (snapTarget.type === "text") {
      nodes.push(
        svgNode("rect", {
          x: round(snapTarget.x - 4),
          y: round(snapTarget.y - 3),
          width: round(snapTarget.w + 8),
          height: round(snapTarget.h + 6),
          rx: 5,
          class: "draw-snap-target",
        }),
      );
    } else {
      nodes.push(svgNode("path", { d: pathData(snapTarget, byId), class: "draw-snap-target" }));
    }
  }
  if (options.snapPoint) {
    nodes.push(
      svgNode("circle", {
        cx: round(options.snapPoint.x),
        cy: round(options.snapPoint.y),
        r: 4.5,
        class: "draw-snap-dot",
      }),
    );
  }
  return nodes;
}

function endpointHandleNode(point, bound, which) {
  return svgNode("circle", {
    cx: round(point.x),
    cy: round(point.y),
    r: bound ? 6 : 5.5,
    class: bound ? "draw-handle draw-handle-bound" : "draw-handle draw-handle-endpoint",
    "data-endpoint": which,
  });
}

function singleSelectionNodes(chosen, byId) {
  if (chosen.type === "arrow" || chosen.type === "line") {
    const handles = connectorHandles(chosen, byId);
    const curve = connectorCurve(chosen, byId);
    return [
      svgNode("path", {
        d: connectorCurvePath(curve),
        class: "draw-selection-connector",
      }),
      endpointHandleNode(handles.start, handles.startBound, "start"),
      endpointHandleNode(handles.end, handles.endBound, "end"),
    ];
  }
  const box = bounds(chosen, byId);
  const nodes = [
    svgNode("rect", {
      x: round(box.x - 6),
      y: round(box.y - 6),
      width: round(box.w + 12),
      height: round(box.h + 12),
      rx: 6,
      class: "draw-selection",
    }),
  ];
  if (SHAPES.has(chosen.type)) {
    for (const corner of resizeHandles(chosen)) {
      nodes.push(
        svgNode("circle", {
          cx: corner.x,
          cy: corner.y,
          r: 4.5,
          class: "draw-handle",
          "data-handle": corner.id,
        }),
      );
    }
  }
  if (CONNECTABLE.has(chosen.type)) {
    for (const port of quickConnectPorts(chosen)) {
      nodes.push(
        svgNode("circle", {
          cx: port.x,
          cy: port.y,
          r: 4.25,
          class: "draw-port",
          "data-port": port.id,
        }),
      );
    }
  }
  return nodes;
}

function multiSelectionNodes(chosenList, byId) {
  const boxes = chosenList.map((entry) => bounds(entry, byId));
  const nodes = boxes.map((box) =>
    svgNode("rect", {
      x: round(box.x - 4),
      y: round(box.y - 4),
      width: round(box.w + 8),
      height: round(box.h + 8),
      rx: 5,
      class: "draw-selection draw-selection-member",
    }),
  );
  const minX = Math.min(...boxes.map((box) => box.x));
  const minY = Math.min(...boxes.map((box) => box.y));
  const maxX = Math.max(...boxes.map((box) => box.x + box.w));
  const maxY = Math.max(...boxes.map((box) => box.y + box.h));
  nodes.push(
    svgNode("rect", {
      x: round(minX - 8),
      y: round(minY - 8),
      width: round(maxX - minX + 16),
      height: round(maxY - minY + 16),
      rx: 7,
      class: "draw-selection",
    }),
  );
  return nodes;
}

function normalizeSelectedIds(selected) {
  if (selected instanceof Set) return [...selected];
  if (typeof selected === "string") return [selected];
  return [];
}

/**
 * Fills `svg` with the drawing.
 * `selected` may be a single element id, a Set of ids, or null.
 * `options` may specify `{ snapTargetId, snapPoint, guides }`.
 */
export function renderDrawing(svg, elements, selected, options = {}) {
  const byId = indexElements(elements);
  const nodes = elements.map((element) => elementNode(element, byId));
  nodes.push(...overlayNodes(byId, options));
  const chosenList = normalizeSelectedIds(selected)
    .map((id) => byId.get(id))
    .filter(Boolean);
  if (chosenList.length === 1) nodes.push(...singleSelectionNodes(chosenList[0], byId));
  else if (chosenList.length > 1) nodes.push(...multiSelectionNodes(chosenList, byId));
  svg.replaceChildren(...nodes);
}

export function createSvg() {
  return svgNode("svg", { class: "spaces-drawing-svg", "aria-hidden": "true" });
}

function segmentDistance(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length
    ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length))
    : 0;
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function pointInShape(element, point, margin = 0) {
  const cx = element.x + element.w / 2;
  const cy = element.y + element.h / 2;
  const hw = Math.max(element.w / 2, 1) + margin;
  const hh = Math.max(element.h / 2, 1) + margin;
  const dx = Math.abs(point.x - cx);
  const dy = Math.abs(point.y - cy);
  if (element.type === "ellipse") return (dx * dx) / (hw * hw) + (dy * dy) / (hh * hh) <= 1;
  if (element.type === "diamond") return dx / hw + dy / hh <= 1;
  return dx <= hw && dy <= hh;
}

/** Approximate distance from `point` to the nearest boundary of `element` (0 when inside). */
export function distanceToShapeEdge(element, point) {
  if (pointInShape(element, point, 0)) return 0;
  const cx = element.x + element.w / 2;
  const cy = element.y + element.h / 2;
  const dx = point.x - cx;
  const dy = point.y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return 0;
  if (element.type === "rect" || element.type === "text") {
    const ox = Math.max(element.x - point.x, 0, point.x - (element.x + element.w));
    const oy = Math.max(element.y - point.y, 0, point.y - (element.y + element.h));
    return Math.hypot(ox, oy);
  }
  const exitT = rayExitT(element, point);
  return Math.max(0, dist * (1 - exitT));
}

function pointNearShapeBorder(element, point, slack) {
  if (!pointInShape(element, point, slack)) return false;
  const innerW = element.w - slack * 2;
  const innerH = element.h - slack * 2;
  if (innerW <= 4 || innerH <= 4) return true;
  return !pointInShape(element, point, -slack);
}

/** True when line segment `a`..`b` intersects axis-aligned `rect` ({ x, y, w, h }). */
export function segmentIntersectsRect(a, b, rect) {
  const minX = rect.x;
  const maxX = rect.x + rect.w;
  const minY = rect.y;
  const maxY = rect.y + rect.h;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return (
    clip(-dx, a.x - minX) && clip(dx, maxX - a.x) && clip(-dy, a.y - minY) && clip(dy, maxY - a.y)
  );
}

/** True when `element`'s actual rendered geometry intersects `rect` (for accurate marquee selection). */
export function elementIntersectsRect(element, byId, rect) {
  if (element.type === "pen" || element.type === "arrow" || element.type === "line") {
    const pts =
      element.type === "pen" ? strokePoints(element) : connectorStrokePoints(element, byId);
    for (let i = 1; i < pts.length; i++) {
      if (segmentIntersectsRect(pts[i - 1], pts[i], rect)) return true;
    }
    if (element.text?.trim() && (element.type === "arrow" || element.type === "line")) {
      const curve = connectorCurve(element, byId);
      const mid = curve.curved
        ? cubicPoint(curve.a, curve.cp1, curve.cp2, curve.b, 0.5)
        : { x: (curve.a.x + curve.b.x) / 2, y: (curve.a.y + curve.b.y) / 2 };
      const tbox = textBox(element.text);
      const lbox = {
        x: mid.x - tbox.w / 2,
        y: mid.y - tbox.h / 2,
        w: tbox.w,
        h: tbox.h,
      };
      return (
        lbox.x <= rect.x + rect.w &&
        lbox.x + lbox.w >= rect.x &&
        lbox.y <= rect.y + rect.h &&
        lbox.y + lbox.h >= rect.y
      );
    }
    return false;
  }
  const box = bounds(element, byId);
  return (
    box.x <= rect.x + rect.w &&
    box.x + box.w >= rect.x &&
    box.y <= rect.y + rect.h &&
    box.y + box.h >= rect.y
  );
}

function hitStrokeElement(element, byId, point, slack) {
  const points =
    element.type === "pen" ? strokePoints(element) : connectorStrokePoints(element, byId);
  for (let at = 1; at < points.length; at++) {
    if (segmentDistance(point, points[at - 1], points[at]) <= slack) return true;
  }
  if (element.text?.trim() && (element.type === "arrow" || element.type === "line")) {
    const curve = connectorCurve(element, byId);
    const mid = curve.curved
      ? cubicPoint(curve.a, curve.cp1, curve.cp2, curve.b, 0.5)
      : { x: (curve.a.x + curve.b.x) / 2, y: (curve.a.y + curve.b.y) / 2 };
    const tbox = textBox(element.text);
    if (
      Math.abs(point.x - mid.x) <= tbox.w / 2 + slack &&
      Math.abs(point.y - mid.y) <= tbox.h / 2 + slack
    ) {
      return true;
    }
  }
  return false;
}

function pointInBox(box, point, slack) {
  return (
    point.x >= box.x - slack &&
    point.x <= box.x + box.w + slack &&
    point.y >= box.y - slack &&
    point.y <= box.y + box.h + slack
  );
}

/**
 * The element under `point`, within `slack` drawing units of a stroke.
 * Prefers strokes, text, and shape borders first, then the smallest enclosing shape so nested
 * shapes inside larger container boxes remain directly selectable.
 */
export function hitElement(elements, point, slack) {
  const byId = indexElements(elements);
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];
    if (element.type === "pen" || STROKES.has(element.type)) {
      if (hitStrokeElement(element, byId, point, slack)) return element;
      continue;
    }
    if (element.type === "text") {
      if (pointInBox(bounds(element, byId), point, slack)) return element;
      continue;
    }
    if (SHAPES.has(element.type) && pointNearShapeBorder(element, point, slack)) {
      return element;
    }
  }
  let bestShape = null;
  let bestArea = Infinity;
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];
    if (!SHAPES.has(element.type) || !pointInShape(element, point, 0)) continue;
    const area = Math.max(element.w, 1) * Math.max(element.h, 1);
    if (area < bestArea) {
      bestArea = area;
      bestShape = element;
    }
  }
  return bestShape;
}

/**
 * The best connectable element under or near `point`, for attaching a connector end.
 * Prefers strictly-inside hits (smallest enclosing shape first so nested shapes attach cleanly)
 * before margin-snapped hits (nearest boundary distance first).
 */
export function shapeAt(elements, point, margin = 0, excludeId = null) {
  let bestInside = null;
  let bestArea = Infinity;
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];
    if (!CONNECTABLE.has(element.type) || element.id === excludeId) continue;
    if (pointInShape(element, point, 0)) {
      const area = Math.max(element.w, 1) * Math.max(element.h, 1);
      if (area < bestArea) {
        bestArea = area;
        bestInside = element;
      }
    }
  }
  if (bestInside) return bestInside;
  if (margin > 0) {
    let bestNear = null;
    let bestDist = margin + 0.001;
    for (let index = elements.length - 1; index >= 0; index--) {
      const element = elements[index];
      if (!CONNECTABLE.has(element.type) || element.id === excludeId) continue;
      if (!pointInShape(element, point, margin)) continue;
      const dist = distanceToShapeEdge(element, point);
      if (dist < bestDist) {
        bestDist = dist;
        bestNear = element;
      }
    }
    return bestNear;
  }
  return null;
}

function primitiveToPath2D(prim) {
  if (prim.kind === "path") return new Path2D(prim.d);
  const p2d = new Path2D();
  if (prim.kind === "rect") {
    if (prim.rx) p2d.roundRect(prim.x, prim.y, prim.w, prim.h, prim.rx);
    else p2d.rect(prim.x, prim.y, prim.w, prim.h);
    return p2d;
  }
  if (prim.kind === "circle") {
    p2d.arc(prim.cx, prim.cy, prim.r, 0, Math.PI * 2);
    return p2d;
  }
  if (prim.kind === "ellipse") {
    p2d.ellipse(prim.cx, prim.cy, prim.rx, prim.ry, 0, 0, Math.PI * 2);
    return p2d;
  }
  if (prim.kind === "line") {
    p2d.moveTo(prim.x1, prim.y1);
    p2d.lineTo(prim.x2, prim.y2);
    return p2d;
  }
  if (prim.kind === "polyline" && prim.points.length) {
    p2d.moveTo(prim.points[0][0], prim.points[0][1]);
    for (let i = 1; i < prim.points.length; i++) p2d.lineTo(prim.points[i][0], prim.points[i][1]);
    if (prim.closed) p2d.closePath();
    return p2d;
  }
  return null;
}

function paintIconOnCanvas(context, element, color) {
  const cardPath = new Path2D(pathData(element, new Map()));
  context.save();
  context.globalAlpha = 0.08;
  context.fillStyle = color;
  context.fill(cardPath);
  context.restore();
  context.lineWidth = 1.75;
  context.stroke(cardPath);

  const iconDef = element.icon ? SPACES_ICON_BY_ID.get(element.icon) : null;
  if (!iconDef) return;
  const hasLabel = Boolean(element.text?.trim());
  const glyphSize = Math.max(
    22,
    Math.min(
      hasLabel ? element.w * 0.44 : element.w * 0.56,
      hasLabel ? element.h * 0.44 : element.h * 0.56,
    ),
  );
  const gx = element.x + (element.w - glyphSize) / 2;
  const gy = hasLabel
    ? element.y + Math.max(10, element.h * 0.13)
    : element.y + (element.h - glyphSize) / 2;
  context.save();
  context.translate(gx, gy);
  context.scale(glyphSize / 24, glyphSize / 24);
  for (const prim of iconDef.paths) {
    const p2d = primitiveToPath2D(prim);
    if (!p2d) continue;
    context.lineWidth = prim.strokeWidth ?? 1.75;
    if (prim.fill === "tint") {
      context.save();
      context.globalAlpha = 0.14;
      context.fillStyle = color;
      context.fill(p2d);
      context.restore();
    } else if (prim.fill === "current") {
      context.fillStyle = color;
      context.fill(p2d);
      continue;
    }
    context.stroke(p2d);
  }
  context.restore();
}

/** A base64 PNG of the drawing, `width` by `height` drawing units, dark on white. */
export function rasterize(elements, width, height) {
  const scale = Math.min(2, MAX_IMAGE_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.font = font();
  context.textBaseline = "top";
  const byId = indexElements(elements);
  for (const element of elements) {
    const color = PRINT[element.color];
    context.strokeStyle = color;
    context.fillStyle = color;
    if (element.type === "icon") {
      paintIconOnCanvas(context, element, color);
    } else if (element.type !== "text") {
      context.lineWidth = element.type === "pen" ? 2.5 : 2;
      context.stroke(new Path2D(pathData(element, byId)));
    }
    if (!element.text?.trim()) continue;
    const layout = textLayout(element, byId);
    const lh = layout.lineHeight ?? LINE_HEIGHT;
    const fontSize = element.type === "icon" ? 13.5 : FONT_SIZE;
    context.font =
      element.type === "icon"
        ? `550 ${fontSize}px ${getComputedStyle(document.body).fontFamily}`
        : font();
    context.textAlign = layout.align === "middle" ? "center" : "left";
    layout.lines.forEach((line, index) => {
      const y = layout.y + index * lh + (lh - fontSize) / 2;
      if (STROKES.has(element.type)) {
        context.lineWidth = 6;
        context.strokeStyle = "#ffffff";
        context.strokeText(line, layout.x, y);
      }
      context.fillText(line, layout.x, y);
    });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Couldn’t save the drawing."));
        return;
      }
      const reader = new FileReader();
      reader.addEventListener("error", () => reject(new Error("Couldn’t save the drawing.")));
      reader.addEventListener("load", () => resolve(reader.result.split(",", 2)[1]));
      reader.readAsDataURL(blob);
    }, "image/png");
  });
}
