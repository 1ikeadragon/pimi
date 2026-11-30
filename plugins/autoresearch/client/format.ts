import type { Tone } from "@pimi/plugin/client/ui";
import type { CandidateStatus, RunStatus, Score } from "../shared/contracts.js";

export const STATUS_TONE: Record<RunStatus, Tone> = {
  running: "warning",
  paused: "neutral",
  stopped: "neutral",
  completed: "positive",
  failed: "negative",
};

export const NODE_TONE: Record<CandidateStatus, Tone> = {
  pending: "neutral",
  running: "warning",
  invalid: "negative",
  evaluated: "neutral",
  promoted: "positive",
  failed: "negative",
};

export function formatNumber(value: number | null): string {
  return value === null ? "-" : String(Number(value.toPrecision(5)));
}

export function formatScore(score: Score | null): string {
  return score ? `${formatNumber(score.mean)} +/- ${formatNumber(score.stdev)}` : "-";
}

export function formatConfidence(value: number | null): string {
  return value === null ? "-" : value.toFixed(2);
}
