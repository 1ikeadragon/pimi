import { useMemo } from "react";
import { useTranslation } from "@/i18n/use-translation";
import { formatDuration } from "@/utils/time";
import type { OverviewSummary, WorkTotals } from "./model";

function joinSummaryParts(parts: string[], conjunction: string): string {
  if (parts.length === 0) {
    return "";
  }
  let joined = parts[0] ?? "";
  if (parts.length === 2) {
    joined = `${parts[0]} ${conjunction} ${parts[1]}`;
  } else if (parts.length > 2) {
    joined = `${parts.slice(0, -1).join(", ")}, ${conjunction} ${parts.at(-1)}`;
  }
  const firstCharacter = joined[0];
  return firstCharacter ? `${firstCharacter.toLocaleUpperCase()}${joined.slice(1)}` : joined;
}

export interface WorkLogHeader {
  /** "Worked for 19s · 4 steps", or "Working · 2 steps" while it runs. */
  label: string;
  diffStat: WorkTotals["diffStat"];
}

/** The header a stretch of agent work leaves in the timeline: time taken, steps, lines changed. */
export function useWorkLogHeader(totals: WorkTotals, isLoading: boolean): WorkLogHeader {
  const { t } = useTranslation();
  return useMemo(() => {
    const lead = isLoading
      ? t("toolCallGroup.working")
      : t("toolCallGroup.workedFor", { duration: formatDuration(totals.elapsedMs) });
    const steps = t(`toolCallGroup.steps.${totals.steps === 1 ? "one" : "other"}`, {
      count: totals.steps,
    });
    return { label: `${lead} · ${steps}`, diffStat: totals.diffStat };
  }, [isLoading, totals, t]);
}

/**
 * One sentence of what a stretch of agent work did, such as "Edited 2 files and ran 3 commands".
 * Leading parts come first, for summaries that count more than tool calls.
 */
export function useOverviewSummaryLabel(
  summary: OverviewSummary,
  leadingParts: readonly string[] = [],
): string {
  const { t } = useTranslation();
  return useMemo(() => {
    const parts = [...leadingParts];
    const entries = [
      [summary.editedFileCount, "toolCallGroup.editedFiles"],
      [summary.commandCount, "toolCallGroup.commands"],
      [summary.readFileCount, "toolCallGroup.readFiles"],
      [summary.searchCount, "toolCallGroup.searches"],
      [summary.otherToolCount, "toolCallGroup.otherTools"],
    ] as const;
    for (const [count, key] of entries) {
      if (count > 0) {
        parts.push(t(`${key}.${count === 1 ? "one" : "other"}`, { count }));
      }
    }
    for (const [action, count] of Object.entries(summary.pimiActions)) {
      parts.push(
        count === 1 ? action.toLocaleLowerCase() : `${action.toLocaleLowerCase()} ×${count}`,
      );
    }
    // Reasoning stays in the details; it is not an action in a work summary.
    // Keep a label for a group containing only reasoning.
    if (parts.length === 0 && summary.thoughtCount > 0) return t("toolCallGroup.thought");
    return joinSummaryParts(parts, t("toolCallGroup.and"));
  }, [leadingParts, summary, t]);
}
