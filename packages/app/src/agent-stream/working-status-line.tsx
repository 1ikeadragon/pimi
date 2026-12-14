import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { markReveal } from "@/agent-stream/work-panel/motion";
import { Text, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useTranslation } from "@/i18n/use-translation";
import { StyleSheet } from "react-native-unistyles";
import { AssistantForkMenu } from "@/components/assistant-fork-menu";
import { LiveElapsed } from "@/components/message";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { WorkingPimi } from "@/components/working-pimi";
import { PressHighlight } from "@/components/ui/press-highlight";
import type { InFlightTurnForkHandler } from "./turn-footer";
import type { WorkingStatusKind } from "./working-status";

// A short turn should not flash a timer; show elapsed time only once it is worth reading.
const ELAPSED_VISIBLE_AFTER_MS = 2000;
// Each label stays at least this long, so a burst of tool calls reads as a few steady labels.
const LABEL_MIN_DWELL_MS = 400;
// The gap between two tool calls reports the generic fallback; keep the specific label this long.
const SPECIFIC_STICKY_MS = 1500;
const OUTGOING_MS = 140;
const INCOMING_MS = 180;
const SLIDE_PX = 4;
const LABEL_MAX_WIDTH = 440;
export const STATUS_LINE_HEIGHT = 24;

export interface WorkingStatusLineProps {
  kind: WorkingStatusKind;
  label: string;
  specific: boolean;
  urgent: boolean;
  /** Since when the model has had a request out with no output; the line shows the elapsed time. */
  modelWaitSince: Date | null;
  /** Calls and thoughts in the live run; 0 when the run is absent. */
  stepCount: number;
  failedCount: number;
  /** A live run exists, so the line counts its steps. */
  canExpand: boolean;
  /** The run has more steps than the panel shows. */
  canShowAll: boolean;
  expanded: boolean;
  onToggleSteps: () => void;
  inFlightTurnStartedAt: Date | null;
  onForkInFlightTurn?: InFlightTurnForkHandler;
}

interface ShownStatus {
  label: string;
  kind: WorkingStatusKind;
  specific: boolean;
}

/**
 * The label to show: the newest status, held back so a burst of tool calls does not strobe and
 * the gap between two calls does not read "Working". Waiting and stopping apply at once.
 */
function useThrottledStatus(
  target: ShownStatus & { urgent: boolean },
  active: boolean,
): ShownStatus {
  const [shown, setShown] = useState<ShownStatus>({
    label: target.label,
    kind: target.kind,
    specific: target.specific,
  });
  const shownRef = useRef(shown);
  const lastChangeAtRef = useRef(Date.now());
  const specificEndedAtRef = useRef(0);
  const targetWasSpecificRef = useRef(target.specific);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { label, kind, specific, urgent } = target;
  useEffect(() => {
    const clear = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    const commit = () => {
      clear();
      const next = { label, kind, specific };
      if (
        shownRef.current.label === next.label &&
        shownRef.current.kind === next.kind &&
        shownRef.current.specific === next.specific
      ) {
        return;
      }
      shownRef.current = next;
      lastChangeAtRef.current = Date.now();
      setShown(next);
    };
    if (targetWasSpecificRef.current && !specific) specificEndedAtRef.current = Date.now();
    targetWasSpecificRef.current = specific;

    const evaluate = () => {
      const now = Date.now();
      let wait = lastChangeAtRef.current + LABEL_MIN_DWELL_MS - now;
      if (!specific && shownRef.current.specific) {
        wait = Math.max(wait, specificEndedAtRef.current + SPECIFIC_STICKY_MS - now);
      }
      if (wait <= 0) {
        commit();
        return;
      }
      timerRef.current = setTimeout(evaluate, wait);
    };

    // An inactive panel runs no timers; it shows the newest status and animates nothing.
    if (urgent || !active) {
      commit();
      return clear;
    }
    clear();
    evaluate();
    return clear;
  }, [active, kind, label, specific, urgent]);

  return shown;
}

/**
 * Two stacked copies of the label cross-fade with a short vertical slide. The slot's width follows
 * the incoming label so what sits beside it glides rather than snaps.
 */
