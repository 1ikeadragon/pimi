import {
  FLOW_EDGE_LABEL_MAX_CHARACTERS,
  type FlowKind,
  type FlowNode,
  type ViewTone,
} from "@pimi/protocol/chat-view";
import type { Box, Point } from "./scene";

/**
 * A flow as geometry. Layered layout in the Sugiyama manner, kept small: cycles are broken at
 * depth-first back edges and boxes are ranked by longest path. An edge label is a vertex of the
 * layout, in a rank of its own between two ranks of boxes, so a label has reserved room and sits
 * on its edge. An edge that skips ranks gets a slot in each rank it passes. Ranks are ordered to
 * cut crossings, placed across the flow so that edges run straight where they can, and every edge
 * is then routed at right angles: each gap between two ranks gives each edge that has to move
 * sideways a track of its own.
 *
 * Text is measured by character count, the same estimate the chart axes use, so the layout is
 * deterministic and needs no rendered text. A run of wide glyphs can overrun its box slightly.
 * A flow too wide for its column is laid out again, narrower. Only a long flow that reads
 * rightward is drawn scaled down instead, while its text stays readable.
 */

export type FlowDirection = "right" | "down";

const FONT_SIZE = 13;
const LINE_HEIGHT = 18;
/** Average advance of a 13px UI-font glyph, rounded up for capitals in identifiers. */
const CHARACTER_WIDTH = 7.4;
const BOX_PADDING_MAIN = 12;
const BOX_PADDING_CROSS = 8;
/** A box is as wide as its label up to this much text, then the label wraps. */
const TEXT_WIDTH = 148;
/** The phone's: about fourteen characters a line, so two boxes fit side by side at 390px. */
const COMPACT_TEXT_WIDTH = 104;
const MAX_LINES = 2;
const MIN_BOX_WIDTH = 64;
const EDGE_LABEL_FONT_SIZE = 12;
const EDGE_LABEL_CHARACTER_WIDTH = 6.8;
const EDGE_LABEL_HEIGHT = 18;
const MIN_EDGE_LABEL_CHARACTERS = 12;
const EDGE_LABEL_PADDING = 8;
/** Between two ranks of boxes when no edge between them turns or carries a label. */
const MIN_RANK_GAP = 28;
/** The straight run an edge keeps where it leaves or passes a vertex, and where an arrowhead lands. */
const STUB = 10;
const HEAD_STUB = 16;
const TRACK_STEP = 10;
const NODE_GAP: Record<FlowDirection, number> = { right: 12, down: 16 };
/** Room across the flow between a passing edge and its neighbours. */
const BEND_GAP = 12;
const LABEL_GAP = 8;
const BAND_PADDING = 10;
const BAND_GAP = 6;
const LANE_HEADER = 22;
const MIN_LANE_WIDTH = 96;
const EDGE_PADDING = 8;
/** Edge ends on one side of a box sit this far apart when the side has room. */
const PORT_STEP = 22;
const MIN_PORT_STEP = 10;
const PORT_INSET = 10;
const ARROW_LENGTH = 7;
const ARROW_HALF_WIDTH = 4;
const CORNER = 6;
const SWEEPS = 6;
const RELAXATIONS = 4;
/** How many times a rank too wide for the column is split in two before the flow scrolls. */
const MAX_SPLITS = 12;
/**
 * A flow with more vertices than this (boxes, plus one per rank each edge passes) is dense: about
 * 1ms of layout per 150 vertices for every shape tried. Flows an agent draws to be read have a
 * few hundred at most.
 */
const DENSE_VERTICES = 1000;
/**
 * Every box carries a tile in its kind's colour with the kind's icon. In a wide layout it is a
 * square on the leading side, as wide as a one-line box is tall. A compact layout is the phone's,
 * where boxes must fit side by side, so the tile becomes a strip across the top and the box grows
 * taller instead of wider.
 */
const TILE_SIZE = LINE_HEIGHT + BOX_PADDING_CROSS * 2;
const TILE_STRIP = 22;

export { FONT_SIZE as FLOW_FONT_SIZE, LINE_HEIGHT as FLOW_LINE_HEIGHT };
export { EDGE_LABEL_FONT_SIZE as FLOW_EDGE_LABEL_FONT_SIZE };
export { BOX_PADDING_MAIN as FLOW_TEXT_INSET, TILE_SIZE as FLOW_TILE_SIZE };
export { TILE_STRIP as FLOW_TILE_STRIP };

/** Where a box's tile sits: a square on its leading side, or a strip across its top. */
export type FlowTilePlacement = "side" | "top";

export interface FlowBox {
  key: string;
  label: string;
  lines: string[];
  /** The drawn lines do not hold the whole label; the box's popover does. */
  truncated: boolean;
  detail?: string;
  kind: FlowKind;
  tone: ViewTone;
  tile: FlowTilePlacement;
  box: Box;
}

export interface FlowEdgeLabel {
  text: string;
  /** The label as written, when `text` is cut. */
  full: string;
  box: Box;
}

export interface FlowEdge {
  key: string;
  /** Box indexes as the agent wrote the edge. */
  from: number;
  to: number;
  path: string;
  /** Arrowhead polygon at `to`. */
  arrow: string;
  /** Closes a cycle: drawn against the flow's direction. */
  back: boolean;
  label?: FlowEdgeLabel;
}

export interface FlowLane {
  key: string;
  label: string;
  fullLabel: string;
  box: Box;
  labelAt: Point;
  labelAnchor: "start" | "middle";
}

export interface FlowTarget {
  key: string;
  description: string;
  anchor: Point;
  box: Box;
}

export interface FlowScene {
  width: number;
  height: number;
  /** No layout fits the column, so the view scrolls sideways. */
  scrolls: boolean;
  /** Drawn this much smaller than its coordinates say, to fit the column; 1 for real size. */
  scale: number;
  direction: FlowDirection;
  lanes: FlowLane[];
  boxes: FlowBox[];
  edges: FlowEdge[];
  /** The boxes in order, then the edge labels that are cut. */
  targets: FlowTarget[];
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function filled(length: number, value: number): number[] {
  return Array.from({ length }, () => value);
}

interface Fitted {
  lines: string[];
  truncated: boolean;
}

function cut(text: string, capacity: number): string {
  return `${text.slice(0, Math.max(1, capacity - 1))}…`;
}

/**
 * Wraps a label to at most MAX_LINES lines of `capacity` characters. A long identifier breaks
 * where a reader would: after punctuation or before a capital. Whatever still does not fit ends
 * in an ellipsis, never in a bare cut.
 */
function fitLabel(text: string, capacity: number): Fitted {
  const lines: string[] = [];
  let line = "";
  let truncated = false;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const pieces =
      word.length <= capacity ? [word] : word.split(/(?<=[./_\-:])|(?<=[a-z0-9])(?=[A-Z])/);
    pieces.forEach((piece, index) => {
      // Pieces of one word join without a space.
      const joined = line && index === 0 ? `${line} ${piece}` : line + piece;
      if (joined.length <= capacity) {
        line = joined;
        return;
      }
      if (line) lines.push(line);
      line = piece;
      if (line.length > capacity) {
        line = cut(line, capacity);
        truncated = true;
      }
    });
  }
  if (line) lines.push(line);
  if (lines.length <= MAX_LINES) return { lines, truncated };
  const last = lines[MAX_LINES - 1];
  const kept = lines.slice(0, MAX_LINES - 1);
  kept.push(last.length + 1 > capacity ? cut(last, capacity) : `${last}…`);
  return { lines: kept, truncated: true };
}

function truncate(text: string, width: number, characterWidth: number): string {
  const capacity = Math.floor(width / characterWidth);
  return text.length <= capacity ? text : cut(text, capacity);
}

function edgeLabelSize(text: string) {
  return {
    width: round(text.length * EDGE_LABEL_CHARACTER_WIDTH + EDGE_LABEL_PADDING * 2),
    height: EDGE_LABEL_HEIGHT,
  };
}

/** Edges that close a cycle, found depth-first in the order the agent wrote the boxes. */
function backEdges(count: number, edges: readonly (readonly [number, number])[]): Set<number> {
  const outgoing: number[][] = Array.from({ length: count }, () => []);
  edges.forEach(([from], index) => outgoing[from].push(index));
  const state = new Uint8Array(count);
  const back = new Set<number>();
  const visit = (node: number) => {
    state[node] = 1;
    for (const edge of outgoing[node]) {
      const next = edges[edge][1];
      if (state[next] === 1) back.add(edge);
      else if (state[next] === 0) visit(next);
    }
    state[node] = 2;
  };
  for (let node = 0; node < count; node++) if (state[node] === 0) visit(node);
  return back;
}

