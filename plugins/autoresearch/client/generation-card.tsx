import { Card, Markdown } from "@pimi/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { CandidateNode, Generation, RunState } from "../shared/contracts.js";
import { useLab } from "./lab-context.js";
import { formatDuration, formatSpend, NODE_DOT } from "./format.js";
import { gainOf } from "./lab.js";
import { CandidateLink, Chip, OpenChatButton, Status } from "./parts.js";
import type { Styles } from "./styles.js";

function outcomeLine(state: RunState, generation: Generation): string | null {
  if (generation.promotedId) return `Promoted ${generation.promotedId}`;
  if (generation.status !== "committed") return null;
  const scored = generation.candidateIds
    .map((id) => state.nodes[id])
    .filter((node): node is CandidateNode => node?.score != null);
  if (scored.length === 0) return "No promotion: no candidate produced a score";
  const best = scored.reduce((a, b) => (gainOf(state, b.score!.mean, a.score!.mean) > 0 ? b : a));
  const reason = best.verdict?.replace(/^Not promoted:\s*/, "").replace(/\.$/, "");
  return reason
    ? `No promotion: best was ${best.id}, ${reason}`
    : `No promotion: best was ${best.id}`;
}

function HypothesisLine(props: { node: CandidateNode; styles: Styles }) {
  const { node, styles } = props;
  return (
    <View style={styles.row}>
      <CandidateLink id={node.id} label={`${node.id} ${node.hypothesis?.title ?? ""}`.trim()} />
      <Status label={node.status} dot={NODE_DOT[node.status]} styles={styles} />
    </View>
  );
}

/** The researcher's reasoning, hypotheses and outcome for one generation. */
export function GenerationCard() {
  const { state, styles } = useLab();
  const latest = state.generations.at(-1)?.n;
  const [picked, setPicked] = useState<number | null>(null);
  const shown = picked ?? latest;
  const generation = state.generations.find((entry) => entry.n === shown);
  const pick = useCallback((value: string) => setPicked(Number(value)), []);
  const hypotheses = useMemo(
    () =>
      (generation?.candidateIds ?? [])
        .map((id) => state.nodes[id])
        .filter((node): node is CandidateNode => node !== undefined),
    [generation, state.nodes],
  );
  if (!generation) return null;
  const outcome = outcomeLine(state, generation);
  const duration =
    generation.finishedAt === null
      ? null
      : formatDuration(generation.finishedAt - generation.startedAt);
  return (
    <Card title={`Generation ${generation.n}`}>
      <View style={styles.stack12}>
        {state.generations.length > 1 ? (
          <View style={styles.row}>
            {state.generations.map((entry) => (
              <Chip
                key={entry.n}
                label={String(entry.n)}
                value={String(entry.n)}
                active={entry.n === generation.n}
                styles={styles}
                onPress={pick}
              />
            ))}
          </View>
        ) : null}
        {generation.reasoning ? <Markdown>{generation.reasoning}</Markdown> : null}
        {hypotheses.map((node) => (
          <HypothesisLine key={node.id} node={node} styles={styles} />
        ))}
        {outcome ? <Text style={styles.body}>{outcome}</Text> : null}
        <View style={styles.row}>
          <Text style={styles.muted}>
            Researcher: {formatSpend(generation.spent)}
            {duration ? `, ${duration}` : ""}
          </Text>
          <OpenChatButton agentId={generation.researcherAgentId} />
        </View>
      </View>
    </Card>
  );
}
