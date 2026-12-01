import type { DataTableProps, FlowGraphProps, LineChartSeries, Tone } from "@pimi/plugin/client/ui";
import { parseChatVegaSpec } from "@pimi/protocol/chat-vega";
import type { ChatVega } from "@pimi/protocol/chat-vega";
import type { FlowNode, ViewNode } from "@pimi/protocol/chat-view";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { VegaPlot } from "@/components/markdown/fence/vega";
import { VisualCard } from "@/components/markdown/fence/view";
import {
  BADGE_VARIANTS,
  MetricView,
  ProgressView,
  SPARKLINE_COLORS,
} from "@/components/markdown/fence/view/nodes";
import { FlowView } from "@/components/markdown/fence/view/flow";
import { TableView } from "@/components/markdown/fence/view/table";
import { ThemedSparkline } from "@/components/markdown/fence/view/painter";
import { sparklinePoints } from "@/components/markdown/fence/view/scene";

const DEFAULT_SPARKLINE_WIDTH = 96;
const DEFAULT_SPARKLINE_HEIGHT = 28;
const DEFAULT_CHART_HEIGHT = 200;

export function Card({
  title,
  subtitle,
  children,
  testID,
}: {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <VisualCard title={title} subtitle={subtitle} testID={testID ?? "plugin-card"}>
      {children}
    </VisualCard>
  );
}