/**
 * Longest-path ranks over an acyclic edge list. With stages, each stage's boxes take ranks after
 * every earlier stage's. A source box then moves up next to its first successor, within its stage.
 */
function rankNodes(
  count: number,
  edges: readonly (readonly [number, number])[],
  stageOf: readonly number[] | null,
): number[] {
  const incoming = filled(count, 0);
  const successors: number[][] = Array.from({ length: count }, () => []);
  const predecessors: number[][] = Array.from({ length: count }, () => []);
  for (const [from, to] of edges) {
    incoming[to]++;
    successors[from].push(to);
    predecessors[to].push(from);
  }
  const order: number[] = [];
  for (let node = 0; node < count; node++) if (incoming[node] === 0) order.push(node);
  for (let head = 0; head < order.length; head++) {
    for (const next of successors[order[head]]) if (--incoming[next] === 0) order.push(next);
  }
  const rank = filled(count, 0);
  const floor = filled(count, 0);
  const ceiling = filled(count, Infinity);
  const stages = stageOf ? [...new Set(stageOf)].toSorted((a, b) => a - b) : [0];
  let base = 0;
  for (const stage of stages) {
    const members = order.filter((node) => !stageOf || stageOf[node] === stage);
    let top = base;
    for (const node of members) {
      rank[node] = Math.max(base, ...predecessors[node].map((before) => rank[before] + 1));
      top = Math.max(top, rank[node]);
    }
    for (const node of members) {
      floor[node] = base;
      if (stageOf) ceiling[node] = top;
    }
    base = top + 1;
  }
  for (let node = 0; node < count; node++) {
    if (predecessors[node].length > 0 || successors[node].length === 0) continue;
    const next = Math.min(...successors[node].map((after) => rank[after])) - 1;
    rank[node] = Math.min(ceiling[node], Math.max(floor[node], next));
  }
  return rank;
}

interface GraphEdge {
  from: number;
  to: number;
  /** The label as written; undefined when the edge has none. */
  label?: string;
}

/** What a flow says, before any geometry: the same for every direction and width tried. */
interface Graph {
  flow: FlowNode;
  edges: GraphEdge[];
  lanes: { id: string; label: string }[];
  /** Each box's lane, with a box that names none in a band after the declared ones. */
  laneOf: number[];
  /** Every edge runs forward through the lanes as declared, so lanes can be stages of the flow. */
  staged: boolean;
  /**
   * More ranks from first box to last than boxes in the widest rank: a chain or a pipeline, which
   * reads along a line. A tree or a set of branches is at least as broad as it is long.
   */
  long: boolean;
}

function readGraph(flow: FlowNode): Graph {
  const ids = new Map(flow.nodes.map(({ id }, index) => [id, index]));
  // The parser guarantees every edge names an existing box, once, and never a box to itself.
  const edges = flow.edges.map(
    ({ from, to, label }): GraphEdge => ({
      from: ids.get(from) ?? 0,
      to: ids.get(to) ?? 0,
      label: label?.trim() || undefined,
    }),
  );
  const lanes = flow.lanes ?? [];
  const laneIndex = new Map(lanes.map(({ id }, index) => [id, index]));
  const laneOf = flow.nodes.map(({ lane }) => laneIndex.get(lane ?? "") ?? lanes.length);
  const plain = edges.map(({ from, to }) => [from, to] as const);
  const back = backEdges(flow.nodes.length, plain);
  const staged =
    lanes.length > 0 &&
    plain.every(([from, to], index) =>
      back.has(index) ? laneOf[to] <= laneOf[from] : laneOf[from] <= laneOf[to],
    );
  const forward = plain.map(([from, to], index) =>
    back.has(index) ? ([to, from] as const) : ([from, to] as const),
  );
  const perRank: number[] = [];
  for (const rank of rankNodes(flow.nodes.length, forward, null)) {
    perRank[rank] = (perRank[rank] ?? 0) + 1;
  }
  const long = perRank.length > Math.max(0, ...perRank);
  return { flow, edges, lanes, laneOf, staged, long };
}

/**
 * How lanes are drawn. Stages are bands across the flow, one after another, each holding a run of
 * ranks: a pipeline reads straight down, and the width is that of one rank, so it fits a phone.
 * Swimlanes are bands along the flow that boxes keep to while edges pass between them: they read
 * well when edges go back and forth between lanes, and need a column wide enough for every lane.
 */
/**
 * Gives every lane in a rank a rank of its own, so a rank holds one lane's boxes and consecutive
 * ranks of one lane can share a band. The lane of the rank before goes first.
 */
function splitRanksByLane(rank: number[], laneOf: readonly number[]): void {
  const top = Math.max(...rank);
  const split = [...rank];
  let next = 0;
  let previous = -1;
  for (let at = 0; at <= top; at++) {
    const lanes = [...new Set(laneOf.filter((_lane, node) => rank[node] === at))].toSorted(
      (a, b) => Number(b === previous) - Number(a === previous) || a - b,
    );
    for (const lane of lanes) {
      rank.forEach((value, node) => {
        if (value === at && laneOf[node] === lane) split[node] = next;
      });
      previous = lane;
      next++;
    }
  }
  split.forEach((value, node) => {
    rank[node] = value;
  });
}

type LaneMode = "none" | "stages" | "swimlanes";

interface Shape {
  direction: FlowDirection;
  compact: boolean;
  lanes: LaneMode;
  /** Splits a rank wider than the column in two, as often as it takes. */
  split: boolean;
  /** Cuts edge labels to the shortest length, when nothing else makes the flow fit. */
  terse?: boolean;
}

interface Vertex {
  /** The box it draws, or -1 for a label or a slot a long edge passes through. */
  box: number;
  label: boolean;
  rank: number;
  band: number;
  main: number;
  cross: number;
}

interface Chain {
  edge: number;
  /** Vertex ids from the lower rank to the higher. */
  ids: number[];
  /** Laid out against the way it is written: its arrow lands on the lower rank. */
  flipped: boolean;
  back: boolean;
  /** Where it meets its first and last box, across the flow, relative to the box's centre. */
  startOffset: number;
  endOffset: number;
  /** The same, in scene coordinates, once the boxes are placed. */
  startAt: number;
  endAt: number;
  /** Per gap it crosses: the track it turns on, or -1 where it runs straight. */
  tracks: number[];
}

function measureBox(label: string, compact: boolean) {
  const capacity = Math.floor((compact ? COMPACT_TEXT_WIDTH : TEXT_WIDTH) / CHARACTER_WIDTH);
  const { lines, truncated } = fitLabel(label, capacity);
  const longest = Math.max(...lines.map((line) => line.length * CHARACTER_WIDTH));
  const body = Math.max(MIN_BOX_WIDTH, longest + BOX_PADDING_MAIN * 2);
  const text = lines.length * LINE_HEIGHT + BOX_PADDING_CROSS * 2;
  return {
    lines,
    truncated,
    width: round(compact ? body : body + TILE_SIZE),
    height: compact ? text + TILE_STRIP : text,
  };
}

function separation(a: Vertex, b: Vertex, nodeGap: number): number {
  if (a.box >= 0 && b.box >= 0) return nodeGap;
  if (a.label || b.label) return LABEL_GAP;
  return BEND_GAP;
}

/** Counts the pairs of edges that cross between two neighbouring ranks. */
function countCrossings(steps: readonly (readonly [number, number])[], position: number[]) {
  let crossings = 0;
  for (let a = 0; a < steps.length; a++) {
    for (let b = a + 1; b < steps.length; b++) {
      const upper = position[steps[a][0]] - position[steps[b][0]];
      const lower = position[steps[a][1]] - position[steps[b][1]];
      if (upper * lower < 0) crossings++;
    }
  }
  return crossings;
}

/**
 * Orders each rank by band, then to cut edge crossings: barycenter sweeps down and up, a pass that
 * swaps neighbours when that removes a crossing, and the best order seen is kept.
 */
