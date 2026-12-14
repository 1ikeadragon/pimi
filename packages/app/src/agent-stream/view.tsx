import { useChatRevealJump, useChatRevealRequest } from "@/chat-search/use-chat-reveal";
import { useIdeChatDensity } from "@/panels/ide-chat-density";
import { overridable } from "@/extension-points";
import { ChatFind, ChatFindExpansion } from "@/agent-stream/chat-find";
import { AssistantForkProviderScope } from "@/components/assistant-fork-menu";
import { AgentImageRefsGrid } from "@/components/agent-image-grid";
import { Button } from "@/components/ui/button";
import { resolveToolCallIcon } from "@/utils/tool-call-icon";
import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useTranslation } from "@/i18n/use-translation";
import { View, Text, Pressable, Platform, type StyleProp, type ViewStyle } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useMutation } from "@tanstack/react-query";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  REVEAL_MS,
  STEP_MS,
  claimRevealDelay,
  stepExiting,
} from "@/agent-stream/work-panel/motion";
import { ChevronDown } from "lucide-react-native";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";
import {
  AssistantMessage,
  SpeakMessage,
  UserMessage,
  Notification,
  ToolCall,
  TodoListCard,
  CompactionMarker,
  MessageOuterSpacingProvider,
  type InlinePathTarget,
} from "@/components/message";
import { PlanCard } from "@/components/plan-card";
import { PimiDelegationCard } from "@/components/pimi-delegation-card";
import { readPimiDelegationToolCall } from "@/utils/pimi-delegation";
import { PimiCreatedTaskCard, readPimiCreatedTask } from "@/components/pimi-task-proposal-card";
import {
  PimiReviewSuggestionCard,
  PimiReviewSuggestionNotificationCard,
  readPimiReviewSuggestion,
} from "@/components/review-suggestion-card";
import { getDesktopHost } from "@/desktop/host";
import { isIdeModeAvailable, toHostPath, useOpenInIde } from "@/desktop/open-in-ide";
import { resolvePimiToolLeaf } from "@pimi/protocol/pimi-tool-presentation/index";
import {
  isPimiFlowRunTool,
  isPimiReviewSuggestionTool,
  isPimiTaskCreateTool,
} from "@pimi/protocol/pimi-task";
import { FlowRunCard, readFlowRunStart } from "@/flows/flow-run-card";
import { getStreamItemMessageId, type AgentToolCallData, type StreamItem } from "@/types/stream";
import type { PendingMessageSubmission } from "@/composer/submission/model";
import type { TurnPresentation } from "@/timeline/turn-liveness";
import type { PendingPermission } from "@/types/shared";
import type {
  AgentCapabilityFlags,
  AgentPermissionAction,
  AgentPermissionResponse,
  ToolCallDetail,
} from "@pimi/protocol/agent-types";
import type { AgentScreenAgent } from "@/hooks/use-agent-screen-state-machine";
import { useSessionStore } from "@/stores/session-store";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { resolveProviderLabel } from "@/utils/provider-definitions";
import { resolveWorkingStatus } from "./working-status";
import { useLiveRun } from "./use-live-run";
import { useRevealedText } from "@/hooks/use-revealed-text";
import { useFileExplorerActions } from "@/hooks/use-file-explorer-actions";
import { useLoadOlderAgentHistory } from "@/hooks/use-load-older-agent-history";
import { resolveContentMaxWidth, useSettings } from "@/hooks/use-settings";
import type { ToastApi } from "@/components/toast-host";
import { returnToTimelineTail } from "./timeline-tail-navigation";
import type { DaemonClient } from "@pimi/client/internal/daemon-client";
import { ToolCallDetailsContent } from "@/components/tool-call-details";
import { QuestionFormCard } from "@/components/question-form-card";
import {
  ToolCallExpansionContext,
  useAgentToolCallExpansion,
  useExpandedToolCallGroups,
} from "@/tool-calls/expansion-context";
import { ToolCallSheetProvider } from "@/components/tool-call-sheet";
import { createStreamPresentation } from "./presentation";
import { OverviewToolCallGroupView } from "@/tool-calls/detail-level/overview/view";
import { LiveSteps, LIVE_WINDOW } from "@/agent-stream/work-panel/live-steps";
import type { GroupableItem } from "@/tool-calls/detail-level/grouping";
import { GrowIn } from "@/agent-stream/work-panel/grow-in";
import { WorkPanel, type PanelPosition } from "@/agent-stream/work-panel/panel";
import { TurnSummaryLine } from "./turn-collapse/summary-line";
import { type AgentStreamRenderModel, buildAgentStreamRenderModel } from "./model";
import { resolveStreamRenderStrategy } from "./strategy-resolver";
import { type StreamSegmentRenderers, type StreamViewportHandle } from "./strategy";
import { renderStreamRow, type RenderStreamItem } from "./stream-row";
import { type NearBottom, useIsNearBottom, useNearBottom } from "./near-bottom";
import { ChatOutlineRail } from "@/agent-stream/chat-outline/rail";
import { useChatOutline } from "@/agent-stream/chat-outline/use-chat-outline";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planTimelineTailFetch } from "@/timeline/timeline-sync-plan";
import {
  CompletedTurnFooterRow,
  TurnFooter,
  TURN_FOOTER_BOTTOM_SPACING,
  type AssistantTurnForkHandler,
  type InFlightTurnForkHandler,
  type TurnContentStrategy,
} from "./turn-footer";
import { resolveBottomOverlayTailInset } from "./bottom-overlay-inset";
import { layoutStream, type StreamLayoutItem } from "./layout";
import {
  type BottomAnchorLocalRequest,
  type BottomAnchorRouteRequest,
} from "./bottom-anchor-controller";
import { createAssistantImageOccurrenceKey } from "@/assistant-image/acquisition-cache";
import { AssistantSelectionCopySurface } from "@/assistant-selection-copy/surface";
import { AssistantFileLinkResolverProvider, createInlinePathOpener } from "@/assistant-file-links";
import { useOpenOutsideWorkspaceFolder } from "@/workspace/open-in-file-manager/outside-folder";
import {
  createWorkspaceFileTabTarget,
  type WorkspaceFileLocation,
  type OpenFileDisposition,
  type WorkspaceFileOpenRequest,
} from "@/workspace/file-open";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useForkAgent } from "@/hooks/use-fork-agent";
import { HandoffNote, ProviderSwitchMarker } from "@/components/provider-switch-marker";
import { PermissionResolutionNote } from "@/components/permission-resolution-note";
import { isWeb } from "@/constants/platform";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { cardStyles } from "@/styles/card";
import { recordRenderProfileReasons } from "@/utils/render-profiler";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { reportMountedRows } from "@/utils/memory-probe";
import { useResidentWindowFollow } from "./use-resident-window-follow";
import { setReaderNewestVisibleSeq } from "@/timeline/reader-follow";
import { useStreamHistoryWindow } from "./use-stream-history-window";
import { PluginTimelineItemView, useInstalledTimelineTransform } from "@/plugins/timeline";

function renderLiveAuxiliaryNode(input: {
  pendingPermissions: ReactNode;
  turnFooter: ReactNode;
  bottomOverlayInset: number;
}): ReactNode {
  if (!input.pendingPermissions && !input.turnFooter && input.bottomOverlayInset === 0) {
    return null;
  }
  return (
    <>
      {input.turnFooter}
      {input.pendingPermissions ? (
        <View style={stylesheet.contentWrapper}>
          <View style={stylesheet.listHeaderContent}>{input.pendingPermissions}</View>
        </View>
      ) : null}
      {input.bottomOverlayInset > 0 ? (
        <BottomOverlayInset height={input.bottomOverlayInset} />
      ) : null}
    </>
  );
}

function BottomOverlayInset({ height }: { height: number }) {
  const style = useMemo(() => ({ height }), [height]);
  return <View style={style} />;
}

function renderPendingPermissionsNode(input: {
  pendingPermissions: PendingPermission[];
  client: DaemonClient | null;
}): ReactNode {
  if (input.pendingPermissions.length === 0) {
    return null;
  }
  return (
    <View style={stylesheet.permissionsContainer}>
      {input.pendingPermissions.map((permission) => (
        <PermissionRequestCard key={permission.key} permission={permission} client={input.client} />
      ))}
    </View>
  );
}

/**
 * Where a row sits in an opened turn: its summary line's row, a row inside the turn, or the
 * turn's last row. The rail runs through the gaps between them so the turn reads as one block.
 */
type TurnIndent = "none" | "openedHost" | PanelPosition;

function renderStreamItemWithTurnFooter(input: {
  content: ReactNode;
  layoutItem: StreamLayoutItem;
  turnIndent: TurnIndent;
  strategy: TurnContentStrategy;
  onForkAssistantTurn?: AssistantTurnForkHandler;
}): ReactNode {
  if (!input.content) {
    return null;
  }

  const footerHost = input.layoutItem.completedFooter;
  const footer = footerHost ? (
    <CompletedTurnFooterRow
      strategy={input.strategy}
      items={footerHost.items}
      timing={footerHost.timing}
      startIndex={footerHost.startIndex}
      onForkAssistantTurn={input.onForkAssistantTurn}
    />
  ) : null;
  const content = (
    <StreamItemWrapper gapBelow={input.layoutItem.gapBelow} turnIndent={input.turnIndent}>
      {input.content}
    </StreamItemWrapper>
  );

  if (input.layoutItem.frameOrder === "footer-then-content") {
    return (
      <>
        {footer}
        {content}
      </>
    );
  }

  return (
    <>
      {content}
      {footer}
    </>
  );
}

function renderListEmptyComponent(input: {
  renderModel: AgentStreamRenderModel;
  emptyStateStyle: StyleProp<ViewStyle>;
  emptyText: string;
}): ReactNode {
  if (
    input.renderModel.boundary.hasVirtualizedHistory ||
    input.renderModel.boundary.hasMountedHistory ||
    input.renderModel.boundary.hasLiveHead ||
    input.renderModel.auxiliary.pendingPermissions ||
    input.renderModel.auxiliary.turnFooter
  ) {
    return null;
  }

  return (
    <View style={input.emptyStateStyle}>
      <Text style={stylesheet.emptyStateText}>{input.emptyText}</Text>
    </View>
  );
}

