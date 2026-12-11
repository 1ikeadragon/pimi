// Pimi. PolyForm-Noncommercial-1.0.0.
import { z } from "zod";

// Elements plus base64 PNG must fit PIMI_SPACE_REQUEST_BYTES (6 MB).
export const DRAWING_JSON_CHARS = 1_500_000;
export const DRAWING_PNG_BYTES = 3 * 1024 * 1024;
const OUTLINE_CHARS = 16_000;

const Coordinate = z.number().min(-1_000_000).max(1_000_000);
const Size = z.number().min(0).max(100_000);
const ElementId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const PortSide = z.enum(["n", "e", "s", "w"]);
const IconId = z
  .string()
  .regex(/^[a-z0-9]+:[a-z0-9-]+$/)
  .max(60);

/**
 * One mark in a Spaces drawing, in the drawing's own coordinates. Shapes and text use the box
 * `x, y, w, h`; pen strokes, lines and arrows are `points` relative to `x, y`. An arrow or line
 * may name the shapes its ends attach to. Architecture vector tiles use `type: "icon"` with an
 * `icon` id from `@pimi/protocol/spaces-icons`.
 */
export const DrawingElement = z.strictObject({
  id: ElementId,
  type: z.enum(["pen", "rect", "ellipse", "diamond", "arrow", "line", "text", "icon"]),
  x: Coordinate,
  y: Coordinate,
  w: Size,
  h: Size,
  points: z
    .array(z.tuple([Coordinate, Coordinate]))
    .min(2)
    .max(5_000)
    .optional(),
  text: z.string().max(4_000).optional(),
  color: z.enum(["ink", "red", "blue", "green", "amber", "pink"]),
  start: ElementId.optional(),
  end: ElementId.optional(),
  startPort: PortSide.optional(),
  endPort: PortSide.optional(),
  icon: IconId.optional(),
});
export type DrawingElement = z.infer<typeof DrawingElement>;
const Drawing = z.strictObject({ elements: z.array(DrawingElement).min(1).max(2_000) });

const STROKES = new Set(["pen", "arrow", "line"]);
const SHAPES = new Set(["rect", "ellipse", "diamond", "icon"]);
const CONNECTABLE = new Set(["rect", "ellipse", "diamond", "icon", "text"]);

type ParsedDrawing = { elements: DrawingElement[] } | { error: string };

/** Parses a drawing as the Spaces canvas sends or stores it. */
export function parseDrawing(text: string): ParsedDrawing {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: "This drawing could not be read." };
  }
  const drawing = Drawing.safeParse(raw);
  if (!drawing.success) return { error: "This drawing could not be read." };
  const { elements } = drawing.data;
  if (elements.some((element) => STROKES.has(element.type) !== Boolean(element.points))) {
    return { error: "This drawing could not be read." };
  }
  if (elements.some((element) => (element.type === "icon") !== Boolean(element.icon))) {
    return { error: "This drawing could not be read." };
  }
  const targets = new Set(
    elements.filter((element) => CONNECTABLE.has(element.type)).map((element) => element.id),
  );
  // An end attached to an element that is gone becomes a free end.
  for (const element of elements) {
    if (element.start && !targets.has(element.start)) delete element.start;
    if (element.end && !targets.has(element.end)) delete element.end;
    if (!element.start) delete element.startPort;
    if (!element.end) delete element.endPort;
  }
  return { elements };
}

function quote(text: string): string {
  return JSON.stringify(text.replace(/\s+/g, " ").trim());
}

/**
 * A text form of the drawing for agents and search: labelled shapes, arrows between them, loose
 * text, and a count of freehand strokes. The PNG carries layout; this carries the words exactly.
 */
function shapeNames(elements: DrawingElement[]): {
  names: Map<string, string>;
  shapeList: string[];
} {
  const counters = new Map<string, number>();
  const names = new Map<string, string>();
  const shapeList: string[] = [];
  for (const element of elements) {
    if (!CONNECTABLE.has(element.type)) continue;
    let label: string;
    const kind = element.type === "icon" && element.icon ? `icon[${element.icon}]` : element.type;
    if (element.text?.trim()) label = `${kind} ${quote(element.text)}`;
    else {
      const count = (counters.get(kind) ?? 0) + 1;
      counters.set(kind, count);
      label = `${kind} #${count}`;
    }
    names.set(element.id, label);
    if (SHAPES.has(element.type)) shapeList.push(label);
  }
  return { names, shapeList };
}

export function drawingOutline(elements: DrawingElement[]): string {
  const { names, shapeList } = shapeNames(elements);
  const end = (id: string | undefined) => (id && names.get(id)) ?? "(nothing)";
  const shapes = shapeList.map((name) => `- ${name}`);
  const connectors: string[] = [];
  const text: string[] = [];
  let strokes = 0;
  for (const element of elements) {
    if (element.type === "pen") strokes++;
    else if (element.type === "text" && element.text?.trim()) text.push(`- ${quote(element.text)}`);
    else if (element.type === "arrow" || element.type === "line") {
      const label = element.text?.trim() ? `: ${quote(element.text)}` : "";
      const link = element.type === "arrow" ? "->" : "--";
      connectors.push(`- ${end(element.start)} ${link} ${end(element.end)}${label}`);
    }
  }
  const sections = [
    shapes.length ? `Shapes:\n${shapes.join("\n")}` : "",
    connectors.length ? `Connectors:\n${connectors.join("\n")}` : "",
    text.length ? `Text:\n${text.join("\n")}` : "",
    strokes ? `Freehand strokes: ${strokes}` : "",
  ].filter(Boolean);
  const outline = sections.join("\n\n") || "Empty drawing.";
  return outline.length > OUTLINE_CHARS
    ? `${outline.slice(0, OUTLINE_CHARS)}\n… outline truncated; see the image.`
    : outline;
}
