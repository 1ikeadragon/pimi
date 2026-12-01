import { useRpc, useTopic } from "@pimi/plugin/client";
import { Card, Loading, MetricCard, useToast } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { getCandidate, liveTopic, steerRun, type CandidateNode } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import {
  Attempts,
  Changes,
  CandidateSamples,
  Checkpoints,
  EvaluatorOutput,
  keptEval,
} from "./candidate-data.js";
import { Curves, LiveSeqWatcher } from "./curves.js";
import { formatNumber, formatPercent, formatSigned, formatSpread, NODE_DOT } from "./format.js";
import { MetricsTable, ParamsTable } from "./kv-tables.js";
import { useLab } from "./lab-context.js";
import { gainOf, nodeTitle } from "./lab.js";
import { LiveProgress } from "./live-progress.js";
import { CandidateLink, ClampedText, CopyButton, OpenChatButton, Status } from "./parts.js";

/** The only topic reader in the detail: renders live step progress for one evaluating candidate. */
function DetailLive(props: { candidateId: string }) {
  const { state, styles, compact } = useLab();
  const topic = useTopic(liveTopic);
  const live = topic?.evals.find(
    (entry) => entry.runId === state.id && entry.candidateId === props.candidateId,
  );
  if (!live) return null;
  return (
    <Card title="Evaluating">
      <LiveProgress live={live} styles={styles} compact={compact} />
    </Card>
  );
}

function Verdict(props: { node: CandidateNode }) {
  const { styles } = useLab();
  const { node } = props;
  const text = node.failure ?? node.verdict;
  if (!text) return null;
  return (
    <Card title={node.failure ? "Failure" : "Verdict"}>
      <Text selectable style={styles.body}>
        {text}
      </Text>
    </Card>
  );
}

function Hypothesis(props: { node: CandidateNode }) {
  const { styles } = useLab();
  const hypothesis = props.node.hypothesis;
  if (!hypothesis) return null;
  return (
    <Card title="Hypothesis">
      <View style={styles.stack8}>
        <Text style={styles.sectionTitle}>{hypothesis.title}</Text>
        <ClampedText text={hypothesis.rationale} lines={6} style={styles.body} styles={styles} />
        <View style={styles.row}>
          <Text style={styles.muted}>Parent</Text>
          {props.node.parentId ? <CandidateLink id={props.node.parentId} /> : null}
        </View>
        <Text style={styles.muted}>Instructions</Text>
        <ClampedText
          text={hypothesis.instructions}
          lines={4}
          style={styles.muted}
          styles={styles}
        />
        {hypothesis.evidence.map((item) => (
          <Text key={`${item.kind}:${item.ref}:${item.why}`} style={styles.muted} selectable>
            {`${item.kind} ${item.ref}: ${item.why}`}
          </Text>
        ))}
      </View>
    </Card>
  );
}

function Score(props: { node: CandidateNode }) {
  const { state, styles } = useLab();
  const { node } = props;
  const score = node.score;
  if (!score) return null;
  const baseline = state.nodes.baseline?.score?.mean ?? null;
  const parent = node.parentId ? state.nodes[node.parentId]?.score?.mean : undefined;
  return (
    <Card title="Score">
      <View style={styles.stack8}>
        <View style={styles.metricCards}>
          <View style={styles.metricCardBox}>
            <MetricCard
              label="Objective"
              value={formatNumber(score.mean)}
              hint={`± ${formatSpread(score.stdev)}`}
            />
          </View>
          {baseline === null ? null : (
            <View style={styles.metricCardBox}>
              <MetricCard
                label="vs baseline"
                value={formatPercent(gainOf(state, score.mean, baseline), baseline)}
                tone={gainOf(state, score.mean, baseline) >= 0 ? "positive" : "negative"}
              />
            </View>
          )}
          {parent === undefined ? null : (
            <View style={styles.metricCardBox}>
              <MetricCard
                label="vs parent"
                value={formatSigned(gainOf(state, score.mean, parent))}
                tone={gainOf(state, score.mean, parent) >= 0 ? "positive" : "negative"}
              />
            </View>
          )}
        </View>
        <Text style={styles.muted}>
          {`Repeats: ${score.values.map((value) => formatNumber(value)).join(", ")}`}
          {node.noise === null ? "" : `. Noise ${formatSpread(node.noise)}`}
        </Text>
      </View>
    </Card>
  );
}

/** Everything about one candidate. Fetches its evals and patch when the run or the candidate changes. */
export function CandidateDetail(props: { candidateId: string }) {
  const { state, styles } = useLab();
  const node = state.nodes[props.candidateId];
  const load = useRpc(getCandidate);
  const steer = useRpc(steerRun);
  const toast = useToast();
  const query = useQuery({
    queryKey: ["autoresearch-candidate", state.id, props.candidateId, state.updatedAt],
    queryFn: () => load({ runId: state.id, candidateId: props.candidateId }),
    placeholderData: (previous) => previous,
  });
  const [liveSeq, setLiveSeq] = useState<number | null>(null);
  const onSeq = useCallback((seq: number) => setLiveSeq(seq), []);
  const record = useMemo(
    () => (node && query.data ? keptEval(node, query.data.evals) : undefined),
    [node, query.data],
  );
  const promote = useCallback(() => {
    steer({ runId: state.id, promoteCandidateId: props.candidateId }).then(
      () => toast.show(`Current best set to ${props.candidateId}`, { variant: "success" }),
      (failure: unknown) =>
        toast.error(failure instanceof Error ? failure.message : String(failure)),
    );
  }, [steer, state.id, props.candidateId, toast]);
  if (!node) return <Text style={styles.muted}>This candidate no longer exists.</Text>;
  const evaluating = node.status === "running" && node.phase === "evaluating";
  const canPromote = node.id !== state.incumbentId && node.score !== null && node.sha !== null;
  return (
    <View style={styles.stack12}>
      <View style={styles.stack8}>
        <Text style={styles.title}>{nodeTitle(node)}</Text>
        <View style={styles.row}>
          <Status label={node.status} dot={NODE_DOT[node.status]} styles={styles} />
          <OpenChatButton agentId={node.agentId} />
          {node.branch ? (
            <CopyButton label="Copy branch" text={node.branch} styles={styles} />
          ) : null}
          {canPromote ? (
            <ActionButton label="Set as best" styles={styles} onPress={promote} />
          ) : null}
        </View>
      </View>
      <Verdict node={node} />
      <Hypothesis node={node} />
      <Score node={node} />
      {evaluating ? (
        <>
          <LiveSeqWatcher runId={state.id} candidateId={node.id} onSeq={onSeq} />
          <DetailLive candidateId={node.id} />
        </>
      ) : null}
      <Curves node={node} liveSeq={evaluating ? liveSeq : null} />
      <MetricsTable node={node} />
      <ParamsTable node={node} />
      {query.isPending ? <Loading /> : null}
      <Changes diff={query.data?.diff} />
      <CandidateSamples node={node} record={record} />
      <Checkpoints record={record} />
      <Attempts node={node} />
      <EvaluatorOutput record={record} />
    </View>
  );
}
