import { memo, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PimiMascot } from "@/components/icons/pimi-mascot";
import type { GroupableItem, ToolCallRun } from "@/tool-calls/detail-level/grouping";
import { useOverviewSummaryLabel } from "@/tool-calls/detail-level/overview/label";
import { summarizeToolCalls } from "@/tool-calls/detail-level/overview/model";
import { OverviewToolCallGroupSheet } from "@/tool-calls/detail-level/overview/sheet";
import { OverviewToolCallDetails } from "@/tool-calls/detail-level/overview/view";
import { WorkPanel } from "./panel";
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

const SHEET_ICON = <PimiMascot size={20} />;

/**
 * The steps of the run the status line owns, in a panel above it. Only the newest three rows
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
  const waitingId = useMemo(
    () => (awaitingApproval ? lastToolCallId(run.calls) : null),
    [awaitingApproval, run.calls],
  );
  return (
    <LiveWaitingStepContext.Provider value={waitingId}>
      <View style={styles.wrap} testID="live-tool-call-steps">
        {all ? (
          <OverviewToolCallDetails>{renderCalls(window, false)}</OverviewToolCallDetails>
        ) : (
          <LiveNewestStepContext.Provider value={newestId}>
            <WorkPanel>{renderCalls(window, false)}</WorkPanel>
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
  wrap: {
    alignSelf: "stretch",
    paddingBottom: theme.spacing[1],
  },
}));
