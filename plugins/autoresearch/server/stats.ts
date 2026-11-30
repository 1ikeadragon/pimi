import type { RunConfig, Score } from "../shared/contracts.js";

export function scoreOf(values: number[]): Score {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const stdev =
    values.length < 2
      ? 0
      : Math.sqrt(
          values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1),
        );
  return { values, mean, stdev };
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
 * `noiseFactor` times the larger of the two standard deviations. Equal never promotes.
 */
export function compare(
  config: RunConfig,
  baseline: Score,
  incumbent: Score,
  candidate: Score,
): Comparison {
  const gain = signedGain(config.evaluator.direction, candidate, incumbent);
  const noise = Math.max(baseline.stdev, incumbent.stdev);
  return {
    gain,
    noise,
    confidence: noise > 0 ? gain / noise : null,
    promote: gain > config.minGain && gain > config.noiseFactor * noise,
  };
}
