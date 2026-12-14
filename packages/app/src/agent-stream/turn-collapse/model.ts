import { isTurnBoundary, isTurnTrigger } from "../turn-membership";
import {
  getStreamItemMessageId,
  type StreamItem,
  type ThoughtItem,
  type ToolCallItem,
} from "@/types/stream";
import {
  summarizeToolCalls,
  summarizeWork,
  type OverviewSummary,
  type WorkTotals,
} from "@/tool-calls/detail-level/overview/model";
import { readPimiDelegationToolCall } from "@/utils/pimi-delegation";
import { isPimiActionTool, isPimiPermissionResponseTool } from "@pimi/protocol/pimi-task";
import { resolvePimiToolLeaf } from "@pimi/protocol/pimi-tool-presentation/index";

export interface TurnSummary {
  tools: OverviewSummary;
  work: WorkTotals;
}

export interface CollapsedTurn {
  /** The input or first loaded row that carries the turn's summary line. */
  hostId: string;
  expanded: boolean;
  summary: TurnSummary;
}

export interface TurnCollapse {
  tail: StreamItem[];
  turnsByHostId: ReadonlyMap<string, CollapsedTurn>;
  /** Rows of expanded turns, which render inside the turn's indent rail. */
  nestedItemIds: ReadonlySet<string>;
  /** The turn a folded message belongs to, for surfaces that must reveal it. */
  hostIdByFoldedMessageId: ReadonlyMap<string, string>;
  /** Mounted rows replaced by a closed turn's host, for preserving the reading position. */
  hostIdByHiddenRowId: ReadonlyMap<string, string>;
  /**
   * Hosts whose summary line appeared, changed or went away since `previousTurnsByHostId`. A
   * history row renders again only when its item changes, so these rows are revised.
   */
  updatedHostIds: ReadonlySet<string>;
}

export interface CollapseTurnsInput {
  tail: StreamItem[];
  /** The latest turn is still producing output, so it stays unfolded. */
  isLatestTurnOpen: boolean;
  expandedHostIds: ReadonlySet<string>;
  /** The calls a tool-call group row stands for; undefined for a single call. */
  getGroupedCalls: (itemId: string) => readonly (ToolCallItem | ThoughtItem)[] | undefined;
  /** The previous fold of the same history, the baseline for `updatedHostIds`. */
  previousTurnsByHostId: ReadonlyMap<string, CollapsedTurn>;
}

const EMPTY_TURNS: ReadonlyMap<string, CollapsedTurn> = new Map();
const EMPTY_IDS: ReadonlySet<string> = new Set();
const EMPTY_HOSTS: ReadonlyMap<string, string> = new Map();

function summarizeTurn(
  items: readonly StreamItem[],
  getGroupedCalls: CollapseTurnsInput["getGroupedCalls"],
): TurnSummary {
  const calls: (ToolCallItem | ThoughtItem)[] = [];
  for (const item of items) {
    if ((item.kind === "tool_call" || item.kind === "thought") && !staysVisibleWhenCollapsed(item))
      calls.push(...(getGroupedCalls(item.id) ?? [item]));
  }
  return { tools: summarizeToolCalls(calls), work: summarizeWork(calls) };
}

function hasWork(summary: TurnSummary): boolean {
  const { pimiActions, thoughtCount: _thoughtCount, ...counts } = summary.tools;
  return Object.keys(pimiActions).length > 0 || Object.values(counts).some((count) => count > 0);
}

function isSameTurn(a: CollapsedTurn, b: CollapsedTurn): boolean {
  const { pimiActions: actionsA, ...countsA } = a.summary.tools;
  const { pimiActions: actionsB, ...countsB } = b.summary.tools;
  return (
    a.expanded === b.expanded &&
    a.summary.work.steps === b.summary.work.steps &&
    a.summary.work.failed === b.summary.work.failed &&
    a.summary.work.diffStat?.additions === b.summary.work.diffStat?.additions &&
    a.summary.work.diffStat?.deletions === b.summary.work.diffStat?.deletions &&
    hasSameCounts(countsA, countsB) &&
    hasSameCounts(actionsA, actionsB)
  );
}

