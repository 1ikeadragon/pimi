import React, { memo, useCallback, useMemo, useRef, type ReactNode } from "react";
import { ScrollView } from "react-native";
import { ListCollapse } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { useDisclosureHold } from "@/agent-stream/disclosure";
import { WorkPanel } from "@/agent-stream/work-panel/panel";
import { ActivityRow } from "@/components/activity-row";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useWorkLogHeader } from "./label";
import { summarizeWork, type OverviewToolCallGroup } from "./model";
import { OverviewToolCallGroupSheet } from "./sheet";

interface OverviewGroupProps {
  group: OverviewToolCallGroup;
  expanded: boolean;
  isLastInSequence: boolean;
  onExpandedChange: (groupId: string, expanded: boolean) => void;
  children: ReactNode;
}

const TOOL_CALL_GROUP_MAX_HEIGHT = 400;

/** The per-call rows of a group, scrolled to the latest call. */
export function OverviewToolCallDetails({ children }: { children: ReactNode }) {
  const scrollRef = useRef<ScrollView>(null);
  const scrollToLatest = useCallback(() => {
    scrollRef.current?.scrollToEnd({ animated: false });
  }, []);
  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      nestedScrollEnabled
      showsVerticalScrollIndicator
      onContentSizeChange={scrollToLatest}
    >
      <WorkPanel>{children}</WorkPanel>
    </ScrollView>
  );
}

export const OverviewToolCallGroupView = memo(function OverviewToolCallGroupView({
  group,
  expanded,
  isLastInSequence,
  onExpandedChange,
  children,
}: OverviewGroupProps) {
  const isCompact = useIsCompactFormFactor();
  const totals = useMemo(() => summarizeWork(group.run.calls), [group.run.calls]);
  const header = useWorkLogHeader(totals, group.isLoading);
  const aggregateSummary = header.label;
  const hold = useDisclosureHold();
  const toggle = useCallback(() => {
    const apply = () => onExpandedChange(group.run.id, !expanded);
    // Compact opens a sheet; nothing in the timeline moves.
    if (isCompact) apply();
    else hold(apply);
  }, [expanded, group.run.id, hold, isCompact, onExpandedChange]);
  const close = useCallback(() => {
    onExpandedChange(group.run.id, false);
  }, [group.run.id, onExpandedChange]);
  const renderDetails = useCallback(
    () => <OverviewToolCallDetails>{children}</OverviewToolCallDetails>,
    [children],
  );

  if (isCompact) {
    return (
      <>
        <ActivityRow
          testID="tool-call-group"
          icon={ListCollapse}
          verb={aggregateSummary}
          diffStat={header.diffStat}
          chevronLeading
          state={group.isLoading ? "running" : "idle"}
          isExpanded={false}
          isLastInSequence={isLastInSequence}
          onToggle={toggle}
        />
        <OverviewToolCallGroupSheet visible={expanded} summary={aggregateSummary} onClose={close}>
          {children}
        </OverviewToolCallGroupSheet>
      </>
    );
  }

  return (
    <ActivityRow
      testID="tool-call-group"
      icon={ListCollapse}
      verb={aggregateSummary}
      diffStat={header.diffStat}
      chevronLeading
      state={group.isLoading ? "running" : "idle"}
      isExpanded={expanded}
      isLastInSequence={isLastInSequence}
      onToggle={toggle}
      renderDetails={renderDetails}
      nested
    />
  );
});

const styles = StyleSheet.create((theme) => ({
  scroll: {
    maxHeight: TOOL_CALL_GROUP_MAX_HEIGHT,
  },
  content: {
    paddingTop: theme.spacing[1],
  },
}));