function orderLayers(vertices: readonly Vertex[], chains: readonly Chain[], rankCount: number) {
  const upward: number[][] = vertices.map(() => []);
  const downward: number[][] = vertices.map(() => []);
  const gaps: [number, number][][] = Array.from({ length: Math.max(0, rankCount - 1) }, () => []);
  for (const { ids } of chains) {
    for (let step = 1; step < ids.length; step++) {
      upward[ids[step]].push(ids[step - 1]);
      downward[ids[step - 1]].push(ids[step]);
      gaps[vertices[ids[step - 1]].rank].push([ids[step - 1], ids[step]]);
    }
  }
  const layers: number[][] = Array.from({ length: rankCount }, () => []);
  vertices.forEach((vertex, id) => layers[vertex.rank].push(id));
  const position = filled(vertices.length, 0);
  const index = (layer: number[]) =>
    layer.forEach((id, at) => {
      position[id] = at;
    });
  for (const layer of layers) {
    layer.sort((a, b) => vertices[a].band - vertices[b].band || a - b);
    index(layer);
  }
  const reorder = (layer: number[], neighbours: number[][]) => {
    const keyed = layer.map((id) => {
      const around = neighbours[id];
      const center =
        around.length > 0
          ? around.reduce((sum, other) => sum + position[other], 0) / around.length
          : position[id];
      return { id, band: vertices[id].band, center, was: position[id] };
    });
    keyed.sort((a, b) => a.band - b.band || a.center - b.center || a.was - b.was);
    keyed.forEach(({ id }, at) => {
      layer[at] = id;
    });
    index(layer);
  };
  // Swapping two neighbours changes only the crossings between one's edges and the other's, so
  // those are all that is counted: how many pairs cross with `first` placed before `second`.
  const crossingsBetween = (first: number, second: number) => {
    let crossings = 0;
    for (const neighbours of [upward, downward]) {
      for (const a of neighbours[first]) {
        for (const b of neighbours[second]) if (position[a] > position[b]) crossings++;
      }
    }
    return crossings;
  };
  const transpose = () => {
    for (const layer of layers) {
      for (let at = 0; at + 1 < layer.length; at++) {
        const [left, right] = [layer[at], layer[at + 1]];
        if (vertices[left].band !== vertices[right].band) continue;
        if (crossingsBetween(right, left) >= crossingsBetween(left, right)) continue;
        [layer[at], layer[at + 1]] = [right, left];
        [position[left], position[right]] = [at + 1, at];
      }
    }
  };
  const total = () => gaps.reduce((sum, steps) => sum + countCrossings(steps, position), 0);
  let best = layers.map((layer) => layer.slice());
  let fewest = total();
  for (let sweep = 0; sweep < SWEEPS && fewest > 0; sweep++) {
    for (let rank = 1; rank < rankCount; rank++) reorder(layers[rank], upward);
    for (let rank = rankCount - 2; rank >= 0; rank--) reorder(layers[rank], downward);
    transpose();
    const crossings = total();
    if (crossings >= fewest) continue;
    fewest = crossings;
    best = layers.map((layer) => layer.slice());
  }
  best.forEach(index);
  return { layers: best, position };
}

interface End {
  chain: number;
  start: boolean;
  toward: number;
}

/**
 * Where each end of each edge meets its box. The edges that leave one side of a box share one
 * point and part where they turn, like a drawn tree. Every arrowhead gets a point of its own, and
 * the points on a side are spread along it in the order of where their edges lead.
 */
function placePorts(vertices: readonly Vertex[], chains: Chain[], position: readonly number[]) {
  const sides = new Map<string, { tails: End[]; heads: End[] }>();
  const side = (box: number, start: boolean) => {
    const key = `${box}:${start ? 1 : 0}`;
    const found = sides.get(key) ?? { tails: [], heads: [] };
    sides.set(key, found);
    return found;
  };
  chains.forEach(({ ids, flipped }, chain) => {
    const first = side(ids[0], true);
    const last = side(ids[ids.length - 1], false);
    (flipped ? first.heads : first.tails).push({ chain, start: true, toward: position[ids[1]] });
    (flipped ? last.tails : last.heads).push({
      chain,
      start: false,
      toward: position[ids[ids.length - 2]],
    });
  });
  for (const [key, { tails, heads }] of sides) {
    const box = Number(key.split(":")[0]);
    const points = heads.map((end) => ({ ends: [end], toward: end.toward }));
    if (tails.length > 0) {
      points.push({
        ends: tails,
        toward: tails.reduce((sum, end) => sum + end.toward, 0) / tails.length,
      });
    }
    points.sort((a, b) => a.toward - b.toward);
    const room = vertices[box].cross - PORT_INSET * 2;
    const step = points.length > 1 ? Math.min(PORT_STEP, room / (points.length - 1)) : 0;
    points.forEach(({ ends }, at) => {
      const offset = (at - (points.length - 1) / 2) * step;
      for (const { chain, start } of ends) {
        if (start) chains[chain].startOffset = offset;
        else chains[chain].endOffset = offset;
      }
    });
  }
}

/**
 * Least-squares placement of one rank's vertices, in order, at least their separations apart and
 * inside [low, high]: pool-adjacent-violators over the positions with the packed layout taken out.
 */