const StatusLabel = memo(function StatusLabel({
  text,
  emphasized,
  animate,
}: {
  text: string;
  emphasized: boolean;
  animate: boolean;
}) {
  const [layers, setLayers] = useState({ incoming: text, outgoing: "" });
  if (layers.incoming !== text) {
    setLayers({ incoming: text, outgoing: layers.incoming });
  }
  const progress = useSharedValue(1);
  const width = useSharedValue(-1);
  const textStyle = emphasized ? stylesheet.labelEmphasized : stylesheet.label;

  useLayoutEffect(() => {
    if (!animate) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: INCOMING_MS, easing: Easing.out(Easing.quad) });
  }, [animate, layers.incoming, progress]);

  const handleMeasure = useCallback(
    (event: LayoutChangeEvent) => {
      const next = Math.min(LABEL_MAX_WIDTH, Math.ceil(event.nativeEvent.layout.width) + 1);
      if (width.value < 0 || !animate) {
        width.value = next;
      } else {
        width.value = withTiming(next, { duration: INCOMING_MS, easing: Easing.out(Easing.quad) });
      }
    },
    [animate, width],
  );

  const slotStyle = useAnimatedStyle(() => (width.value < 0 ? {} : { width: width.value }));
  const incomingStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * SLIDE_PX }],
  }));
  const outgoingStyle = useAnimatedStyle(() => {
    const out = Math.min(1, (progress.value * INCOMING_MS) / OUTGOING_MS);
    return { opacity: 1 - out, transform: [{ translateY: -out * SLIDE_PX }] };
  });

  return (
    <>
      <Animated.View style={[stylesheet.slot, slotStyle]}>
        {layers.outgoing ? (
          <Animated.View style={[stylesheet.layer, outgoingStyle]} pointerEvents="none">
            <Text style={textStyle} numberOfLines={1}>
              {layers.outgoing}
            </Text>
          </Animated.View>
        ) : null}
        <Animated.View style={[stylesheet.layer, incomingStyle]}>
          <Text style={textStyle} numberOfLines={1} testID="turn-working-label">
            {layers.incoming}
          </Text>
        </Animated.View>
      </Animated.View>
      <View style={stylesheet.measureClip} pointerEvents="none" aria-hidden>
        <View style={stylesheet.measurer}>
          <Text style={textStyle} numberOfLines={1} onLayout={handleMeasure}>
            {layers.incoming}
          </Text>
        </View>
      </View>
    </>
  );
});

const StepsSummary = memo(function StepsSummary({
  stepCount,
  failedCount,
}: {
  stepCount: number;
  failedCount: number;
}) {
  const { t } = useTranslation();
  return (
    <>
      {stepCount >= 2 ? (
        <Text style={stylesheet.count} numberOfLines={1} testID="turn-working-steps">
          {`· ${t(stepCount === 1 ? "agentStream.working.steps.one" : "agentStream.working.steps.other", { count: stepCount })}`}
        </Text>
      ) : null}
      {failedCount > 0 ? (
        <Text style={stylesheet.failed} numberOfLines={1} testID="turn-working-failed">
          {`· ${t("agentStream.working.failed", { count: failedCount })}`}
        </Text>
      ) : null}
    </>
  );
});

