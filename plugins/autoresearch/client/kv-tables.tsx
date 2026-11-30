import { Card, DataTable } from "@pimi/plugin/client/ui";
import { useMemo } from "react";
import { BASELINE_ID, type CandidateNode, type Scalar } from "../shared/contracts.js";
import { cellNumber } from "./format.js";
import { useLab } from "./lab-context.js";

const COLUMNS = [
  { label: "Name" },
  { label: "This", align: "end" as const },
  { label: "Parent", align: "end" as const },
  { label: "Best", align: "end" as const },
  { label: "Baseline", align: "end" as const },
];

function scalarCell(value: Scalar | undefined): string | number {
  if (value === undefined) return "-";
  return typeof value === "number" ? cellNumber(value) : String(value);
}

function metricOf(node: CandidateNode | undefined, name: string): string | number {
  return cellNumber(node?.score?.metrics[name]);
}

function paramOf(node: CandidateNode | undefined, name: string): string | number {
  return scalarCell(node?.params[name]);
}

function CompareTable(props: {
  title: string;
  node: CandidateNode;
  names: string[];
  pick(node: CandidateNode | undefined, name: string): string | number;
}) {
  const { node, names, pick } = props;
  const { structure } = useLab();
  const rows = useMemo(() => {
    const others = [
      node.parentId ? structure.nodes[node.parentId] : undefined,
      structure.nodes[structure.incumbentId],
      structure.nodes[BASELINE_ID],
    ];
    return names.map((name) => ({
      key: name,
      cells: [name, pick(node, name), ...others.map((other) => pick(other, name))],
    }));
  }, [node, names, pick, structure]);
  if (names.length === 0) return null;
  return (
    <Card title={props.title}>
      <DataTable columns={COLUMNS} rows={rows} />
    </Card>
  );
}

export function MetricsTable(props: { node: CandidateNode }) {
  const names = useMemo(() => Object.keys(props.node.score?.metrics ?? {}), [props.node.score]);
  return <CompareTable title="Metrics" node={props.node} names={names} pick={metricOf} />;
}

export function ParamsTable(props: { node: CandidateNode }) {
  const names = useMemo(() => Object.keys(props.node.params), [props.node.params]);
  return <CompareTable title="Params" node={props.node} names={names} pick={paramOf} />;
}