export function Badge({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  return <StatusBadge label={label} variant={BADGE_VARIANTS[tone]} />;
}

export function ProgressBar({
  label,
  value,
  max = 1,
  tone,
}: {
  label: string;
  value: number;
  max?: number;
  tone?: Tone;
}) {
  const node = useMemo<Extract<ViewNode, { type: "progress" }>>(() => {
    const safeMax = max > 0 ? max : 1;
    return {
      type: "progress",
      label,
      value: Math.min(Math.max(value, 0), safeMax),
      max: safeMax,
      ...(tone ? { tone } : null),
    };
  }, [label, value, max, tone]);
  return <ProgressView node={node} />;
}

export function Sparkline({
  values,
  width = DEFAULT_SPARKLINE_WIDTH,
  height = DEFAULT_SPARKLINE_HEIGHT,
  tone = "neutral",
}: {
  values: readonly number[];
  width?: number;
  height?: number;
  tone?: Tone;
}) {
  const points = useMemo(
    () => (values.length >= 2 ? sparklinePoints(values, width, height) : null),
    [values, width, height],
  );
  if (!points) return null;
  return (
    <ThemedSparkline
      points={points}
      width={width}
      height={height}
      uniProps={SPARKLINE_COLORS[tone]}
    />
  );
}

export function MetricCard({
  label,
  value,
  delta,
  hint,
  tone,
  trend,
}: {
  label: string;
  value: string;
  delta?: string;
  hint?: string;
  tone?: Tone;
  trend?: readonly number[];
}) {
  const node = useMemo<Extract<ViewNode, { type: "metric" }>>(
    () => ({
      type: "metric",
      label,
      value,
      ...(delta ? { delta } : null),
      ...(hint ? { hint } : null),
      ...(tone ? { tone } : null),
      ...(trend && trend.length >= 2 ? { trend: [...trend] } : null),
    }),
    [label, value, delta, hint, tone, trend],
  );
  return (
    <VisualCard testID="plugin-metric">
      <MetricView node={node} />
    </VisualCard>
  );
}

export function Chart({ spec, fallback }: { spec: Record<string, unknown>; fallback?: ReactNode }) {
  const parsed = useMemo(() => parseChatVegaSpec(spec), [spec]);
  return <ChartPlot parsed={parsed} fallback={fallback} />;
}

function ChartPlot({ parsed, fallback }: { parsed: ChatVega | null; fallback?: ReactNode }) {
  // A new spec object is a new chance: remember which parse failed, not that one did.
  const [failedParse, setFailedParse] = useState<ChatVega | null>(null);
  const fail = useCallback(() => setFailedParse(parsed), [parsed]);
  if (!parsed || failedParse === parsed) return fallback ?? null;
  return <VegaPlot spec={parsed.spec} onFailed={fail} />;
}

export function LineChart({
  series,
  x = "linear",
  xTitle,
  yTitle,
  height = DEFAULT_CHART_HEIGHT,
}: {
  series: readonly LineChartSeries[];
  x?: "time" | "linear" | "count";
  xTitle?: string;
  yTitle?: string;
  height?: number;
}) {
  const spec = useMemo(() => {
    const values = series.flatMap((line) =>
      line.points.map((point) => ({ series: line.name, x: point.x, y: point.y })),
    );
    const xType = x === "time" ? "temporal" : "quantitative";
    const y = { field: "y", type: "quantitative", ...(yTitle ? { title: yTitle } : null) };
    const color = {
      field: "series",
      type: "nominal",
      ...(series.length > 1 ? { legend: { title: null } } : { legend: null }),
    };
    // A line is a thin hover target, so a rule snaps to the nearest x and lists every series there.
    const hover = { param: "hover", empty: false };
    return {
      height,
      data: { values },
      encoding: {
        x: {
          field: "x",
          type: xType,
          ...(x === "count" ? { axis: { tickMinStep: 1, format: "d" } } : null),
          ...(xTitle ? { title: xTitle } : null),
        },
      },
      layer: [
        // A line mark draws nothing for a lone point, so mark points until every line has two.
        {
          mark: { type: "line", point: series.some((line) => line.points.length < 2) },
          encoding: { y, color },
        },
        {
          transform: [{ filter: hover }],
          mark: { type: "point", filled: true, size: 48 },
          encoding: { y, color },
        },
        {
          transform: [{ pivot: "series", value: "y", groupby: ["x"] }],
          mark: { type: "rule" },
          encoding: {
            opacity: { condition: { ...hover, value: 0.4 }, value: 0 },
            tooltip: [
              { field: "x", type: xType, title: xTitle ?? "x" },
              ...series.map((line) => ({
                field: line.name.replace(/[.[\]\\]/g, "\\$&"),
                type: "quantitative",
                title: line.name,
              })),
            ],
          },
          params: [
            {
              name: "hover",
              select: {
                type: "point",
                fields: ["x"],
                nearest: true,
                on: "pointerover",
                clear: "pointerout",
              },
            },
          ],
        },
      ],
    };
  }, [series, x, xTitle, yTitle, height]);
  return <Chart spec={spec} />;
}

export function FlowGraph({
  direction,
  lanes,
  nodes,
  edges,
  selectedId,
  onSelect,
  onOpen,
}: FlowGraphProps) {
  const node = useMemo<FlowNode>(
    () => ({
      type: "flow",
      ...(direction ? { direction } : null),
      ...(lanes?.length ? { lanes: lanes.map((lane) => ({ ...lane })) } : null),
      nodes: nodes.map((item) => ({ ...item })),
      edges: edges.map((edge) => ({ ...edge })),
    }),
    [direction, lanes, nodes, edges],
  );
  return (
    <FlowView node={node} selectedId={selectedId} onSelectNode={onSelect} onOpenNode={onOpen} />
  );
}

export function DataTable({ columns, rows, selectedKey, onRowPress }: DataTableProps) {
  const node = useMemo<Extract<ViewNode, { type: "table" }>>(
    () => ({
      type: "table",
      columns: columns.map((column) => ({ ...column })),
      rows: rows.map((row) => [...row.cells]),
    }),
    [columns, rows],
  );
  const rowKeys = useMemo(() => rows.map((row) => row.key), [rows]);
  return (
    <TableView node={node} rowKeys={rowKeys} selectedKey={selectedKey} onRowPress={onRowPress} />
  );
}
