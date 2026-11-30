import { Badge, Card } from "@pimi/plugin/client/ui";
import { useCallback, useMemo } from "react";
import { Pressable, Text, View } from "react-native";
import type { CandidateNode, EvalTail, RunState } from "../shared/contracts.js";
import { BASELINE_ID } from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { formatConfidence, formatNumber, formatScore, NODE_TONE } from "./format.js";
import type { Styles } from "./styles.js";

export interface TreeRow {
  node: CandidateNode;
  depth: number;
}

export function treeRows(state: RunState): TreeRow[] {
  const children = new Map<string, CandidateNode[]>();
  for (const node of Object.values(state.nodes)) {
    if (!node.parentId) continue;
    children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]);
  }
  const rows: TreeRow[] = [];
  const visit = (node: CandidateNode, depth: number) => {
    rows.push({ node, depth });
    for (const child of (children.get(node.id) ?? []).toSorted((a, b) =>
      a.id.localeCompare(b.id),
    )) {
      visit(child, depth + 1);
    }
  };
  visit(state.nodes[BASELINE_ID]!, 0);
  return rows;
}

function EvalLine({ entry, styles }: { entry: EvalTail; styles: Styles }) {
  return (
    <View>
      <Text style={styles.muted}>
        Evaluation {entry.attempt}.{entry.repeat}:{" "}
        {entry.valid ? formatNumber(entry.objective) : `invalid, ${entry.reason}`}
      </Text>
      <Text style={styles.mono}>{`${entry.stdoutTail}\n${entry.stderrTail}`.trim()}</Text>
    </View>
  );
}

function OpenChatButton(props: {
  agentId: string;
  styles: Styles;
  openAgent(agentId: string): void;
}) {
  const { agentId, openAgent } = props;
  const open = useCallback(() => openAgent(agentId), [openAgent, agentId]);
  return <ActionButton label="Open chat" styles={props.styles} onPress={open} />;
}

function CandidateDetail(props: {
  node: CandidateNode;
  evals: EvalTail[];
  styles: Styles;
  openAgent?: (agentId: string) => void;
}) {
  const { node, styles } = props;
  return (
    <View style={styles.detail}>
      {node.hypothesis ? <Text style={styles.muted}>{node.hypothesis.rationale}</Text> : null}
      {node.failure ? <Text style={styles.danger}>{node.failure}</Text> : null}
      {node.attempts.map((attempt) => (
        <Text key={attempt.n} style={styles.muted}>
          Attempt {attempt.n}: {attempt.outcome}
          {attempt.score ? `, ${formatScore(attempt.score)}` : ""}
          {attempt.reason ? `, ${attempt.reason}` : ""}
          {attempt.summary ? `. ${attempt.summary}` : ""}
        </Text>
      ))}
      {props.evals.map((entry) => (
        <EvalLine key={`${entry.attempt}-${entry.repeat}`} entry={entry} styles={styles} />
      ))}
      {node.agentId && props.openAgent ? (
        <OpenChatButton agentId={node.agentId} styles={styles} openAgent={props.openAgent} />
      ) : null}
    </View>
  );
}

function CandidateRow(props: {
  row: TreeRow;
  open: boolean;
  evals: EvalTail[];
  styles: Styles;
  onToggle(id: string): void;
  openAgent?: (agentId: string) => void;
}) {
  const { node, depth } = props.row;
  const { styles, onToggle } = props;
  const indent = useMemo(() => ({ marginLeft: Math.min(depth, 6) * 12 }), [depth]);
  const toggle = useCallback(() => onToggle(node.id), [onToggle, node.id]);
  return (
    <View style={indent}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Candidate ${node.id}`}
        onPress={toggle}
        style={styles.item}
      >
        <View style={styles.spread}>
          <Text style={styles.body}>
            {node.id} {node.hypothesis?.title ?? "baseline"}
          </Text>
          <Badge label={node.status} tone={NODE_TONE[node.status]} />
        </View>
        <Text style={styles.muted}>
          {formatScore(node.score)}, confidence {formatConfidence(node.confidence)}
        </Text>
        {props.open ? (
          <CandidateDetail
            node={node}
            evals={props.evals}
            styles={styles}
            openAgent={props.openAgent}
          />
        ) : null}
      </Pressable>
    </View>
  );
}

export function CandidateTree(props: {
  rows: TreeRow[];
  selected: string | undefined;
  evals: EvalTail[];
  styles: Styles;
  onToggle(id: string): void;
  openAgent?: (agentId: string) => void;
}) {
  return (
    <Card title="Candidates" subtitle="Indented under the candidate they build on">
      <View style={props.styles.stack8}>
        {props.rows.map((row) => (
          <CandidateRow
            key={row.node.id}
            row={row}
            open={props.selected === row.node.id}
            evals={props.evals}
            styles={props.styles}
            onToggle={props.onToggle}
            openAgent={props.openAgent}
          />
        ))}
      </View>
    </Card>
  );
}