function project(
  wanted: readonly number[],
  weights: readonly number[],
  packed: readonly number[],
  low: number,
  high: number,
): number[] {
  const blocks: { weight: number; sum: number; count: number }[] = [];
  wanted.forEach((value, at) => {
    blocks.push({ weight: weights[at], sum: (value - packed[at]) * weights[at], count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const before = blocks[blocks.length - 2];
      if (before.sum / before.weight <= last.sum / last.weight) break;
      before.weight += last.weight;
      before.sum += last.sum;
      before.count += last.count;
      blocks.pop();
    }
  });
  const placed: number[] = [];
  for (const { weight, sum, count } of blocks) {
    const shift = Math.min(Math.max(sum / weight, low), Math.max(low, high));
    for (let member = 0; member < count; member++) placed.push(packed[placed.length] + shift);
  }
  return placed;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const middle = values.length >> 1;
  return values.length % 2 === 1 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

interface Band {
  start: number;
  size: number;
  /** Where the band's vertices may sit. */
  low: number;
  high: number;
}

interface Pull {
  other: number;
  /** What must be added to the other's centre to line the edge up. */
  shift: number;
}

/** One band's share of one rank, packed left with its minimum gaps. */
interface RankGroup {
  members: number[];
  /** Each member's centre when the group starts at 0. */
  packed: number[];
  /** The range the group's start may take. */
  low: number;
  high: number;
}

function rankGroups(
  vertices: readonly Vertex[],
  layers: readonly number[][],
  bands: readonly Band[],
  nodeGap: number,
): RankGroup[] {
  return layers.flatMap((layer) =>
    bands.flatMap((band, at) => {
      const members = layer.filter((id) => vertices[id].band === at);
      if (members.length === 0) return [];
      const packed: number[] = [];
      let cursor = 0;
      members.forEach((id, index) => {
        if (index > 0) cursor += separation(vertices[members[index - 1]], vertices[id], nodeGap);
        packed.push(cursor + vertices[id].cross / 2);
        cursor += vertices[id].cross;
      });
      return [{ members, packed, low: band.low, high: band.high - cursor }];
    }),
  );
}

/**
 * Places each group with some of its members held at a given line. The others settle between the
 * held ones, at the median of where `pull` says their edges want them.
 */
function holdLines(
  groups: readonly RankGroup[],
  center: number[],
  heldAt: (id: number) => number | undefined,
  pull: (id: number) => number | undefined,
): void {
  for (const { members, packed, low, high } of groups) {
    const placed: number[] = [];
    let pinned = -1;
    const floor = () => (pinned >= 0 ? placed[pinned] - packed[pinned] : low);
    // The vertices between two held ones, or between one and the band's edge.
    const settle = (end: number, limit: number) => {
      const from = pinned + 1;
      if (end <= from) return;
      const between = members.slice(from, end);
      const pulls = between.map(pull);
      const wanted = pulls.map((value, index) => value ?? center[between[index]]);
      const weights = pulls.map((value) => (value === undefined ? 0.01 : 1));
      placed.push(...project(wanted, weights, packed.slice(from, end), floor(), limit));
    };
    members.forEach((id, at) => {
      const wanted = heldAt(id);
      if (wanted === undefined) return;
      const shift = Math.min(Math.max(wanted - packed[at], floor()), Math.max(floor(), high));
      settle(at, shift);
      placed.push(shift + packed[at]);
      pinned = at;
    });
    settle(members.length, high);
    members.forEach((id, at) => {
      center[id] = placed[at];
    });
  }
}

/** Per vertex, the neighbours above and below it on its edges. */
function pullTables(count: number, chains: readonly Chain[]) {
  const up: Pull[][] = Array.from({ length: count }, () => []);
  const down: Pull[][] = Array.from({ length: count }, () => []);
  for (const { ids, startOffset, endOffset } of chains) {
    for (let step = 1; step < ids.length; step++) {
      const upper = step === 1 ? startOffset : 0;
      const lower = step === ids.length - 1 ? endOffset : 0;
      up[ids[step]].push({ other: ids[step - 1], shift: upper - lower });
      down[ids[step - 1]].push({ other: ids[step], shift: lower - upper });
    }
  }
  return { up, down };
}

/**
 * A label or slot takes the line of the vertex before it on its edge, so an edge that passes
 * several ranks runs straight through them and turns once, at its far end. Edges that fan out of
 * one point are the exception: each label sits over where its edge leads.
 */
function chainHolds(chains: readonly Chain[]) {
  const leaving = new Map<number, number>();
  for (const { ids, flipped } of chains) {
    if (!flipped) leaving.set(ids[0], (leaving.get(ids[0]) ?? 0) + 1);
  }
  const follows = new Map<number, Pull>();
  const fanned = new Set<number>();
  for (const { ids, flipped, startOffset } of chains) {
    for (let step = 1; step < ids.length - 1; step++) {
      if (step === 1 && !flipped && (leaving.get(ids[0]) ?? 0) > 1) fanned.add(ids[step]);
      else follows.set(ids[step], { other: ids[step - 1], shift: step === 1 ? startOffset : 0 });
    }
  }
  return { follows, fanned };
}

/**
 * Cross axis. Each band is as deep as its fullest rank. Inside it, a vertex moves to the median of
 * where its edges want it, rank by rank, down then up, so an edge runs straight wherever the order
 * of its rank allows.
 */
function placeAcross(
  vertices: readonly Vertex[],
  chains: readonly Chain[],
  layers: readonly number[][],
  bands: readonly Band[],
  nodeGap: number,
): { center: number[]; line: Map<number, number> } {
  const center = filled(vertices.length, 0);
  const { up, down } = pullTables(vertices.length, chains);
  const pull = (id: number, sides: Pull[][][]) => {
    const pulls = sides.flatMap((side) =>
      side[id].map(({ other, shift }) => center[other] + shift),
    );
    return pulls.length > 0 ? median(pulls) : undefined;
  };
  const groups = rankGroups(vertices, layers, bands, nodeGap);
  for (const { members, packed, low, high } of groups) {
    const start = low + Math.max(0, high - low) / 2;
    members.forEach((id, index) => {
      center[id] = start + packed[index];
    });
  }
  const relax = (group: RankGroup, sides: Pull[][][]) => {
    const pulls = group.members.map((id) => pull(id, sides));
    const wanted = pulls.map((value, index) => value ?? center[group.members[index]]);
    // A vertex with nothing pulling it yields to its neighbours; a slot holds its line.
    const weights = pulls.map((value, index) => {
      if (value === undefined) return 0.01;
      return vertices[group.members[index]].box < 0 ? 2 : 1;
    });
    project(wanted, weights, group.packed, group.low, group.high).forEach((value, index) => {
      center[group.members[index]] = value;
    });
  };
  const backward = groups.toReversed();
  for (let pass = 0; pass < RELAXATIONS; pass++) {
    for (const group of groups) relax(group, [up]);
    for (const group of backward) relax(group, [down]);
  }
  for (const group of backward) relax(group, [up, down]);

  const { follows, fanned } = chainHolds(chains);
  const line = new Map<number, number>();
  const heldAt = (id: number) => {
    const held = follows.get(id);
    return line.get(id) ?? (held ? center[held.other] + held.shift : undefined);
  };
  const settle = (id: number) => pull(id, fanned.has(id) ? [down] : [up, down]);
  holdLines(groups, center, heldAt, settle);
  // Other vertices may have pushed an edge sideways on its way. It then keeps one line for its
  // whole length, so it turns once after its first box instead of at every push. The line is
  // where the edge sits in the fullest rank it passes: there it cannot move.
  const room = new Map<number, number>();
  for (const { members, low, high } of groups) {
    for (const id of members) room.set(id, high - low - (vertices[id].label ? 1 : 0));
  }
  for (const { ids } of chains) {
    if (ids.length < 4) continue;
    const inner = ids.slice(1, -1);
    const anchor = inner.reduce((best, id) =>
      (room.get(id) ?? 0) < (room.get(best) ?? 0) ? id : best,
    );
    for (const id of inner) line.set(id, center[anchor]);
  }
  holdLines(groups, center, heldAt, settle);
  return { center, line };
}

interface Port {
  at: number;
  ends: { chain: Chain; start: boolean }[];
}

/**
 * Slides an edge's end along its box's side to where the edge already is, when the side has room
 * there, so the edge needs no turn at all.
 */
function straightenPorts(
  vertices: readonly Vertex[],
  chains: Chain[],
  center: readonly number[],
): void {
  for (const chain of chains) {
    chain.startAt = center[chain.ids[0]] + chain.startOffset;
    chain.endAt = center[chain.ids[chain.ids.length - 1]] + chain.endOffset;
  }
  const sides = new Map<string, Port[]>();
  for (const chain of chains) {
    for (const start of [true, false]) {
      const box = start ? chain.ids[0] : chain.ids[chain.ids.length - 1];
      const at = start ? chain.startAt : chain.endAt;
      const key = `${box}:${start ? 1 : 0}`;
      const ports = sides.get(key) ?? [];
      sides.set(key, ports);
      const shared = ports.find((port) => port.at === at);
      if (shared) shared.ends.push({ chain, start });
      else ports.push({ at, ends: [{ chain, start }] });
    }
  }
  const across = ({ chain, start }: { chain: Chain; start: boolean }) => {
    const { ids } = chain;
    if (ids.length === 2) return start ? chain.endAt : chain.startAt;
    return center[start ? ids[1] : ids[ids.length - 2]];
  };
  for (const [key, ports] of sides) {
    const box = Number(key.split(":")[0]);
    const half = vertices[box].cross / 2 - PORT_INSET;
    ports.sort((a, b) => a.at - b.at);
    ports.forEach((port, index) => {
      const target = median(port.ends.map(across));
      if (target === port.at) return;
      if (Math.abs(target - center[box]) > half) return;
      const before = ports[index - 1];
      const after = ports[index + 1];
      if (before && target < before.at + MIN_PORT_STEP) return;
      if (after && target > after.at - MIN_PORT_STEP) return;
      port.at = target;
      for (const { chain, start } of port.ends) {
        if (start) chain.startAt = target;
        else chain.endAt = target;
      }
    });
  }
}

interface Net {
  /** Where its edges enter the gap from the rank above, and leave to the rank below. */
  tops: number[];
  bottoms: number[];
  low: number;
  high: number;
  track: number;
  steps: { chain: number; gap: number }[];
}

/** What it costs to give `above` a track nearer the upper rank than `below`'s. */
function stackingCost(above: Net, below: Net): number {
  let cost = 0;
  for (const x of above.bottoms) {
    if (x > below.low + 0.5 && x < below.high - 0.5) cost++;
    // Two edges would share a stretch of the same line.
    for (const other of below.tops) if (Math.abs(x - other) < 4) cost += 100;
  }
  for (const x of below.tops) if (x > above.low + 0.5 && x < above.high - 0.5) cost++;
  return cost;
}

/**
 * Gives every edge that moves sideways between two ranks a track to turn on. Edges that leave one
 * point share a track. Two tracks never overlap, and their order is the one with fewest crossings.
 * Returns how many tracks the gap needs.
 */
function assignTracks(nets: Net[]): number {
  const turning = nets.filter(({ low, high }) => high - low > 0.5);
  // Each net's score against the nets not yet picked: what it costs to stack it above them, less
  // what it costs to stack it below. Every pair is costed once, and a pick is taken out of the
  // others' scores.
  const size = turning.length;
  const margin = new Int32Array(size * size);
  const score = new Int32Array(size);
  for (let a = 0; a < size; a++) {
    for (let b = a + 1; b < size; b++) {
      const cost = stackingCost(turning[a], turning[b]) - stackingCost(turning[b], turning[a]);
      margin[a * size + b] = cost;
      margin[b * size + a] = -cost;
      score[a] += cost;
      score[b] -= cost;
    }
  }
  const order: Net[] = [];
  const picked = new Uint8Array(size);
  for (let picks = 0; picks < size; picks++) {
    let pick = -1;
    for (let at = 0; at < size; at++) {
      if (!picked[at] && (pick < 0 || score[at] < score[pick])) pick = at;
    }
    picked[pick] = 1;
    order.push(turning[pick]);
    for (let at = 0; at < size; at++) score[at] -= margin[at * size + pick];
  }
  let count = 0;
  order.forEach((net, index) => {
    let track = 0;
    for (const earlier of order.slice(0, index)) {
      if (earlier.low < net.high + TRACK_STEP && net.low < earlier.high + TRACK_STEP) {
        track = Math.max(track, earlier.track + 1);
      }
    }
    net.track = track;
    count = Math.max(count, track + 1);
  });
  return count;
}

interface Oriented {
  /** Every edge turned to run with the flow. */
  forward: (readonly [number, number])[];
  /** The edge is laid out against the way the agent wrote it. */
  flipped: boolean[];
  back: Set<number>;
  rank: number[];
}

/**
 * Turns the edges to run one way and ranks the boxes. When every edge runs forward through the
 * lanes, each lane is one stage and an edge that closes a cycle into an earlier lane is laid out
 * reversed. Otherwise the flow keeps its own order and a lane gets a band wherever the flow is in
 * it, as often as it comes back.
 */
function orientEdges(graph: Graph, shape: Shape): Oriented {
  const { flow, edges, laneOf } = graph;
  const count = flow.nodes.length;
  const stages = shape.lanes === "stages";
  const pipeline = stages && graph.staged;
  const oriented = edges.map(({ from, to }) =>
    pipeline && laneOf[from] > laneOf[to] ? ([to, from] as const) : ([from, to] as const),
  );
  const back = backEdges(count, oriented);
  const forward = oriented.map(([from, to], index) =>
    back.has(index) ? ([to, from] as const) : ([from, to] as const),
  );
  const flipped = forward.map(([from], index) => from !== edges[index].from);
  const rank = rankNodes(count, forward, pipeline ? laneOf : null);
  if (stages && !pipeline) splitRanksByLane(rank, laneOf);
  return { forward, flipped, back, rank };
}

/** How many characters of an edge label are drawn. */
function labelCapacity(shape: Shape, limit: number, padding: number): number {
  if (shape.terse) return MIN_EDGE_LABEL_CHARACTERS;
  if (!shape.compact) return FLOW_EDGE_LABEL_MAX_CHARACTERS;
  // A compact layout cuts labels shorter, so that two fit side by side in the column.
  const pair = (limit - padding * 2 - LABEL_GAP - BEND_GAP * 2) / 2 - EDGE_LABEL_PADDING * 2;
  return Math.min(
    FLOW_EDGE_LABEL_MAX_CHARACTERS,
    Math.max(MIN_EDGE_LABEL_CHARACTERS, Math.floor(pair / EDGE_LABEL_CHARACTER_WIDTH)),
  );
}

function layerSize(vertices: readonly Vertex[], layer: readonly number[], nodeGap: number): number {
  return layer.reduce(
    (sum, id, index) =>
      sum +
      vertices[id].cross +
      (index > 0 ? separation(vertices[layer[index - 1]], vertices[id], nodeGap) : 0),
    0,
  );
}

interface Skeleton {
  graph: Graph;
  shape: Shape;
  oriented: Oriented;
  measured: { width: number; height: number }[];
  /** The label drawn on each edge, already cut. */
  labels: (string | undefined)[];
  /** 2 when any edge has a label: every other rank then holds labels, and boxes the even ones. */
  stride: number;
}

/** A vertex per box, then a slot in every rank an edge passes on its way. */
function buildVertices({ graph, shape, oriented, measured, stride }: Skeleton) {
  const { forward, flipped, back, rank } = oriented;
  const horizontal = shape.direction === "right";
  const count = graph.flow.nodes.length;
  // Edge ends per box side: heads each take a point, tails share one.
  const ends = filled(count * 2, 0);
  const tails = new Set<number>();
  forward.forEach(([from, to], index) => {
    const [tail, head] = flipped[index] ? [to * 2, from * 2 + 1] : [from * 2 + 1, to * 2];
    ends[head]++;
    if (!tails.has(tail)) ends[tail]++;
    tails.add(tail);
  });
  const vertices: Vertex[] = measured.map(({ width, height }, node) => {
    const ports = Math.max(ends[node * 2], ends[node * 2 + 1]);
    const room = (ports - 1) * MIN_PORT_STEP + PORT_INSET * 2;
    return {
      box: node,
      label: false,
      rank: rank[node] * stride,
      band: shape.lanes === "swimlanes" ? graph.laneOf[node] : 0,
      main: horizontal ? width : height,
      cross: Math.max(horizontal ? height : width, room),
    };
  });
  const chains = forward.map(([from, to], edge): Chain => {
    const ids = [from];
    for (let step = vertices[from].rank + 1; step < vertices[to].rank; step++) {
      ids.push(vertices.length);
      vertices.push({
        box: -1,
        label: false,
        rank: step,
        band: vertices[from].band,
        main: 0,
        cross: 0,
      });
    }
    ids.push(to);
    return {
      edge,
      ids,
      flipped: flipped[edge],
      back: back.has(edge),
      startOffset: 0,
      endOffset: 0,
      startAt: 0,
      endAt: 0,
      tracks: [],
    };
  });
  const rankCount = (Math.max(...rank) + 1) * stride - (stride - 1);
  return { vertices, chains, rankCount };
}

/**
 * Turns one slot of each labelled edge into its label. Each label takes the emptiest label rank
 * its edge passes, the middle one on a tie. The longest labels choose first.
 */
function placeLabels(
  vertices: Vertex[],
  chains: readonly Chain[],
  labels: readonly (string | undefined)[],
  rankCount: number,
  horizontal: boolean,
): void {
  const load = filled(rankCount, 0);
  for (const { rank, box } of vertices) if (box < 0) load[rank] += BEND_GAP;
  const byLength = chains
    .filter(({ edge }) => labels[edge] !== undefined)
    .toSorted((a, b) => (labels[b.edge] ?? "").length - (labels[a.edge] ?? "").length);
  for (const { ids, edge } of byLength) {
    const middle = (ids.length - 1) / 2;
    let slot = -1;
    for (let at = 1; at < ids.length - 1; at++) {
      const here = vertices[ids[at]].rank;
      if (here % 2 === 0) continue;
      const best = slot < 0 ? Infinity : load[vertices[ids[slot]].rank];
      const nearer = Math.abs(at - middle) < Math.abs(slot - middle);
      if (load[here] < best || (load[here] === best && nearer)) slot = at;
    }
    const size = edgeLabelSize(labels[edge] ?? "");
    const vertex = vertices[ids[slot]];
    vertex.label = true;
    vertex.main = horizontal ? size.width : size.height;
    vertex.cross = horizontal ? size.height : size.width;
    load[vertex.rank] += vertex.cross + LABEL_GAP - BEND_GAP;
  }
}

/**
 * Ranks, slots, labels and the order of every rank. With `shape.split`, a rank wider than the
 * column is split in two, its trailing half moving down a rank, until every rank fits. When the
 * widest rank is one of labels, the boxes after it are split, or else those before it, so that
 * the labels spread over two ranks.
 */
function buildLayers(skeleton: Skeleton, limit: number, padding: number) {
  const { shape, labels, stride } = skeleton;
  const { rank } = skeleton.oriented;
  const horizontal = shape.direction === "right";
  const nodeGap = NODE_GAP[shape.direction];
  for (let split = 0; ; split++) {
    const { vertices, chains, rankCount } = buildVertices(skeleton);
    placeLabels(vertices, chains, labels, rankCount, horizontal);
    const { layers, position } = orderLayers(vertices, chains, rankCount);
    const built = { vertices, chains, rankCount, layers, position };
    if (!shape.split || split >= MAX_SPLITS) return built;
    const sizes = layers.map((layer) => layerSize(vertices, layer, nodeGap));
    const widest = sizes.indexOf(Math.max(...sizes));
    if (sizes[widest] + padding * 2 <= limit) return built;
    const boxesAt = (at: number) =>
      (layers[at * stride] ?? []).filter((id) => vertices[id].box >= 0);
    const target = [Math.ceil(widest / stride), Math.floor(widest / stride)].find(
      (at) => boxesAt(at).length > 1,
    );
    if (target === undefined) return built;
    const boxes = boxesAt(target);
    const moved = new Set(boxes.slice(Math.ceil(boxes.length / 2)));
    for (let node = 0; node < rank.length; node++) {
      if (rank[node] > target || moved.has(node)) rank[node]++;
    }
  }
}

/** The bands across the flow: one per swimlane, or one for the whole flow. */
function crossBands(
  vertices: readonly Vertex[],
  layers: readonly number[][],
  shape: Shape,
  limit: number,
  padding: number,
): Band[] {
  const horizontal = shape.direction === "right";
  const nodeGap = NODE_GAP[shape.direction];
  if (shape.lanes !== "swimlanes") {
    // A downward flow may use the whole column, so edges have room to run straight.
    const natural = Math.max(...layers.map((layer) => layerSize(vertices, layer, nodeGap)));
    const whole =
      horizontal || limit === Infinity ? natural : Math.max(natural, limit - padding * 2);
    const low = padding + (shape.lanes === "stages" && horizontal ? LANE_HEADER : 0);
    return [{ start: 0, size: low + whole + padding, low, high: low + whole }];
  }
  const bandCount = Math.max(...vertices.map(({ band }) => band)) + 1;
  const header = horizontal ? LANE_HEADER : 0;
  const inner = Array.from({ length: bandCount }, (_, band) =>
    Math.max(
      horizontal ? 0 : MIN_LANE_WIDTH - padding * 2,
      ...layers.map((layer) =>
        layerSize(
          vertices,
          layer.filter((id) => vertices[id].band === band),
          nodeGap,
        ),
      ),
    ),
  );
  const taken = inner.reduce(
    (sum, size) => sum + size + padding * 2 + header + BAND_GAP,
    -BAND_GAP,
  );
  // Lanes down the page share whatever the column has left.
  const spare = horizontal || limit <= taken ? 0 : (limit - taken) / bandCount;
  const bands: Band[] = [];
  let cursor = 0;
  for (const size of inner) {
    const low = cursor + padding + header;
    const total = padding * 2 + header + size + spare;
    bands.push({ start: cursor, size: total, low, high: low + size + spare });
    cursor += total + BAND_GAP;
  }
  return bands;
}

/** What may join a net until tracks are assigned: a tail above it, a tail below it, or nothing. */
const JOINS_ABOVE = -1;
const JOINS_BELOW = -2;
const JOINS_NOTHING = -3;

function joinOf(chain: Chain, step: number): number {
  if (step === 0 && !chain.flipped) return JOINS_ABOVE;
  if (step === chain.ids.length - 2 && chain.flipped) return JOINS_BELOW;
  return JOINS_NOTHING;
}

/**
 * Routing: one set of nets per gap between two ranks, each given a track. Edges that leave the
 * same point of a box are one net.
 */
function routeGaps(
  vertices: readonly Vertex[],
  chains: Chain[],
  center: readonly number[],
  rankCount: number,
) {
  const gapNets: Net[][] = Array.from({ length: Math.max(0, rankCount - 1) }, () => []);
  const headAbove = filled(rankCount, 0);
  const headBelow = filled(rankCount, 0);
  chains.forEach((chain, index) => {
    const { ids } = chain;
    const last = ids.length - 1;
    for (let step = 0; step < last; step++) {
      const nets = gapNets[vertices[ids[step]].rank];
      const top = step === 0 ? chain.startAt : center[ids[step]];
      const bottom = step === last - 1 ? chain.endAt : center[ids[step + 1]];
      const joins = joinOf(chain, step);
      const shared = nets.find(
        (net) =>
          net.track === joins &&
          ((joins === JOINS_ABOVE && net.tops[0] === top) ||
            (joins === JOINS_BELOW && net.bottoms[0] === bottom)),
      );
      if (!shared) {
        nets.push({
          tops: [top],
          bottoms: [bottom],
          low: Math.min(top, bottom),
          high: Math.max(top, bottom),
          track: joins,
          steps: [{ chain: index, gap: step }],
        });
        continue;
      }
      if (joins === JOINS_ABOVE) shared.bottoms.push(bottom);
      else shared.tops.push(top);
      shared.low = Math.min(shared.low, top, bottom);
      shared.high = Math.max(shared.high, top, bottom);
      shared.steps.push({ chain: index, gap: step });
    }
    if (chain.flipped) headBelow[vertices[ids[0]].rank] = 1;
    else headAbove[vertices[ids[last]].rank] = 1;
    chain.tracks = filled(last, -1);
  });
  const trackCount = gapNets.map((nets) => {
    for (const net of nets) net.track = -1;
    const tracks = assignTracks(nets);
    for (const net of nets) {
      for (const { chain, gap } of net.steps) chains[chain].tracks[gap] = net.track;
    }
    return tracks;
  });
  return { trackCount, headAbove, headBelow };
}

interface StageRun {
  lane: number;
  /** Its first and last rank. */
  low: number;
  high: number;
}

/** The runs of consecutive ranks that belong to one lane, when lanes are stages. */
function stageRuns(rank: readonly number[], laneOf: readonly number[], stride: number): StageRun[] {
  const runs: StageRun[] = [];
  const top = Math.max(...rank);
  for (let at = 0; at <= top; at++) {
    const node = rank.indexOf(at);
    if (node < 0) continue;
    const last = runs[runs.length - 1];
    if (last?.lane === laneOf[node]) last.high = at * stride;
    else runs.push({ lane: laneOf[node], low: at * stride, high: at * stride });
  }
  return runs;
}

/** Main axis: each rank as long as its longest vertex, each gap as long as its tracks need. */
function placeAlong(
  rankSize: readonly number[],
  routes: ReturnType<typeof routeGaps>,
  runs: readonly StageRun[],
  { horizontal, laned, stride }: { horizontal: boolean; laned: boolean; stride: number },
) {
  const { trackCount, headAbove, headBelow } = routes;
  const rankCount = rankSize.length;
  const padding = laned ? BAND_PADDING : EDGE_PADDING;
  const stageStart = new Set(runs.map(({ low }) => low));
  const stageEnd = new Set(runs.map(({ high }) => high));
  const header = horizontal ? 0 : LANE_HEADER;
  const rankStart: number[] = [];
  const trackStart: number[] = [];
  let cursor = padding + (laned ? header : 0);
  rankSize.forEach((size, at) => {
    rankStart.push(cursor);
    cursor += size;
    if (at === rankCount - 1) return;
    // A gap after a stage starts clear of its band; a gap before one ends past the next header.
    const lead = Math.max(
      headBelow[at] ? HEAD_STUB : STUB,
      stageEnd.has(at) ? BAND_PADDING + BAND_GAP : 0,
    );
    const trail = headAbove[at + 1] ? HEAD_STUB : STUB;
    const entry = stageStart.has(at + 1)
      ? BAND_GAP + header + Math.max(BAND_PADDING, trail)
      : trail;
    trackStart.push(cursor + lead);
    const tracks = trackCount[at];
    const routed = tracks > 0 ? lead + (tracks - 1) * TRACK_STEP + entry : Math.max(lead, entry);
    cursor += Math.max(routed, stride === 1 ? MIN_RANK_GAP : 0);
  });
  // A label rank that holds no label is empty, so its two gaps must add up to a readable one.
  let grown = 0;
  const checked = stride === 2 ? rankCount : 0;
  for (let at = 0; at < checked; at++) {
    rankStart[at] += grown;
    if (at < trackStart.length) trackStart[at] += grown;
    if (at % 2 === 0 && at + 2 < rankCount && rankSize[at + 1] === 0) {
      const span = rankStart[at + 2] + grown - (rankStart[at] + rankSize[at]);
      if (span < MIN_RANK_GAP) grown += MIN_RANK_GAP - span;
    }
  }
  return { rankStart, trackStart, mainExtent: cursor + grown + padding };
}

/** A flow narrower than the column sits in the middle of it. */
function centreInBand(vertices: readonly Vertex[], center: number[], band: Band): void {
  let low = Infinity;
  let high = -Infinity;
  vertices.forEach(({ cross }, id) => {
    low = Math.min(low, center[id] - cross / 2);
    high = Math.max(high, center[id] + cross / 2);
  });
  const shift = (band.low + band.high - low - high) / 2;
  for (let id = 0; id < center.length; id++) center[id] += shift;
}

/** `limit` is the column's width, or Infinity when it is not known yet. */
function layoutFlow(graph: Graph, shape: Shape, limit: number) {
  const horizontal = shape.direction === "right";
  const nodeGap = NODE_GAP[shape.direction];
  const laned = shape.lanes !== "none";
  const padding = laned ? BAND_PADDING : EDGE_PADDING;
  const capacity = labelCapacity(shape, limit, padding);
  const labels = graph.edges.map(({ label }) =>
    label === undefined || label.length <= capacity ? label : cut(label, capacity),
  );
  const stride = labels.some((label) => label !== undefined) ? 2 : 1;
  const oriented = orientEdges(graph, shape);
  const measured = graph.flow.nodes.map(({ label }) => measureBox(label, shape.compact));
  const skeleton: Skeleton = { graph, shape, oriented, measured, labels, stride };
  const { vertices, chains, rankCount, layers, position } = buildLayers(skeleton, limit, padding);
  placePorts(vertices, chains, position);

  const bands = crossBands(vertices, layers, shape, limit, padding);
  const lastBand = bands[bands.length - 1];
  // Placed once to learn the line each long edge wants. Each rank is then put in the order of
  // those lines, so a long edge keeps its place among its neighbours from rank to rank, and
  // everything is placed again.
  const first = placeAcross(vertices, chains, layers, bands, nodeGap);
  const wanted = (id: number) => first.line.get(id) ?? first.center[id];
  for (const layer of layers) {
    layer.sort((a, b) => vertices[a].band - vertices[b].band || wanted(a) - wanted(b));
    layer.forEach((id, at) => {
      position[id] = at;
    });
  }
  for (const chain of chains) {
    chain.startOffset = 0;
    chain.endOffset = 0;
  }
  placePorts(vertices, chains, position);
  const { center } = placeAcross(vertices, chains, layers, bands, nodeGap);
  if (bands.length === 1 && !horizontal) centreInBand(vertices, center, bands[0]);
  straightenPorts(vertices, chains, center);

  const routes = routeGaps(vertices, chains, center, rankCount);
  const rankSize = layers.map((layer) => Math.max(0, ...layer.map((id) => vertices[id].main)));
  const stageRanks = shape.lanes === "stages" ? stageRuns(oriented.rank, graph.laneOf, stride) : [];
  const along = placeAlong(rankSize, routes, stageRanks, { horizontal, laned, stride });

  return {
    shape,
    horizontal,
    measured,
    labels,
    vertices,
    chains,
    center,
    bands,
    stageRanks,
    rankSize,
    rankStart: along.rankStart,
    trackStart: along.trackStart,
    crossExtent: lastBand.start + lastBand.size,
    mainExtent: along.mainExtent,
  };
}

type FlowLayout = ReturnType<typeof layoutFlow>;

function naturalWidth(layout: FlowLayout): number {
  return layout.horizontal ? layout.mainExtent : layout.crossExtent;
}

function paintLanes(
  graph: Graph,
  layout: FlowLayout,
  { width, height, offset }: { width: number; height: number; offset: number },
): FlowLane[] {
  const { horizontal, rankStart, rankSize } = layout;
  // A band along the x axis has its name centred above its boxes; one down the page, at its corner.
  const column = (key: number, label: string, start: number, size: number): FlowLane => ({
    key: `${key}`,
    fullLabel: label,
    label: truncate(label, size - BAND_PADDING, CHARACTER_WIDTH),
    box: { x: round(start + offset), y: 0, width: round(size), height: round(height) },
    labelAt: { x: round(start + offset + size / 2), y: BAND_PADDING + FONT_SIZE - 1 },
    labelAnchor: "middle",
  });
  const row = (key: number, label: string, start: number, size: number): FlowLane => ({
    key: `${key}`,
    fullLabel: label,
    label: truncate(label, width - BAND_PADDING * 2, CHARACTER_WIDTH),
    box: { x: 0, y: round(start), width: round(width), height: round(size) },
    labelAt: { x: BAND_PADDING, y: round(start + BAND_PADDING + FONT_SIZE - 1) },
    labelAnchor: "start",
  });
  if (layout.shape.lanes === "swimlanes") {
    return layout.bands.map(({ start, size }, band) => {
      const label = graph.lanes[band]?.label ?? "";
      return horizontal ? row(band, label, start, size) : column(band, label, start, size);
    });
  }
  if (layout.shape.lanes !== "stages") return [];
  return layout.stageRanks.map((range, lane) => {
    const label = graph.lanes[range.lane]?.label ?? "";
    const start = rankStart[range.low] - BAND_PADDING - (horizontal ? 0 : LANE_HEADER);
    const size = rankStart[range.high] + rankSize[range.high] + BAND_PADDING - start;
    return horizontal ? column(lane, label, start, size) : row(lane, label, start, size);
  });
}

/** A line through `points` with its corners rounded. Every segment runs along one axis. */
function roundedPath(points: readonly Point[]): string {
  let path = `M${round(points[0].x)},${round(points[0].y)}`;
  for (let at = 1; at < points.length; at++) {
    const point = points[at];
    const next = points[at + 1];
    if (!next) {
      path += `L${round(point.x)},${round(point.y)}`;
      break;
    }
    const before = points[at - 1];
    const into = Math.hypot(point.x - before.x, point.y - before.y);
    const out = Math.hypot(next.x - point.x, next.y - point.y);
    const radius = Math.min(CORNER, into / 2, out / 2);
    const enter = {
      x: point.x - ((point.x - before.x) / into) * radius,
      y: point.y - ((point.y - before.y) / into) * radius,
    };
    const leave = {
      x: point.x + ((next.x - point.x) / out) * radius,
      y: point.y + ((next.y - point.y) / out) * radius,
    };
    path += `L${round(enter.x)},${round(enter.y)}Q${round(point.x)},${round(point.y)} ${round(leave.x)},${round(leave.y)}`;
  }
  return path;
}

/** Drops repeated points and points in the middle of a straight run. */
function simplify(points: readonly Point[]): Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    const last = kept[kept.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) continue;
    const before = kept[kept.length - 2];
    const straight =
      before &&
      ((Math.abs(before.x - last.x) < 0.01 && Math.abs(last.x - point.x) < 0.01) ||
        (Math.abs(before.y - last.y) < 0.01 && Math.abs(last.y - point.y) < 0.01));
    if (straight) kept.pop();
    kept.push(point);
  }
  return kept;
}

