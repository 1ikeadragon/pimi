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

const DASH = "-";

export function formatNumber(value: number | null): string {
  return value === null ? DASH : String(Number(value.toPrecision(5)));
}

export function formatScore(score: Score | null): string {
  return score ? `${formatNumber(score.mean)} ± ${formatNumber(score.stdev)}` : DASH;
}

export function formatConfidence(value: number | null): string {
  return value === null ? DASH : value.toFixed(2);
}

/** `1,200`. */
export function formatCount(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/** `12 s`, `7 min`, `1 h 38 min`. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} h ${String(minutes).padStart(2, "0")} min`;
}

/** `00:42:10`. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export function formatEta(etaMs: number | null, source: "steps" | "parent" | null): string | null {
  if (etaMs === null) return null;
  const text = etaMs < 30_000 ? "under a minute left" : `about ${formatDuration(etaMs)} left`;
  return source === "parent" ? `${text} (based on parent)` : text;
}

/** `step 1,200 of 4,000`, `step 1,200`, or null when no step is known. */
export function formatStep(step: number | null, total: number | null): string | null {
  if (step === null) return null;
  return total === null
    ? `step ${formatCount(step)}`
    : `step ${formatCount(step)} of ${formatCount(total)}`;
}

export function formatSigned(value: number | null): string {
  if (value === null) return DASH;
  return `${value > 0 ? "+" : ""}${formatNumber(value)}`;
}

/** `+17.7%` for a change of `value` over `reference`; a dash when the reference is zero. */
export function formatPercent(value: number | null, reference: number | null): string {
  if (value === null || reference === null || reference === 0) return DASH;
  const percent = (value / Math.abs(reference)) * 100;
  return `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`;
}

/** A number for a sortable table cell, rounded the way `formatNumber` shows it. */
export function cellNumber(value: number | null | undefined): number | string {
  return value === null || value === undefined ? DASH : Number(value.toPrecision(5));
}

export function formatSpend(spend: { turns: number; usd: number }): string {
  const cost =
    spend.usd === 0 && spend.turns > 0 ? "cost not reported" : `$${spend.usd.toFixed(2)}`;
  return `${spend.turns} agent ${spend.turns === 1 ? "turn" : "turns"}, ${cost}`;
}

export function formatCost(spend: { turns: number; usd: number }): string {
  if (spend.turns === 0) return DASH;
  return spend.usd === 0 ? "not reported" : `$${spend.usd.toFixed(2)}`;
}

export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString();
}

export function formatScalar(value: string | number | boolean | undefined): string {
  return value === undefined ? DASH : String(value);
}

/** Warning from 80% of a limit, negative at the limit. */
export function limitTone(used: number, limit: number): Tone {
  if (used >= limit) return "negative";
  return used >= limit * 0.8 ? "warning" : "neutral";
}
