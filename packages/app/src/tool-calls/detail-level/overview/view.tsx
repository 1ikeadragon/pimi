import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ScrollView } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { ListCollapse } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { useDisclosureHold } from "@/agent-stream/disclosure";
import { INOUT, SEAL_FADE_MS, SEAL_MS, claimSeal } from "@/agent-stream/work-panel/motion";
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

/**
 * The sealed row of a run whose live panel just left the footer. A spacer as tall as that panel
 * shrinks to nothing while the row fades in, so the panel reads as collapsing into its summary.
 * With no stamp (height 0) it renders the row as is.
 */
function SealHandoff({ height, children }: { height: number; children: ReactNode }) {
  const spacer = useSharedValue(height);
  const opacity = useSharedValue(height > 0 ? 0 : 1);
  useEffect(() => {
    if (height <= 0) return;
    spacer.value = withTiming(0, { duration: SEAL_MS, easing: INOUT });
    opacity.value = withTiming(1, { duration: SEAL_FADE_MS });
  }, [height, opacity, spacer]);
  const spacerStyle = useAnimatedStyle(() => ({ height: spacer.value }));
  const rowStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  if (height <= 0) return children;
  return (
    <>
      <Animated.View style={rowStyle}>{children}</Animated.View>
      <Animated.View style={spacerStyle} />
    </>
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
  const reduceMotion = useReducedMotion();
  const [sealHeight] = useState(() => (reduceMotion ? 0 : claimSeal(group.run.id)));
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
      <SealHandoff height={sealHeight}>
        <ActivityRow
          testID="tool-call-group"
          icon={ListCollapse}
          verb={aggregateSummary}
          diffStat={header.diffStat}
          failedText={header.failed}
          chevronLeading
          state={group.isLoading ? "running" : "idle"}
          isExpanded={false}
          isLastInSequence={isLastInSequence}
          onToggle={toggle}
        />
        <OverviewToolCallGroupSheet visible={expanded} summary={aggregateSummary} onClose={close}>
          {children}
        </OverviewToolCallGroupSheet>
      </SealHandoff>
    );
  }

  return (
    <SealHandoff height={sealHeight}>
      <ActivityRow
        testID="tool-call-group"
        icon={ListCollapse}
        verb={aggregateSummary}
        diffStat={header.diffStat}
        failedText={header.failed}
        chevronLeading
        state={group.isLoading ? "running" : "idle"}
        isExpanded={expanded}
        isLastInSequence={isLastInSequence}
        onToggle={toggle}
        renderDetails={renderDetails}
        nested
      />
    </SealHandoff>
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