/**
 * An edge arrives at a box side along the flow axis, its tip on the side. The line ends at the
 * head's base, so no stroke shows through the head. The painter draws heads above the boxes so the
 * tip lands on the border instead of under it.
 */
function arrowEnd(side: Point, unit: Point): { base: Point; head: string } {
  const base = { x: side.x - unit.x * ARROW_LENGTH, y: side.y - unit.y * ARROW_LENGTH };
  const corner = (sign: number) =>
    `${round(base.x - unit.y * ARROW_HALF_WIDTH * sign)},${round(base.y + unit.x * ARROW_HALF_WIDTH * sign)}`;
  return { base, head: `${round(side.x)},${round(side.y)} ${corner(1)} ${corner(-1)}` };
}

/** `available` is the column's width; the scene is at least that wide, with the flow centred. */
function paintLayout(
  graph: Graph,
  layout: FlowLayout,
  available: number,
  scrolls: boolean,
): FlowScene {
  const { flow } = graph;
  const { horizontal, vertices, chains, center, rankStart, rankSize, trackStart } = layout;
  const natural = naturalWidth(layout);
  const width = Math.max(natural, available);
  const height = horizontal ? layout.crossExtent : layout.mainExtent;
  const offset = (width - natural) / 2;
  const at = (main: number, cross: number): Point =>
    horizontal ? { x: main + offset, y: cross } : { x: cross + offset, y: main };
  const tile: FlowTilePlacement = layout.shape.compact ? "top" : "side";
  const mainStart = (id: number) => {
    const { rank, main } = vertices[id];
    return rankStart[rank] + (rankSize[rank] - main) / 2;
  };

  const boxes: FlowBox[] = flow.nodes.map((node, index) => {
    const start = mainStart(index);
    const half = vertices[index].cross / 2;
    const topLeft = at(start, center[index] - half);
    const bottomRight = at(start + vertices[index].main, center[index] + half);
    return {
      key: node.id,
      label: node.label,
      lines: layout.measured[index].lines,
      truncated: layout.measured[index].truncated,
      detail: node.detail,
      kind: node.kind ?? "step",
      tone: node.tone ?? "neutral",
      tile,
      box: {
        x: round(topLeft.x),
        y: round(topLeft.y),
        width: round(bottomRight.x - topLeft.x),
        height: round(bottomRight.y - topLeft.y),
      },
    };
  });

  const edges: FlowEdge[] = chains.map((chain) => {
    const { ids, edge } = chain;
    const last = ids.length - 1;
    const points: Point[] = [at(mainStart(ids[0]) + vertices[ids[0]].main, chain.startAt)];
    let label: FlowEdgeLabel | undefined;
    for (let step = 0; step < last; step++) {
      const next = ids[step + 1];
      const gap = vertices[ids[step]].rank;
      const from = step === 0 ? chain.startAt : center[ids[step]];
      const to = step === last - 1 ? chain.endAt : center[next];
      if (chain.tracks[step] >= 0) {
        const track = trackStart[gap] + chain.tracks[step] * TRACK_STEP;
        points.push(at(track, from), at(track, to));
      }
      if (step === last - 1) {
        points.push(at(mainStart(next), to));
        break;
      }
      // Straight through the rank of a label or a slot.
      const rank = vertices[next].rank;
      points.push(at(rankStart[rank], to), at(rankStart[rank] + rankSize[rank], to));
      const text = layout.labels[edge];
      if (vertices[next].label && text !== undefined) {
        const size = edgeLabelSize(text);
        const middle = at(rankStart[rank] + rankSize[rank] / 2, to);
        label = {
          text,
          full: graph.edges[edge].label ?? text,
          box: {
            x: round(middle.x - size.width / 2),
            y: round(middle.y - size.height / 2),
            ...size,
          },
        };
      }
    }
    // A flipped edge is routed with the flow and drawn against it, so its arrow lands on its target.
    const drawn = simplify(chain.flipped ? points.toReversed() : points);
    const side = drawn[drawn.length - 1];
    const before = drawn[drawn.length - 2];
    const unit = horizontal
      ? { x: Math.sign(side.x - before.x) || 1, y: 0 }
      : { x: 0, y: Math.sign(side.y - before.y) || 1 };
    const end = arrowEnd(side, unit);
    return {
      key: `${graph.edges[edge].from}>${graph.edges[edge].to}`,
      from: graph.edges[edge].from,
      to: graph.edges[edge].to,
      path: roundedPath([...drawn.slice(0, -1), end.base]),
      arrow: end.head,
      back: chain.back,
      label,
    };
  });

  const lanes = paintLanes(graph, layout, { width, height, offset });

  const names = flow.nodes.map(({ label }) => label);
  const targets: FlowTarget[] = boxes.map((box, index) => {
    const next = graph.edges.filter(({ from }) => from === index).map(({ to }) => names[to]);
    const previous = graph.edges.filter(({ to }) => to === index).map(({ from }) => names[from]);
    const parts = [box.label];
    if (box.detail) parts.push(box.detail);
    if (previous.length > 0) parts.push(`From ${previous.join(", ")}`);
    if (next.length > 0) parts.push(`To ${next.join(", ")}`);
    return {
      key: box.key,
      description: parts.join(". "),
      anchor: { x: round(box.box.x + box.box.width / 2), y: round(box.box.y + box.box.height / 2) },
      box: box.box,
    };
  });
  for (const { key, label } of edges) {
    if (!label || label.text === label.full) continue;
    targets.push({
      key: `label:${key}`,
      description: label.full,
      anchor: {
        x: round(label.box.x + label.box.width / 2),
        y: round(label.box.y + label.box.height / 2),
      },
      box: label.box,
    });
  }

  return {
    width: round(width),
    height: round(height),
    scrolls,
    scale: 1,
    direction: horizontal ? "right" : "down",
    lanes: lanes.filter((lane) => lane.box.width > 0 && lane.box.height > 0),
    boxes,
    edges,
    targets,
  };
}

