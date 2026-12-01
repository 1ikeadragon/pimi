/**
 * `value` rounded to `digits` significant digits for display, without losing integer digits
 * (1234567 stays 1234567, not 1234600) and never as `-0`.
 */
export function displayNumber(value: number, digits: number): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded =
    Math.abs(value) >= 10 ** digits ? Math.round(value) : Number(value.toPrecision(digits));
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/** Confidence is gain divided by noise: `3.2x noise`. */
export function confidenceText(confidence: number | null): string {
  return confidence === null ? "n/a" : `${displayNumber(confidence, 3)}x noise`;
}