export interface AgentStreamViewHandle {
  scrollToBottom(reason?: BottomAnchorLocalRequest["reason"]): void;
  prepareForViewportChange(): void;
}

export interface AgentStreamViewProps {
  agentId: string;
  serverId?: string;
  context: AgentScreenAgent;
  streamItems: StreamItem[];
  streamHead?: StreamItem[];
  pendingPermissions: Map<string, PendingPermission>;
  pendingMessageSubmissions?: readonly PendingMessageSubmission[];
  turnPresentation: TurnPresentation;
  routeBottomAnchorRequest?: BottomAnchorRouteRequest | null;
  isAuthoritativeHistoryReady?: boolean;
  /** Tail space required by a transparent overlay rendered at the bottom edge. */
  bottomOverlayTailClearance?: number;
  /** Bottom offset required for controls floating above that overlay. */
  bottomOverlayControlClearance?: number;
  toast?: ToastApi | null;
  onOpenWorkspaceFile?: (request: WorkspaceFileOpenRequest) => void;
  readOnly?: boolean;
  /**
   * The agent whose image store holds this stream's images. Defaults to `agentId`; a provider
   * subagent's stream id is not an agent, and its images live in the parent agent's store.
   */
  imageAgentId?: string;
  annotationsEnabled?: boolean;
  historyPagination?: {
    hasOlder: boolean;
    isLoadingOlder: boolean;
    progressKey: string | null;
    onLoadOlder: () => boolean | Promise<boolean>;
  };
}

function renderPimiAction(input: {
  data: AgentToolCallData;
  serverId: string | undefined;
  agentId: string;
  imageAgentId: string;
}) {
  const { data, serverId, agentId, imageAgentId } = input;
  if (data.status !== "completed" || data.error || data.detail.type !== "unknown") return null;
  // A tool run through call_pimi_tool names the real tool in its input.
  const tool = resolvePimiToolLeaf(data.name, data.detail) ?? data.name;
  // A provider subagent's stream id is not an agent; the tool records its parent as the source.
  const matches = (source: { serverId: string; agentId: string }) =>
    source.serverId === serverId && (source.agentId === agentId || source.agentId === imageAgentId);
  if (isPimiTaskCreateTool(tool)) {
    if (!serverId) return null;
    const result = readPimiCreatedTask(data.detail.output);
    if (result) return <PimiCreatedTaskCard result={result} serverId={serverId} />;
  } else if (isPimiFlowRunTool(tool)) {
    if (!serverId) return null;
    const started = readFlowRunStart(data.detail.output);
    if (started) return <FlowRunCard runId={started.runId} serverId={serverId} />;
  } else if (isPimiReviewSuggestionTool(tool)) {
    const suggestion = readPimiReviewSuggestion(data.detail.output);
    if (suggestion && matches(suggestion.source))
      return <PimiReviewSuggestionCard suggestion={suggestion} />;
  }
  return null;
}

const AGENT_CAPABILITY_FLAG_KEYS: (keyof AgentCapabilityFlags)[] = [
  "supportsStreaming",
  "supportsSessionPersistence",
  "supportsDynamicModes",
  "supportsMcpServers",
  "supportsReasoningStream",
  "supportsToolInvocations",
  "supportsRewindConversation",
  "supportsRewindFiles",
  "supportsRewindBoth",
];

const EMPTY_STREAM_HEAD: StreamItem[] = [];

function useRetainedValue<T>(value: T, active: boolean): T {
  const retainedRef = useRef(value);
  if (active) {
    retainedRef.current = value;
  }
  return active ? value : retainedRef.current;
}
const EMPTY_PENDING_MESSAGE_SUBMISSIONS: readonly PendingMessageSubmission[] = [];
const GROUPED_TOOL_CALL_DETAIL_MAX_HEIGHT = 200;

function resolveBottomOverlayControlOffset(clearance: number | undefined): number {
  return Math.max(16, clearance ?? 0);
}

// Keep entry/exit animations off on Android due to RN dispatchDraw crashes
// tracked in react-native-reanimated#8422.
const shouldDisableEntryExitAnimations = Platform.OS === "android";
const scrollIndicatorFadeIn = shouldDisableEntryExitAnimations ? undefined : FadeIn.duration(200);
const scrollIndicatorFadeOut = shouldDisableEntryExitAnimations ? undefined : FadeOut.duration(200);

