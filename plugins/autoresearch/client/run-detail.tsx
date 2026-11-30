import { useRpc, useTopic } from "@pimi/plugin/client";
import { Badge, Card, LineChart, Loading, useToast } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  BASELINE_ID,
  deleteRun,
  finalizeRun,
  getRun,
  pauseRun,
  resumeRun,
  runsTopic,
  stopRun,
  type RunState,
} from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { CandidateTree, treeRows } from "./candidate-tree.js";
import { DeleteModal, FinalizeModal } from "./run-modals.js";
import { formatConfidence, formatNumber, STATUS_TONE } from "./format.js";
import type { Styles } from "./styles.js";

function objectiveSeries(state: RunState) {
  const baseline = state.nodes[BASELINE_ID]?.score?.mean;
  const incumbent = state.generations
    .filter((generation) => generation.incumbentMean !== null)
    .map((generation) => ({ x: generation.n, y: generation.incumbentMean! }));
  const best = state.generations
    .filter((generation) => generation.bestMean !== null)
    .map((generation) => ({ x: generation.n, y: generation.bestMean! }));
  return [
    {
      name: "Incumbent",
      points: baseline === undefined ? incumbent : [{ x: 0, y: baseline }, ...incumbent],
    },
    { name: "Best of generation", points: best },
  ];
}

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
  status: RunState["status"];
  styles: Styles;
  onAction(label: string, action: () => Promise<unknown>): void;
  runId: string;
  onFinalize(): void;
  onDelete(): void;
}) {
  const { status, styles, runId } = props;
  const pause = useRpc(pauseRun);
  const resume = useRpc(resumeRun);
  const stop = useRpc(stopRun);
  const running = status === "running";
  const finished = status === "stopped" || status === "completed" || status === "failed";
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
      {status === "paused" || status === "failed" ? (
        <RunActionButton
          label="Resume"
          styles={styles}
          runId={runId}
          rpc={resume}
          onAction={props.onAction}
        />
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

export function RunDetail(props: {
  styles: Styles;
  runId: string;
  onBack(): void;
  openAgent?: (agentId: string) => void;
}) {
  const { styles, runId } = props;
  const toast = useToast();
  const topic = useTopic(runsTopic);
  const summary = topic?.runs.find((run) => run.id === runId);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const toggle = useCallback(
    (id: string) => setSelected((current) => (current === id ? undefined : id)),
    [],
  );
  const load = useRpc(getRun);
  const remove = useRpc(deleteRun);
  const finalize = useRpc(finalizeRun);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const { onBack } = props;

  const act = useCallback(
    (label: string, action: () => Promise<unknown>) => async () => {
      try {
        await action();
      } catch (failure) {
        toast.error(`${label}: ${failure instanceof Error ? failure.message : String(failure)}`);
      }
    },
    [toast],
  );
  const onAction = useCallback(
    (label: string, action: () => Promise<unknown>) => void act(label, action)(),
    [act],
  );
  const openFinalize = useCallback(() => setFinalizing(true), []);
  const openDelete = useCallback(() => setConfirmDelete(true), []);
  const confirmDeleteRun = useCallback(
    () =>
      void act("Delete", async () => {
        await remove({ runId });
        setConfirmDelete(false);
        onBack();
      })(),
    [act, remove, runId, onBack],
  );
  const confirmFinalize = useCallback(
    (branchName: string | undefined) =>
      void act("Finalize", async () => {
        const result = await finalize({ runId, branchName });
        setFinalizing(false);
        toast.show(`Created ${result.branch}`, { variant: "success" });
      })(),
    [act, finalize, runId, toast],
  );

  // Refetch whenever the run's summary changes; the summary is bumped on every state change.
  const query = useQuery({
    queryKey: ["autoresearch-run", runId, summary?.updatedAt, selected],
    queryFn: () => load({ runId, candidateId: selected }),
    enabled: summary !== undefined,
    placeholderData: (previous) => previous,
  });

  const state = query.data?.state;
  const series = useMemo(() => (state ? objectiveSeries(state) : []), [state]);
  const rows = useMemo(() => (state ? treeRows(state) : []), [state]);

  if (!summary) {
    return (
      <View style={styles.stack12}>
        <ActionButton label="Back" styles={styles} onPress={props.onBack} />
        <Text style={styles.muted}>This run no longer exists.</Text>
      </View>
    );
  }
  if (!state || !query.data) return <Loading />;

  const incumbent = state.nodes[state.incumbentId]!;
  const evals = query.data.evals;

  return (
    <View style={styles.stack16}>
      <View style={styles.spread}>
        <ActionButton label="Back" styles={styles} onPress={props.onBack} />
        <Badge label={state.status} tone={STATUS_TONE[state.status]} />
      </View>
      <Text style={styles.title}>{state.config.name}</Text>
      <Text style={styles.muted}>{state.config.goal}</Text>
      {state.reason ? <Text style={styles.muted}>{state.reason}</Text> : null}
      <Text style={styles.muted}>
        {state.spent.turns} agent turns, ${state.spent.usd.toFixed(2)},{" "}
        {Math.round(state.spent.activeMs / 60_000)} min. Generation {summary.generation}/
        {summary.generations}.
      </Text>
      <RunControls
        status={state.status}
        styles={styles}
        runId={runId}
        onAction={onAction}
        onFinalize={openFinalize}
        onDelete={openDelete}
      />

      <Card
        title="Objective"
        subtitle={`${formatNumber(state.nodes[BASELINE_ID]?.score?.mean ?? null)} to ${formatNumber(incumbent.score?.mean ?? null)}, confidence ${formatConfidence(incumbent.confidence)}`}
      >
        <LineChart series={series} xTitle="Generation" yTitle="Objective" height={220} />
      </Card>

      <CandidateTree
        rows={rows}
        selected={selected}
        evals={evals}
        styles={styles}
        onToggle={toggle}
        openAgent={props.openAgent}
      />

      <Card title="Notes">
        <View style={styles.stack8}>
          {query.data.notes.length === 0 ? <Text style={styles.muted}>No notes yet.</Text> : null}
          {query.data.notes.toReversed().map((note) => (
            <Text key={`${note.at}-${note.text.slice(0, 20)}`} style={styles.muted}>
              {new Date(note.at).toLocaleTimeString()} {note.kind}
              {note.candidateId ? ` ${note.candidateId}` : ""}: {note.text}
            </Text>
          ))}
        </View>
      </Card>

      <DeleteModal
        runId={runId}
        open={confirmDelete}
        styles={styles}
        onOpenChange={setConfirmDelete}
        onConfirm={confirmDeleteRun}
      />
      <FinalizeModal
        open={finalizing}
        styles={styles}
        onOpenChange={setFinalizing}
        onConfirm={confirmFinalize}
      />
    </View>
  );
}
