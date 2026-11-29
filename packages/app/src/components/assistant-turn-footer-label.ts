import { formatDuration } from "@/utils/time";

/** The turn's one duration, bare: the footer sits under the turn it times. */
export function getTurnDurationLabel(durationMs: number): string {
  return formatDuration(durationMs);
}
