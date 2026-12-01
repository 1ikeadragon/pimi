import { BASELINE_ID, type CandidateNode, type RunState } from "../shared/contracts.js";
import type { ArchiveRow } from "./prompts.js";

export const ARCHIVE_CAP = 40;
const TOP_SCORES = 20;
const ROW_ITEMS = 8;

function row(state: RunState, node: CandidateNode): ArchiveRow {
  const report = node.attempts.toReversed().find((attempt) => attempt.report)?.report ?? null;
  const parent = node.parentId ? state.nodes[node.parentId] : undefined;
  const params = parent
    ? Object.entries(node.params)
        .filter(([key, value]) => parent.params[key] !== value)
        .slice(0, ROW_ITEMS)
    : Object.entries(node.params).slice(0, ROW_ITEMS);
  return {
    metrics: Object.entries(node.score?.metrics ?? {}).slice(0, ROW_ITEMS),
    params,
    id: node.id,
    parentId: node.parentId,
    status: node.status,
    mean: node.score?.mean ?? null,
    stdev: node.score?.stdev ?? null,
    evalSec: node.evalMs === null ? null : Math.round(node.evalMs / 1000),
    title: node.hypothesis?.title ?? null,
    failure: node.failure,
    verdict: node.verdict,
    report,
    incumbent: node.id === state.incumbentId,
  };
}

/** At most 40 rows: the incumbent's lineage, then the 20 best scores, then the newest nodes. */
export function archiveSummary(state: RunState): ArchiveRow[] {
  const chosen = new Map<string, CandidateNode>();
  const add = (node: CandidateNode | undefined) => {
    if (node && chosen.size < ARCHIVE_CAP) chosen.set(node.id, node);
  };
  for (
    let node: CandidateNode | undefined = state.nodes[state.incumbentId];
    node;
    node = node.parentId ? state.nodes[node.parentId] : undefined
  ) {
    add(node);
  }
  const sign = state.config.evaluator.direction === "maximize" ? -1 : 1;
  const scored = Object.values(state.nodes)
    .filter((node) => node.score && node.id !== BASELINE_ID)
    .sort((a, b) => sign * (a.score!.mean - b.score!.mean));
  for (const node of scored.slice(0, TOP_SCORES)) add(node);
  const newest = Object.values(state.nodes).sort(
    (a, b) => b.generation - a.generation || b.id.localeCompare(a.id),
  );
  for (const node of newest) add(node);
  return [...chosen.values()].map((node) => row(state, node));
}
