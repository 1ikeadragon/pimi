import type { RunState } from "../shared/contracts";

export interface PollSettings {
  url: string;
  stateField: string;
  metricField: string;
}

export interface PollResult {
  state: Exclude<RunState, "idle" | "error">;
  metric: number | null;
}

const STATES: Record<string, PollResult["state"]> = {
  running: "running",
  finished: "finished",
  failed: "failed",
};

/** One request. Throws a message that is safe to show; it never contains the token. */
export async function pollOnce(
  settings: PollSettings,
  token: string | undefined,
  signal: AbortSignal,
): Promise<PollResult> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15_000);
  const stop = () => timeout.abort();
  signal.addEventListener("abort", stop, { once: true });
  let body: unknown;
  try {
    const response = await fetch(settings.url, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      signal: timeout.signal,
    });
    if (!response.ok) throw new Error(`The URL answered ${response.status}`);
    body = await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
  if (typeof body !== "object" || body === null)
    throw new Error("The URL did not return an object");
  const fields = body as Record<string, unknown>;
  const rawState = fields[settings.stateField];
  const state = typeof rawState === "string" ? STATES[rawState.toLowerCase()] : undefined;
  if (!state) {
    throw new Error(`"${settings.stateField}" must be running, finished, or failed`);
  }
  const rawMetric = fields[settings.metricField];
  return {
    state,
    metric: typeof rawMetric === "number" && Number.isFinite(rawMetric) ? rawMetric : null,
  };
}
