import { getPimiToolActionLabel } from "@pimi/protocol/pimi-tool-presentation/index";
import { isTurnTrigger } from "@/agent-stream/turn-membership";

import { toolCallDiffStat } from "@/tool-calls/presentation";
import { describeToolCall, type GroupableItem, type ToolCallRun } from "../grouping";

const DIRECT_SEARCH_TOOL_SUFFIX_PATTERN = /(?:^|[_.:/])(?:web_search|llm_context)$/;

export interface OverviewSummary {
  thoughtCount: number;
  editedFileCount: number;
  commandCount: number;
  readFileCount: number;
  searchCount: number;
  otherToolCount: number;
  pimiActions: Record<string, number>;
}

export interface OverviewToolCallGroup {
  mode: "overview";
  run: ToolCallRun;
  summary: OverviewSummary;
  isLoading: boolean;
}

function isSearchCall(name: string): boolean {
  return DIRECT_SEARCH_TOOL_SUFFIX_PATTERN.test(name);
}

/** Counts tool calls by what they did, for any summary of a stretch of agent work. */
export function summarizeToolCalls(calls: readonly GroupableItem[]): OverviewSummary {
  const editedFiles = new Set<string>();
  const readFiles = new Set<string>();
  let thoughtCount = 0;
  let commandCount = 0;
  let searchCount = 0;
  let otherToolCount = 0;
  const pimiActions: Record<string, number> = {};

  for (const call of calls) {
    if (call.kind === "thought") {
      thoughtCount += 1;
      continue;
    }
    if (isTurnTrigger(call)) continue;
    const descriptor = describeToolCall(call);
    const normalizedName = descriptor.name.trim().toLowerCase();
    const action = getPimiToolActionLabel(descriptor.name);
    if (action) {
      pimiActions[action] = (pimiActions[action] ?? 0) + 1;
    } else if (descriptor.detail.type === "edit" || descriptor.detail.type === "write") {
      editedFiles.add(descriptor.detail.filePath);
    } else if (descriptor.detail.type === "shell") {
      commandCount += 1;
    } else if (descriptor.detail.type === "read") {
      readFiles.add(descriptor.detail.filePath);
    } else if (descriptor.detail.type === "search" || isSearchCall(normalizedName)) {
      searchCount += 1;
    } else {
      otherToolCount += 1;
    }
  }

  return {
    thoughtCount,
    editedFileCount: editedFiles.size,
    commandCount,
    readFileCount: readFiles.size,
    searchCount,
    otherToolCount,
    pimiActions,
  };
}

export interface WorkTotals {
  /** Tool calls in the stretch; reasoning does not count as a step. */
  steps: number;
  /** Tool calls that failed, kept in the header even when a later step fixed them. */
  failed: number;
  /** Lines added and removed across every edit; absent when nothing was edited. */
  diffStat: { additions: number; deletions: number } | undefined;
}

// A call's diff is a line diff; totals recompute on every stream update, so each call is counted once.
const diffStatByCall = new WeakMap<object, { additions: number; deletions: number } | null>();

function callDiffStat(call: GroupableItem) {
  const cached = diffStatByCall.get(call);
  if (cached !== undefined) return cached;
  const descriptor = describeToolCall(call as Parameters<typeof describeToolCall>[0]);
  const stat = toolCallDiffStat(descriptor.detail, descriptor.metadata) ?? null;
  diffStatByCall.set(call, stat);
  return stat;
}

/** A failed call, or a command that ran and exited non-zero (the row shows "exit 1" in red). */
export function isFailedCall(call: GroupableItem): boolean {
  if (call.kind !== "tool_call") return false;
  const descriptor = describeToolCall(call);
  if (descriptor.status === "failed") return true;
  const { detail } = descriptor;
  return detail?.type === "shell" && typeof detail.exitCode === "number" && detail.exitCode !== 0;
}

/** How many steps a stretch of tool calls took and what it changed, for the work-log header. */
export function summarizeWork(calls: readonly GroupableItem[]): WorkTotals {
  let steps = 0;
  let failed = 0;
  let additions = 0;
  let deletions = 0;
  for (const call of calls) {
    if (call.kind === "thought" || isTurnTrigger(call)) continue;
    steps += 1;
    if (isFailedCall(call)) failed += 1;
    const stat = callDiffStat(call);
    if (stat) {
      additions += stat.additions;
      deletions += stat.deletions;
    }
  }
  return {
    steps,
    failed,
    diffStat: additions + deletions > 0 ? { additions, deletions } : undefined,
  };
}

export function buildOverviewGroup(run: ToolCallRun): OverviewToolCallGroup {
  const isLoading = run.calls.some((call) => {
    if (call.kind === "thought") return call.status !== "ready";
    const status = describeToolCall(call).status;
    return status === "running" || status === "executing";
  });
  return {
    mode: "overview",
    run,
    isLoading,
    summary: summarizeToolCalls(run.calls),
  };
}
