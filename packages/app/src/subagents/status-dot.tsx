import type { ReactElement } from "react";
import { View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Check, CircleAlert, CircleX } from "lucide-react-native";
import { StatusRing } from "@/components/status-ring";
import type { Theme } from "@/styles/theme";
import { getStatusDotColor } from "@/utils/status-dot-color";
import { STATUS_INDICATOR_FILLED_DOT_SIZE } from "@/utils/status-indicator-geometry";
import type { SubagentStatusBucket } from "./status";

const ThemedCheck = withUnistyles(Check);
const ThemedCircleAlert = withUnistyles(CircleAlert);
const ThemedCircleX = withUnistyles(CircleX);

const needsInputProps = (theme: Theme) => ({
  color: getStatusDotColor({ theme, bucket: "needs_input" }) ?? theme.colors.statusWarning,
});
const failedProps = (theme: Theme) => ({
  color: getStatusDotColor({ theme, bucket: "failed" }) ?? theme.colors.statusDanger,
});
const doneProps = (theme: Theme) => ({
  color: theme.colors.foregroundExtraMuted,
});

/**
 * A child's state indicator. `dot` renders a compact 6px mark for dense pills/cards;
 * `indicator` renders the full 14px sidebar status icon matching workspace rows.
 */
export function SubagentStatusDot({
  bucket,
  variant = "dot",
  testID,
}: {
  bucket: SubagentStatusBucket | "inactive";
  variant?: "dot" | "indicator";
  testID?: string;
}): ReactElement {
  if (variant === "indicator") {
    if (bucket === "running") {
      return (
        <View style={styles.indicatorSlot} testID={testID}>
          <StatusRing />
        </View>
      );
    }
    if (bucket === "needs_input") {
      return (
        <View style={styles.indicatorSlot} testID={testID}>
          <ThemedCircleAlert size={12} strokeWidth={2} uniProps={needsInputProps} />
        </View>
      );
    }
    if (bucket === "failed") {
      return (
        <View style={styles.indicatorSlot} testID={testID}>
          <ThemedCircleX size={12} strokeWidth={2} uniProps={failedProps} />
        </View>
      );
    }
    return (
      <View style={styles.indicatorSlot} testID={testID}>
        <View style={styles.doneCheckWrap}>
          <ThemedCheck size={11} strokeWidth={2.1} uniProps={doneProps} />
        </View>
      </View>
    );
  }

  return <View style={dotStyleFor(bucket)} testID={testID} />;
}

const dotBase = {
  width: STATUS_INDICATOR_FILLED_DOT_SIZE,
  height: STATUS_INDICATOR_FILLED_DOT_SIZE,
  borderRadius: 999,
  flexShrink: 0,
} as const;

const styles = StyleSheet.create((theme) => ({
  indicatorSlot: {
    width: 14,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  doneCheckWrap: {
    opacity: 0.62,
    alignItems: "center",
    justifyContent: "center",
  },
  needsInput: {
    ...dotBase,
    backgroundColor: getStatusDotColor({ theme, bucket: "needs_input" }) ?? undefined,
  },
  failed: {
    ...dotBase,
    backgroundColor: getStatusDotColor({ theme, bucket: "failed" }) ?? undefined,
  },
  running: {
    ...dotBase,
    backgroundColor: getStatusDotColor({ theme, bucket: "running" }) ?? undefined,
  },
  idle: {
    width: STATUS_INDICATOR_FILLED_DOT_SIZE,
    height: STATUS_INDICATOR_FILLED_DOT_SIZE,
    borderRadius: 999,
    borderWidth: 1.25,
    borderColor: theme.colors.foregroundExtraMuted,
    opacity: 0.6,
    flexShrink: 0,
  },
}));

function dotStyleFor(bucket: SubagentStatusBucket | "inactive") {
  switch (bucket) {
    case "needs_input":
      return styles.needsInput;
    case "failed":
      return styles.failed;
    case "running":
      return styles.running;
    case "done":
    case "inactive":
      return styles.idle;
  }
}
