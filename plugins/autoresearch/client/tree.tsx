import { Card, FlowGraph, type Tone } from "@pimi/plugin/client/ui";
import { useMemo } from "react";
import { Text, View } from "react-native";
import { BASELINE_ID, type CandidateNode, type RunState } from "../shared/contracts.js";
import { formatScore, formatSigned } from "./format.js";
import { useLab } from "./lab-context.js";
import { gainOf, incumbentPath, nodeTitle, orderedNodes } from "./lab.js";

function laneOf(node: CandidateNode): string {
  return node.id === BASELINE_ID ? "baseline" : `g${node.generation}`;
}

function toneOf(node: CandidateNode, path: Set<string>): Tone {
  if (path.has(node.id)) return "positive";
  if (node.status === "running") return "warning";
  if (node.status === "failed" || node.status === "invalid") return "negative";
  return "neutral";
}

function detailOf(node: CandidateNode): string {
  const parts = [] as string[];
  if (node.score) {
    const gain = node.gain === null ? "" : `, gain ${formatSigned(node.gain)}`;
    parts.push(`${formatScore(node.score)}${gain}`);
  }
  const why = node.verdict ?? node.failure;
  if (why) parts.push(why);
  return parts.join("\n");
}

function edgeLabel(state: RunState, node: CandidateNode): string | undefined {
  if (node.status === "promoted") return "promoted";
  const parent = node.parentId ? state.nodes[node.parentId] : undefined;
  if (!node.score || !parent?.score) return undefined;
  return formatSigned(gainOf(state, node.score.mean, parent.score.mean));
}

export function buildTree(state: RunState) {
  const ordered = orderedNodes(state);
  const path = incumbentPath(state);
  const lastGeneration = Math.max(0, ...ordered.map((node) => node.generation));
  const lanes = [
    { id: "baseline", label: "Baseline" },
    ...Array.from({ length: lastGeneration }, (_, index) => ({
      id: `g${index + 1}`,
      label: `Generation ${index + 1}`,
    })),
  ];
  const nodes = ordered.map((node) => ({
    id: node.id,
    label: nodeTitle(node),
    detail: detailOf(node) || undefined,
    lane: laneOf(node),
    tone: toneOf(node, path),
  }));
  const edges = ordered
    .filter((node) => node.parentId !== null && state.nodes[node.parentId] !== undefined)
    .map((node) => ({ from: node.parentId!, to: node.id, label: edgeLabel(state, node) }));
  return { lanes, nodes, edges };
}

/** The decision tree: one band per generation, a verdict behind each box. */
export function Tree() {
  const { structure, styles, selectedId, select, open } = useLab();
  const graph = useMemo(() => buildTree(structure), [structure]);
  return (
    <Card title="Decision tree">
      <View style={styles.stack8}>
        <FlowGraph
          direction="down"
          lanes={graph.lanes}
          nodes={graph.nodes}
          edges={graph.edges}
          selectedId={selectedId}
          onSelect={select}
          onOpen={open}
        />
        <Text style={styles.muted}>
          Green: current best and its ancestors. Amber: running. Red: failed or invalid. Press a box
          for its verdict, or its arrow for the full view.
        </Text>
      </View>
    </Card>
  );
}
