import { Card, Chart, LineChart } from "@pimi/plugin/client/ui";
import { useMemo } from "react";
import { Text } from "react-native";
import { BASELINE_ID, type CandidateNode } from "../shared/contracts.js";
import { formatConfidence, formatNumber } from "./format.js";
import { useLab } from "./lab-context.js";
import { orderedNodes } from "./lab.js";

const MAX_CANDIDATES = 40;

function roleOf(node: CandidateNode, incumbentId: string): string {
  if (node.id === BASELINE_ID) return "baseline";
  if (node.id === incumbentId) return "current best";
  return node.status === "promoted" ? "promoted" : "other";
}

export function ObjectiveCard(props: { height?: number }) {
  const { state, styles } = useLab();
  const baseline = state.nodes[BASELINE_ID]?.score?.mean;
  const incumbent = state.nodes[state.incumbentId];
  const series = useMemo(() => {
    const kept = state.generations
      .filter((generation) => generation.incumbentMean !== null)
      .map((generation) => ({ x: generation.n, y: generation.incumbentMean! }));
    const best = state.generations
      .filter((generation) => generation.bestMean !== null)
      .map((generation) => ({ x: generation.n, y: generation.bestMean! }));
    return [
      // Drawn last so it stays visible where the two lines meet.
      { name: "Best of generation", points: best },
      {
        name: "Current best",
        points: baseline === undefined ? kept : [{ x: 0, y: baseline }, ...kept],
      },
    ];
  }, [state.generations, baseline]);
  if (series.every((line) => line.points.length === 0)) return null;
  return (
    <Card
      title="Objective"
      subtitle={`${formatNumber(baseline ?? null)} to ${formatNumber(
        incumbent?.score?.mean ?? null,
      )}, confidence ${formatConfidence(incumbent?.confidence ?? null)}`}
    >
      <LineChart
        series={series}
        x="count"
        xTitle="Generation"
        yTitle="Objective"
        height={props.height ?? 220}
      />
      <Text style={styles.muted}>Baseline is generation 0.</Text>
    </Card>
  );
}

/** Every repeat value as a dot, the mean as a tick and min to max as a rule, per scored candidate. */
export function CandidatesChart(props: { height?: number }) {
  const { structure, styles } = useLab();
  const { values, total } = useMemo(() => {
    const scored = orderedNodes(structure).filter((node) => node.score !== null);
    const cut = scored.length > MAX_CANDIDATES + 1;
    const shown = cut
      ? [...scored.filter((node) => node.id === BASELINE_ID), ...scored.slice(-MAX_CANDIDATES)]
      : scored;
    const rows = shown.flatMap((node, order) => {
      const score = node.score!;
      const role = roleOf(node, structure.incumbentId);
      const lo = Math.min(...score.values);
      const hi = Math.max(...score.values);
      return score.values.map((value) => ({
        id: node.id,
        order,
        role,
        value,
        mean: score.mean,
        lo,
        hi,
      }));
    });
    return { values: rows, total: scored.length - (structure.nodes[BASELINE_ID]?.score ? 1 : 0) };
  }, [structure]);
  const spec = useMemo(
    () => ({
      height: props.height ?? 220,
      data: { values },
      encoding: {
        x: {
          field: "id",
          type: "nominal",
          sort: { field: "order" },
          title: "Candidate",
          axis: { labelAngle: -40 },
        },
      },
      layer: [
        {
          mark: { type: "rule" },
          encoding: {
            y: { field: "lo", type: "quantitative", title: "Objective", scale: { zero: false } },
            y2: { field: "hi" },
          },
        },
        {
          mark: { type: "point", filled: true, size: 28, opacity: 0.5 },
          encoding: { y: { field: "value", type: "quantitative" } },
        },
        {
          mark: { type: "tick", thickness: 2, size: 16 },
          encoding: {
            y: { field: "mean", type: "quantitative" },
            color: { field: "role", type: "nominal", legend: { title: null } },
          },
        },
      ],
    }),
    [values, props.height],
  );
  if (values.length === 0) return null;
  return (
    <Card title="Candidates by objective">
      <Chart spec={spec} />
      {total > MAX_CANDIDATES ? (
        <Text style={styles.muted}>{`Showing the latest ${MAX_CANDIDATES} of ${total}`}</Text>
      ) : null}
    </Card>
  );
}
