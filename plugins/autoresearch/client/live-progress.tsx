import { ProgressBar, Sparkline } from "@pimi/plugin/client/ui";
import { memo, useMemo } from "react";
import { Text, View } from "react-native";
import type { LiveEval } from "../shared/contracts.js";
import { formatEta, formatNumber, formatStep } from "./format.js";
import type { Styles } from "./styles.js";

function MetricPair(props: {
  name: string;
  value: number | string;
  recent: readonly number[] | undefined;
  styles: Styles;
  compact: boolean;
}) {
  const { styles, recent } = props;
  return (
    <View style={props.compact ? styles.metricPairHalf : styles.metricPair}>
      <Text style={styles.muted} numberOfLines={1}>
        {props.name}{" "}
        <Text style={styles.body}>
          {typeof props.value === "number" ? formatNumber(props.value) : props.value}
        </Text>
      </Text>
      {recent && recent.length > 1 ? <Sparkline values={recent} width={72} height={20} /> : null}
    </View>
  );
}

/** Step bar, time left, up to 4 metrics and every resource with sparklines, and the evaluator's last line. */
export const LiveProgress = memo(function LiveProgress(props: {
  live: LiveEval;
  styles: Styles;
  compact: boolean;
}) {
  const { live, styles } = props;
  const stepText = formatStep(live.step, live.totalSteps);
  const eta = formatEta(live.etaMs, live.etaSource);
  const names = useMemo(() => Object.keys(live.metrics).slice(0, 4), [live.metrics]);
  const resourceNames = useMemo(() => Object.keys(live.resources), [live.resources]);
  const lastLine = live.message ?? live.lastLine;
  return (
    <View style={styles.stack8}>
      {live.step !== null && live.totalSteps !== null && stepText ? (
        <ProgressBar label={stepText} value={live.step} max={live.totalSteps} tone="warning" />
      ) : null}
      {live.totalSteps === null && stepText ? <Text style={styles.muted}>{stepText}</Text> : null}
      {eta ? <Text style={styles.muted}>{eta}</Text> : null}
      {names.length > 0 ? (
        <View style={styles.wrap}>
          {names.map((name) => (
            <MetricPair
              key={name}
              name={name}
              value={live.metrics[name]!}
              recent={live.recent[name]}
              styles={styles}
              compact={props.compact}
            />
          ))}
        </View>
      ) : null}
      {resourceNames.length > 0 ? (
        <View style={styles.stack4}>
          <Text style={styles.muted}>Resources</Text>
          <View style={styles.wrap}>
            {resourceNames.map((name) => (
              <MetricPair
                key={name}
                name={name}
                value={live.resources[name]!}
                recent={live.resourcesRecent[name]}
                styles={styles}
                compact={props.compact}
              />
            ))}
          </View>
        </View>
      ) : null}
      {lastLine ? (
        <Text style={styles.monoLine} numberOfLines={1}>
          {lastLine}
        </Text>
      ) : null}
    </View>
  );
});
