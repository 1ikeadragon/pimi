import { useTopic } from "@pimi/plugin/client";
import { Badge, Loading } from "@pimi/plugin/client/ui";
import { useCallback } from "react";
import { Pressable, Text, View } from "react-native";
import type { RunSummary } from "../shared/contracts.js";
import { runsTopic } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatConfidence, formatNumber, STATUS_TONE } from "./format.js";
import type { Styles } from "./styles.js";

function RunRow(props: { run: RunSummary; styles: Styles; onOpen(runId: string): void }) {
  const { run, styles, onOpen } = props;
  const open = useCallback(() => onOpen(run.id), [onOpen, run.id]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open run ${run.name}`}
      onPress={open}
      style={styles.item}
    >
      <View style={styles.spread}>
        <Text style={styles.title}>{run.name}</Text>
        <Badge label={run.status} tone={STATUS_TONE[run.status]} />
      </View>
      <Text style={styles.muted}>
        Generation {run.generation}/{run.generations}. {formatNumber(run.baselineObjective)} to{" "}
        {formatNumber(run.incumbentObjective)} ({run.direction}), confidence{" "}
        {formatConfidence(run.confidence)}
      </Text>
      {run.reason ? <Text style={styles.muted}>{run.reason}</Text> : null}
    </Pressable>
  );
}

export function RunList(props: { styles: Styles; onOpen(runId: string): void; onNew(): void }) {
  const { styles } = props;
  const topic = useTopic(runsTopic);
  if (!topic) return <Loading />;
  return (
    <View style={styles.stack12}>
      <View style={styles.spread}>
        <Text style={styles.title}>Autoresearch</Text>
        <ActionButton label="New run" styles={styles} onPress={props.onNew} />
      </View>
      {topic.runs.length === 0 ? (
        <Text style={styles.muted}>
          No runs yet. A run lets agents propose changes, scores each one with your evaluator, and
          keeps what beats the baseline.
        </Text>
      ) : null}
      {topic.runs.map((run) => (
        <RunRow key={run.id} run={run} styles={styles} onOpen={props.onOpen} />
      ))}
    </View>
  );
}
