// Everything that imports Vega lives in this module, and nothing imports this module statically:
// the fence loads it with `import()` the first time a chart appears, so Vega stays out of the
// app's startup bundle.
import { View, loader as createLoader, parse, Error as LogErrors } from "vega";
import type { Loader } from "vega";
import { expressionInterpreter } from "vega-interpreter";
import { compile, type Config, type TopLevelSpec } from "vega-lite";

export interface VegaChartInput {
  /** A spec that already passed `parseChatVega`. */
  spec: Record<string, unknown>;
  config: Config;
  /** The width the chart may take, in CSS pixels. */
  width: number;
}

export interface TooltipRow {
  label: string;
  value: string;
}

/** A mark the reader can press for its values, in the coordinates of the rendered SVG. */
export interface VegaRegion {
  box: { x: number; y: number; width: number; height: number };
  rows: TooltipRow[];
}

export interface VegaSvg {
  svg: string;
  width: number;
  height: number;
  regions: VegaRegion[];
}

/**
 * A spec is untrusted, so the chart can reach nothing. `parseChatVega` already refuses a spec
 * that names a URL or a link; this loader is the second wall behind it. `load` fails every
 * request, whatever the scheme. `sanitize` must resolve rather than throw: Vega awaits it while
 * writing a link, and a rejection there escapes as an unhandled error. A null href drops the link.
 */
function sealedLoader(): Loader {
  const loader = createLoader();
  const refuse = () => Promise.reject(new Error("A chart cannot load external data."));
  loader.load = refuse;
  loader.http = refuse;
  loader.file = refuse;
  loader.sanitize = () => Promise.resolve({ href: null as unknown as string });
  return loader;
}

const silent = {
  level: () => silent,
  error: () => silent,
  warn: () => silent,
  info: () => silent,
  debug: () => silent,
};

/** Below this width a legend beside the chart leaves too little room for the marks. */
const SIDE_LEGEND_MIN_WIDTH = 520;
const LEGEND_COLUMN_WIDTH = 120;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One plot area, as opposed to a facet, concat or repeat, which size each cell on their own. */
function isSinglePlot(spec: Record<string, unknown>): boolean {
  if (!("mark" in spec) && !("layer" in spec)) return false;
  const { encoding } = spec;
  return !isRecord(encoding) || !("facet" in encoding || "row" in encoding || "column" in encoding);
}

/**
 * The app owns the chart's width: a single plot is fitted to the chat column, axes and legend
 * included. A multi-plot spec keeps its own cell sizes and scrolls sideways when it is wider.
 */
function fitToColumn(spec: Record<string, unknown>, width: number): TopLevelSpec {
  if (!isSinglePlot(spec)) return spec as unknown as TopLevelSpec;
  const { width: _width, height, autosize: _autosize, ...rest } = spec;
  return {
    ...rest,
    width,
    ...(typeof height === "number" ? { height: height } : null),
    ...(isRecord(height) ? { height } : null),
    autosize: { type: "fit-x", contains: "padding" },
  } as unknown as TopLevelSpec;
}

/**
 * Repairs two slips Vega-Lite accepts without a word and then draws as a blank:
 * - It stacks a bar or area from zero even on a log scale, where zero has no position, so every
 *   mark loses its geometry. A log channel that does not ask for a stack gets none, and its bars
 *   start at the bottom of the plot.
 * - It ignores a "transform" written inside "data", so every field the transform derives is
 *   missing. That transform is moved to the top, ahead of the spec's own.
 */
