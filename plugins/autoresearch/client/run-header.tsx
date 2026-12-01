import { useRpc } from "@pimi/plugin/client";
import { useCallback } from "react";
import { Text, View } from "react-native";
import { BASELINE_ID, pauseRun, resumeRun, stopRun, type RunState } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatNumber, formatPercent, RUN_DOT } from "./format.js";
import { gainOf } from "./lab.js";
import { Status } from "./parts.js";
import type { Styles } from "./styles.js";

function RunActionButton(props: {
  label: string;
  styles: Styles;
  danger?: boolean;
  runId: string;
  rpc(input: { runId: string }): Promise<unknown>;
  onAction(label: string, action: () => Promise<unknown>): void;
}) {
  const { label, runId, rpc, onAction } = props;
  const press = useCallback(
    () => onAction(label, () => rpc({ runId })),
    [label, runId, rpc, onAction],
  );
  return <ActionButton label={label} styles={props.styles} danger={props.danger} onPress={press} />;
}

function RunControls(props: {
  state: RunState;
  styles: Styles;
  onAction(label: string, action: () => Promise<unknown>): void;
  onSteer(): void;
  onFinalize(): void;
  onDelete(): void;
}) {
  const { state, styles } = props;
  const { status, id: runId } = state;
  const pause = useRpc(pauseRun);
  const resume = useRpc(resumeRun);
  const stop = useRpc(stopRun);
  const running = status === "running";
  const finished = status === "stopped" || status === "completed" || status === "failed";
  const canResume =
    status === "paused" ||
    status === "failed" ||
    (status === "completed" && state.generations.length < state.config.generations);
  return (
    <View style={styles.row}>
      {running ? (
        <RunActionButton
          label="Pause"
          styles={styles}
          runId={runId}
          rpc={pause}
          onAction={props.onAction}
        />
      ) : null}
      {canResume ? (
        <RunActionButton
          label="Resume"
          styles={styles}
          runId={runId}
          rpc={resume}
          onAction={props.onAction}
        />
      ) : null}
      {status !== "stopped" ? (
        <ActionButton label="Steer" styles={styles} onPress={props.onSteer} />
      ) : null}
      {running || status === "paused" ? (
        <RunActionButton
          label="Stop"
          styles={styles}
          danger
          runId={runId}
          rpc={stop}
          onAction={props.onAction}
        />
      ) : null}
      {running ? null : (
        <ActionButton label="Finalize" styles={styles} onPress={props.onFinalize} />
      )}
      {finished ? (
        <ActionButton label="Delete" styles={styles} danger onPress={props.onDelete} />
      ) : null}
    </View>
  );
}

/** Back, name, status, controls, goal, and where the run stands against the baseline. */
export function RunHeader(props: {
  state: RunState;
  styles: Styles;
  onBack(): void;
  onAction(label: string, action: () => Promise<unknown>): void;
  onSteer(): void;
  onFinalize(): void;
  onDelete(): void;
}) {
  const { state, styles } = props;
  const baseline = state.nodes[BASELINE_ID]?.score?.mean ?? null;
  const incumbent = state.nodes[state.incumbentId];
  const mean = incumbent?.score?.mean ?? null;
  const generation = Math.min(state.generations.length, state.config.generations);
  return (
    <View style={styles.runHeader}>
      <View style={styles.spread}>
        <ActionButton label="Back" styles={styles} onPress={props.onBack} />
        <Status label={state.status} dot={RUN_DOT[state.status]} styles={styles} />
      </View>
      <Text style={styles.title}>{state.config.name}</Text>
      <Text style={styles.muted} numberOfLines={2}>
        {state.config.goal}
      </Text>
      <Text style={styles.muted}>
        {`Generation ${generation} of ${state.config.generations}   Best ${
          state.incumbentId
        }  ${formatNumber(mean)}`}
        {baseline !== null && mean !== null && state.incumbentId !== BASELINE_ID
          ? ` (baseline ${formatNumber(baseline)}, ${formatPercent(
              gainOf(state, mean, baseline),
              baseline,
            )})`
          : ""}
      </Text>
      <RunControls
        state={state}
        styles={styles}
        onAction={props.onAction}
        onSteer={props.onSteer}
        onFinalize={props.onFinalize}
        onDelete={props.onDelete}
      />
    </View>
  );
}
