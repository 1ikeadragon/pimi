import { Card } from "@pimi/plugin/client/ui";
import { useMemo } from "react";
import { Text, View } from "react-native";
import { BASELINE_ID, type CandidateNode } from "../shared/contracts.js";
import { formatNumber, formatPercent, formatSigned } from "./format.js";
import { useLab } from "./lab-context.js";
import { gainOf, incumbentPath } from "./lab.js";
import { CandidateLink } from "./parts.js";

/** The chain of promoted changes from the baseline to the current best. */
export function ResultCard() {
  const { structure, styles } = useLab();
  const chain = useMemo(() => {
    const path = incumbentPath(structure);
    return [...path]
      .map((id) => structure.nodes[id])
      .filter((node): node is CandidateNode => node?.score != null)
      .toReversed();
  }, [structure]);
  const baseline = structure.nodes[BASELINE_ID]?.score?.mean ?? null;
  const best = chain.at(-1);
  if (!best || best.id === BASELINE_ID || baseline === null) return null;
  const total = gainOf(structure, best.score!.mean, baseline);
  return (
    <Card title="How it got there" subtitle={`${formatPercent(total, baseline)} over the baseline`}>
      <View style={styles.stack8}>
        {chain.map((node, index) => {
          const parent = chain[index - 1];
          const step = parent ? gainOf(structure, node.score!.mean, parent.score!.mean) : null;
          return (
            <View key={node.id} style={styles.spread}>
              <View style={styles.row}>
                <CandidateLink
                  id={node.id}
                  label={
                    node.id === BASELINE_ID
                      ? "baseline"
                      : `${node.id} ${node.hypothesis?.title ?? ""}`.trim()
                  }
                />
              </View>
              <Text style={styles.body}>
                {formatNumber(node.score!.mean)}
                {step === null ? "" : <Text style={styles.muted}>{`  ${formatSigned(step)}`}</Text>}
              </Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}