/** The shapes to try for a flow, in order. */
function shapesFor(graph: Graph) {
  const { flow } = graph;
  let natural: LaneMode = "none";
  if (graph.lanes.length > 0) natural = graph.staged ? "stages" : "swimlanes";
  const stacked: LaneMode = graph.lanes.length > 0 ? "stages" : "none";
  const right: Shape = { direction: "right", compact: false, lanes: natural, split: false };
  const compactRight: Shape = { ...right, compact: true };
  const down: Shape = { direction: "down", compact: false, lanes: natural, split: false };
  const compactDown: Shape = { ...down, compact: true };
  const narrowDown: Shape[] = [
    { direction: "down", compact: true, lanes: stacked, split: true },
    { direction: "down", compact: true, lanes: stacked, split: true, terse: true },
  ];
  // Lanes as bands with full-size boxes read better than squeezed boxes, when the bands fit.
  if (natural === "swimlanes") {
    narrowDown.unshift({ direction: "down", compact: false, lanes: stacked, split: false });
  }
  let shapes: Shape[];
  if (flow.direction === "right") shapes = [right, compactRight, { ...compactRight, terse: true }];
  else if (flow.direction === "down") shapes = [down, compactDown, ...narrowDown];
  else if (graph.long) shapes = [right, compactRight, down, compactDown, ...narrowDown];
  else shapes = [down, compactDown, right, ...narrowDown];
  const denseFallback = flow.direction === "right" ? compactRight : compactDown;
  return { shapes, compactRight, denseFallback };
}

