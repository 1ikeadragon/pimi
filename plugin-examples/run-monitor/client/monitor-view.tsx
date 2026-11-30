import { useRpc, useTopic, type PluginHostProps } from "@pimi/plugin/client";
import { Card, LineChart, MetricCard, type Tone } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { runHistory, runStatus, type RunState } from "../shared/contracts";

export const STATE_TONE: Record<RunState, Tone> = {
  idle: "neutral",
  running: "warning",
  finished: "positive",
  failed: "negative",
  error: "negative",
};

/** The screen and the workspace panel render the same view. */
export function MonitorView({ theme, layout }: PluginHostProps) {
  const status = useTopic(runStatus);
  const loadHistory = useRpc(runHistory);
  // Refetch when a new status arrives; the chart redraws only when the points change.
  const history = useQuery({
    queryKey: ["run-history", status?.updatedAt],
    queryFn: () => loadHistory({ limit: 500 }),
  });
  const series = useMemo(
    () => [{ name: "metric", points: history.data?.points ?? [] }],
    [history.data],
  );
  const trend = useMemo(() => series[0].points.slice(-30).map((point) => point.y), [series]);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        screen: { flex: 1, backgroundColor: theme.colors.surface0 },
        content: { padding: layout.compact ? 16 : 24, gap: 16 },
        muted: { color: theme.colors.foregroundMuted },
      }),
    [theme, layout.compact],
  );
  if (!status) return <Text style={styles.muted}>Waiting for the first check…</Text>;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <MetricCard
        label={status.label}
        value={status.metric === null ? status.state : String(status.metric)}
        hint={status.message}
        tone={STATE_TONE[status.state]}
        trend={trend}
      />
      <Card title="History" subtitle="One point per check">
        <LineChart series={series} x="time" xTitle="Time" yTitle="Metric" height={220} />
      </Card>
    </ScrollView>
  );
}
