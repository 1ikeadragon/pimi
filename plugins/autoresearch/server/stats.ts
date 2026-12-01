import type { MetricConstraint, RunConfig, Score } from "../shared/contracts.js";
import { displayNumber } from "../shared/number.js";

/** `repeatMetrics[i]` holds the metrics repeat i reported. Each metric is averaged over the repeats that reported it. */
export function scoreOf(values: number[], repeatMetrics: Record<string, number>[]): Score {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const stdev =
    values.length < 2
      ? 0
      : Math.sqrt(
          values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1),
        );
  const sums = new Map<string, { total: number; count: number }>();
  for (const reported of repeatMetrics) {
    for (const [name, value] of Object.entries(reported)) {
      const entry = sums.get(name) ?? { total: 0, count: 0 };
      entry.total += value;
      entry.count += 1;
      sums.set(name, entry);
    }
  }
  const metrics = Object.fromEntries(
    [...sums].map(([name, { total, count }]) => [name, total / count]),
  );
  return { values, mean, stdev, metrics };
}

/** Positive when `score` is better than `reference` in the run's direction. */
export function signedGain(
  direction: RunConfig["evaluator"]["direction"],
  score: Score,
  reference: Score,
): number {
  return (score.mean - reference.mean) * (direction === "maximize" ? 1 : -1);
}

export interface Comparison {
  gain: number;
  noise: number;
  confidence: number | null;
  promote: boolean;
}

/**
 * A candidate beats the incumbent only when its gain clears both the absolute floor and
 * `noiseFactor` times the larger of the incumbent's and candidate's standard deviations.
 * Equal never promotes.
 */
export function compare(config: RunConfig, incumbent: Score, candidate: Score): Comparison {
  const gain = signedGain(config.evaluator.direction, candidate, incumbent);
  const noise = Math.max(incumbent.stdev, candidate.stdev);
  return {
    gain,
    noise,
    confidence: noise > 0 ? gain / noise : null,
    promote: gain > config.minGain && gain > config.noiseFactor * noise,
  };
}

function satisfies(actual: number, op: MetricConstraint["op"], bound: number): boolean {
  switch (op) {
    case "<=":
      return actual <= bound;
    case ">=":
      return actual >= bound;
    case "<":
      return actual < bound;
    case ">":
      return actual > bound;
  }
}

/** Returns a human-readable reason for the first violated constraint, or null when all pass. */
export function firstConstraintViolation(
  constraints: readonly MetricConstraint[],
  metrics: Readonly<Record<string, number>>,
): string | null {
  for (const constraint of constraints) {
    const actual = metrics[constraint.metric];
    if (actual === undefined) {
      return `Constraint failed: metric "${constraint.metric}" was not reported (must be ${constraint.op} ${constraint.value})`;
    }
    if (!satisfies(actual, constraint.op, constraint.value)) {
      return `Constraint failed: ${constraint.metric} is ${displayNumber(actual, 4)} (must be ${constraint.op} ${constraint.value})`;
    }
  }
  return null;
}
