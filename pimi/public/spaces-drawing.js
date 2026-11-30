// Pimi. PolyForm-Noncommercial-1.0.0.
// Drawings on the Spaces canvas. A drawing is a list of elements in its own coordinates (the
// server validates the same shape in pimi-space-drawing.ts). The page renders them as SVG; the
// saved PNG for agents is painted from the same path data with Canvas 2D, so the page needs no
// blob: or data: images.

export const PAD = 28;
export const COLORS = ["ink", "red", "blue", "green", "amber", "pink"];
export const SHAPES = new Set(["rect", "ellipse", "diamond"]);
export const STROKES = new Set(["pen", "arrow", "line"]);
export const FONT_SIZE = 16;
export const LINE_HEIGHT = 22;
const LABEL_INSET = 10;
const ARROW_GAP = 5;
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
function font() {
  return `${FONT_SIZE}px ${getComputedStyle(document.body).fontFamily}`;
}
function textWidth(text) {
  measure ??= document.createElement("canvas").getContext("2d");
  measure.font = font();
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
  return lines;
}

const round = (value) => Math.round(value * 10) / 10;

function strokePoints(element) {
  return element.points.map(([x, y]) => ({ x: element.x + x, y: element.y + y }));
}

function center(element) {
  return { x: element.x + element.w / 2, y: element.y + element.h / 2 };
}

// Where the ray from a shape's centre toward `toward` leaves its outline.
function edge(shape, toward) {
  const c = center(shape);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const hw = Math.max(shape.w / 2, 1);
  const hh = Math.max(shape.h / 2, 1);
  if (!dx && !dy) return c;
  let t;
  if (shape.type === "ellipse") t = 1 / Math.hypot(dx / hw, dy / hh);
  else if (shape.type === "diamond") t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  const gap = ARROW_GAP / Math.hypot(dx, dy);
  return { x: c.x + dx * (t + gap), y: c.y + dy * (t + gap) };
}

/** The two ends of a connector, following the shapes it is attached to. */
export function connectorEnds(element, byId) {
  const points = strokePoints(element);
  const start = element.start && byId.get(element.start);
  const end = element.end && byId.get(element.end);
  let a = start ? center(start) : points[0];
  let b = end ? center(end) : points.at(-1);
  if (start) a = edge(start, b);
  if (end) b = edge(end, a);
  return [a, b];
}

/** The box an element covers, connectors at their attached position. */
export function bounds(element, byId) {
  if (element.type === "pen" || STROKES.has(element.type)) {
    const points = element.type === "pen" ? strokePoints(element) : connectorEnds(element, byId);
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
  if (element.type === "rect") {
    const r = Math.min(10, w / 2, h / 2);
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
  const [a, b] = connectorEnds(element, byId);
  let d = `M${round(a.x)} ${round(a.y)}L${round(b.x)} ${round(b.y)}`;
  if (element.type === "arrow") {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const wing = (side) => ({
      x: b.x - HEAD * Math.cos(angle + side * 0.5),
      y: b.y - HEAD * Math.sin(angle + side * 0.5),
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
    const [a, b] = connectorEnds(element, byId);
    const lines = element.text.split("\n");
    return {
      lines,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2 - (lines.length * LINE_HEIGHT) / 2,
      align: "middle",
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

/** One element as an SVG group. */
export function elementNode(element, byId) {
  const group = svgNode("g", { class: "draw-" + element.color });
  if (element.type !== "text") {
    group.append(
      svgNode("path", {
        d: pathData(element, byId),
        class: element.type === "pen" ? "draw-stroke draw-pen" : "draw-stroke",
      }),
    );
  }
  if (element.text?.trim()) {
    const layout = textLayout(element, byId);
    const text = svgNode("text", {
      x: round(layout.x),
      y: round(layout.y + (LINE_HEIGHT - FONT_SIZE) / 2),
      "text-anchor": layout.align,
      class: STROKES.has(element.type) ? "draw-text draw-halo" : "draw-text",
    });
    layout.lines.forEach((line, index) => {
      const span = svgNode("tspan", { x: round(layout.x), dy: index ? LINE_HEIGHT : 0 });
      span.textContent = line || " ";
      text.append(span);
    });
    group.append(text);
  }
  return group;
}

/** Where a selected shape's resize handle sits. */
export function resizeCorner(shape) {
  return { x: round(shape.x + shape.w + 6), y: round(shape.y + shape.h + 6) };
}

/** Fills `svg` with the drawing; `selected` gets a dashed box around it. */
export function renderDrawing(svg, elements, selected) {
  const byId = indexElements(elements);
  const nodes = elements.map((element) => elementNode(element, byId));
  const chosen = selected && byId.get(selected);
  if (chosen) {
    const box = bounds(chosen, byId);
    nodes.push(
      svgNode("rect", {
        x: round(box.x - 6),
        y: round(box.y - 6),
        width: round(box.w + 12),
        height: round(box.h + 12),
        rx: 6,
        class: "draw-selection",
      }),
    );
    if (SHAPES.has(chosen.type)) {
      const corner = resizeCorner(chosen);
      nodes.push(svgNode("circle", { cx: corner.x, cy: corner.y, r: 5, class: "draw-handle" }));
    }
  }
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

/** The topmost element under `point`, within `slack` drawing units of a stroke. */
export function hitElement(elements, point, slack) {
  const byId = indexElements(elements);
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];
    if (element.type === "pen" || STROKES.has(element.type)) {
      const points = element.type === "pen" ? strokePoints(element) : connectorEnds(element, byId);
      for (let at = 1; at < points.length; at++) {
        if (segmentDistance(point, points[at - 1], points[at]) <= slack) return element;
      }
      continue;
    }
    const box = bounds(element, byId);
    if (
      point.x >= box.x - slack &&
      point.x <= box.x + box.w + slack &&
      point.y >= box.y - slack &&
      point.y <= box.y + box.h + slack
    )
      return element;
  }
  return null;
}

/** The topmost shape under `point`, for attaching a connector end. */
export function shapeAt(elements, point) {
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index];
    if (
      SHAPES.has(element.type) &&
      point.x >= element.x &&
      point.x <= element.x + element.w &&
      point.y >= element.y &&
      point.y <= element.y + element.h
    )
      return element;
  }
  return null;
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
    if (element.type !== "text") {
      context.lineWidth = element.type === "pen" ? 2.5 : 2;
      context.stroke(new Path2D(pathData(element, byId)));
    }
    if (!element.text?.trim()) continue;
    const layout = textLayout(element, byId);
    context.textAlign = layout.align === "middle" ? "center" : "left";
    layout.lines.forEach((line, index) => {
      const y = layout.y + index * LINE_HEIGHT + (LINE_HEIGHT - FONT_SIZE) / 2;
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
