import { memo, useCallback } from "react";
import { useTranslation } from "@/i18n/use-translation";
import { Summary } from "lucide-react-native";
import { useDisclosureHold } from "@/agent-stream/disclosure";
import { ActivityRow } from "@/components/activity-row";
import { useWorkLogHeader } from "@/tool-calls/detail-level/overview/label";
import type { CollapsedTurn } from "./model";

/**
 * The row a collapsed turn leaves under its user message, styled like a tool-call group.
 * Pressing it opens the turn's rows beneath it.
 */
export const TurnSummaryLine = memo(function TurnSummaryLine({
  turn,
  onExpandedChange,
}: {
  turn: CollapsedTurn;
  onExpandedChange: (hostId: string, expanded: boolean) => void;
}) {
  const { t } = useTranslation();
  const header = useWorkLogHeader(turn.summary.work, false);
  const label = turn.summary.work.steps > 0 ? header.label : t("turnSummary.details");
  const hold = useDisclosureHold();
  const toggle = useCallback(
    () => hold(() => onExpandedChange(turn.hostId, !turn.expanded)),
    [hold, onExpandedChange, turn.expanded, turn.hostId],
  );

  return (
    <ActivityRow
      testID="turn-summary"
      icon={Summary}
      chevronLeading
      verb={label}
      diffStat={header.diffStat}
      failedText={header.failed}
      isExpanded={turn.expanded}
      onToggle={toggle}
      nested
    />
  );
});