/**
 * Lays a flow out for a column `width` wide, as the first shape that fits it. The flow's own form
 * says which way it reads, and the column says whether that way fits:
 *
 * - a long flow (a chain, a pipeline, a request path) goes rightward, then rightward with compact
 *   boxes, then the same drawn smaller to fit if its box text stays at `minFontSize` or above,
 *   then downward;
 * - a broad flow (a tree, a set of branches) goes downward, then downward with compact boxes,
 *   then rightward;
 * - both end with downward compact boxes (narrower text under a tile strip), then the same with
 *   lanes stacked as stages and every rank wider than the column split in two, and last the same
 *   with edge labels cut to their shortest;
 * - a flow whose author wrote a direction keeps it, in every shape tried.
 *
 * Lanes are swimlanes until they are stacked, unless the edges already run forward through them.
 * The split shape is what a phone gets for a wide flow: lanes drawn side by side would need a
 * third of 340px each, which wraps every label to a sliver, while stacked bands each get the full
 * width and the reader only scrolls the chat, the way it already scrolls. A sideways scroll is
 * left for a flow in which one box and the edges passing it are wider than the column, and for a
 * flow written rightward that is longer than the column.
 */
export function buildFlowScene(flow: FlowNode, width: number, minFontSize = 0): FlowScene {
  const graph = readGraph(flow);
  const limit = width > 0 ? width : Infinity;
  const { shapes, compactRight, denseFallback } = shapesFor(graph);
  const shrinks = minFontSize > 0 && !flow.direction && graph.long;
  let narrowest: FlowLayout | null = null;
  let queue = shapes;
  while (queue.length > 0) {
    const [shape, ...rest] = queue;
    const layout = layoutFlow(graph, shape, limit);
    if (naturalWidth(layout) <= limit) return paintLayout(graph, layout, width, false);
    const scale = limit / naturalWidth(layout);
    if (shrinks && shape === compactRight && FONT_SIZE * scale >= minFontSize) {
      return { ...paintLayout(graph, layout, 0, false), scale };
    }
    if (!narrowest || naturalWidth(layout) < naturalWidth(narrowest)) narrowest = layout;
    // A dense flow costs a layout's time for every shape and will scroll in all of them. It gets
    // one more try, the plain compact shape, and none that lays out a rank at a time.
    const dense = layout.vertices.length > DENSE_VERTICES;
    queue = dense ? rest.filter((next) => next === denseFallback) : rest;
  }
  return paintLayout(graph, narrowest ?? layoutFlow(graph, shapes[0], limit), width, true);
}