function ScrollToBottomButton({
  nearBottom,
  isTimelineDetached,
  bottomOffset,
  onPress,
}: {
  nearBottom: NearBottom;
  isTimelineDetached: boolean;
  bottomOffset: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const isIdeChat = useIdeChatDensity();
  const isNearBottom = useIsNearBottom(nearBottom);
  const containerStyle = useMemo(
    () => [stylesheet.scrollToBottomContainer, { bottom: bottomOffset }],
    [bottomOffset],
  );
  const buttonStyle = useMemo(
    () => [stylesheet.scrollToBottomButton, isIdeChat && stylesheet.scrollToBottomButtonIde],
    [isIdeChat],
  );
  if (isNearBottom && !isTimelineDetached) return null;
  return (
    <View style={containerStyle} pointerEvents="box-none">
      <Animated.View entering={scrollIndicatorFadeIn} exiting={scrollIndicatorFadeOut}>
        <Pressable
          style={buttonStyle}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={t("agentStream.scrollToBottom")}
          testID="scroll-to-bottom-button"
        >
          <ChevronDown size={isIdeChat ? 16 : 24} color={stylesheet.scrollToBottomIcon.color} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

// A row without a position (a plan card, a local row) shares its turn with the nearest earlier
// row that has one, and a trim only cuts at turn starts, so that row's seq protects it.
function seqAtOrBefore(rows: readonly StreamLayoutItem[], index: number): number | null {
  for (let cursor = index; cursor >= 0; cursor -= 1) {
    const seq = rows[cursor].item.timelineCursor?.seq;
    if (seq !== undefined) return seq;
  }
  return null;
}

function resolveNewestVisibleSeq(
  history: readonly StreamLayoutItem[],
  liveHead: readonly StreamLayoutItem[],
  rowId: string | null,
): number | null {
  if (rowId === null) return null;
  const liveHeadIndex = liveHead.findIndex((row) => row.item.id === rowId);
  if (liveHeadIndex >= 0) {
    return seqAtOrBefore(liveHead, liveHeadIndex) ?? seqAtOrBefore(history, history.length - 1);
  }
  const historyIndex = history.findIndex((row) => row.item.id === rowId);
  return historyIndex < 0 ? null : seqAtOrBefore(history, historyIndex);
}

const AgentStreamViewComponent = forwardRef<AgentStreamViewHandle, AgentStreamViewProps>(
  function AgentStreamView(
    {
      agentId,
      serverId,
      context,
      streamItems,
      streamHead: providedStreamHead,
      pendingPermissions,
      pendingMessageSubmissions = EMPTY_PENDING_MESSAGE_SUBMISSIONS,
      turnPresentation,
      routeBottomAnchorRequest = null,
      isAuthoritativeHistoryReady = true,
      bottomOverlayTailClearance = 0,
      bottomOverlayControlClearance,
      toast,
      onOpenWorkspaceFile,
      readOnly = false,
      imageAgentId = agentId,
      annotationsEnabled = false,
      historyPagination,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const autoExpandReasoning = useSettings((settings) => settings.autoExpandReasoning);
    const chatDisplay = useSettings((settings) => settings.chatDisplay);
    const chatOutlineEnabled = useSettings((settings) => settings.chatOutlineEnabled);
    const contentMaxWidth = useSettings(resolveContentMaxWidth);
    const viewportRef = useRef<StreamViewportHandle | null>(null);
    const pendingClientMessageIds = useMemo(
      () => new Set(pendingMessageSubmissions.map((submission) => submission.clientMessageId)),
      [pendingMessageSubmissions],
    );
    const isMobile = useIsCompactFormFactor();
    const streamRenderStrategy = useMemo(
      () =>
        resolveStreamRenderStrategy({
          platform: Platform.OS,
          isMobileBreakpoint: isMobile,
        }),
      [isMobile],
    );
    const nearBottom = useNearBottom(agentId);
    const followingEnd = useNearBottom(agentId);
    const [expandedInlineToolCallIds, setExpandedInlineToolCallIds] = useState<Set<string>>(
      new Set(),
    );
    const toolCallExpansion = useAgentToolCallExpansion(agentId);
    const expandedToolCallGroups = useExpandedToolCallGroups(toolCallExpansion);
    const [expandedTurnHostIds, setExpandedTurnHostIds] = useState<ReadonlySet<string>>(new Set());

    // Get serverId (fallback to agent's serverId if not provided)
    const resolvedServerId = serverId ?? context.serverId ?? "";
    const annotationTarget = useMemo(
      () => (annotationsEnabled && !readOnly ? { serverId: resolvedServerId, agentId } : undefined),
      [annotationsEnabled, readOnly, resolvedServerId, agentId],
    );
    const transformTimelineItem = useInstalledTimelineTransform(resolvedServerId);

    const client = useSessionStore((state) => state.sessions[resolvedServerId]?.client ?? null);
    const sessionStreamHead = useSessionStore((state) =>
      state.sessions[resolvedServerId]?.agentStreamHead?.get(agentId),
    );
    const streamHead = providedStreamHead ?? sessionStreamHead;
    const forkAgent = useForkAgent({ serverId: resolvedServerId, toast, readOnly });
    const forkProviderScope = useMemo(
      () =>
        !readOnly && context.workspaceId && context.provider && getDesktopHost()?.showPimiWorkspace
          ? { serverId: resolvedServerId, cwd: context.cwd, sourceProvider: context.provider }
          : null,
      [context.cwd, context.provider, context.workspaceId, readOnly, resolvedServerId],
    );
    const timelineEpoch = useSessionStore(
      (state) => state.sessions[resolvedServerId]?.agentTimelineCursor.get(agentId)?.epoch ?? null,
    );
    const isTimelineDetached = useSessionStore(
      (state) => state.sessions[resolvedServerId]?.agentTimelineHasNewer.get(agentId) === true,
    );

    const workspaceRoot = context.cwd?.trim() || "";
    const { revealDirectory } = useFileExplorerActions({
      serverId: resolvedServerId,
      workspaceId: context.workspaceId,
      workspaceRoot,
    });
    const agentHistoryPagination = useLoadOlderAgentHistory({
      serverId: resolvedServerId,
      agentId,
      toast,
    });
    const {
      isLoadingOlder: remoteIsLoadingOlder,
      hasOlder: remoteHasOlder,
      progressKey: remoteProgressKey,
      loadOlder: loadRemoteOlder,
    } = historyPagination
      ? {
          isLoadingOlder: historyPagination.isLoadingOlder,
          hasOlder: historyPagination.hasOlder,
          progressKey: historyPagination.progressKey,
          loadOlder: historyPagination.onLoadOlder,
        }
      : agentHistoryPagination;

    const isActive = useRetainedPanelActive();
    const openInIde = useOpenInIde();
    // A directory, or a file at a line, opens in IDE Mode in the chat that holds it, which may be
    // another worktree's chat. A path no chat holds, or a window without IDE Mode, opens the way
    // `fallback` does; a click never creates a chat.
    const openPathInIde = useStableEvent(
      (input: {
        path: string;
        lines?: Pick<WorkspaceFileLocation, "lineStart" | "lineEnd">;
        fallback: () => void;
      }) => {
        const hostPath = toHostPath(input.path, workspaceRoot);
        if (!hostPath || !isIdeModeAvailable()) {
          input.fallback();
          return;
        }
        openInIde(
          {
            serverId: resolvedServerId,
            path: hostPath,
            lineStart: input.lines?.lineStart,
            lineEnd: input.lines?.lineEnd,
            originWorkspaceId: context.workspaceId,
          },
          input.fallback,
        );
      },
    );
    const openFileInChat = useStableEvent(
      (location: WorkspaceFileLocation, disposition: OpenFileDisposition) => {
        if (onOpenWorkspaceFile) {
          onOpenWorkspaceFile({ location, disposition });
        } else if (context.workspaceId) {
          navigateToWorkspace({
            serverId: resolvedServerId,
            workspaceId: context.workspaceId,
            target: createWorkspaceFileTabTarget(location),
          });
        }
      },
    );
    const openInlineFile = useStableEvent(
      (location: WorkspaceFileLocation, disposition: OpenFileDisposition) => {
        if (location.lineStart === undefined) {
          openFileInChat(location, disposition);
          return;
        }
        openPathInIde({
          path: location.path,
          lines: location,
          fallback: () => openFileInChat(location, disposition),
        });
      },
    );
    const revealDirectoryInChat = useStableEvent((directoryPath: string) => {
      void revealDirectory(directoryPath);
      openExplorerSidebarView({
        isCompact: isMobile,
        workspaceKey: buildWorkspaceTabPersistenceKey({
          serverId: resolvedServerId,
          workspaceId: context.workspaceId ?? "",
        }),
        view: "files",
      });
    });
    const openInlineDirectory = useStableEvent((directoryPath: string) => {
      openPathInIde({
        path: directoryPath,
        fallback: () => revealDirectoryInChat(directoryPath),
      });
    });
    const openOutsideFolder = useOpenOutsideWorkspaceFolder(resolvedServerId);
    const openInlineOutsideDirectory = useStableEvent((directoryPath: string) => {
      openPathInIde({ path: directoryPath, fallback: () => openOutsideFolder(directoryPath) });
    });
    // The path menu's "Open in IDE" asks for IDE Mode, so a path no chat holds opens as a new chat.
    const handleInlinePathOpenInIde = useStableEvent((target: InlinePathTarget) => {
      const hostPath = toHostPath(target.path, workspaceRoot);
      if (!hostPath) return;
      openInIde({
        serverId: resolvedServerId,
        path: hostPath,
        lineStart: target.lineStart,
        lineEnd: target.lineEnd,
        originWorkspaceId: context.workspaceId,
        openNewChat: true,
      });
    });
    const inlinePathOpener = useMemo(
      () =>
        createInlinePathOpener({
          workspaceRoot,
          resolveRelativeFiles: true,
          client,
          openFile: openInlineFile,
          openDirectory: openInlineDirectory,
          openOutsideDirectory: openInlineOutsideDirectory,
        }),
      [workspaceRoot, client, openInlineFile, openInlineDirectory, openInlineOutsideDirectory],
    );
    useEffect(() => {
      if (!isActive) inlinePathOpener.cancel();
      return () => inlinePathOpener.cancel();
    }, [inlinePathOpener, isActive]);
    const handleInlinePathPress = useStableEvent(
      (target: InlinePathTarget, disposition: OpenFileDisposition) => {
        if (isActive) void inlinePathOpener.open(target, disposition);
      },
    );

    const handleToolCallOpenFile = useStableEvent((filePath: string) => {
      handleInlinePathPress({ raw: filePath, path: filePath }, "preferred");
    });

    const handleForkAssistantTurn: AssistantTurnForkHandler = useStableEvent(
      async ({ target, boundary }) => {
        await forkAgent({
          agentId,
          agent: context,
          workspaceId: context.workspaceId,
          target,
          boundary,
        });
      },
    );

    // The in-flight turn forks with no boundary at all: `selectForkContextRows`
    // projects the whole timeline when neither boundary field is given, so the
    // fork carries everything up to now, including the response still streaming
    // in front of the user.
    const handleForkInFlightTurn: InFlightTurnForkHandler = useStableEvent(async (target) => {
      await forkAgent({
        agentId,
        agent: context,
        workspaceId: context.workspaceId,
        target,
      });
    });

    // Freeze stream presentation while this tab slot is hidden to prevent offscreen
    // cell-window and turn-lifecycle renders from background agents.
    // When isActive flips back to true, the context change triggers a re-render and
    // the component reads the current (fresh) streamItems/streamHead from props.
    const effectiveStreamItems = useRetainedValue(streamItems, isActive);
    const effectiveStreamHead = useRetainedValue(streamHead, isActive);
    const effectiveTurnPresentation = useRetainedValue(turnPresentation, isActive);
    const isTurnActive = effectiveTurnPresentation.isActive;
    const lastTurnId = useMemo(() => {
      for (let i = effectiveStreamItems.length - 1; i >= 0; i -= 1) {
        const turnId = effectiveStreamItems[i]?.turnId;
        if (turnId) return turnId;
      }
      return undefined;
    }, [effectiveStreamItems]);
    // Computed once per stream, so every offer row can tell whether a newer one follows it.
    const lastReviewSuggestionId = useMemo(() => {
      const newestOffer = (items: readonly StreamItem[] | undefined) => {
        for (let i = (items?.length ?? 0) - 1; i >= 0; i -= 1) {
          const item = items?.[i];
          if (item?.kind === "notification" && item.reviewSuggestion) return item.id;
        }
        return undefined;
      };
      return newestOffer(effectiveStreamHead) ?? newestOffer(effectiveStreamItems);
    }, [effectiveStreamHead, effectiveStreamItems]);
    const lastProviderSwitchId = useMemo(() => {
      const newestSwitch = (items: readonly StreamItem[] | undefined) => {
        for (let i = (items?.length ?? 0) - 1; i >= 0; i -= 1) {
          const item = items?.[i];
          if (item?.kind === "notification" && item.providerSwitch) return item.id;
        }
        return undefined;
      };
      return newestSwitch(effectiveStreamHead) ?? newestSwitch(effectiveStreamItems);
    }, [effectiveStreamHead, effectiveStreamItems]);
    const presentStream = useMemo(() => createStreamPresentation(), []);
    const presentation = useMemo(
      () =>
        presentStream({
          tail: effectiveStreamItems,
          head: effectiveStreamHead ?? EMPTY_STREAM_HEAD,
          transform: transformTimelineItem,
          display: chatDisplay,
          autoExpandReasoning,
          expandedTurnHostIds,
          isTurnActive,
          activeTurnId: effectiveTurnPresentation.turnId,
        }),
      [
        presentStream,
        effectiveStreamItems,
        effectiveStreamHead,
        transformTimelineItem,
        chatDisplay,
        autoExpandReasoning,
        expandedTurnHostIds,
        isTurnActive,
        effectiveTurnPresentation.turnId,
      ],
    );
    const {
      start: historyWindowStart,
      hasLocalHistory,
      revealLoadedHistory,
      collapseToRecent,
      loadOlder,
    } = useStreamHistoryWindow({
      items: presentation.tail,
      loadRemoteOlder,
    });
    const isLoadingOlder = remoteIsLoadingOlder;
    const hasOlder = hasLocalHistory || remoteHasOlder;
    const progressKey = `${remoteProgressKey ?? "local"}:${historyWindowStart}`;

    const baseRenderModel = useMemo(() => {
      return buildAgentStreamRenderModel({
        isTurnActive,
        activeTurnStartedAt: effectiveTurnPresentation.startedAt,
        tail: presentation.tail,
        head: presentation.head,
        platform: isWeb ? "web" : "native",
        isMobileBreakpoint: isMobile,
        historyStart: historyWindowStart,
      });
    }, [
      isMobile,
      isTurnActive,
      presentation.head,
      presentation.tail,
      effectiveTurnPresentation.startedAt,
      historyWindowStart,
    ]);
    const mountedRowCount = baseRenderModel.history.length;
    useEffect(() => {
      reportMountedRows(agentId, {
        mountedRows: mountedRowCount,
        historyStart: historyWindowStart,
      });
      return () => reportMountedRows(agentId, null);
    }, [agentId, mountedRowCount, historyWindowStart]);
    const streamLayout = useMemo(
      () =>
        layoutStream({
          strategy: streamRenderStrategy,
          isTurnActive,
          history: baseRenderModel.history,
          liveHead: baseRenderModel.segments.liveHead,
          timingByItemId: baseRenderModel.turnTiming.byItemId,
        }),
      [
        baseRenderModel.history,
        baseRenderModel.segments.liveHead,
        baseRenderModel.turnTiming.byItemId,
        isTurnActive,
        streamRenderStrategy,
      ],
    );
    const handleTimelineHistoryLoadError = useCallback(() => {
      toast?.error(t("agentStream.historyLoadFailed"));
    }, [t, toast]);
    // Child transcripts bring their own pagination and are not session-store timelines.
    useResidentWindowFollow({
      // A retained hidden view reports a collapsed viewport as being at the bottom, so only the
      // active view drives window maintenance. On web, followOutput (not the 64px near-bottom
      // button threshold) gates oldest-end trims and history-window collapse so a small upward
      // scroll never tears down rows above a detached reader.
      enabled: historyPagination === undefined && isActive,
      serverId: resolvedServerId,
      agentId,
      nearBottom: followingEnd,
      collapseHistoryWindow: collapseToRecent,
      onForwardLoadError: handleTimelineHistoryLoadError,
    });
    // Chat find and the chat outline address messages, and an assistant message is a
    // group of block rows, so these hold message ids and never row ids. Only the head
    // changes per streamed delta, so the history set is keyed on mounted history alone.
    const mountedHistoryMessageIds = useMemo(
      () => new Set(baseRenderModel.history.map(getStreamItemMessageId)),
      [baseRenderModel.history],
    );
    const mountedMessageIds = useMemo(() => {
      const liveHeadMessageIds = new Set(
        baseRenderModel.segments.liveHead.map(getStreamItemMessageId),
      );
      return {
        has: (messageId: string) =>
          mountedHistoryMessageIds.has(messageId) || liveHeadMessageIds.has(messageId),
      };
    }, [baseRenderModel.segments.liveHead, mountedHistoryMessageIds]);
    // A search hit opened this chat: the outline's jump machinery loads and scrolls to its entry,
    // even when the user keeps the outline rail off.
    const revealRequest = useChatRevealRequest(resolvedServerId, agentId);
    const chatOutline = useChatOutline({
      agentId,
      serverId: resolvedServerId,
      timelineEpoch,
      tail: effectiveStreamItems,
      head: effectiveStreamHead,
      enabled: chatOutlineEnabled || revealRequest.tracking,
      viewportRef,
      onJumpError: handleTimelineHistoryLoadError,
      mountedHistoryMessageIds,
      revealLoadedMessage: revealLoadedHistory,
    });

    useChatRevealJump({
      serverId: resolvedServerId,
      agentId,
      request: revealRequest,
      timelineEpoch,
      jumpToSeq: chatOutline.jumpToPrompt,
    });

    useImperativeHandle(
      ref,
      () => ({
        scrollToBottom(reason = "jump-to-bottom") {
          viewportRef.current?.scrollToBottom(reason);
        },
        prepareForViewportChange() {
          viewportRef.current?.prepareForViewportChange();
        },
      }),
      [],
    );

    const scrollToBottom = useCallback(() => {
      if (!isTimelineDetached) {
        viewportRef.current?.scrollToBottom("jump-to-bottom");
        return;
      }
      void returnToTimelineTail({
        fetchTail: () =>
          getHostRuntimeStore().fetchAgentTimeline(resolvedServerId, agentId, {
            ...planTimelineTailFetch(),
          }),
        scrollToBottom: () => viewportRef.current?.scrollToBottom("jump-to-bottom"),
        onError: handleTimelineHistoryLoadError,
      });
    }, [agentId, handleTimelineHistoryLoadError, isTimelineDetached, resolvedServerId]);

    const setInlineDetailsExpanded = useCallback(
      (itemId: string, expanded: boolean) => {
        if (!streamRenderStrategy.shouldDisableParentScrollOnInlineDetailsExpansion()) {
          return;
        }
        setExpandedInlineToolCallIds((previous) => {
          const next = new Set(previous);
          if (expanded) {
            next.add(itemId);
          } else {
            next.delete(itemId);
          }
          return next;
        });
      },
      [streamRenderStrategy],
    );

    // The summary line holds its row around this; chat find opens a turn without a hold.
    const setTurnExpanded = useCallback((hostId: string, expanded: boolean) => {
      setExpandedTurnHostIds((previous) => {
        if (previous.has(hostId) === expanded) return previous;
        const next = new Set(previous);
        if (expanded) {
          next.add(hostId);
        } else {
          next.delete(hostId);
        }
        return next;
      });
    }, []);
    // Chat find reveals a match inside a collapsed turn by opening the turn first.
    const revealLoadedMessage = useStableEvent((messageId: string): boolean => {
      const hostId = presentation.turns.hostIdByFoldedMessageId.get(messageId);
      if (hostId && !expandedTurnHostIds.has(hostId)) {
        setTurnExpanded(hostId, true);
        return true;
      }
      return revealLoadedHistory(messageId);
    });
    // Read through stable events so a collapse rerun does not change the renderer identity;
    // rows whose turn state changed are revised through `historyRowRevision`.
    const getCollapsedTurn = useStableEvent((hostId: string) =>
      presentation.turns.turnsByHostId.get(hostId),
    );
    const getTurnIndent = useStableEvent((layoutItem: StreamLayoutItem): TurnIndent => {
      const { nestedItemIds } = presentation.turns;
      if (nestedItemIds.has(layoutItem.item.id)) {
        const { aboveItem, belowItem } = layoutItem;
        const hasAbove = aboveItem !== null && nestedItemIds.has(aboveItem.id);
        const hasBelow = belowItem !== null && nestedItemIds.has(belowItem.id);
        if (hasAbove) return hasBelow ? "middle" : "last";
        return hasBelow ? "first" : "only";
      }
      return getCollapsedTurn(layoutItem.item.id)?.expanded ? "openedHost" : "none";
    });

    const setToolCallGroupExpanded = toolCallExpansion.setGroupExpanded;

    const renderUserMessageItem = useCallback(
      (layoutItem: StreamLayoutItem, item: Extract<StreamItem, { kind: "user_message" }>) => {
        const collapsedTurn = getCollapsedTurn(item.id);
        const message = (
          <UserMessage
            serverId={resolvedServerId}
            agentId={agentId}
            messageId={item.messageId}
            itemId={item.id}
            message={item.text}
            sender={item.sender}
            images={item.images}
            attachments={item.attachments}
            sentImages={item.sentImages}
            timestamp={item.timestamp.getTime()}
            capabilities={context.capabilities}
            client={client}
            isFirstInGroup={layoutItem.isFirstInUserGroup}
            isLastInGroup={layoutItem.isLastInUserGroup}
            isPending={
              item.clientMessageId !== undefined &&
              pendingClientMessageIds.has(item.clientMessageId)
            }
          />
        );
        if (!collapsedTurn) {
          return message;
        }
        return (
          <>
            {message}
            <TurnSummaryLine turn={collapsedTurn} onExpandedChange={setTurnExpanded} />
          </>
        );
      },
      [
        context.capabilities,
        agentId,
        client,
        getCollapsedTurn,
        pendingClientMessageIds,
        resolvedServerId,
        setTurnExpanded,
      ],
    );

    const renderAssistantMessageItem = useCallback(
      (layoutItem: StreamLayoutItem, item: Extract<StreamItem, { kind: "assistant_message" }>) => {
        // The daemon reports its own failures as assistant text with this prefix (agent-manager.ts).
        if (item.text.startsWith(SYSTEM_ERROR_PREFIX)) {
          return (
            <Notification level="error" message={item.text.slice(SYSTEM_ERROR_PREFIX.length)} />
          );
        }
        return (
          <AssistantFileLinkResolverProvider
            client={client}
            serverId={resolvedServerId}
            workspaceRoot={workspaceRoot}
            onOpenWorkspaceFile={handleInlinePathPress}
            onOpenInIde={isIdeModeAvailable() ? handleInlinePathOpenInIde : undefined}
            toast={toast}
          >
            <ChatFindExpansion messageId={getStreamItemMessageId(item)}>
              {(renderFullContent) => (
                <AssistantMessage
                  itemId={item.id}
                  renderFullContent={renderFullContent}
                  occurrenceKey={createAssistantImageOccurrenceKey({ agentId, itemId: item.id })}
                  message={item.text}
                  timestamp={item.timestamp.getTime()}
                  workspaceRoot={workspaceRoot}
                  serverId={resolvedServerId}
                  client={client}
                  spacing={layoutItem.assistantSpacing}
                  phase={layoutItem.phase}
                />
              )}
            </ChatFindExpansion>
          </AssistantFileLinkResolverProvider>
        );
      },
      [
        agentId,
        client,
        handleInlinePathOpenInIde,
        handleInlinePathPress,
        resolvedServerId,
        toast,
        workspaceRoot,
      ],
    );

    const renderThoughtItem = useCallback(
      (layoutItem: StreamLayoutItem, item: Extract<StreamItem, { kind: "thought" }>) => {
        return (
          <ThoughtSlot
            itemId={item.id}
            onInlineDetailsExpandedChangeByItemId={setInlineDetailsExpanded}
            text={item.text}
            status={item.status}
            isLastInSequence={layoutItem.isLastInToolSequence}
            defaultExpanded={autoExpandReasoning}
          />
        );
      },
      [autoExpandReasoning, setInlineDetailsExpanded],
    );

    const renderSingleToolCallItem = useCallback(
      (
        item: Extract<StreamItem, { kind: "tool_call" }>,
        isLastInSequence: boolean,
        options: { maxDetailHeight?: number; standalone?: boolean } = {},
      ) => {
        const { payload } = item;

        if (payload.source === "agent") {
          const data = payload.data;

          const pimiAction = renderPimiAction({
            data,
            serverId: resolvedServerId,
            agentId,
            imageAgentId,
          });
          if (pimiAction) return pimiAction;

          if (
            data.name === "speak" &&
            data.detail.type === "unknown" &&
            typeof data.detail.input === "string" &&
            data.detail.input.trim()
          ) {
            return (
              <SpeakMessage message={data.detail.input} timestamp={item.timestamp.getTime()} />
            );
          }

          const toolRow = (
            <ToolCallSlot
              itemId={item.id}
              onInlineDetailsExpandedChangeByItemId={setInlineDetailsExpanded}
              toolName={data.name}
              error={data.error}
              status={data.status}
              detail={data.detail}
              timestamp={item.timestamp.getTime()}
              cwd={context.cwd}
              serverId={resolvedServerId}
              agentId={agentId}
              callId={data.callId}
              turnId={item.turnId}
              prefetchBody={item.turnId !== undefined && item.turnId === lastTurnId}
              metadata={data.metadata}
              agentMessage={data.agentMessage}
              isLastInSequence={isLastInSequence}
              onOpenFilePath={handleToolCallOpenFile}
              standalone={options.standalone}
              maxDetailHeight={options.maxDetailHeight}
            />
          );
          const delegation = readPimiDelegationToolCall(data);
          if (
            resolvedServerId &&
            delegation?.source.serverId === resolvedServerId &&
            delegation.source.agentId === agentId &&
            delegation.worker.id !== agentId
          ) {
            return <PimiDelegationCard delegation={delegation}>{toolRow}</PimiDelegationCard>;
          }
          return toolRow;
        }

        const data = payload.data;
        return (
          <ToolCallSlot
            itemId={item.id}
            onInlineDetailsExpandedChangeByItemId={setInlineDetailsExpanded}
            toolName={data.toolName}
            args={data.arguments}
            result={data.result}
            status={data.status}
            isLastInSequence={isLastInSequence}
            onOpenFilePath={handleToolCallOpenFile}
            standalone={options.standalone}
            maxDetailHeight={options.maxDetailHeight}
          />
        );
      },
      [
        agentId,
        imageAgentId,
        context.cwd,
        lastTurnId,
        resolvedServerId,
        setInlineDetailsExpanded,
        handleToolCallOpenFile,
      ],
    );

    // Read through a stable event so live group updates do not change the renderer identity
    // every tick; history hosts whose group changed are revised through `historyRowRevision`.
    const getToolCallGroup = useStableEvent((hostId: string) =>
      presentation.groupsByHostId.get(hostId),
    );
    // The per-call rows of an opened run: a group row and the working status line show the same.
    const renderRunCalls = useCallback(
      (calls: readonly GroupableItem[], standalone = calls.length === 1) =>
        calls.map((call, index) => (
          <React.Fragment key={call.id}>
            {call.kind === "thought" ? (
              // Reasoning is grouped only while Expand thinking is off, so an opened
              // group shows each thought as a closed row like any other call.
              <ThoughtSlot
                itemId={call.id}
                text={call.text}
                status={call.status}
                isLastInSequence={index === calls.length - 1}
                defaultExpanded={false}
                standalone={standalone}
                onInlineDetailsExpandedChangeByItemId={setInlineDetailsExpanded}
              />
            ) : (
              renderSingleToolCallItem(call, index === calls.length - 1, {
                maxDetailHeight: calls.length > 1 ? GROUPED_TOOL_CALL_DETAIL_MAX_HEIGHT : undefined,
                standalone,
              })
            )}
          </React.Fragment>
        )),
      [renderSingleToolCallItem, setInlineDetailsExpanded],
    );
    const renderToolCallItem = useCallback(
      (
        layoutItem: StreamLayoutItem,
        item: Extract<StreamItem, { kind: "tool_call" | "thought" }>,
      ) => {
        const group = getToolCallGroup(item.id);
        if (!group) {
          return item.kind === "thought"
            ? renderThoughtItem(layoutItem, item)
            : renderSingleToolCallItem(item, layoutItem.isLastInToolSequence);
        }
        const expanded = expandedToolCallGroups.has(group.run.id);
        return (
          <OverviewToolCallGroupView
            group={group}
            expanded={expanded}
            isLastInSequence={layoutItem.isLastInToolSequence}
            onExpandedChange={setToolCallGroupExpanded}
          >
            {expanded ? renderRunCalls(group.run.calls) : null}
          </OverviewToolCallGroupView>
        );
      },
      [
        expandedToolCallGroups,
        renderThoughtItem,
        renderRunCalls,
        getToolCallGroup,
        renderSingleToolCallItem,
        setToolCallGroupExpanded,
      ],
    );

    const renderStreamItemContent = useCallback(
      (item: StreamItem, layoutItem: StreamLayoutItem) => {
        switch (item.kind) {
          case "user_message":
            return renderUserMessageItem(layoutItem, item);

          case "assistant_message":
            return renderAssistantMessageItem(layoutItem, item);

          case "assistant_images":
            return <AgentImageRefsGrid client={client} agentId={imageAgentId} refs={item.images} />;

          case "thought":
            return renderToolCallItem(layoutItem, item);

          case "tool_call":
            return (
              <>
                {renderToolCallItem(layoutItem, item)}
                {getCollapsedTurn(item.id) ? (
                  <TurnSummaryLine
                    turn={getCollapsedTurn(item.id)!}
                    onExpandedChange={setTurnExpanded}
                  />
                ) : null}
              </>
            );

          case "notification":
            if (item.providerSwitch) {
              return (
                <ProviderSwitchMarker
                  marker={item.providerSwitch}
                  serverId={resolvedServerId}
                  agentId={agentId}
                  isLatest={item.id === lastProviderSwitchId}
                />
              );
            }
            if (item.handoff) {
              return <HandoffNote marker={item.handoff} />;
            }
            if (item.permissionResolution) {
              return (
                <PermissionResolutionNote
                  marker={item.permissionResolution}
                  serverId={resolvedServerId}
                />
              );
            }
            if (item.reviewSuggestion) {
              return (
                <PimiReviewSuggestionNotificationCard
                  marker={item.reviewSuggestion}
                  serverId={resolvedServerId}
                  superseded={item.id !== lastReviewSuggestionId}
                />
              );
            }
            return <Notification level={item.level} message={item.message} />;

          case "todo_list":
            return <TodoListCard items={item.items} />;

          case "compaction":
            return (
              <CompactionMarker
                status={item.status}
                trigger={item.trigger}
                preTokens={item.preTokens}
              />
            );

          case "plugin":
            return (
              <PluginTimelineItemView agentId={agentId} item={item} serverId={resolvedServerId} />
            );

          default:
            return null;
        }
      },
      [
        agentId,
        imageAgentId,
        client,
        renderUserMessageItem,
        renderAssistantMessageItem,
        renderToolCallItem,
        getCollapsedTurn,
        setTurnExpanded,
        resolvedServerId,
        lastProviderSwitchId,
        lastReviewSuggestionId,
      ],
    );

    const bottomTurnFooterHost = streamLayout.auxiliaryTurnFooter;

    const renderStreamItem = useCallback<RenderStreamItem>(
      (item, layoutItem) => {
        const content = renderStreamItemContent(item, layoutItem);
        return renderStreamItemWithTurnFooter({
          content,
          layoutItem,
          turnIndent: getTurnIndent(layoutItem),
          strategy: streamRenderStrategy,
          onForkAssistantTurn: readOnly ? undefined : handleForkAssistantTurn,
        });
      },
      [
        getTurnIndent,
        handleForkAssistantTurn,
        readOnly,
        renderStreamItemContent,
        streamRenderStrategy,
      ],
    );

    const pendingPermissionItems = useMemo(
      () => Array.from(pendingPermissions.values()).filter((perm) => perm.agentId === agentId),
      [pendingPermissions, agentId],
    );

    const pendingPermissionsNode = useMemo(
      () =>
        renderPendingPermissionsNode({
          pendingPermissions: pendingPermissionItems,
          client,
        }),
      [client, pendingPermissionItems],
    );
    const { entries: providerEntries } = useProvidersSnapshot(resolvedServerId, {
      cwd: context.cwd,
    });
    const providerLabel = resolveProviderLabel(context.provider ?? "", providerEntries);
    const isHandoffSummarising = useSessionStore((state) => {
      if (!agentId || !resolvedServerId) return false;
      const session = state.sessions[resolvedServerId];
      const agent = session?.agents?.get(agentId) ?? session?.agentDetails?.get(agentId);
      return agent?.handoffSummarising === true;
    });
    const {
      kind: workingKind,
      label: workingLabel,
      specific: workingSpecific,
      urgent: workingUrgent,
      modelWaitSince: workingModelWaitSince,
    } = useMemo(
      () =>
        resolveWorkingStatus({
          isCancelling: effectiveTurnPresentation.isCancelling,
          hasPendingPermission: pendingPermissionItems.length > 0,
          isHandoffSummarising,
          agentStatus: context.status,
          providerLabel,
          turnStartedAt: effectiveTurnPresentation.startedAt,
          awaitingModelSince: effectiveTurnPresentation.awaitingModelSince,
          latest: effectiveStreamHead?.at(-1) ?? effectiveStreamItems.at(-1),
          activeTurnId: effectiveTurnPresentation.turnId,
          cwd: context.cwd,
          t,
        }),
      [
        context.cwd,
        context.status,
        effectiveStreamHead,
        effectiveStreamItems,
        effectiveTurnPresentation.awaitingModelSince,
        effectiveTurnPresentation.isCancelling,
        effectiveTurnPresentation.startedAt,
        effectiveTurnPresentation.turnId,
        isHandoffSummarising,
        pendingPermissionItems.length,
        providerLabel,
        t,
      ],
    );
    const live = useLiveRun({
      run: presentation.liveRun,
      expandedGroups: expandedToolCallGroups,
      expansion: toolCallExpansion,
    });
    const { liveRun, liveExpanded, summary: liveSummary, toggle: toggleLiveSteps } = live;
    const awaitingApproval = useMemo(
      () => pendingPermissionItems.some((perm) => perm.request.kind !== "question"),
      [pendingPermissionItems],
    );
    const liveStepsNode = useMemo(
      () =>
        liveRun ? (
          <LiveSteps
            run={liveRun}
            showAll={liveExpanded}
            isCompact={isMobile}
            awaitingApproval={awaitingApproval}
            onClose={live.close}
            renderCalls={renderRunCalls}
          />
        ) : null,
      [live.close, isMobile, liveExpanded, liveRun, renderRunCalls, awaitingApproval],
    );
    const turnFooterStatus = useMemo(
      () => ({
        kind: workingKind,
        label: workingLabel,
        specific: workingSpecific,
        urgent: workingUrgent,
        modelWaitSince: workingModelWaitSince,
        stepCount: liveSummary.stepCount,
        failedCount: liveSummary.failedCount,
        canExpand: liveRun !== null,
        canShowAll: (liveRun?.calls.length ?? 0) > LIVE_WINDOW,
        expanded: liveExpanded,
        onToggleSteps: toggleLiveSteps,
      }),
      [
        liveExpanded,
        liveRun,
        liveSummary,
        toggleLiveSteps,
        workingKind,
        workingLabel,
        workingModelWaitSince,
        workingSpecific,
        workingUrgent,
      ],
    );
    const turnFooterNode = useMemo(
      () =>
        isTurnActive || bottomTurnFooterHost ? (
          <TurnFooter
            isRunning={isTurnActive}
            status={turnFooterStatus}
            liveSteps={liveStepsNode}
            inFlightTurnStartedAt={baseRenderModel.turnTiming.runningStartedAt}
            host={bottomTurnFooterHost}
            strategy={streamRenderStrategy}
            onForkAssistantTurn={readOnly ? undefined : handleForkAssistantTurn}
            onForkInFlightTurn={readOnly ? undefined : handleForkInFlightTurn}
          />
        ) : null,
      [
        handleForkAssistantTurn,
        handleForkInFlightTurn,
        readOnly,
        isTurnActive,
        turnFooterStatus,
        liveStepsNode,
        baseRenderModel.turnTiming.runningStartedAt,
        bottomTurnFooterHost,
        streamRenderStrategy,
      ],
    );
    const renderModel = useMemo<AgentStreamRenderModel>(() => {
      return {
        ...baseRenderModel,
        boundary: baseRenderModel.boundary,
        auxiliary: {
          pendingPermissions: pendingPermissionsNode,
          turnFooter: turnFooterNode,
        },
      };
    }, [baseRenderModel, pendingPermissionsNode, turnFooterNode]);

    const emptyStateStyle = useMemo(() => [stylesheet.emptyState, stylesheet.contentWrapper], []);
    const scrollToBottomOffset = resolveBottomOverlayControlOffset(bottomOverlayControlClearance);
    const listEmptyComponent = useMemo(
      () =>
        renderListEmptyComponent({
          renderModel,
          emptyStateStyle,
          emptyText: t("agentStream.empty"),
        }),
      [renderModel, emptyStateStyle, t],
    );

    const { boundary, auxiliary } = renderModel;

    const layoutHistoryItemById = useMemo(() => {
      const itemById = new Map<string, StreamLayoutItem>();
      for (const item of streamLayout.history) {
        itemById.set(item.item.id, item);
      }
      return itemById;
    }, [streamLayout.history]);

    const layoutLiveHeadItemById = useMemo(() => {
      const itemById = new Map<string, StreamLayoutItem>();
      for (const item of streamLayout.liveHead) {
        itemById.set(item.item.id, item);
      }
      return itemById;
    }, [streamLayout.liveHead]);

    const handleReadingPositionChange = useStableEvent((rowId: string | null) => {
      const row =
        rowId === null
          ? undefined
          : (layoutHistoryItemById.get(rowId) ?? layoutLiveHeadItemById.get(rowId));
      chatOutline.reportReadingPosition(row?.item.timelineCursor?.seq ?? null);
    });

    const handleNewestVisibleRowChange = useStableEvent((rowId: string | null) => {
      setReaderNewestVisibleSeq(
        resolvedServerId,
        agentId,
        resolveNewestVisibleSeq(streamLayout.history, streamLayout.liveHead, rowId),
      );
    });

    const renderHistoryRow = useCallback(
      (item: StreamItem) =>
        renderStreamRow({
          item,
          layoutItemById: layoutHistoryItemById,
          renderStreamItem,
          viewportRef,
        }),
      [layoutHistoryItemById, renderStreamItem],
    );

    const renderHistoryVirtualizedRow = useCallback<
      StreamSegmentRenderers["renderHistoryVirtualizedRow"]
    >((item) => renderHistoryRow(item), [renderHistoryRow]);
    const renderHistoryMountedRow = useCallback<StreamSegmentRenderers["renderHistoryMountedRow"]>(
      (item) => renderHistoryRow(item),
      [renderHistoryRow],
    );
    // useStableEvent keeps the function reference stable across flushes.
    // layoutLiveHeadItemById and renderStreamItem are read from the ref at call time,
    // so the live-head render always uses the latest layout without causing renderers
    // to be a new object on every text-chunk flush.
    const renderLiveHeadRow: StreamSegmentRenderers["renderLiveHeadRow"] = useStableEvent(
      (item: StreamItem) =>
        renderStreamRow({
          item,
          layoutItemById: layoutLiveHeadItemById,
          renderStreamItem,
          viewportRef,
        }),
    );
    const renderLiveAuxiliary = useCallback<StreamSegmentRenderers["renderLiveAuxiliary"]>(() => {
      const existingTailSpacing =
        auxiliary.turnFooter && !auxiliary.pendingPermissions ? TURN_FOOTER_BOTTOM_SPACING : 0;
      const bottomOverlayInset = resolveBottomOverlayTailInset({
        requiredTailClearance: bottomOverlayTailClearance,
        existingTailSpacing,
      });
      return renderLiveAuxiliaryNode({
        pendingPermissions: auxiliary.pendingPermissions,
        turnFooter: auxiliary.turnFooter,
        bottomOverlayInset,
      });
    }, [auxiliary.pendingPermissions, auxiliary.turnFooter, bottomOverlayTailClearance]);

    const renderers = useMemo<StreamSegmentRenderers>(
      () => ({
        renderHistoryVirtualizedRow,
        renderHistoryMountedRow,
        renderLiveHeadRow,
        renderLiveAuxiliary,
      }),
      [
        renderHistoryVirtualizedRow,
        renderHistoryMountedRow,
        renderLiveHeadRow,
        renderLiveAuxiliary,
      ],
    );

    const streamScrollEnabled =
      !streamRenderStrategy.shouldDisableParentScrollOnInlineDetailsExpansion() ||
      expandedInlineToolCallIds.size === 0;
    const { nestedItemIds, updatedHostIds: updatedTurnHostIds } = presentation.turns;
    const historyRowRevision = useMemo(
      () => ({
        contentById: {
          has: (id: string) =>
            presentation.historyGroupUpdatesByHostId.has(id) || updatedTurnHostIds.has(id),
        },
        displayStateById: {
          // An opened lone call also marks its future group open; that row stays unrevised
          // until a group actually forms there.
          has: (id: string) =>
            (expandedToolCallGroups.has(id) && getToolCallGroup(id) !== undefined) ||
            expandedTurnHostIds.has(id) ||
            nestedItemIds.has(id),
        },
        globalDisplayState: isMobile,
      }),
      [
        expandedToolCallGroups,
        getToolCallGroup,
        expandedTurnHostIds,
        isMobile,
        nestedItemIds,
        presentation.historyGroupUpdatesByHostId,
        updatedTurnHostIds,
      ],
    );

    // Going to an annotation's source scrolls the chat the way chat find does.
    const annotationNavigation = useMemo(
      () => ({ viewportRef, revealLoadedMessage, visibleMessageIds: mountedMessageIds }),
      [revealLoadedMessage, mountedMessageIds],
    );
    const findItems = useMemo(
      () => [...effectiveStreamItems, ...(effectiveStreamHead ?? [])],
      [effectiveStreamItems, effectiveStreamHead],
    );
    const isIdeChat = useIdeChatDensity();
    const surfaceStyle = useMemo(
      () => [stylesheet.container, isIdeChat && stylesheet.containerIde],
      [isIdeChat],
    );
    return (
      <ChatFind
        agentId={agentId}
        serverId={resolvedServerId}
        epoch={timelineEpoch}
        items={findItems}
        viewportRef={viewportRef}
        revealLoadedMessage={revealLoadedMessage}
        visibleMessageIds={mountedMessageIds}
      >
        <ToolCallSheetProvider>
          <AssistantSelectionCopySurface
            style={surfaceStyle}
            annotationTarget={annotationTarget}
            annotationNavigation={annotationNavigation}
          >
            <MessageOuterSpacingProvider disableOuterSpacing>
              <ToolCallExpansionContext.Provider value={toolCallExpansion}>
                <AssistantForkProviderScope.Provider value={forkProviderScope}>
                  {streamRenderStrategy.render({
                    readingRowReplacements: presentation.readingRowReplacements,
                    agentId,
                    segments: renderModel.segments,
                    historyRowRevision,
                    liveHeadRowRevision: expandedToolCallGroups,
                    boundary,
                    renderers,
                    listEmptyComponent,
                    viewportRef,
                    routeBottomAnchorRequest,
                    isAuthoritativeHistoryReady,
                    onNearBottomChange: nearBottom.set,
                    onFollowingEndChange: followingEnd.set,
                    onReadingPositionChange: handleReadingPositionChange,
                    onNewestVisibleRowChange: handleNewestVisibleRowChange,
                    onNearHistoryStart: loadOlder,
                    isLoadingOlderHistory: isLoadingOlder,
                    hasOlderHistory: hasOlder,
                    olderHistoryProgressKey: progressKey,
                    scrollEnabled: streamScrollEnabled,
                    listStyle: stylesheet.list,
                    baseListContentContainerStyle: stylesheet.listContentContainer,
                    forwardListContentContainerStyle: stylesheet.forwardListContentContainer,
                    contentMaxWidth,
                  })}
                </AssistantForkProviderScope.Provider>
              </ToolCallExpansionContext.Provider>
            </MessageOuterSpacingProvider>
            <ChatOutlineRail
              prompts={chatOutline.prompts}
              activePrompt={chatOutline.activePrompt}
              onJumpToPrompt={chatOutline.jumpToPrompt}
            />
            <ScrollToBottomButton
              nearBottom={nearBottom}
              isTimelineDetached={isTimelineDetached}
              bottomOffset={scrollToBottomOffset}
              onPress={scrollToBottom}
            />
          </AssistantSelectionCopySurface>
        </ToolCallSheetProvider>
      </ChatFind>
    );
  },
);

function agentCapabilityFlagsEqual(
  left: AgentCapabilityFlags | undefined,
  right: AgentCapabilityFlags | undefined,
): boolean {
  return AGENT_CAPABILITY_FLAG_KEYS.every((key) => left?.[key] === right?.[key]);
}

function collectAgentProjectPlacementDiffs(
  left: AgentScreenAgent["projectPlacement"],
  right: AgentScreenAgent["projectPlacement"],
): string[] {
  const reasons: string[] = [];
  if (left?.checkout?.cwd !== right?.checkout?.cwd) {
    reasons.push("agent.projectPlacement.checkout.cwd");
  }
  if (left?.checkout?.isGit !== right?.checkout?.isGit) {
    reasons.push("agent.projectPlacement.checkout.isGit");
  }
  if (left?.projectName !== right?.projectName) {
    reasons.push("agent.projectPlacement.projectName");
  }
  if (left?.projectKey !== right?.projectKey) {
    reasons.push("agent.projectPlacement.projectKey");
  }
  return reasons;
}

function collectAgentSetupDiffs(left: AgentScreenAgent, right: AgentScreenAgent): string[] {
  const reasons: string[] = [];
  if (left.provider !== right.provider) reasons.push("agent.provider");
  if (left.currentModeId !== right.currentModeId) reasons.push("agent.currentModeId");
  if (left.model !== right.model) reasons.push("agent.model");
  if (left.thinkingOptionId !== right.thinkingOptionId) {
    reasons.push("agent.thinkingOptionId");
  }
  if (left.runtimeInfo?.modeId !== right.runtimeInfo?.modeId) {
    reasons.push("agent.runtimeInfo.modeId");
  }
  if (left.runtimeInfo?.model !== right.runtimeInfo?.model) {
    reasons.push("agent.runtimeInfo.model");
  }
  if (left.runtimeInfo?.thinkingOptionId !== right.runtimeInfo?.thinkingOptionId) {
    reasons.push("agent.runtimeInfo.thinkingOptionId");
  }
  if (left.features !== right.features) reasons.push("agent.features");
  return reasons;
}

function collectAgentScreenAgentDiffs(left: AgentScreenAgent, right: AgentScreenAgent): string[] {
  const reasons: string[] = [];
  if (left.serverId !== right.serverId) reasons.push("agent.serverId");
  if (left.id !== right.id) reasons.push("agent.id");
  if (left.workspaceId !== right.workspaceId) reasons.push("agent.workspaceId");
  if (left.status !== right.status) reasons.push("agent.status");
  if (left.cwd !== right.cwd) reasons.push("agent.cwd");
  if (!agentCapabilityFlagsEqual(left.capabilities, right.capabilities)) {
    reasons.push("agent.capabilities");
  }
  if (left.lastError !== right.lastError) reasons.push("agent.lastError");
  reasons.push(...collectAgentSetupDiffs(left, right));
  reasons.push(...collectAgentProjectPlacementDiffs(left.projectPlacement, right.projectPlacement));
  return reasons;
}

function bottomAnchorRouteRequestsEqual(
  left: BottomAnchorRouteRequest | null | undefined,
  right: BottomAnchorRouteRequest | null | undefined,
): boolean {
  return (
    left?.agentId === right?.agentId &&
    left?.reason === right?.reason &&
    left?.requestKey === right?.requestKey
  );
}

function historyPaginationPropsEqual(
  left: AgentStreamViewProps["historyPagination"],
  right: AgentStreamViewProps["historyPagination"],
): boolean {
  return (
    left?.hasOlder === right?.hasOlder &&
    left?.isLoadingOlder === right?.isLoadingOlder &&
    left?.progressKey === right?.progressKey &&
    left?.onLoadOlder === right?.onLoadOlder
  );
}

function agentStreamViewPropsEqual(
  left: AgentStreamViewProps,
  right: AgentStreamViewProps,
): boolean {
  const reasons: string[] = [];
  if (left.agentId !== right.agentId) reasons.push("agentId");
  if (left.serverId !== right.serverId) reasons.push("serverId");
  if (left.imageAgentId !== right.imageAgentId) reasons.push("imageAgentId");
  reasons.push(...collectAgentScreenAgentDiffs(left.context, right.context));
  if (left.streamItems !== right.streamItems) reasons.push("streamItems");
  if (left.streamHead !== right.streamHead) reasons.push("streamHead");
  if (left.pendingPermissions !== right.pendingPermissions) reasons.push("pendingPermissions");
  if (left.pendingMessageSubmissions !== right.pendingMessageSubmissions) {
    reasons.push("pendingMessageSubmissions");
  }
  if (left.turnPresentation !== right.turnPresentation) reasons.push("turnPresentation");
  if (
    !bottomAnchorRouteRequestsEqual(left.routeBottomAnchorRequest, right.routeBottomAnchorRequest)
  ) {
    reasons.push("routeBottomAnchorRequest");
  }
  if (left.isAuthoritativeHistoryReady !== right.isAuthoritativeHistoryReady) {
    reasons.push("isAuthoritativeHistoryReady");
  }
  if (left.bottomOverlayTailClearance !== right.bottomOverlayTailClearance) {
    reasons.push("bottomOverlayTailClearance");
  }
  if (left.bottomOverlayControlClearance !== right.bottomOverlayControlClearance) {
    reasons.push("bottomOverlayControlClearance");
  }
  if (left.toast !== right.toast) reasons.push("toast");
  if (left.onOpenWorkspaceFile !== right.onOpenWorkspaceFile) reasons.push("onOpenWorkspaceFile");
  if (left.annotationsEnabled !== right.annotationsEnabled) reasons.push("annotationsEnabled");
  if (left.readOnly !== right.readOnly) reasons.push("readOnly");
  if (!historyPaginationPropsEqual(left.historyPagination, right.historyPagination)) {
    reasons.push("historyPagination");
  }
  recordRenderProfileReasons(`AgentStreamView:${right.agentId}`, reasons);
  return reasons.length === 0;
}

const AgentStreamViewBase = memo(AgentStreamViewComponent, agentStreamViewPropsEqual);
AgentStreamViewBase.displayName = "AgentStreamView";

/** The chat list of one agent. Memoized with the same comparison, so a point adds no re-renders. */
export const AgentStreamView = overridable("chat.timeline", AgentStreamViewBase, {
  toPlugin: ({ agentId, serverId }) => ({ agentId, serverId: serverId ?? "" }),
  merge: (core) => core,
});

interface ToolCallSlotProps extends Omit<
  ComponentProps<typeof ToolCall>,
  "onInlineDetailsExpandedChange"
> {
  itemId: string;
  onInlineDetailsExpandedChangeByItemId: (itemId: string, expanded: boolean) => void;
}

interface ThoughtSlotProps {
  itemId: string;
  onInlineDetailsExpandedChangeByItemId: (itemId: string, expanded: boolean) => void;
  text: string;
  status: Extract<StreamItem, { kind: "thought" }>["status"];
  isLastInSequence: boolean;
  defaultExpanded: boolean;
  standalone?: boolean;
}

// Reasoning text is paced the same way assistant text is; see @/hooks/use-revealed-text.
function ThoughtSlot({
  itemId,
  onInlineDetailsExpandedChangeByItemId,
  text,
  status,
  isLastInSequence,
  defaultExpanded,
  standalone,
}: ThoughtSlotProps) {
  const revealedText = useRevealedText(text, status === "ready" ? "complete" : "streaming");
  return (
    <ToolCallSlot
      itemId={itemId}
      onInlineDetailsExpandedChangeByItemId={onInlineDetailsExpandedChangeByItemId}
      toolName="thinking"
      args={revealedText}
      status={status === "ready" ? "completed" : "executing"}
      isLastInSequence={isLastInSequence}
      defaultExpanded={defaultExpanded}
      standalone={standalone}
      forceInline={defaultExpanded}
    />
  );
}

function ToolCallSlot({
  itemId,
  onInlineDetailsExpandedChangeByItemId,
  ...rest
}: ToolCallSlotProps) {
  const handleExpandedChange = useCallback(
    (expanded: boolean) => onInlineDetailsExpandedChangeByItemId(itemId, expanded),
    [onInlineDetailsExpandedChangeByItemId, itemId],
  );
  return (
    <ToolCall {...rest} itemId={itemId} onInlineDetailsExpandedChange={handleExpandedChange} />
  );
}

const SYSTEM_ERROR_PREFIX = "[System Error] ";

function PermissionGlyph({
  toolName,
  detail,
  color,
}: {
  toolName: string;
  detail: ToolCallDetail | undefined;
  color?: string;
}) {
  const Glyph = resolveToolCallIcon(toolName, detail);
  return <Glyph size={ICON_SIZE.sm} color={color} />;
}

const ThemedPermissionGlyph = withUnistyles(PermissionGlyph);
const mutedGlyphColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

interface PermissionActionButtonProps {
  action: AgentPermissionAction;
  isRespondingAction: boolean;
  isResponding: boolean;
  testID: string;
  onPress: (action: AgentPermissionAction) => void;
}

function PermissionActionButton({
  action,
  isRespondingAction,
  isResponding,
  testID,
  onPress,
}: PermissionActionButtonProps) {
  const handlePress = useCallback(() => onPress(action), [onPress, action]);
  let variant: "accent" | "ghost" | "secondary" = "secondary";
  if (action.behavior === "deny") variant = "ghost";
  else if (action.variant !== "secondary") variant = "accent";
  return (
    <Button
      testID={testID}
      size="sm"
      variant={variant}
      loading={isRespondingAction}
      disabled={isResponding}
      onPress={handlePress}
    >
      {action.label}
    </Button>
  );
}

/** The card arrives like a step and its border flashes the warning colour once. */
function PermissionCardShell({ children }: { children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  const flash = useSharedValue(reduceMotion ? 0 : 1);
  useEffect(() => {
    flash.value = withTiming(0, { duration: 700 });
  }, [flash]);
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  return (
    <GrowIn duration={STEP_MS} opacityDuration={180} rise={6}>
      <Animated.View
        style={permissionContainerStyle}
        exiting={reduceMotion ? undefined : stepExiting}
      >
        {children}
        <Animated.View pointerEvents="none" style={[permissionStyles.flash, flashStyle]} />
      </Animated.View>
    </GrowIn>
  );
}

function PermissionRequestCard({
  permission,
  client,
}: {
  permission: PendingPermission;
  client: DaemonClient | null;
}) {
  const { t } = useTranslation();
  const isMobile = useIsCompactFormFactor();

  const { request } = permission;
  const isPlanRequest = request.kind === "plan";
  let title = request.title ?? request.name ?? t("agentStream.permission.required");
  if (isPlanRequest) title = t("agentStream.permission.plan");
  else if (request.detail?.type === "shell") title = t("agentStream.permission.runCommand");
  const description = request.description ?? "";
  const resolvedToolCallDetail = useMemo(
    () =>
      request.detail ?? {
        type: "unknown" as const,
        input: request.input ?? null,
        output: null,
      },
    [request.detail, request.input],
  );
  const resolvedActions = useMemo((): AgentPermissionAction[] => {
    const allowFirst = (list: AgentPermissionAction[]) => [
      ...list.filter((a) => a.behavior !== "deny"),
      ...list.filter((a) => a.behavior === "deny"),
    ];
    if (request.kind === "question") {
      return [];
    }
    if (Array.isArray(request.actions) && request.actions.length > 0) {
      return allowFirst(request.actions);
    }
    return allowFirst([
      {
        id: "reject",
        label: t("agentStream.permission.deny"),
        behavior: "deny",
        variant: "danger",
        intent: "dismiss",
      },
      {
        id: "accept",
        label: isPlanRequest
          ? t("agentStream.permission.implement")
          : t("agentStream.permission.accept"),
        behavior: "allow",
        variant: "primary",
      },
    ]);
  }, [isPlanRequest, request, t]);

  const planMarkdown = useMemo(() => {
    if (!request) {
      return undefined;
    }
    const planFromMetadata =
      typeof request.metadata?.planText === "string" ? request.metadata.planText : undefined;
    if (planFromMetadata) {
      return planFromMetadata;
    }
    const candidate = request.input?.["plan"];
    if (typeof candidate === "string") {
      return candidate;
    }
    return undefined;
  }, [request]);

  const permissionMutation = useMutation({
    mutationFn: async (input: {
      agentId: string;
      requestId: string;
      response: AgentPermissionResponse;
    }) => {
      if (!client) {
        throw new Error(t("common.errors.daemonClientUnavailable"));
      }
      return client.respondToPermissionAndWait(
        input.agentId,
        input.requestId,
        input.response,
        15000,
      );
    },
  });
  const {
    reset: resetPermissionMutation,
    mutateAsync: respondToPermission,
    isPending: isResponding,
  } = permissionMutation;

  const [respondingActionId, setRespondingActionId] = useState<string | null>(null);

  useEffect(() => {
    resetPermissionMutation();
    setRespondingActionId(null);
  }, [permission.request.id, resetPermissionMutation]);
  const handleResponse = useCallback(
    (response: AgentPermissionResponse) => {
      respondToPermission({
        agentId: permission.agentId,
        requestId: permission.request.id,
        response,
      }).catch((error) => {
        console.error("[PermissionRequestCard] Failed to respond to permission:", error);
      });
    },
    [permission.agentId, permission.request.id, respondToPermission],
  );
  const handleActionPress = useCallback(
    (action: AgentPermissionAction) => {
      setRespondingActionId(action.id);
      if (action.behavior === "allow") {
        handleResponse({
          behavior: "allow",
          selectedActionId: action.id,
        });
        return;
      }
      handleResponse({
        behavior: "deny",
        selectedActionId: action.id,
        message: "Denied by user",
      });
    },
    [handleResponse],
  );

  // Two actions fit one row on a phone; more stack so each label keeps its width.
  const optionsContainerStyle = useMemo(
    () => [
      cardStyles.footer,
      isMobile && resolvedActions.length > 2 && permissionStyles.optionsContainerColumn,
    ],
    [isMobile, resolvedActions.length],
  );

  const footer = useMemo(
    () => (
      <View style={optionsContainerStyle}>
        {resolvedActions.map((action) => {
          const isRespondingAction = respondingActionId === action.id;
          let testID: string;
          if (action.behavior === "deny") testID = "permission-request-deny";
          else if (action.id === "accept" || action.id === "implement")
            testID = "permission-request-accept";
          else testID = `permission-request-action-${action.id}`;

          return (
            <View
              key={action.id}
              style={
                action.behavior === "deny" && !isMobile ? permissionStyles.denySlot : undefined
              }
            >
              <PermissionActionButton
                action={action}
                isRespondingAction={isRespondingAction}
                isResponding={isResponding}
                testID={testID}
                onPress={handleActionPress}
              />
            </View>
          );
        })}
      </View>
    ),
    [
      optionsContainerStyle,
      resolvedActions,
      respondingActionId,
      isResponding,
      handleActionPress,
      isMobile,
    ],
  );

  if (request.kind === "question") {
    const responseFailed =
      permissionMutation.isError &&
      permissionMutation.variables?.agentId === permission.agentId &&
      permissionMutation.variables?.requestId === permission.request.id;
    const responseError = responseFailed ? t("message.question.responseFailed") : null;
    return (
      <QuestionFormCard
        permission={permission}
        onRespond={handleResponse}
        isResponding={isResponding}
        responseError={responseError}
      />
    );
  }

  if (isPlanRequest && planMarkdown) {
    return (
      <PlanCard
        title={title}
        description={description}
        text={planMarkdown}
        outcome="pending"
        footer={footer}
        testID="permission-plan-card"
        disableOuterSpacing
      />
    );
  }

  return (
    <PermissionCardShell>
      <View style={cardStyles.header}>
        <ThemedPermissionGlyph
          toolName={request.name ?? ""}
          detail={request.detail}
          uniProps={mutedGlyphColor}
        />
        <Text style={cardStyles.title}>{title}</Text>
      </View>

      {description ? <Text style={cardStyles.text}>{description}</Text> : null}

      {planMarkdown ? (
        <PlanCard
          title={t("agentStream.permission.proposedPlan")}
          text={planMarkdown}
          testID="permission-plan-card"
          disableOuterSpacing
        />
      ) : null}

      {!isPlanRequest ? (
        <ToolCallDetailsContent
          callKey={`permission:${request.id}`}
          runState="completed"
          shellCommandOnly
          detail={resolvedToolCallDetail}
          maxHeight={200}
        />
      ) : null}

      {footer}
    </PermissionCardShell>
  );
}

const stylesheet = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surfaceWindow,
  },
  containerIde: {
    backgroundColor: theme.colors.surfaceChrome,
  },
  contentWrapper: {
    width: "100%",
    maxWidth: theme.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: theme.spacing[2],
  },
  listContentContainer: {
    paddingVertical: 0,
    flexGrow: 1,
    paddingHorizontal: {
      xs: theme.spacing[3],
      md: theme.spacing[4],
    },
  },
  forwardListContentContainer: {
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[4],
  },
  list: {
    flex: 1,
  },
  panelOpening: {
    marginTop: theme.spacing[1],
  },
  streamItemWrapper: {
    width: "100%",
    maxWidth: theme.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: theme.spacing[2],
  },
  streamItemWrapperIde: {
    paddingHorizontal: theme.spacing[1],
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: theme.spacing[12],
  },
  permissionsContainer: {
    gap: theme.spacing[2],
  },
  listHeaderContent: {
    gap: theme.spacing[3],
  },
  syncingIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[1],
    paddingLeft: theme.spacing[2],
  },
  syncingIndicatorText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  emptyStateText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
  scrollToBottomContainer: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  scrollToBottomButton: {
    width: 48,
    height: 48,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface2,
    alignItems: "center",
    justifyContent: "center",
    ...theme.shadow.sm,
  },
  scrollToBottomButtonIde: {
    width: 32,
    height: 32,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
  },
  scrollToBottomIcon: {
    color: theme.colors.foreground,
  },
}));

