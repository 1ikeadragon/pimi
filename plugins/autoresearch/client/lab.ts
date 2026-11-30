import { useCallback, useRef, useState } from "react";
import type { LayoutChangeEvent } from "react-native";
import { BASELINE_ID, type CandidateNode, type RunState } from "../shared/contracts.js";

export function nodeTitle(node: CandidateNode): string {
  return node.id === BASELINE_ID ? "baseline" : `${node.id} ${node.hypothesis?.title ?? ""}`.trim();
}

/** Baseline first, then by generation and candidate number. */
export function orderedNodes(state: RunState): CandidateNode[] {
  return Object.values(state.nodes).toSorted((a, b) => {
    if (a.id === BASELINE_ID) return -1;
    if (b.id === BASELINE_ID) return 1;
    return a.generation - b.generation || a.id.localeCompare(b.id, undefined, { numeric: true });
  });
}

/** The incumbent and every ancestor of it. */
export function incumbentPath(state: RunState): Set<string> {
  const path = new Set<string>();
  let current: CandidateNode | undefined = state.nodes[state.incumbentId];
  while (current && !path.has(current.id)) {
    path.add(current.id);
    current = current.parentId ? state.nodes[current.parentId] : undefined;
  }
  return path;
}

/** Positive when `value` is better than `reference` in the run's direction. */
export function gainOf(state: RunState, value: number, reference: number): number {
  return (value - reference) * (state.config.evaluator.direction === "maximize" ? 1 : -1);
}

/** Changes when a node appears, finishes, is scored or judged, or the incumbent moves. Not while one runs. */
export function structureSignature(state: RunState): string {
  return `${state.incumbentId}|${Object.values(state.nodes)
    .map(
      (node) =>
        `${node.id}:${node.status}:${node.score?.mean ?? ""}:${
          node.gain ?? ""
        }:${node.verdict ? 1 : 0}:${node.failure ? 1 : 0}:${node.finishedAt ?? ""}`,
    )
    .join(",")}`;
}

/**
 * The run state, kept as the same object until its structure changes. Tree and table memoize on
 * this, so a spend or timestamp update does not rerun their layout.
 */
export function useStructure(state: RunState): RunState {
  const signature = structureSignature(state);
  const kept = useRef({ signature, state });
  if (kept.current.signature !== signature) kept.current = { signature, state };
  return kept.current.state;
}

/** Measured width of a view, 0 until the first layout. */
export function useWidth(): [number, (event: LayoutChangeEvent) => void] {
  const [width, setWidth] = useState(0);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    setWidth((current) => (current === next ? current : next));
  }, []);
  return [width, onLayout];
}

/** The attempt whose score the node carries. */
export function keptAttempt(node: CandidateNode) {
  return (
    node.attempts.find((attempt) => attempt.sha !== null && attempt.sha === node.sha) ??
    node.attempts.findLast((attempt) => attempt.score !== null)
  );
}

export function isActive(node: CandidateNode): boolean {
  return node.status === "pending" || node.status === "running";
}
