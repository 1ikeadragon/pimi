import {
  Children,
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import { PimiMascot } from "@/components/icons/pimi-mascot";
import type { GroupableItem, ToolCallRun } from "@/tool-calls/detail-level/grouping";
import { useOverviewSummaryLabel } from "@/tool-calls/detail-level/overview/label";
import { summarizeToolCalls } from "@/tool-calls/detail-level/overview/model";
import { OverviewToolCallGroupSheet } from "@/tool-calls/detail-level/overview/sheet";
import { OverviewToolCallDetails } from "@/tool-calls/detail-level/overview/view";
import { GrowIn } from "./grow-in";
import { WorkPanel } from "./panel";
import {
  AGE_MS,
  AGE_OPACITY,
  claimRevealDelay,
  recordLiveBody,
  setLiveMounted,
  REVEAL_MS,
  STEP_MS,
  stepExiting,
} from "./motion";
import { LiveNewestStepContext, LiveWaitingStepContext } from "./peek";

/** How many steps the live panel shows: the running one and the two before it. */
export const LIVE_WINDOW = 3;

/**
 * The step that shows a peek: the newest one with something to show. A call that was announced
 * but has no detail yet does not take the peek from a running command above it.
 */
function peekTargetId(calls: readonly GroupableItem[]): string | null {
  for (let i = calls.length - 1; i >= 0; i--) {
    const call = calls[i];
    if (call.kind === "thought") return call.id;
    const detailType = call.payload.source === "agent" ? call.payload.data.detail?.type : undefined;
    if (detailType === "shell" || detailType === "edit") return call.id;
  }
  return calls[calls.length - 1]?.id ?? null;
}

function lastToolCallId(calls: readonly GroupableItem[]): string | null {
  for (let i = calls.length - 1; i >= 0; i--) {
    if (calls[i].kind !== "thought") return calls[i].id;
  }
  return null;
}

interface LiveStepsProps {
  run: ToolCallRun;
  /** "Show all" is on: desktop lifts the limit in place, compact opens the sheet. */
  showAll: boolean;
  isCompact: boolean;
  /** A permission card is open: the newest tool call is what it is asking about. */
  awaitingApproval: boolean;
  onClose: () => void;
  /** `standalone` false: a row opened here is never the run's "Show all". */
  renderCalls: (calls: readonly GroupableItem[], standalone: boolean) => ReactNode;
}

/**
 * One live row. Entering, leaving and the push when a sibling changes run on the UI thread; the
 * ageing fade is a shared value moved by `withTiming`. Rows that were already there when the
 * panel mounted do not animate in, so reopening the page never replays old steps.
 */
const AnimatedStep = memo(function AnimatedStep({
  age,
  animateIn,
  children,
}: {
  age: number;
  animateIn: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const target = AGE_OPACITY[Math.min(age, AGE_OPACITY.length - 1)];
  const opacity = useSharedValue(target);
  useEffect(() => {
    opacity.value = reduceMotion ? target : withTiming(target, { duration: AGE_MS });
  }, [opacity, reduceMotion, target]);
  const ageStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <GrowIn enabled={animateIn} duration={STEP_MS} opacityDuration={200} rise={6}>
      <Animated.View style={styles.step} exiting={reduceMotion ? undefined : stepExiting}>
        <Animated.View style={ageStyle}>{children}</Animated.View>
      </Animated.View>
    </GrowIn>
  );
});

function useAnimatedRows(rows: ReactNode, newestIsFirst: boolean): ReactNode[] {
  const elements = Children.toArray(rows);
  const seenAtMount = useRef<Set<string> | null>(null);
  if (seenAtMount.current === null) {
    // A panel that mounts with one step is a run that just began: that step animates.
    seenAtMount.current = new Set(
      elements.length > 1 ? elements.map((el) => (isValidElement(el) ? String(el.key) : "")) : [],
    );
  }
  const known = seenAtMount.current;
  const last = elements.length - 1;
  return elements.map((el, index) => {
    const key = isValidElement(el) ? String(el.key) : String(index);
    const age = newestIsFirst ? index : last - index;
    return (
      <AnimatedStep key={key} age={age} animateIn={!known.has(key)}>
        {el}
      </AnimatedStep>
    );
  });
}

/** Rows that "Show all" adds fade in and rise, staggered, the first ten only. */
function RevealStep({ children }: { children: ReactNode }) {
  const [delay] = useState(() => claimRevealDelay());
  return (
    <GrowIn enabled={delay !== null} grow={false} duration={REVEAL_MS} delay={delay ?? 0} rise={4}>
      {children}
    </GrowIn>
  );
}

function revealRows(rows: ReactNode): ReactNode[] {
  return Children.toArray(rows).map((row, index) => (
    <RevealStep key={isValidElement(row) && row.key !== null ? String(row.key) : index}>
      {row}
    </RevealStep>
  ));
}

const SHEET_ICON = <PimiMascot size={20} />;

/**
 * The steps of the run the status line owns, in a panel under it. Only the newest three rows
 * render, so a burst of calls re-renders at most three memoised rows and the panel's height
 * stops changing once three exist.
 */
export const LiveSteps = memo(function LiveSteps({
  run,
  showAll,
  isCompact,
  awaitingApproval,
  onClose,
  renderCalls,
}: LiveStepsProps) {
  const summary = useMemo(() => summarizeToolCalls(run.calls), [run.calls]);
  const sentence = useOverviewSummaryLabel(summary);
  const all = showAll && !isCompact;
  const window = useMemo(() => (all ? run.calls : run.calls.slice(-LIVE_WINDOW)), [all, run.calls]);
  const newestId = useMemo(() => peekTargetId(run.calls), [run.calls]);
  const animatedRows = useAnimatedRows(all ? null : renderCalls(window, false), false);
  const waitingId = useMemo(
    () => (awaitingApproval ? lastToolCallId(run.calls) : null),
    [awaitingApproval, run.calls],
  );
  const runId = run.id;
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => recordLiveBody(runId, event.nativeEvent.layout.height),
    [runId],
  );
  useLayoutEffect(() => {
    setLiveMounted(runId, true);
    return () => setLiveMounted(runId, false);
  }, [runId]);
  return (
    <LiveWaitingStepContext.Provider value={waitingId}>
      <View style={styles.wrap} testID="live-tool-call-steps" onLayout={handleLayout}>
        {all ? (
          <OverviewToolCallDetails>
            {revealRows(renderCalls(window, false))}
          </OverviewToolCallDetails>
        ) : (
          <LiveNewestStepContext.Provider value={newestId}>
            <WorkPanel>{animatedRows}</WorkPanel>
          </LiveNewestStepContext.Provider>
        )}
        {isCompact ? (
          <OverviewToolCallGroupSheet
            visible={showAll}
            summary={sentence}
            icon={SHEET_ICON}
            onClose={onClose}
          >
            {showAll ? renderCalls(run.calls, false) : null}
          </OverviewToolCallGroupSheet>
        ) : null}
      </View>
    </LiveWaitingStepContext.Provider>
  );
});

const styles = StyleSheet.create((theme) => ({
  step: {
    overflow: "hidden",
  },
  wrap: {
    alignSelf: "stretch",
    paddingBottom: theme.spacing[1],
  },
}));
