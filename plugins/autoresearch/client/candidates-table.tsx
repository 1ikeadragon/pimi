import { Card, DataTable, Modal, SettingsSwitch } from "@pimi/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import {
  BASELINE_ID,
  type CandidateNode,
  type RunState,
  type Scalar,
} from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { cellNumber, formatSpread } from "./format.js";
import { useLab } from "./lab-context.js";
import { gainOf, nodeTitle, orderedNodes } from "./lab.js";

interface Column {
  key: string;
  label: string;
  align?: "end";
}

const FIXED: readonly Column[] = [
  { key: "candidate", label: "Candidate" },
  { key: "status", label: "Status" },
  { key: "objective", label: "Objective", align: "end" },
  { key: "stdev", label: "±", align: "end" },
  { key: "vsBaseline", label: "vs baseline %", align: "end" },
];
const OPTIONAL_FIXED: readonly Column[] = [
  { key: "vsParent", label: "vs parent", align: "end" },
  { key: "parent", label: "Parent" },
  { key: "time", label: "Time (min)", align: "end" },
  { key: "cost", label: "Cost ($)", align: "end" },
];
const DESKTOP_MAX_EACH = 6;

/** Names in first-seen order. */
function metricNames(state: RunState): string[] {
  const names = new Set<string>();
  for (const node of orderedNodes(state)) {
    for (const name of Object.keys(node.score?.metrics ?? {})) names.add(name);
  }
  return [...names];
}

/** Params whose value differs between at least two candidates. Constant params are left out. */
function differingParams(state: RunState): string[] {
  const values = new Map<string, Set<string>>();
  const nodes = orderedNodes(state).filter((node) => Object.keys(node.params).length > 0);
  for (const node of nodes) {
    for (const key of Object.keys(node.params)) {
      if (!values.has(key)) values.set(key, new Set(nodes.map((n) => String(n.params[key]))));
    }
  }
  return [...values].filter(([, set]) => set.size > 1).map(([key]) => key);
}

function paramCell(value: Scalar | undefined): string | number {
  if (value === undefined) return "-";
  return typeof value === "number" ? cellNumber(value) : String(value);
}

function sortKey(state: RunState, mean: number | undefined): number {
  if (mean === undefined) return Number.NEGATIVE_INFINITY;
  return gainOf(state, mean, 0);
}

function cellFor(
  state: RunState,
  baselineMean: number | null,
  node: CandidateNode,
  key: string,
): string | number {
  if (key.startsWith("m:")) return cellNumber(node.score?.metrics[key.slice(2)]);
  if (key.startsWith("p:")) return paramCell(node.params[key.slice(2)]);
  return fixedCell(state, baselineMean, node, key);
}

function gainCell(
  state: RunState,
  baselineMean: number | null,
  node: CandidateNode,
  key: string,
): string | number {
  // Numbers, so the table sorts these columns by value.
  const mean = node.score?.mean ?? null;
  if (mean === null) return "-";
  if (key === "vsBaseline") {
    if (baselineMean === null || baselineMean === 0) return "-";
    return Math.round((gainOf(state, mean, baselineMean) / Math.abs(baselineMean)) * 1000) / 10;
  }
  const parent = node.parentId ? state.nodes[node.parentId]?.score : undefined;
  return parent ? cellNumber(gainOf(state, mean, parent.mean)) : "-";
}

function fixedCell(
  state: RunState,
  baselineMean: number | null,
  node: CandidateNode,
  key: string,
): string | number {
  const mean = node.score?.mean ?? null;
  switch (key) {
    case "candidate":
      return nodeTitle(node);
    case "status":
      return node.status;
    case "objective":
      return cellNumber(mean);
    case "stdev":
      return node.score ? Number(formatSpread(node.score.stdev)) : "-";
    case "vsBaseline":
    case "vsParent":
      return gainCell(state, baselineMean, node, key);
    case "parent":
      return node.parentId ?? "-";
    case "time":
      return node.startedAt !== null && node.finishedAt !== null
        ? Math.round((node.finishedAt - node.startedAt) / 6000) / 10
        : "-";
    case "cost":
      return node.spent.usd > 0 ? Math.round(node.spent.usd * 100) / 100 : "-";
    default:
      return "-";
  }
}

function ColumnSwitch(props: {
  column: Column;
  value: boolean;
  onToggle(key: string, value: boolean): void;
}) {
  const { column, onToggle } = props;
  const change = useCallback(
    (value: boolean) => onToggle(column.key, value),
    [column.key, onToggle],
  );
  return <SettingsSwitch label={column.label} value={props.value} onValueChange={change} />;
}

/** Sortable leaderboard: one row per candidate, metric and differing-param columns the viewer can pick. */
export function CandidatesTable() {
  const { structure, styles, compact, selectedId, select } = useLab();
  const metrics = useMemo(() => metricNames(structure), [structure]);
  const params = useMemo(() => differingParams(structure), [structure]);
  const optional = useMemo<Column[]>(
    () => [
      ...OPTIONAL_FIXED,
      ...metrics.map((name) => ({ key: `m:${name}`, label: name, align: "end" as const })),
      ...params.map((name) => ({
        key: `p:${name}`,
        // Table cells are keyed by heading, so a param named like a metric needs another heading.
        label: metrics.includes(name) ? `${name} (param)` : name,
        align: "end" as const,
      })),
    ],
    [metrics, params],
  );
  const [override, setOverride] = useState<Record<string, boolean>>({});
  const [picking, setPicking] = useState(false);
  const isOn = useCallback(
    (key: string): boolean => {
      if (key in override) return override[key]!;
      if (compact) return false;
      if (key.startsWith("m:")) return metrics.indexOf(key.slice(2)) < DESKTOP_MAX_EACH;
      if (key.startsWith("p:")) return params.indexOf(key.slice(2)) < DESKTOP_MAX_EACH;
      return true;
    },
    [override, compact, metrics, params],
  );
  const onToggle = useCallback(
    (key: string, value: boolean) => setOverride((current) => ({ ...current, [key]: value })),
    [],
  );
  const openPicker = useCallback(() => setPicking(true), []);
  const columns = useMemo(
    () => [...FIXED, ...optional.filter((column) => isOn(column.key))],
    [optional, isOn],
  );
  const baselineMean = structure.nodes[BASELINE_ID]?.score?.mean ?? null;
  const rows = useMemo(() => {
    const ordered = orderedNodes(structure).toSorted(
      (a, b) => sortKey(structure, b.score?.mean) - sortKey(structure, a.score?.mean),
    );
    return ordered.map((node) => ({
      key: node.id,
      cells: columns.map((column) => cellFor(structure, baselineMean, node, column.key)),
    }));
  }, [structure, columns, baselineMean]);
  const tableColumns = useMemo(
    () => columns.map((column) => ({ label: column.label, align: column.align })),
    [columns],
  );
  return (
    <Card title="Candidates">
      <View style={styles.stack12}>
        <View style={styles.row}>
          <ActionButton label="Columns" styles={styles} onPress={openPicker} />
        </View>
        <DataTable
          columns={tableColumns}
          rows={rows}
          selectedKey={selectedId}
          onRowPress={select}
        />
      </View>
      <Modal title="Columns" open={picking} onOpenChange={setPicking}>
        <Modal.Content>
          {optional.map((column) => (
            <ColumnSwitch
              key={column.key}
              column={column}
              value={isOn(column.key)}
              onToggle={onToggle}
            />
          ))}
        </Modal.Content>
      </Modal>
    </Card>
  );
}
