import { useTopic } from "@pimi/plugin/client";
import { Card } from "@pimi/plugin/client/ui";
import { memo, useCallback, useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import {
  liveTopic,
  type CandidateNode,
  type LiveEval,
  type RunState,
} from "../shared/contracts.js";
import { Elapsed } from "./elapsed.js";
import { useLab } from "./lab-context.js";
import { isActive, nodeTitle } from "./lab.js";
import { LiveProgress } from "./live-progress.js";
import { OpenChatButton, OpenFullView, Status } from "./parts.js";
import type { Styles } from "./styles.js";

function phaseLabel(node: CandidateNode, live: LiveEval | undefined): string {
  if (live) return live.repeats > 1 ? `evaluating ${live.repeat}/${live.repeats}` : "evaluating";
  return node.phase ?? (node.status === "running" ? "running" : "queued");
}

const NowRow = memo(function NowRow(props: {
  node: CandidateNode;
  live: LiveEval | undefined;
  styles: Styles;
  compact: boolean;
  selected: boolean;
  onSelect(id: string): void;
}) {
  const { node, live, styles, onSelect } = props;
  const press = useCallback(() => onSelect(node.id), [onSelect, node.id]);
  const label = phaseLabel(node, live);
  const since = node.startedAt ?? live?.startedAt ?? null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Candidate ${node.id}`}
      onPress={press}
      style={props.selected ? styles.nowSelected : styles.nowRow}
    >
      <View style={styles.spread}>
        <Text style={styles.bodyShrink} numberOfLines={1}>
          {nodeTitle(node)}
        </Text>
        <View style={styles.row}>
          <Status label={label} dot={label === "queued" ? "idle" : "running"} styles={styles} />
          {node.attempt !== null ? <Text style={styles.muted}>attempt {node.attempt}</Text> : null}
          {since !== null ? <Elapsed since={since} style={styles.mono} /> : null}
          <OpenFullView id={node.id} />
        </View>
      </View>
      {live ? <LiveProgress live={live} styles={styles} compact={props.compact} /> : null}
    </Pressable>
  );
});

function PlanningRow(props: { state: RunState; styles: Styles }) {
  const { state, styles } = props;
  const generation = state.generations.at(-1);
  if (!generation || generation.status !== "planning") return null;
  return (
    <View style={styles.nowRow}>
      <View style={styles.spread}>
        <Text style={styles.bodyShrink}>Planning generation {generation.n}</Text>
        <View style={styles.row}>
          <Elapsed since={generation.startedAt} style={styles.mono} />
          <OpenChatButton agentId={generation.researcherAgentId} />
        </View>
      </View>
    </View>
  );
}

function stoppedLine(state: RunState): string {
  const status = state.status[0]!.toUpperCase() + state.status.slice(1);
  return state.reason ? `${status}: ${state.reason}` : status;
}

/** What each agent is doing now. The only consumer of the live topic, so the 1 Hz updates stop here. */
export function NowStrip() {
  const { state, styles, compact, selectedId, select } = useLab();
  const topic = useTopic(liveTopic);
  const running = state.status === "running";
  const liveByCandidate = useMemo(() => {
    const map = new Map<string, LiveEval>();
    for (const entry of topic?.evals ?? []) {
      if (entry.runId === state.id) map.set(entry.candidateId, entry);
    }
    return map;
  }, [topic, state.id]);
  const nodes = useMemo(
    () =>
      Object.values(state.nodes)
        .filter(isActive)
        .toSorted((a, b) => a.generation - b.generation),
    [state.nodes],
  );
  return (
    <Card title="Now">
      <View style={styles.stack8}>
        {running ? <PlanningRow state={state} styles={styles} /> : null}
        {running
          ? nodes.map((node) => (
              <NowRow
                key={node.id}
                node={node}
                live={liveByCandidate.get(node.id)}
                styles={styles}
                compact={compact}
                selected={selectedId === node.id}
                onSelect={select}
              />
            ))
          : null}
        {running && nodes.length === 0 && state.generations.at(-1)?.status !== "planning" ? (
          <Text style={styles.muted}>Between steps.</Text>
        ) : null}
        {running ? null : <Text style={styles.muted}>{stoppedLine(state)}</Text>}
      </View>
    </Card>
  );
}