const UNMEASURED_SCENE: FlowScene = {
  width: 0,
  height: 0,
  scrolls: false,
  scale: 1,
  direction: "down",
  lanes: [],
  boxes: [],
  edges: [],
  targets: [],
};
const KEPT_SCENES = 24;
const scenes = new Map<string, FlowScene>();

/**
 * The scene for a flow at a column width. `minFontSize` is the smallest its box text may be drawn
 * when it is shrunk to fit; 0 never shrinks it. The last few are kept by the flow's content and the
 * width, so a flow that scrolls back into the chat, or is parsed again, is not laid out again.
 * Nothing is laid out before the column has a width.
 */
export function flowSceneFor(flow: FlowNode, width: number, minFontSize = 0): FlowScene {
  if (width <= 0) return UNMEASURED_SCENE;
  const key = `${width}\n${minFontSize}\n${JSON.stringify(flow)}`;
  let scene = scenes.get(key);
  if (scene) scenes.delete(key);
  else scene = buildFlowScene(flow, width, minFontSize);
  scenes.set(key, scene);
  if (scenes.size > KEPT_SCENES) scenes.delete(scenes.keys().next().value as string);
  return scene;
}

const HIT_SLOP = 4;

export function hitTestFlow(scene: FlowScene, x: number, y: number): number | null {
  // Labels are tested first: a label can sit against the box its edge enters.
  for (let index = scene.targets.length - 1; index >= 0; index--) {
    const { box } = scene.targets[index];
    if (
      x >= box.x - HIT_SLOP &&
      x <= box.x + box.width + HIT_SLOP &&
      y >= box.y - HIT_SLOP &&
      y <= box.y + box.height + HIT_SLOP
    ) {
      return index;
    }
  }
  return null;
}
