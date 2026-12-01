import type { ModelRef, OpenCodeEvent, SessionInfo, TokenUsageInfo } from "@opencode/client";
import type { AgentStreamEvent } from "../../../agent-sdk-types.js";
import type { V2Api } from "./api.js";
import { usageFromV2 } from "./mapping.js";

interface UsageOptions {
  client(): V2Api;
  cwd: string;
  info(): SessionInfo;
  emit(event: AgentStreamEvent): void;
  reportError(error: unknown): void;
}

// A step is one model call, so its tokens are the context that call used.
function contextWindowUsedTokens(tokens: TokenUsageInfo) {
  return tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write;
}

function estimateTextTokens(text: string | undefined): number {
  if (!text) return 0;
  const trimmed = text.trim();
  return trimmed.length > 0 ? Math.ceil(trimmed.length / 4) : 0;
}

// After compaction, OpenCode replaces history with the summary plus any retained recent messages
// and does not report the full prompt (including system/tool overhead) until the next step. Use
// the summary's reported output tokens (plus any retained recent text) so the meter reflects the
// compacted context instead of dropping to empty / "No context data".
function postCompactionUsedTokens(
  data: Extract<OpenCodeEvent, { type: "session.compaction.ended" }>["data"],
): number | undefined {
  const outputTokens =
    typeof data.tokens?.output === "number" &&
    Number.isFinite(data.tokens.output) &&
    data.tokens.output > 0
      ? data.tokens.output
      : 0;
  const summaryTokens = outputTokens > 0 ? outputTokens : estimateTextTokens(data.text);
  const recentTokens = estimateTextTokens(data.recent);
  const total = summaryTokens + recentTokens;
  return total > 0 ? total : undefined;
}

export class SessionUsage {
  private readonly limits = new Map<string, Promise<number | undefined>>();
  private reports: Promise<void> = Promise.resolve();
  constructor(private readonly options: UsageOptions) {}
  observe(event: OpenCodeEvent) {
    let used: number | undefined;
    let eventModel: ModelRef | undefined;
    if (event.type === "session.step.ended") {
      used = contextWindowUsedTokens(event.data.tokens);
    } else if (event.type === "session.compaction.ended") {
      used = postCompactionUsedTokens(event.data);
      eventModel = event.data.model;
    } else {
      return;
    }
    // Reports stay in step order while a model's context limit is still being looked up.
    this.reports = this.reports
      .then(() => this.report(used, eventModel))
      .catch((error: unknown) => this.options.reportError(error));
  }
  private async report(used: number | undefined, eventModel?: ModelRef) {
    const model = eventModel ?? this.options.info().model;
    const contextWindowMaxTokens = model ? await this.contextLimit(model) : undefined;
    this.options.emit({
      type: "usage_updated",
      provider: "opencode",
      usage: {
        ...usageFromV2(this.options.info()),
        // Present even when undefined, so the manager's merge drops the old size.
        contextWindowUsedTokens: used,
        ...(contextWindowMaxTokens === undefined ? {} : { contextWindowMaxTokens }),
      },
    });
  }
  private contextLimit(model: ModelRef) {
    const key = `${model.providerID}/${model.id}`;
    const cached = this.limits.get(key);
    if (cached) return cached;
    const limit = this.options
      .client()
      .model.list({ location: { directory: this.options.cwd } })
      .then(
        (catalog) =>
          catalog.data.find(
            (entry) => entry.providerID === model.providerID && entry.id === model.id,
          )?.limit.context,
      );
    this.limits.set(key, limit);
    limit.catch(() => this.limits.delete(key));
    return limit;
  }
}