/** Lifts the live panel's three-row limit; "Show less" puts it back. Never wraps. */
const ShowAllButton = memo(function ShowAllButton({
  expanded,
  onPress,
}: {
  expanded: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const label = t(expanded ? "agentStream.working.hideSteps" : "agentStream.working.showSteps");
  const press = useCallback(() => {
    markReveal();
    onPress();
  }, [onPress]);
  return (
    <PressHighlight
      style={stylesheet.showAll}
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID="turn-working-toggle"
    >
      <Text style={stylesheet.showAllText} numberOfLines={1}>
        {label}
      </Text>
    </PressHighlight>
  );
});

function DelayedElapsed({ startedAt, active }: { startedAt: Date; active: boolean }) {
  const startedAtMs = startedAt.getTime();
  const [visible, setVisible] = useState(
    () => Date.now() - startedAtMs >= ELAPSED_VISIBLE_AFTER_MS,
  );
  useEffect(() => {
    const remaining = ELAPSED_VISIBLE_AFTER_MS - (Date.now() - startedAtMs);
    if (remaining <= 0) {
      setVisible(true);
      return;
    }
    setVisible(false);
    const handle = setTimeout(() => setVisible(true), remaining);
    return () => clearTimeout(handle);
  }, [startedAtMs]);
  if (!visible) {
    return null;
  }
  return (
    <LiveElapsed
      startedAt={startedAt}
      active={active}
      style={stylesheet.elapsed}
      testID="turn-working-elapsed"
    />
  );
}

/**
 * The running turn's one status line: mascot, what it is doing, how many steps so far. Label
 * throttling and animation live here so a label change re-renders this leaf and nothing above.
 */
export const WorkingStatusLine = memo(function WorkingStatusLine({
  kind,
  label,
  specific,
  urgent,
  modelWaitSince,
  stepCount,
  failedCount,
  canExpand,
  canShowAll,
  expanded,
  onToggleSteps,
  inFlightTurnStartedAt,
  onForkInFlightTurn,
}: WorkingStatusLineProps) {
  const active = useRetainedPanelActive();
  const reduceMotion = useReducedMotion();
  const shown = useThrottledStatus({ label, kind, specific, urgent }, active);
  const waiting = shown.kind === "waiting";
  return (
    <View style={stylesheet.content}>
      <View style={stylesheet.loader}>
        <WorkingPimi size={18} waiting={waiting} />
      </View>
      <View style={stylesheet.hoverTarget}>
        <View style={stylesheet.pressable}>
          <StatusLabel text={shown.label} emphasized={waiting} animate={active && !reduceMotion} />
          {modelWaitSince && shown.label === label ? (
            <>
              <Text style={stylesheet.elapsed}>·</Text>
              <LiveElapsed
                startedAt={modelWaitSince}
                active={active}
                style={stylesheet.elapsed}
                testID="turn-working-model-wait"
              />
            </>
          ) : null}
          {canExpand ? (
            <StepsSummary stepCount={waiting ? 0 : stepCount} failedCount={failedCount} />
          ) : null}
        </View>
      </View>
      {/* Match the completed-turn footer: actions precede timing metadata. */}
      {onForkInFlightTurn ? <AssistantForkMenu onFork={onForkInFlightTurn} /> : null}
      {inFlightTurnStartedAt && !(modelWaitSince && shown.label === label) ? (
        <DelayedElapsed startedAt={inFlightTurnStartedAt} active={active} />
      ) : null}
      {canShowAll ? <ShowAllButton expanded={expanded} onPress={onToggleSteps} /> : null}
    </View>
  );
});

const stylesheet = StyleSheet.create((theme) => ({
  content: {
    height: STATUS_LINE_HEIGHT,
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: theme.spacing[3],
  },
  loader: {
    marginLeft: -2,
  },
  hoverTarget: {
    flexShrink: 1,
    minWidth: 0,
  },
  pressable: {
    height: STATUS_LINE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
    gap: theme.spacing[2],
  },
  slot: {
    height: STATUS_LINE_HEIGHT,
    flexShrink: 1,
    maxWidth: LABEL_MAX_WIDTH,
    overflow: "hidden",
  },
  layer: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: "center",
  },
  // Measures the label at its natural width. The zero-size clip keeps the wide measurer from
  // adding scrollable overflow.
  measureClip: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    overflow: "hidden",
  },
  measurer: {
    width: LABEL_MAX_WIDTH,
    alignItems: "flex-start",
    opacity: 0,
  },
  label: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base - 1,
  },
  labelEmphasized: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base - 1,
  },
  count: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  failed: {
    color: theme.colors.destructive,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  showAll: {
    flexShrink: 0,
    marginLeft: "auto",
    paddingHorizontal: theme.spacing[2],
    height: STATUS_LINE_HEIGHT,
    justifyContent: "center",
    borderRadius: theme.borderRadius.md,
  },
  showAllText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  elapsed: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
}));
