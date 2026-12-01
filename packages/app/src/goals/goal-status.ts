import type { GoalCriterionStatus, GoalStatus } from "@pimi/protocol/goal/types";
import type { StatusBadgeVariant } from "@/components/ui/status-badge";

export function goalStatusLabel(status: GoalStatus): string {
  switch (status) {
    case "running":
      return "Running";
    case "verifying":
      return "Verifying";
    case "paused":
      return "Paused";
    case "needs_attention":
      return "Needs attention";
    case "achieved":
      return "Achieved";
    case "failed":
      return "Failed";
    case "stopped":
      return "Stopped";
  }
}

export function goalStatusVariant(status: GoalStatus): StatusBadgeVariant {
  switch (status) {
    case "achieved":
      return "success";
    case "running":
    case "verifying":
    case "needs_attention":
    case "paused":
      return "warning";
    case "failed":
      return "error";
    case "stopped":
      return "muted";
  }
}

export function criterionStatusLabel(status: GoalCriterionStatus): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "claimed_done":
      return "Claimed done";
    case "in_progress":
      return "In progress";
    case "failed":
      return "Failed";
    case "pending":
      return "Pending";
  }
}

export function criterionStatusVariant(status: GoalCriterionStatus): StatusBadgeVariant {
  switch (status) {
    case "verified":
      return "success";
    case "claimed_done":
    case "in_progress":
      return "warning";
    case "failed":
      return "error";
    case "pending":
      return "muted";
  }
}

export function isActiveGoalStatus(status: GoalStatus): boolean {
  return (
    status === "running" ||
    status === "verifying" ||
    status === "paused" ||
    status === "needs_attention"
  );
}

export function formatGoalDuration(durationMs: number): string {
  if (durationMs < 1000) return `${durationMs}ms`;
  const secs = Math.round(durationMs / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
