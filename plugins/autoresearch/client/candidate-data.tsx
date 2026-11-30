import { Card, copyText, DataTable, useToast } from "@pimi/plugin/client/ui";
import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import type { CandidateNode, EvalRecord } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { cellNumber, formatCost, formatDuration, formatScore } from "./format.js";
import { useLab } from "./lab-context.js";
import { keptAttempt } from "./lab.js";
import { ClampedText, Collapsible, CopyButton } from "./parts.js";

export interface Diff {
  files: { path: string; added: number; removed: number }[];
  patch: string;
  truncated: boolean;
}

/** The first repeat of the kept attempt: the record samples, checkpoints and output come from. */
export function keptEval(
  node: CandidateNode,
  evals: readonly EvalRecord[],
): EvalRecord | undefined {
  const attempt = keptAttempt(node)?.n;
  return (
    evals.find((entry) => entry.attempt === attempt && entry.repeat === 1) ??
    evals.findLast((entry) => entry.repeat === 1)
  );
}

export function Changes(props: { diff: Diff | null | undefined }) {
  const { styles } = useLab();
  const { diff } = props;
  const rows = useMemo(
    () =>
      (diff?.files ?? []).map((file) => ({
        key: file.path,
        cells: [file.path, file.added, file.removed],
      })),
    [diff],
  );
  if (!diff || diff.files.length === 0) return null;
  return (
    <Card title="Changes">
      <View style={styles.stack8}>
        <DataTable columns={FILE_COLUMNS} rows={rows} />
        <Collapsible title="patch" styles={styles}>
          <Text selectable style={styles.monoBody}>
            {diff.patch}
          </Text>
          {diff.truncated ? <Text style={styles.muted}>The patch is cut at 64 KB.</Text> : null}
        </Collapsible>
      </View>
    </Card>
  );
}

const FILE_COLUMNS = [
  { label: "File" },
  { label: "Added", align: "end" as const },
  { label: "Removed", align: "end" as const },
];

export function CandidateSamples(props: { node: CandidateNode; record: EvalRecord | undefined }) {
  const { styles, compare } = useLab();
  const { node, record } = props;
  const groups = useMemo(() => {
    const byStep = new Map<number | null, NonNullable<typeof record>["samples"]>();
    for (const sample of record?.samples ?? []) {
      const key = sample.step ?? null;
      byStep.set(key, [...(byStep.get(key) ?? []), sample]);
    }
    return [...byStep];
  }, [record]);
  const open = useCallback(() => compare(node.id), [compare, node.id]);
  if (groups.length === 0) return null;
  return (
    <Card title="Samples">
      <View style={styles.stack12}>
        <ActionButton label="Compare with others" styles={styles} onPress={open} />
        {groups.map(([step, samples]) => (
          <View key={step ?? "none"} style={styles.stack8}>
            {step === null ? null : <Text style={styles.sectionTitle}>{`Step ${step}`}</Text>}
            {samples.map((sample, index) => (
              <View key={sample.name ?? sample.prompt ?? index} style={styles.cell}>
                {sample.prompt ? <Text style={styles.muted}>{sample.prompt}</Text> : null}
                <ClampedText text={sample.text} lines={6} style={styles.body} styles={styles} />
              </View>
            ))}
          </View>
        ))}
      </View>
    </Card>
  );
}

const CHECKPOINT_COLUMNS = [
  { label: "Name" },
  { label: "Step", align: "end" as const },
  { label: "Path" },
];

export function Checkpoints(props: { record: EvalRecord | undefined }) {
  const { styles } = useLab();
  const toast = useToast();
  const { record } = props;
  const copyPath = useCallback(
    (key: string) => {
      const path = record?.checkpoints[Number(key)]?.path;
      if (!path) return;
      copyText(path).then(
        () => toast.show("Copied", { variant: "success" }),
        () => toast.error("Copy is not available here"),
      );
    },
    [record, toast],
  );
  const rows = useMemo(
    () =>
      (record?.checkpoints ?? []).map((checkpoint, index) => ({
        key: String(index),
        cells: [checkpoint.name ?? "-", cellNumber(checkpoint.step), checkpoint.path],
      })),
    [record],
  );
  if (!record || (rows.length === 0 && !record.artifactsDir)) return null;
  return (
    <Card title="Checkpoints">
      <View style={styles.stack8}>
        {rows.length > 0 ? (
          <DataTable columns={CHECKPOINT_COLUMNS} rows={rows} onRowPress={copyPath} />
        ) : null}
        <Text selectable style={styles.monoLine} numberOfLines={2}>
          {record.artifactsDir}
        </Text>
        <CopyButton label="Copy artifacts folder" text={record.artifactsDir} styles={styles} />
      </View>
    </Card>
  );
}

export function Attempts(props: { node: CandidateNode }) {
  const { styles } = useLab();
  const { node } = props;
  if (node.attempts.length === 0) return null;
  return (
    <Card title="Attempts">
      <View style={styles.stack8}>
        {node.attempts.map((attempt) => (
          <View key={attempt.n} style={styles.cell}>
            <Text style={styles.sectionTitle}>
              {`Attempt ${attempt.n}: ${attempt.outcome}`}
              {attempt.score ? `, ${formatScore(attempt.score)}` : ""}
            </Text>
            <Text style={styles.muted}>
              {`Agent ${formatDuration(attempt.agentMs)}, checks and evaluation ${formatDuration(
                attempt.evalMs,
              )}, ${formatCost(attempt.spent)}`}
            </Text>
            {attempt.reason ? <Text style={styles.body}>{attempt.reason}</Text> : null}
            {attempt.summary ? (
              <ClampedText text={attempt.summary} lines={4} style={styles.muted} styles={styles} />
            ) : null}
          </View>
        ))}
      </View>
    </Card>
  );
}

export function EvaluatorOutput(props: { record: EvalRecord | undefined }) {
  const { styles } = useLab();
  const { record } = props;
  if (!record) return null;
  const { stdoutTail, stderrTail, progressSkipped, progressDropped } = record;
  if (!stdoutTail && !stderrTail && progressSkipped === 0 && progressDropped === 0) return null;
  return (
    <Card title="Evaluator output">
      <View style={styles.stack8}>
        {progressSkipped > 0 ? (
          <Text style={styles.muted}>{`${progressSkipped} progress lines skipped`}</Text>
        ) : null}
        {progressDropped > 0 ? (
          <Text style={styles.muted}>
            {`${progressDropped} items were over a cap and dropped (metric names, params, samples, checkpoints)`}
          </Text>
        ) : null}
        {stdoutTail || stderrTail ? (
          <Collapsible title="output" styles={styles}>
            {stdoutTail ? (
              <Text selectable style={styles.monoBody}>
                {stdoutTail}
              </Text>
            ) : null}
            {stderrTail ? (
              <Text selectable style={styles.monoBody}>
                {stderrTail}
              </Text>
            ) : null}
          </Collapsible>
        ) : null}
      </View>
    </Card>
  );
}