const permissionStyles = StyleSheet.create((theme) => ({
  // The one card in the timeline that needs the person: a warning rail on its leading edge.
  spacing: {
    marginVertical: theme.spacing[3],
    borderLeftWidth: 2,
    borderLeftColor: theme.colors.statusWarning,
  },
  flash: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 1,
    borderRadius: theme.borderRadius.xl,
    borderColor: theme.colors.statusWarning,
  },
  denySlot: {
    marginLeft: "auto",
  },
  optionsContainerColumn: {
    flexDirection: "column",
    alignItems: "stretch",
  },
}));

const permissionContainerStyle = [cardStyles.surface, permissionStyles.spacing];

interface StreamItemWrapperProps {
  gapBelow: number;
  turnIndent: TurnIndent;
  children: ReactNode;
}

function StreamItemWrapper({ gapBelow, turnIndent, children }: StreamItemWrapperProps) {
  const isIdeChat = useIdeChatDensity();
  const sharesPanelBelow =
    turnIndent === "openedHost" || turnIndent === "first" || turnIndent === "middle";
  const wrapperStyle = useMemo(
    () => [
      stylesheet.streamItemWrapper,
      isIdeChat && stylesheet.streamItemWrapperIde,
      { marginBottom: sharesPanelBelow ? 0 : gapBelow },
      turnIndent === "first" || turnIndent === "only" ? stylesheet.panelOpening : null,
    ],
    [gapBelow, isIdeChat, sharesPanelBelow, turnIndent],
  );
  if (turnIndent === "none" || turnIndent === "openedHost") {
    return <View style={wrapperStyle}>{children}</View>;
  }
  return (
    <RevealRow style={wrapperStyle}>
      <WorkPanel position={turnIndent}>{children}</WorkPanel>
    </RevealRow>
  );
}

/**
 * A row of an opened turn. If the click that opened the turn just stamped, the first ten rows
 * fade in and rise 4px with an 18ms stagger. Decided once at mount, web only; a row scrolled in
 * later mounts in its final state.
 */
function RevealRow({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  const [delay] = useState(() => (isWeb ? claimRevealDelay() : null));
  return (
    <GrowIn enabled={delay !== null} grow={false} duration={REVEAL_MS} delay={delay ?? 0} rise={4}>
      <View style={style}>{children}</View>
    </GrowIn>
  );
}