function hasSameCounts(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function findUpdatedHosts(
  previous: ReadonlyMap<string, CollapsedTurn>,
  next: ReadonlyMap<string, CollapsedTurn>,
): ReadonlySet<string> {
  const updated = new Set<string>();
  for (const [hostId, turn] of next) {
    const before = previous.get(hostId);
    if (!before || !isSameTurn(before, turn)) updated.add(hostId);
  }
  for (const hostId of previous.keys()) {
    if (!next.has(hostId)) updated.add(hostId);
  }
  return updated.size === 0 ? EMPTY_IDS : updated;
}

function staysVisibleWhenCollapsed(item: StreamItem): boolean {
  return (
    isTurnTrigger(item) ||
    item.kind === "compaction" ||
    // The agent's plan outlines the turn; it stays up with its final state.
    item.kind === "todo_list" ||
    // The pictures are the result; the calls that made them fold, they do not.
    item.kind === "assistant_images" ||
    // Another agent decided for this one; that must not fold away with the turn's own work.
    (item.kind === "notification" && item.permissionResolution !== undefined) ||
    // Provider switch seams and handoff delivery notes mark thread transitions, not turn steps.
    (item.kind === "notification" &&
      (item.providerSwitch !== undefined || item.handoff !== undefined)) ||
    // The daemon's offer to review what the turn changed is the turn's outcome, not its work.
    (item.kind === "notification" && item.reviewSuggestion !== undefined) ||
    (item.kind === "tool_call" &&
      item.payload.source === "agent" &&
      item.payload.data.status === "completed" &&
      (isPimiActionTool(
        resolvePimiToolLeaf(item.payload.data.name, item.payload.data.detail) ??
          item.payload.data.name,
      ) ||
        // The other half of a permission note: this agent decided for another one.
        isPimiPermissionResponseTool(item.payload.data.name) ||
        readPimiDelegationToolCall(item.payload.data) !== null))
  );
}

function isAssistantReply(item: StreamItem): boolean {
  return (
    item.kind === "assistant_message" ||
    (item.kind === "plugin" && item.sourceKind === "assistant_message")
  );
}

function findLastReplyIndex(tail: StreamItem[], start: number, end: number): number {
  for (let index = end - 1; index >= start; index -= 1) {
    const item = tail[index]!;
    if (!isAssistantReply(item)) continue;
    const messageId = getStreamItemMessageId(item);
    // A transformer can split one reply into several cards; keep the whole reply visible.
    while (index > start) {
      const previous = tail[index - 1]!;
      if (!isAssistantReply(previous) || getStreamItemMessageId(previous) !== messageId) break;
      index -= 1;
    }
    return index;
  }
  return -1;
}

/**
 * Folds each answered turn into its user message: everything the agent did before its last
 * message collapses into one summary line, and that message stays in the chat. A turn folds
 * only once it is complete, its user message is loaded, and it sent messages or called tools
 * before its reply. Reasoning is revealed only when the turn opens.
 */
export function collapseTurns(input: CollapseTurnsInput): TurnCollapse {
  const { tail } = input;
  const output: StreamItem[] = [];
  const turnsByHostId = new Map<string, CollapsedTurn>();
  const nestedItemIds = new Set<string>();
  const hostIdByFoldedMessageId = new Map<string, string>();
  const hostIdByHiddenRowId = new Map<string, string>();

  let runStart = 0;
  const flushRun = (runEnd: number) => {
    const host = tail[runStart - 1];
    const isClosed = runEnd < tail.length || !input.isLatestTurnOpen;
    const replyIndex = findLastReplyIndex(tail, runStart, runEnd);
    if (
      !host ||
      (host.kind !== "user_message" && host.kind !== "tool_call") ||
      !isClosed ||
      replyIndex <= runStart
    ) {
      output.push(...tail.slice(runStart, runEnd));
      return;
    }
    const folded = tail.slice(runStart, replyIndex);
    const summary = summarizeTurn(folded, input.getGroupedCalls);
    if (!hasWork(summary) && !folded.some(isAssistantReply)) {
      output.push(...tail.slice(runStart, runEnd));
      return;
    }
    const expanded = input.expandedHostIds.has(host.id);
    turnsByHostId.set(host.id, { hostId: host.id, expanded, summary });
    const revealed = expanded
      ? folded.flatMap<StreamItem>((item) =>
          item.kind === "tool_call" || item.kind === "thought"
            ? [...(input.getGroupedCalls(item.id) ?? [item])]
            : [item],
        )
      : folded;
    for (const item of revealed) {
      if (staysVisibleWhenCollapsed(item)) continue;
      hostIdByFoldedMessageId.set(getStreamItemMessageId(item), host.id);
      if (expanded) nestedItemIds.add(item.id);
      else hostIdByHiddenRowId.set(item.id, host.id);
    }
    output.push(
      ...(expanded ? revealed : folded.filter((item) => staysVisibleWhenCollapsed(item))),
    );
    output.push(...tail.slice(replyIndex, runEnd));
  };

  for (let index = 0; index < tail.length; index += 1) {
    if (
      !(index === 0 && isTurnTrigger(tail[index]!)) &&
      !isTurnBoundary(tail[index - 1] ?? null, tail[index] ?? null)
    )
      continue;
    flushRun(index);
    output.push(tail[index]!);
    runStart = index + 1;
  }
  flushRun(tail.length);

  const updatedHostIds = findUpdatedHosts(input.previousTurnsByHostId, turnsByHostId);
  if (turnsByHostId.size === 0) {
    return {
      tail,
      turnsByHostId: EMPTY_TURNS,
      nestedItemIds: EMPTY_IDS,
      hostIdByFoldedMessageId: EMPTY_HOSTS,
      hostIdByHiddenRowId: EMPTY_HOSTS,
      updatedHostIds,
    };
  }
  return {
    tail:
      output.length === tail.length && output.every((item, index) => item === tail[index])
        ? tail
        : output,
    turnsByHostId,
    nestedItemIds,
    hostIdByFoldedMessageId,
    hostIdByHiddenRowId,
    updatedHostIds,
  };
}