function repairPlot(plot: Record<string, unknown>): Record<string, unknown> {
  let repaired = plot;
  const { data, encoding } = plot;
  if (isRecord(data) && Array.isArray(data.transform)) {
    const { transform, ...rest } = data;
    const own = Array.isArray(plot.transform) ? plot.transform : [];
    repaired = { ...repaired, data: rest, transform: [...transform, ...own] };
  }
  if (isRecord(encoding)) {
    const unstacked = { ...encoding };
    for (const channel of ["x", "y"]) {
      const definition = encoding[channel];
      if (!isRecord(definition) || "stack" in definition) continue;
      if (isRecord(definition.scale) && definition.scale.type === "log") {
        unstacked[channel] = { ...definition, stack: null };
      }
    }
    repaired = { ...repaired, encoding: unstacked };
  }
  if (Array.isArray(plot.layer)) {
    repaired = {
      ...repaired,
      layer: plot.layer.map((layer) => (isRecord(layer) ? repairPlot(layer) : layer)),
    };
  }
  return repaired;
}

/** The least room a slanted label needs along the axis before it runs into the next one. */
const SLANTED_LABEL_PITCH = 14;
/** What the y axis and its title take from a narrow chart, roughly. */
const NARROW_AXIS_ROOM = 48;

/** How many categories the x axis shows, or null when the spec does not say it plainly. */
function discreteXCount(spec: Record<string, unknown>): number | null {
  const layers = Array.isArray(spec.layer) ? spec.layer.filter(isRecord) : [];
  const encoding = [spec.encoding, ...layers.map((layer) => layer.encoding)].find(
    (candidate) => isRecord(candidate) && isRecord(candidate.x),
  );
  const x = isRecord(encoding) && isRecord(encoding.x) ? encoding.x : null;
  const rows = isRecord(spec.data) ? spec.data.values : null;
  if (!x || typeof x.field !== "string" || x.bin || x.timeUnit || !Array.isArray(rows)) return null;
  if ("transform" in spec) return null;
  const { field } = x;
  return new Set(rows.map((row) => (isRecord(row) ? row[field] : row))).size;
}

/**
 * A narrow column gets its legend below the plot and slanted category labels, which fit about
 * three times as many as level ones. Vega tests slanted labels by their bounding boxes and would
 * drop labels that read fine, so every label is kept while the axis has room for them. Past
 * that, labels are dropped until the rest are apart: forty run numbers on top of each other
 * read as none.
 */
function fitConfigToColumn(config: Config, width: number, categories: number | null): Config {
  if (width >= SIDE_LEGEND_MIN_WIDTH) return config;
  const roomy =
    categories !== null && (width - NARROW_AXIS_ROOM) / categories >= SLANTED_LABEL_PITCH;
  return {
    ...config,
    axisXDiscrete: {
      ...config.axisXDiscrete,
      labelAngle: -40,
      labelOverlap: roomy ? false : "greedy",
    },
    legend: {
      ...config.legend,
      orient: "bottom",
      direction: "horizontal",
      columns: Math.max(1, Math.floor(width / LEGEND_COLUMN_WIDTH)),
    },
  };
}

/**
 * Builds a view that has not run yet. Expressions go through Vega's AST interpreter, so nothing
 * in a spec is ever compiled with the Function constructor. Throws for a spec Vega-Lite rejects.
 */
export function createVegaView(
  { spec, config, width }: VegaChartInput,
  target: { renderer: "svg"; container: Element } | { renderer: "none" },
): View {
  const repaired = repairPlot(spec);
  const compiled = compile(fitToColumn(repaired, width), {
    config: fitConfigToColumn(config, width, discreteXCount(repaired)),
    logger: silent,
  });
  const runtime = parse(compiled.spec, undefined, { ast: true });
  return new View(runtime, {
    ...target,
    // Hover styling needs pointer events, which only the DOM renderer has.
    hover: target.renderer === "svg",
    loader: sealedLoader(),
    expr: expressionInterpreter,
    logLevel: LogErrors,
  });
}

/** The parts of Vega's scenegraph this module reads: marks hold items, and group items hold marks. */
interface SceneNode {
  marktype?: string;
  role?: string;
  items?: SceneNode[];
  x?: number;
  y?: number;
  bounds?: { x1: number; y1: number; x2: number; y2: number };
  tooltip?: unknown;
}

