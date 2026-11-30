import { Card, ProgressBar } from "@pimi/plugin/client/ui";
import { Text, View } from "react-native";
import { TimeBudget } from "./elapsed.js";
import { formatDuration, limitTone } from "./format.js";
import { useLab } from "./lab-context.js";
import type { Styles } from "./styles.js";

function Limit(props: {
  label: string;
  used: number;
  limit: number | undefined;
  styles: Styles;
  prefix?: string;
}) {
  const { label, used, limit } = props;
  const prefix = props.prefix ?? "";
  if (limit === undefined) {
    return <Text style={props.styles.muted}>{`${label} ${prefix}${used}, no limit`}</Text>;
  }
  return (
    <ProgressBar
      label={`${label} ${prefix}${used} of ${prefix}${limit}`}
      value={Math.min(used, limit)}
      max={limit}
      tone={limitTone(used, limit)}
    />
  );
}

/** Generations and each limit that is set. A limit that is not set shows as a plain line. */
export function Budget() {
  const { state, styles } = useLab();
  const { budget } = state.config;
  const { spent } = state;
  return (
    <Card title="Budget">
      <View style={styles.stack8}>
        <Limit
          label="Generations"
          used={state.generations.filter((g) => g.status === "committed").length}
          limit={state.config.generations}
          styles={styles}
        />
        <Limit
          label="Agent turns"
          used={spent.turns}
          limit={budget.maxAgentTurns}
          styles={styles}
        />
        {spent.usd === 0 && spent.turns > 0 ? (
          <Text style={styles.muted}>Cost not reported by the provider</Text>
        ) : (
          <Limit
            label="Cost"
            prefix="$"
            used={Number(spent.usd.toFixed(2))}
            limit={budget.maxCostUsd}
            styles={styles}
          />
        )}
        {budget.maxMinutes === undefined ? (
          <Text style={styles.muted}>{`Time ${formatDuration(spent.activeMs)}, no limit`}</Text>
        ) : (
          <TimeBudget activeMs={spent.activeMs} at={spent.at} maxMinutes={budget.maxMinutes} />
        )}
      </View>
    </Card>
  );
}
