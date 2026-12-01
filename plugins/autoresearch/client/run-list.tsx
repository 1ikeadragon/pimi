import { useTopic } from "@pimi/plugin/client";
import { Loading } from "@pimi/plugin/client/ui";
import { useCallback } from "react";
import { Pressable, Text, View } from "react-native";
import type { RunSummary } from "../shared/contracts.js";
import { liveTopic, runsTopic } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatConfidence, formatNumber, formatStep, RUN_DOT } from "./format.js";
import { Status } from "./parts.js";
import type { Styles } from "./styles.js";

/** The live line of a running run. The only part of the list that reads the 1 Hz topic. */
function RunLive(props: { runId: string; styles: Styles }) {
  const topic = useTopic(liveTopic);
  const live = topic?.evals.find((entry) => entry.runId === props.runId);
  if (!live) return null;
  const step = formatStep(live.step, live.totalSteps);
  return (
    <Text style={props.styles.muted} numberOfLines={1}>
      {`${live.candidateId} evaluating${step ? `, ${step}` : ""}`}
    </Text>
  );
}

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
        <Status label={run.status} dot={RUN_DOT[run.status]} styles={styles} />
      </View>
      <Text style={styles.muted}>
        Generation {run.generation}/{run.generations}. {formatNumber(run.baselineObjective)} to{" "}
        {formatNumber(run.incumbentObjective)} ({run.direction}), confidence{" "}
        {formatConfidence(run.confidence)}
      </Text>
      {run.status === "running" ? <RunLive runId={run.id} styles={styles} /> : null}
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