function sceneRoot(view: View): SceneNode {
  return (view.scenegraph() as unknown as { root: SceneNode }).root;
}

/** Visits every item drawn by the spec's own marks, with its offset from the SVG origin. */
function visitMarkItems(
  mark: SceneNode,
  dx: number,
  dy: number,
  visit: (item: SceneNode, mark: SceneNode, dx: number, dy: number) => void,
): void {
  for (const item of mark.items ?? []) {
    if (mark.marktype === "group") {
      for (const child of item.items ?? []) {
        visitMarkItems(child, dx + (item.x ?? 0), dy + (item.y ?? 0), visit);
      }
    } else if (mark.role === "mark") {
      visit(item, mark, dx, dy);
    }
  }
}

function formatValue(value: unknown): string {
  if (typeof value === "number")
    return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
  if (value instanceof Date) return value.toLocaleDateString();
  return String(value);
}

/** A Vega tooltip value as rows. Vega-Lite gives an object of field titles to formatted values. */
export function tooltipRows(value: unknown): TooltipRow[] {
  if (value === null || value === undefined || value === "") return [];
  if (!isRecord(value)) return [{ label: "", value: formatValue(value) }];
  // Vega formats a field missing from the hovered datum, such as an unpivoted series, as "NaN".
  return Object.entries(value)
    .filter(([, field]) => field !== null && field !== undefined && field !== "" && field !== "NaN")
    .map(([label, field]) => ({ label, value: formatValue(field) }));
}

/** A point on a line or area has no size of its own, so it gets a finger-sized box. */
const POINT_REACH = 14;
const PATH_MARKS: ReadonlySet<string> = new Set(["line", "area", "trail"]);

/** How many items the spec's marks drew. Zero means the chart is blank. */
export function countMarkItems(view: View): number {
  let count = 0;
  visitMarkItems(sceneRoot(view), 0, 0, () => {
    count += 1;
  });
  return count;
}

function pressRegions(view: View): VegaRegion[] {
  // The SVG places the scene at the view's padding plus the room its axes take.
  const [originX, originY] = view.origin();
  // A view always reports its padding per side, whatever form the spec gave it in.
  const { left, top } = view.padding() as { left: number; top: number };
  const regions: VegaRegion[] = [];
  visitMarkItems(sceneRoot(view), originX + left, originY + top, (item, mark, dx, dy) => {
    const rows = tooltipRows(item.tooltip);
    if (rows.length === 0 || !item.bounds) return;
    const { x1, y1, x2, y2 } = item.bounds;
    const box = PATH_MARKS.has(mark.marktype ?? "")
      ? {
          x: dx + (item.x ?? 0) - POINT_REACH,
          y: dy + (item.y ?? 0) - POINT_REACH,
          width: POINT_REACH * 2,
          height: POINT_REACH * 2,
        }
      : { x: dx + x1, y: dy + y1, width: x2 - x1, height: y2 - y1 };
    if ([box.x, box.y, box.width, box.height].every(Number.isFinite)) regions.push({ box, rows });
  });
  return regions;
}

/** Draws a chart to an SVG string with no DOM, for a platform that has none. */
export async function renderVegaSvg(input: VegaChartInput): Promise<VegaSvg> {
  const view = createVegaView(input, { renderer: "none" });
  try {
    await view.runAsync();
    if (countMarkItems(view) === 0) throw new Error("The chart drew no marks.");
    const svg = await view.toSVG();
    const size = /<svg[^>]*?\swidth="([\d.]+)"[^>]*?\sheight="([\d.]+)"/.exec(svg);
    if (!size) throw new Error("The chart has no size.");
    return {
      // The third wall: whatever the spec said, the drawing holds no link and no image.
      svg: svg.replace(/<\/?a(?:\s[^>]*)?>|<image\s[^>]*>(?:<\/image>)?/g, ""),
      width: Number(size[1]),
      height: Number(size[2]),
      regions: pressRegions(view),
    };
  } finally {
    view.finalize();
  }
}
