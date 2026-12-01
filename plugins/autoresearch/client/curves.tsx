import { useRpc, useTopic } from "@pimi/plugin/client";
import { Card, LineChart, type LineChartSeries } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import {
  BASELINE_ID,
  getSeries,
  liveTopic,
  type CandidateNode,
  type RunState,
} from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { useLab } from "./lab-context.js";
import type { Styles } from "./styles.js";

const REFETCH_MIN_MS = 5000;
type Points = readonly (readonly [number, number])[];

/**
 * Reports the live `seq` of a candidate's evaluation, at most once per 5 s. Renders nothing, so the
 * 1 Hz topic updates rerender this leaf and not the detail around it.
 */
export function LiveSeqWatcher(props: {
  runId: string;
  candidateId: string;
  onSeq(seq: number): void;
}) {
  const { runId, candidateId, onSeq } = props;
  const topic = useTopic(liveTopic);
  const seq =
    topic?.evals.find((entry) => entry.runId === runId && entry.candidateId === candidateId)?.seq ??
    null;
  const last = useRef({ at: 0, seq: null as number | null });
  useEffect(() => {
    if (seq === null || seq === last.current.seq) return;
    const wait = Math.max(0, REFETCH_MIN_MS - (Date.now() - last.current.at));
    const timer = setTimeout(() => {
      last.current = { at: Date.now(), seq };
      onSeq(seq);
    }, wait);
    return () => clearTimeout(timer);
  }, [seq, onSeq]);
  return null;
}

function toPoints(points: Points) {
  return points.map(([x, y]) => ({ x, y }));
}

interface Line {
  id: string;
  label: string;
}

/** This candidate, its parent, the incumbent and the baseline, once each, named by role. */
function linesFor(state: RunState, node: CandidateNode): Line[] {
  const roles = new Map<string, string[]>([[node.id, []]]);
  const add = (id: string | null | undefined, role: string) => {
    if (id && state.nodes[id]) roles.set(id, [...(roles.get(id) ?? []), role]);
  };
  add(node.parentId, "parent");
  add(state.incumbentId, "current best");
  add(BASELINE_ID, "baseline");
  return [...roles].map(([id, names]) => {
    const shown = names.filter((name) => name !== "baseline");
    const label = shown.length > 0 ? `${id} (${shown.join(", ")})` : id;
    return { id, label };
  });
}

interface SeriesEntry {
  candidateId: string;
  metrics: Record<string, Points>;
}

interface MetricSeries {
  name: string;
  series: LineChartSeries[];
}

/**
 * One chart per metric. A metric whose point arrays are the same objects as last time keeps the
 * same `series`, so only charts whose data changed redraw.
 */
function useMetricSeries(entries: readonly SeriesEntry[] | undefined, lines: readonly Line[]) {
  const cache = useRef(
    new Map<string, { inputs: Points[]; labels: string; series: LineChartSeries[] }>(),
  );
  return useMemo<MetricSeries[]>(() => {
    if (!entries) return [];
    const byId = new Map(entries.map((entry) => [entry.candidateId, entry]));
    const names = new Set<string>();
    for (const line of lines) {
      for (const name of Object.keys(byId.get(line.id)?.metrics ?? {})) names.add(name);
    }
    return [...names].map((name) => {
      const present = lines.filter((line) => (byId.get(line.id)?.metrics[name]?.length ?? 0) > 0);
      const inputs = present.map((line) => byId.get(line.id)!.metrics[name]! as Points);
      const labels = present.map((line) => line.label).join("|");
      const hit = cache.current.get(name);
      if (hit && hit.labels === labels && hit.inputs.every((points, i) => points === inputs[i])) {
        return { name, series: hit.series };
      }
      const series = present.map((line, index) => ({
        name: line.label,
        points: toPoints(inputs[index]!),
      }));
      cache.current.set(name, { inputs, labels, series });
      return { name, series };
    });
  }, [entries, lines]);
}

function MetricChart(props: { item: MetricSeries; styles: Styles }) {
  const { item, styles } = props;
  return (
    <View style={styles.stack4}>
      <Text style={styles.sectionTitle}>{item.name}</Text>
      <LineChart series={item.series} xTitle="Step" yTitle={item.name} height={160} />
    </View>
  );
}

/** Metric curves per step, this candidate over its parent, the incumbent and the baseline. */
export function Curves(props: { node: CandidateNode; liveSeq: number | null }) {
  const { state, styles, compact } = useLab();
  const { node } = props;
  const load = useRpc(getSeries);
  const lines = useMemo(() => linesFor(state, node), [state, node]);
  const ids = useMemo(() => lines.map((line) => line.id), [lines]);
  const query = useQuery({
    queryKey: [
      "autoresearch-series",
      state.id,
      ids.join(","),
      node.finishedAt,
      node.attempts.length,
      props.liveSeq,
    ],
    queryFn: () => load({ runId: state.id, candidateIds: ids }),
    placeholderData: (previous) => previous,
  });
  const items = useMetricSeries(query.data?.series, lines);
  const [all, setAll] = useState(false);
  const showAll = useCallback(() => setAll(true), []);
  const limit = compact ? 2 : 4;
  if (items.length === 0) return null;
  return (
    <Card title="Metrics by step">
      <View style={styles.stack12}>
        {(all ? items : items.slice(0, limit)).map((item) => (
          <MetricChart key={item.name} item={item} styles={styles} />
        ))}
        {!all && items.length > limit ? (
          <ActionButton label={`Show all ${items.length}`} styles={styles} onPress={showAll} />
        ) : null}
      </View>
    </Card>
  );
}
