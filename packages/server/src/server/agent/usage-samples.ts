import {
  MAX_AGENT_USAGE_SAMPLES,
  type AgentChatCache,
  type AgentUsage,
  type AgentUsageCounters,
} from "@pimi/protocol/agent-types";

const counters = [
  "inputTokens",
  "cachedInputTokens",
  "cacheWriteInputTokens",
  "outputTokens",
  "reasoningOutputTokens",
  "reportedTotalTokens",
  "totalCostUsd",
] as const satisfies readonly (keyof AgentUsageCounters)[];

function count(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * The chat's cache reads out of its prompt tokens. A session report already covers the whole chat,
 * so it replaces the figure. A turn report covers one turn, so it is added once, when the turn
 * ends. A request report covers one model call and is not summed: providers resend it.
 */
function chatCache(
  previous: AgentChatCache | undefined,
  report: AgentUsage,
  turnEnded: boolean,
): AgentChatCache | undefined {
  if (report.cachedInputTokens === undefined) return previous;
  const readTokens = count(report.cachedInputTokens);
  const promptTokens = count(report.inputTokens) + readTokens + count(report.cacheWriteInputTokens);
  if (report.reportScope === "session") return { readTokens, promptTokens };
  if (report.reportScope !== "turn" || !turnEnded) return previous;
  return {
    readTokens: (previous?.readTokens ?? 0) + readTokens,
    promptTokens: (previous?.promptTokens ?? 0) + promptTokens,
  };
}

export function withRecordedUsage(
  previous: AgentUsage | undefined,
  next: AgentUsage,
  report: AgentUsage,
  turnEnded = false,
): AgentUsage {
  const cache = chatCache(previous?.chatCache, report, turnEnded);
  if (cache) next = { ...next, chatCache: cache };
  const samples = previous?.recentSamples ?? [];
  const sample: AgentUsageCounters = {};
  for (const field of counters) {
    const value = report[field];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) sample[field] = value;
  }
  const last = samples.at(-1);
  const changed =
    Object.keys(sample).length > 0 && counters.some((field) => sample[field] !== last?.[field]);
  const recentSamples = changed
    ? [
        ...samples.slice(-(MAX_AGENT_USAGE_SAMPLES - 1)),
        { ...sample, capturedAt: new Date().toISOString() },
      ]
    : samples;
  return recentSamples.length ? { ...next, recentSamples } : next;
}
