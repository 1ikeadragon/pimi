import { useHasWorkingSubagents } from "@/subagents/use-has-working-subagents";
import { useIdeChatDensity } from "@/panels/ide-chat-density";
import { overridable, Slot } from "@/extension-points";
import {
  useComposerEditingSession,
  useComposerFullscreen,
  type ComposerEditingSession,
} from "./editing-session";
import type { ComposerTextSource } from "./text-source";
import { z } from "zod";
import { createStore, type StoreApi } from "zustand/vanilla";
import { useStore } from "zustand";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  AccessibilityInfo,
  View,
  Text,
  StyleSheet as RNStyleSheet,
  type PressableStateCallbackType,
} from "react-native";
import type { TFunction } from "i18next";
import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  useSyncExternalStore,
  useImperativeHandle,
  memo,
  type ReactElement,
} from "react";
import { useTranslation } from "@/i18n/use-translation";
import { i18n } from "@/i18n/i18next";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { useIsCompactFormFactor } from "@/constants/layout";
import { getDesktopHost } from "@/desktop/host";
import { isPimiAndroid } from "@/utils/pimi-mobile";
import { prepareComposerSubmission } from "@/composer/attachments/submit";
import {
  controlSizingForLayout,
  TOOLBAR_CONTROL_GAP,
  TOOLBAR_DISC_GLYPH_SIZES,
  TOOLBAR_DISC_SIZE,
  TOOLBAR_RINGS,
  toolbarGlyphsFor,
  toolbarGlyphTone,
  type ToolbarGlyph,
  toolbarSlot,
} from "@/components/ui/control-geometry";
import { COMPOSER_TOOLBAR_SHAPES } from "@/composer/input/toolbar-rails";
import { usePanelStore } from "@/stores/panel-store";
import { usePointerCapabilities } from "@/hooks/pointer-capabilities";
import { useSuggestedPromptIsGhost } from "@/prompts/use-next-prompt";
import { useShallow } from "zustand/shallow";
import {
  Square,
  AudioLines,
  CircleDot,
  FileText,
  GitPullRequest,
  Image as ImageIcon,
  ClipboardPaste,
  Paperclip,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import { FOOTER_HEIGHT } from "@/constants/layout";
import {
  AgentControls,
  DraftAgentControls,
  type DraftAgentControlsProps,
} from "@/composer/agent-controls";
import { ContextWindowMeter } from "@/components/context-window-meter";
import { useImageAttachmentPicker } from "@/hooks/use-image-attachment-picker";
import {
  selectAgentSentMessages,
  selectAgentTurnPresentation,
  useSessionStore,
} from "@/stores/session-store";
import { useFilePicker } from "@/hooks/use-file-picker";
import { useFileDrop } from "@/components/file-drop/use-file-drop";
import type { DroppedItem } from "@/components/file-drop/types";
import {
  MessageInput,
  type AttachmentMenuItem,
  type ComposerKeyPressEvent,
  type MessageInputRef,
} from "./input/input";
import type { ImageAttachment, MessagePayload, TextReplacement } from "./types";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import type { DraftCommandTarget } from "@/agent-commands";
import { encodeImages } from "@/utils/encode-images";
import { focusWithRetries } from "@/utils/web-focus";
import {
  cancelComposerAgent,
  dispatchComposerAgentMessage,
  editQueuedComposerMessage,
  findForgeItemByOption,
  isAttachmentSelectedForForgeItem,
  openComposerAttachment,
  pickAndPersistImages,
  queueComposerMessage,
  removeComposerAttachmentAtIndex,
  removeQueuedComposerMessage,
  reorderQueuedComposerMessages,
  sendQueuedComposerMessageNow,
  toggleForgeAttachmentFromPicker,
  uploadFileAttachments,
  type AttachmentPersister,
  type QueueWriter,
  type QueuedComposerMessage,
} from "@/composer/actions";
import { QueuedMessagesTray } from "@/composer/queued-messages-tray";
import { useVoiceOptional } from "@/contexts/voice-context";
import { useToast } from "@/contexts/toast-context";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Shortcut } from "@/components/ui/shortcut";
import { useShortcutKeys } from "@/hooks/use-shortcut-keys";
import { AutocompletePopover } from "@/components/ui/autocomplete-popover";
import type { AutocompleteOption } from "@/components/ui/autocomplete";
import { useAgentAutocomplete } from "@/hooks/use-agent-autocomplete";
import { useQueryClient } from "@tanstack/react-query";
import {
  parseFlowSlashCommand,
  readCachedFlowSlashCommands,
  resolveFlowSlashPrompt,
} from "@/flows/flow-slash-commands";
import { requireFlowClient } from "@/flows/use-flows";
import { expandPromptSlashCommand, usePromptSlashCommands } from "@/prompts/prompt-slash-commands";
import { usePluginClientSlashCommands } from "@/plugins/client-slash-commands";
import {
  executePluginClientSlashCommand,
  resolvePluginClientSlashCommand,
} from "@/plugins/client-slash-commands/model";
import {
  useHostRuntimeAgentDirectoryStatus,
  useHostRuntimeClient,
  useHostRuntimeIsConnected,
} from "@/runtime/host-runtime";
import {
  deleteAttachments,
  persistAttachmentFromBlob,
  persistAttachmentFromDataUrl,
  persistAttachmentFromFileUri,
} from "@/attachments/service";
import { resolveAgentControlsMode } from "@/composer/agent-controls/mode";
import { resolveComposerInputMode, type ComposerInputMode } from "@/composer/input-mode";
import { resolveActiveSendBehavior } from "./input/state";
import { useKeyboardActionHandler } from "@/hooks/use-keyboard-action-handler";
import type { KeyboardActionDefinition } from "@/keyboard/keyboard-action-dispatcher";
import type { MessageInputKeyboardActionKind } from "@/keyboard/actions";
import { submitAgentInput } from "@/composer/submit";
import {
  ComposerRecall,
  SentMessageHistory,
  type SentMessagePage,
  type SentMessagePageRequest,
} from "@/composer/recall";
import { createMessageSubmissionWriter } from "@/composer/submission/writer";
import { ComposerKeyboardScopeProvider, useComposerKeyboardScope } from "@/composer/keyboard-scope";
import { useAppSettings } from "@/hooks/use-settings";
import { RenderProfile } from "@/utils/render-profiler";
import { AfterPaintPublication } from "@/composer/after-paint-publication";
import { isWeb, isNative } from "@/constants/platform";
import type { AgentChatCache } from "@pimi/protocol/agent-types";
import type { ForgeSearchItem } from "@pimi/protocol/messages";
import type {
  AttachmentMetadata,
  ComposerAttachment,
  UserComposerAttachment,
  WorkspaceFileComposerAttachment,
  WorkspaceComposerAttachment,
} from "@/attachments/types";
import type { SelectedFile } from "@/attachments/selected-file";
import { composerWorkspaceAttachment } from "@/composer/attachments/workspace";
import type { AttachmentUpdater } from "@/composer/draft/input-draft-core";
import {
  annotationChipLabel,
  AnnotationAttachmentSchema,
  type AnnotationAttachment,
} from "@/annotations/model";
import {
  annotationsOf,
  CHIP_CHARACTERS,
  chipChar,
  chipPositions,
  chipSlot,
  chipsOnly,
  restoreSentChips,
  stripChips,
  lowestFreeSlot,
  reconcileAfterAttachmentsChange,
} from "@/composer/chips/model";
import type { ComposerEditorChips } from "@/components/ui/chip-text-editor/types";
import { generateMessageId as generateAnnotationId } from "@/types/stream";
import { useWorkspaceAttachmentsForScopes } from "@/attachments/workspace-attachments-store";
import { droppedItemsToSelectedFiles } from "@/composer/attachments/drop";
import { Combobox, ComboboxItem, type ComboboxOption } from "@/components/ui/combobox";
import {
  AttachmentFrame,
  AttachmentLabel,
  AttachmentPill,
  AttachmentThumbnail,
} from "@/components/attachment-pill";
import { AttachmentLightbox, type ImageLightboxSource } from "@/components/attachment-lightbox";
import { openExternalUrl } from "@/utils/open-external-url";
import { useIsDictationReady } from "@/hooks/use-is-dictation-ready";
import { useForgeSearchQuery } from "@/git/use-forge-search-query";
import { useCheckoutStatusQuery } from "@/git/use-status-query";
import { useCheckoutPrStatusQuery } from "@/git/use-pr-status-query";
import { getForgePresentation } from "@/git/forge";
import { ForgeBrandIcon } from "@/git/forge-icon";
import { useComposerForgeAutoAttach } from "./forge-auto-attach";
import { readClipboardImage } from "./clipboard-image";
import { normalizeNativePastedImages, type NativePastedFile } from "./native-pasted-image";
import {
  PluginAnnotationAttachment,
  PluginResourceAttachmentPill,
  usePluginAttachmentPicker,
  usePluginComposerBinding,
  type ComposerController,
} from "@/plugins";
import { SlashCommandCenterActions } from "@/command-center/slash-registration";
import {
  resolveClientSlashCommand,
  type ClientSlashCommand,
  type ResolvedClientSlashCommand,
} from "@/client-slash-commands";
import {
  appendWorkspaceFileAttachment,
  getWorkspaceFileAttachmentKey,
} from "@/attachments/workspace-file";
import {
  resolveWorkspaceFileDrop,
  type WorkspaceFileDragPayload,
} from "@/attachments/workspace-file-drag";

import { skinRadius } from "@/styles/skin";
const composerImageAttachmentPersister: Pick<
  AttachmentPersister,
  "persistFromBlob" | "persistFromDataUrl" | "persistFromFileUri"
> = {
  persistFromBlob: persistAttachmentFromBlob,
  persistFromDataUrl: persistAttachmentFromDataUrl,
  persistFromFileUri: persistAttachmentFromFileUri,
};

type QueuedMessage = QueuedComposerMessage;

const EMPTY_ATTACHMENT_SCOPE_KEYS: readonly string[] = [];

function noop() {}
const noopCallback = () => {};

function resolveIsComposerLocked(
  submitBehavior: "clear" | "preserve-and-lock",
  isSubmitLoading: boolean,
): boolean {
  return submitBehavior === "preserve-and-lock" && isSubmitLoading;
}

function resolveIsVoiceModeForAgent(
  voice: ReturnType<typeof useVoiceOptional>,
  serverId: string,
  agentId: string,
): boolean {
  return voice?.isVoiceModeForAgent(serverId, agentId) ?? false;
}

function resolveKeyboardPriority(isMessageInputFocused: boolean): number {
  return isMessageInputFocused ? 200 : 100;
}

function resolveIsDesktopWebBreakpoint(isMobile: boolean): boolean {
  return isWeb && !isMobile;
}

function resolveCompactLayout(override: boolean | undefined, formFactor: boolean): boolean {
  return override ?? formFactor;
}

function resolveMessagePlaceholder(
  inputMode: ComposerInputMode,
  isDesktopWebBreakpoint: boolean,
  t: TFunction,
  override: string | undefined,
): string {
  // A terminal placeholder names what it launches ("Prompt Codex", "Run a
  // command"), which depends on the selected profile. Only the caller knows
  // that, so it wins when supplied.
  if (override !== undefined) {
    return override;
  }
  if (inputMode === "terminal") {
    return t("composer.placeholders.terminal");
  }
  return isDesktopWebBreakpoint
    ? t("composer.placeholders.desktop")
    : t("composer.placeholders.mobile");
}

function resolveGithubSearchEnabled(
  isGithubPickerOpen: boolean,
  isConnected: boolean,
  cwd: string,
): boolean {
  return isGithubPickerOpen && isConnected && cwd.trim().length > 0;
}

function resolveCheckoutRemoteUrl(
  checkoutStatus: ReturnType<typeof useCheckoutStatusQuery>["status"],
): string | null {
  return checkoutStatus?.remoteUrl ?? null;
}

function buildCancelButtonStyle(
  pressed: boolean,
  isConnected: boolean,
  isCancellingAgent: boolean,
): object[] {
  const pressedStyle = pressed ? styles.discPressed : undefined;
  const disabled = !isConnected || isCancellingAgent ? styles.buttonDisabled : undefined;
  return [styles.cancelButton, pressedStyle, disabled].filter((value): value is object =>
    Boolean(value),
  );
}

function buildRealtimeVoiceButtonStyle(pressed: boolean, voiceButtonDisabled: boolean): object[] {
  const pressedStyle = pressed ? styles.discPressed : undefined;
  const disabledStyle = voiceButtonDisabled ? styles.buttonDisabled : undefined;
  return [styles.realtimeVoiceButton, pressedStyle, disabledStyle].filter(
    (value): value is object => Boolean(value),
  );
}

interface SentMessageSource {
  serverId: string;
  agentId: string;
}

/** Reads sent messages straight from the daemon, leaving the loaded timeline window as it is. */
async function fetchSentMessagePage(
  source: SentMessageSource,
  request: SentMessagePageRequest,
): Promise<SentMessagePage> {
  const client = getHostRuntimeStore().getClient(source.serverId);
  if (!client) throw new Error(i18n.t("workspace.terminal.hostDisconnected"));
  const page =
    request.beforeSeq === null
      ? { limit: request.limit }
      : { limit: request.limit, beforeSeq: request.beforeSeq };
  const payload = await client.listAgentTimelinePrompts(source.agentId, { page });
  const newestFirst = payload.prompts.toReversed();
  return {
    epoch: payload.epoch,
    // A host that advertises prompt pages sends `text` with every paged prompt.
    messages: newestFirst.flatMap((prompt) =>
      prompt.text === undefined ? [] : [{ seq: prompt.seq, text: prompt.text }],
    ),
    hasOlder: payload.hasOlder === true,
  };
}

function cacheHitPercentage(cache: AgentChatCache | undefined): number | null {
  if (!cache || cache.promptTokens <= 0) return null;
  return Math.round((cache.readTokens / cache.promptTokens) * 100);
}

function buildAgentStateSelector(serverId: string, agentId: string) {
  return (state: ReturnType<typeof useSessionStore.getState>) => {
    const agent = state.sessions[serverId]?.agents?.get(agentId) ?? null;
    return {
      status: agent?.status ?? null,
      contextWindowMaxTokens: agent?.lastUsage?.contextWindowMaxTokens ?? null,
      contextWindowUsedTokens: agent?.lastUsage?.contextWindowUsedTokens ?? null,
      totalCostUsd: agent?.lastUsage?.totalCostUsd ?? null,
      cacheHitPercentage: cacheHitPercentage(agent?.lastUsage?.chatCache),
      model: agent?.model ?? null,
    };
  };
}

interface RenderLeftContentArgs {
  agentControls: DraftAgentControlsProps | undefined;
  agentId: string;
  serverId: string;
  focusInput: () => void;
  isCompactLayout: boolean;
  showAgentControls: boolean;
}

function renderLeftContent(args: RenderLeftContentArgs): ReactElement | null {
  const { agentControls, agentId, serverId, focusInput, isCompactLayout } = args;
  if (!args.showAgentControls) return null;
  if (resolveAgentControlsMode(agentControls) === "draft" && agentControls) {
    return <DraftAgentControls {...agentControls} isCompactLayout={isCompactLayout} />;
  }
  return (
    <AgentControls
      agentId={agentId}
      serverId={serverId}
      onDropdownClose={focusInput}
      isCompactLayout={isCompactLayout}
    />
  );
}

interface PendingFileAttachment {
  id: number;
  file: SelectedFile;
}

interface RenderAttachmentTrayArgs {
  serverId: string;
  pluginComposer: ComposerController;
  selectedAttachments: ComposerAttachment[];
  pendingFiles: PendingFileAttachment[];
  isComposerLocked: boolean;
  handleOpenAttachment: (attachment: ComposerAttachment) => void;
  handleRemoveAttachment: (index: number) => void;
  handleChangeAnnotationNote: (id: string, note: string) => void;
  focusInput: () => void;
  labels: {
    openImage: string;
    removeImage: string;
    removeFile: string;
    openGithub: (kind: string, numberLabel: string) => string;
    removeGithub: (kind: string, numberLabel: string) => string;
  };
}

// The chip heights from components/ui/chip, which a plugin renderer must fit.
const INLINE_CHIP_LINE_HEIGHT = 20;
const TRAY_CHIP_LINE_HEIGHT = 24;

const InlineAnnotationChip = memo(function InlineAnnotationChip({
  serverId,
  controller,
  annotation,
  index,
  disabled,
  onRemoveSlot,
  onChangeNote,
  onFocusComposer,
}: {
  serverId: string;
  controller: ComposerController;
  annotation: AnnotationAttachment;
  index: number;
  disabled: boolean;
  onRemoveSlot: (slot: number) => void;
  onChangeNote: (id: string, note: string) => void;
  onFocusComposer: () => void;
}) {
  const remove = useCallback(() => onRemoveSlot(annotation.slot), [annotation.slot, onRemoveSlot]);
  return (
    <PluginAnnotationAttachment
      serverId={serverId}
      controller={controller}
      attachment={annotation}
      placement="inline"
      lineHeight={INLINE_CHIP_LINE_HEIGHT}
      disabled={disabled}
      index={index}
      onRemove={remove}
      onChangeNote={onChangeNote}
      onFocusComposer={onFocusComposer}
    />
  );
});

const CopiedChipsSchema = z.object({
  text: z.string(),
  annotations: z.array(AnnotationAttachmentSchema),
});

function parseCopiedChips(payload: string): z.infer<typeof CopiedChipsSchema> | null {
  let json: unknown;
  try {
    json = JSON.parse(payload);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const parsed = CopiedChipsSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

function renderAttachmentTray(args: RenderAttachmentTrayArgs): ReactElement | null {
  const {
    serverId,
    pluginComposer,
    selectedAttachments,
    pendingFiles,
    isComposerLocked,
    handleOpenAttachment,
    handleRemoveAttachment,
    handleChangeAnnotationNote,
    focusInput,
    labels,
  } = args;
  // Where the editor draws chips inline, annotations live in the text and not in the tray.
  const inTray = (attachment: ComposerAttachment) => !(isWeb && attachment.kind === "annotation");
  if (!selectedAttachments.some(inTray) && pendingFiles.length === 0) return null;
  return (
    <View style={styles.attachmentTray} testID="composer-attachment-tray">
      {selectedAttachments.map((attachment, index) =>
        !inTray(attachment)
          ? null
          : renderComposerAttachmentPill({
              serverId,
              pluginComposer,
              attachment,
              index,
              disabled: isComposerLocked,
              onOpen: handleOpenAttachment,
              onRemove: handleRemoveAttachment,
              onChangeAnnotationNote: handleChangeAnnotationNote,
              onFocusInput: focusInput,
              labels,
            }),
      )}
      {pendingFiles.map(({ id, file }) => (
        <AttachmentFrame key={id} testID="composer-pending-file-attachment">
          <AttachmentLabel icon={pendingFilePillIcon} title={file.fileName} />
        </AttachmentFrame>
      ))}
    </View>
  );
}

interface RenderComposerAttachmentPillArgs {
  serverId: string;
  pluginComposer: ComposerController;
  attachment: ComposerAttachment;
  index: number;
  disabled: boolean;
  onOpen: (attachment: ComposerAttachment) => void;
  onRemove: (index: number) => void;
  onChangeAnnotationNote: (id: string, note: string) => void;
  onFocusInput: () => void;
  labels: RenderAttachmentTrayArgs["labels"];
}

function renderComposerAttachmentPill(args: RenderComposerAttachmentPillArgs): ReactElement {
  const { attachment, index, disabled, onOpen, onRemove, labels } = args;
  if (attachment.kind === "annotation") {
    return (
      <PluginAnnotationAttachment
        key={attachment.id}
        serverId={args.serverId}
        controller={args.pluginComposer}
        attachment={attachment}
        placement="tray"
        lineHeight={TRAY_CHIP_LINE_HEIGHT}
        disabled={disabled}
        index={index}
        onRemove={onRemove}
        onChangeNote={args.onChangeAnnotationNote}
        onFocusComposer={args.onFocusInput}
      />
    );
  }
  if (attachment.kind === "image") {
    return (
      <ImageAttachmentPill
        key={attachment.metadata.id}
        attachment={attachment}
        index={index}
        disabled={disabled}
        onOpen={onOpen}
        onRemove={onRemove}
        openLabel={labels.openImage}
        removeLabel={labels.removeImage}
      />
    );
  }
  if (attachment.kind === "file") {
    return (
      <FileAttachmentPill
        key={attachment.attachment.id}
        attachment={attachment}
        index={index}
        disabled={disabled}
        onRemove={onRemove}
        removeLabel={labels.removeFile}
      />
    );
  }
  if (attachment.kind === "workspace_file") {
    return (
      <WorkspaceFileAttachmentPill
        key={`workspace-file:${getWorkspaceFileAttachmentKey(attachment)}`}
        attachment={attachment}
        index={index}
        disabled={disabled}
        onRemove={onRemove}
        removeLabel={labels.removeFile}
      />
    );
  }
  if (composerWorkspaceAttachment.is(attachment)) {
    return composerWorkspaceAttachment.renderPill({
      attachment,
      index,
      disabled,
      onOpen,
      onRemove,
    });
  }
  if (attachment.kind === "plugin_resource") {
    return (
      <PluginResourceAttachmentPill
        serverId={args.serverId}
        key={`${attachment.pluginId}:${attachment.sourceId}:${attachment.item.id}`}
        attachment={attachment}
        index={index}
        disabled={disabled}
        onOpen={onOpen}
        onRemove={onRemove}
        openLabel={labels.openGithub}
        removeLabel={labels.removeGithub}
      />
    );
  }
  return (
    <GithubAttachmentPill
      key={`${attachment.item.kind}:${attachment.item.number}`}
      attachment={attachment}
      index={index}
      disabled={disabled}
      onOpen={onOpen}
      onRemove={onRemove}
      openLabel={labels.openGithub}
      removeLabel={labels.removeGithub}
    />
  );
}

function resolveErrorMessage(error: unknown): string | null {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return null;
}

interface AttemptStartRealtimeVoiceArgs {
  voice: ReturnType<typeof useVoiceOptional>;
  isConnected: boolean;
  hasAgent: boolean;
  serverId: string;
  agentId: string;
  toastErrorRef: { current: (message: string) => void };
}

function attemptStartRealtimeVoice(args: AttemptStartRealtimeVoiceArgs): void {
  const { voice, isConnected, hasAgent, serverId, agentId, toastErrorRef } = args;
  if (!voice || !isConnected || !hasAgent) return;
  if (voice.isVoiceSwitching) return;
  if (voice.isVoiceModeForAgent(serverId, agentId)) return;
  void voice.startVoice(serverId, agentId).catch((error) => {
    console.error("[Composer] Failed to start voice mode", error);
    const message = resolveErrorMessage(error);
    if (message && message.trim().length > 0) {
      toastErrorRef.current(message);
    }
  });
}

function focusMessageInputWithPlatformStrategy(messageInputRef: {
  current: MessageInputRef | null;
}): void {
  if (isNative) {
    messageInputRef.current?.focus();
    return;
  }
  focusWithRetries({
    focus: () => messageInputRef.current?.focus(),
    isFocused: () => {
      const el = messageInputRef.current?.getNativeElement?.() ?? null;
      const active = typeof document !== "undefined" ? document.activeElement : null;
      return Boolean(el) && active === el;
    },
  });
}

interface DispatchComposerKeyboardActionArgs {
  action: KeyboardActionDefinition;
  isPaneFocused: boolean;
  messageInputRef: { current: MessageInputRef | null };
  isAgentRunning: boolean;
  isCancellingAgent: boolean;
  isConnected: boolean;
  handleCancelAgent: () => void;
  focusMessageInputForKeyboardAction: () => void;
}

function dispatchComposerKeyboardAction(args: DispatchComposerKeyboardActionArgs): boolean {
  const {
    action,
    isPaneFocused,
    messageInputRef,
    isAgentRunning,
    isCancellingAgent,
    isConnected,
    handleCancelAgent,
    focusMessageInputForKeyboardAction,
  } = args;
  if (!isPaneFocused) return false;

  if (action.id === "agent.interrupt") {
    if (messageInputRef.current?.runKeyboardAction("dictation-cancel")) return true;
    if (!isAgentRunning || isCancellingAgent || !isConnected) return false;
    handleCancelAgent();
    return true;
  }

  if (action.id === "message-input.focus") {
    focusMessageInputForKeyboardAction();
    return true;
  }

  const passthroughAction = resolveMessageInputPassthroughAction(action.id);
  if (!passthroughAction) return false;
  const result = messageInputRef.current?.runKeyboardAction(passthroughAction);
  if (
    passthroughAction === "send" ||
    passthroughAction === "dictation-confirm" ||
    passthroughAction === "voice-mute-toggle"
  ) {
    return result ?? false;
  }
  return true;
}

function ComposerKeyboardRegistration({
  messageInputRef,
  isAgentRunning,
  isCancellingAgent,
  isConnected,
  handleCancelAgent,
  focusMessageInputForKeyboardAction,
  isMessageInputFocused,
  handlerId,
}: Omit<DispatchComposerKeyboardActionArgs, "action" | "isPaneFocused"> & {
  isMessageInputFocused: boolean;
  handlerId: string;
}) {
  const { isActiveComposer } = useComposerKeyboardScope();
  const handleKeyboardAction = useCallback(
    (action: KeyboardActionDefinition): boolean =>
      dispatchComposerKeyboardAction({
        action,
        isPaneFocused: isActiveComposer,
        messageInputRef,
        isAgentRunning,
        isCancellingAgent,
        isConnected,
        handleCancelAgent,
        focusMessageInputForKeyboardAction,
      }),
    [
      focusMessageInputForKeyboardAction,
      handleCancelAgent,
      isActiveComposer,
      isAgentRunning,
      isCancellingAgent,
      isConnected,
      messageInputRef,
    ],
  );

  useKeyboardActionHandler({
    handlerId,
    actions: [
      "agent.interrupt",
      "message-input.focus",
      "message-input.send",
      "message-input.dictation-toggle",
      "message-input.dictation-cancel",
      "message-input.dictation-confirm",
      "message-input.voice-toggle",
      "message-input.voice-mute-toggle",
    ],
    enabled: isActiveComposer,
    priority: resolveKeyboardPriority(isMessageInputFocused),
    isActive: () => isActiveComposer,
    handle: handleKeyboardAction,
  });
  return null;
}

function ComposerAutocomplete(props: React.ComponentProps<typeof AutocompletePopover>) {
  const { isActiveComposer } = useComposerKeyboardScope();
  return <AutocompletePopover {...props} visible={isActiveComposer && props.visible} />;
}

function resolveMessageInputPassthroughAction(
  actionId: string,
): MessageInputKeyboardActionKind | null {
  switch (actionId) {
    case "message-input.send":
      return "send";
    case "message-input.dictation-confirm":
      return "dictation-confirm";
    case "message-input.dictation-toggle":
      return "dictation-toggle";
    case "message-input.dictation-cancel":
      return "dictation-cancel";
    case "message-input.voice-toggle":
      return "voice-toggle";
    case "message-input.voice-mute-toggle":
      return "voice-mute-toggle";
    default:
      return null;
  }
}

interface ImageAttachmentPillProps {
  attachment: Extract<ComposerAttachment, { kind: "image" }>;
  index: number;
  disabled: boolean;
  onOpen: (attachment: ComposerAttachment) => void;
  onRemove: (index: number) => void;
  openLabel: string;
  removeLabel: string;
}

function ImageAttachmentPill({
  attachment,
  index,
  disabled,
  onOpen,
  onRemove,
  openLabel,
  removeLabel,
}: ImageAttachmentPillProps) {
  const handleOpen = useCallback(() => {
    onOpen(attachment);
  }, [onOpen, attachment]);
  const handleRemove = useCallback(() => {
    onRemove(index);
  }, [onRemove, index]);
  return (
    <AttachmentPill
      testID="composer-image-attachment-pill"
      onOpen={handleOpen}
      onRemove={handleRemove}
      openAccessibilityLabel={openLabel}
      removeAccessibilityLabel={removeLabel}
      disabled={disabled}
      kind="thumbnail"
    >
      <AttachmentThumbnail metadata={attachment.metadata} />
    </AttachmentPill>
  );
}

interface GithubAttachmentPillProps {
  attachment: Extract<
    ComposerAttachment,
    { kind: "forge_change_request" | "forge_issue" | "github_pr" | "github_issue" }
  >;
  index: number;
  disabled: boolean;
  onOpen: (attachment: ComposerAttachment) => void;
  onRemove: (index: number) => void;
  openLabel: (kind: string, numberLabel: string) => string;
  removeLabel: (kind: string, numberLabel: string) => string;
}

function GithubAttachmentPill({
  attachment,
  index,
  disabled,
  onOpen,
  onRemove,
  openLabel,
  removeLabel,
}: GithubAttachmentPillProps) {
  const item = attachment.item;
  const presentation = getForgePresentation(item.forge ?? "github");
  const isChangeRequest = item.kind === "change_request";
  const kindLabel = isChangeRequest ? presentation.changeRequestAbbrev : "issue";
  const numberPrefix = isChangeRequest ? presentation.numberPrefix : presentation.issueNumberPrefix;
  const handleOpen = useCallback(() => {
    onOpen(attachment);
  }, [onOpen, attachment]);
  const handleRemove = useCallback(() => {
    onRemove(index);
  }, [onRemove, index]);
  return (
    <AttachmentPill
      testID="composer-github-attachment-pill"
      onOpen={handleOpen}
      onRemove={handleRemove}
      openAccessibilityLabel={openLabel(kindLabel, `${numberPrefix}${item.number}`)}
      removeAccessibilityLabel={removeLabel(kindLabel, `${numberPrefix}${item.number}`)}
      disabled={disabled}
    >
      <AttachmentLabel
        icon={isChangeRequest ? githubPrPillIcon : githubIssuePillIcon}
        title={item.title}
      />
    </AttachmentPill>
  );
}

interface FileAttachmentPillProps {
  attachment: Extract<ComposerAttachment, { kind: "file" }>;
  index: number;
  disabled: boolean;
  onRemove: (index: number) => void;
  removeLabel: string;
}

function FileAttachmentPill({
  attachment,
  index,
  disabled,
  onRemove,
  removeLabel,
}: FileAttachmentPillProps) {
  const handleRemove = useCallback(() => {
    onRemove(index);
  }, [onRemove, index]);
  const fileName = attachment.attachment.fileName;
  return (
    <AttachmentPill
      testID="composer-file-attachment-pill"
      onOpen={noopCallback}
      onRemove={handleRemove}
      openAccessibilityLabel={fileName}
      removeAccessibilityLabel={removeLabel}
      disabled={disabled}
    >
      <AttachmentLabel icon={filePillIcon} title={fileName} />
    </AttachmentPill>
  );
}

interface WorkspaceFileAttachmentPillProps {
  attachment: WorkspaceFileComposerAttachment;
  index: number;
  disabled: boolean;
  onRemove: (index: number) => void;
  removeLabel: string;
}

function WorkspaceFileAttachmentPill({
  attachment,
  index,
  disabled,
  onRemove,
  removeLabel,
}: WorkspaceFileAttachmentPillProps) {
  const handleRemove = useCallback(() => {
    onRemove(index);
  }, [index, onRemove]);
  const baseName = attachment.path.split("/").pop() ?? attachment.path;
  const fileName =
    attachment.selection.kind === "line_range"
      ? `${baseName}:${attachment.selection.startLine}–${attachment.selection.endLine}`
      : baseName;
  return (
    <AttachmentPill
      testID="composer-workspace-file-attachment-pill"
      onOpen={noopCallback}
      onRemove={handleRemove}
      openAccessibilityLabel={attachment.path}
      removeAccessibilityLabel={removeLabel}
      disabled={disabled}
    >
      <AttachmentLabel icon={filePillIcon} title={fileName} />
    </AttachmentPill>
  );
}

interface GithubPickerOptionProps {
  label: string;
  testID: string;
  active: boolean;
  selected: boolean;
  item: ForgeSearchItem;
  onToggle: (item: ForgeSearchItem) => void;
}

function GithubPickerOption({
  label,
  testID,
  active,
  selected,
  item,
  onToggle,
}: GithubPickerOptionProps) {
  const handlePress = useCallback(() => {
    onToggle(item);
  }, [onToggle, item]);
  const leadingSlot = useMemo(
    () =>
      item.kind === "change_request" ? (
        <ThemedGitPullRequest size={ICON_SIZE.sm} uniProps={iconForegroundMutedMapping} />
      ) : (
        <ThemedCircleDot size={ICON_SIZE.sm} uniProps={iconForegroundMutedMapping} />
      ),
    [item.kind],
  );
  return (
    <ComboboxItem
      testID={testID}
      label={label}
      selected={selected}
      active={active}
      onPress={handlePress}
      leadingSlot={leadingSlot}
    />
  );
}

interface ComposerProps {
  agentId: string;
  serverId: string;
  workspaceId?: string | null;
  /** The project a draft composer will create its chat in; saved prompts follow it. */
  projectId?: string | null;
  isPaneFocused: boolean;
  onSubmitMessage?: (payload: MessagePayload) => Promise<void>;
  onClientSlashCommand?: (command: ClientSlashCommand, args: string) => Promise<void>;
  /** When true, the submit button is enabled even without text or images (e.g. external attachment selected). */
  hasExternalContent?: boolean;
  /** When true, the composer can submit even with no text or attachments. */
  allowEmptySubmit?: boolean;
  /** Optional accessibility label for the primary submit button. */
  submitButtonAccessibilityLabel?: string;
  /** Optional testID for the primary submit button. */
  submitButtonTestID?: string;
  submitIcon?: "arrow" | "return";
  /** Externally controlled loading state. When true, disables the submit button. */
  isSubmitLoading?: boolean;
  /** When true, waits for pasted forge links to resolve before enabling submit. */
  waitForForgeAutoAttachOnSubmit?: boolean;
  submitBehavior?: "clear" | "preserve-and-lock";
  /** When true, blurs the input immediately when submitting. */
  blurOnSubmit?: boolean;
  textSource: ComposerTextSource;
  onChangeText: (text: string) => void;
  textReplacement: TextReplacement;
  attachments: UserComposerAttachment[];
  attachmentScopeKeys?: readonly string[];
  onOpenWorkspaceAttachment?: (attachment: WorkspaceComposerAttachment) => void;
  onChangeAttachments: (updater: AttachmentUpdater) => void;
  onForgeChangeRequestDetected?: () => void;
  onForgeChangeRequestAutoAttach?: (item: ForgeSearchItem) => void;
  cwd: string;
  clearDraft: (lifecycle: "sent" | "abandoned") => void;
  /** When true, auto-focuses the text input on web. */
  autoFocus?: boolean;
  /** Changing this value requests focus again while autoFocus remains true. */
  autoFocusKey?: string;
  /** Callback to expose a focus function to parent components (desktop only). */
  onFocusInput?: (focus: () => void) => void;
  /** Draft context for listing commands before an agent exists. Omitted for running agents. */
  commandDraft?: DraftCommandTarget;
  /** Called when a message is about to be sent (any path: keyboard, dictation, queued). */
  onMessageSent?: () => void;
  onComposerHeightChange?: (height: number) => void;
  onAttentionInputFocus?: () => void;
  onAttentionPromptSend?: () => void;
  /** Controlled agent controls rendered in input area (draft flows). */
  agentControls?: DraftAgentControlsProps;
  /** Extra styles merged onto the message input wrapper (e.g. elevated background). */
  inputWrapperStyle?: import("react-native").ViewStyle;
  /** Optional panel/container layout breakpoint. Defaults to the screen breakpoint. */
  isCompactLayout?: boolean;
  /**
   * What this composer is for. Terminal drops the chat-agent affordances and
   * uses the terminal font; see `@/composer/input-mode`. Callers set the mode
   * and nothing else — never branch on it at the call site.
   */
  inputMode?: ComposerInputMode;
  /** Renders the current text as static text on the same surface, for content there is nothing to type into. */
  readOnly?: boolean;
  /** Replaces the submit icon with this label, still inside the composer's own toolbar row. */
  submitLabel?: string;
  /** Overrides the mode's default placeholder, for text only the caller can build. */
  placeholder?: string;
  /**
   * A prompt offered while the composer is empty: ghost text accepted with Tab on desktop, a chip
   * to tap on a phone. Accepting fills the empty composer and never sends.
   */
  suggestedPrompt?: string | null;
  /** The suggestion opens a prompt the person finishes: accepting it adds a space to type after. */
  suggestedPromptIsOpening?: boolean;
  /** Called while the composer holds text: when typing starts and when a turn starts or ends. */
  onStartTyping?: () => void;
  /**
   * The host that also lays out the dock and chrome shares this session so its
   * fullscreen state and the composer's agree. Defaults to the tab's session for
   * `inputMode`.
   */
  editingSession?: ComposerEditingSession;
}

const EMPTY_ARRAY: readonly QueuedMessage[] = [];
const StableMessageInput = memo(MessageInput);

interface ComposerAutocompleteHandle {
  onKeyPress: (event: ComposerKeyPressEvent) => boolean;
}

function ComposerAutocompleteBinding({
  text,
  cursor,
  recall,
  configuration,
  inputRef,
  children,
  anchorStyle,
  show,
  ref,
}: {
  text: ComposerTextSource;
  cursor: StoreApi<number>;
  recall: ComposerRecall;
  configuration: Omit<
    Parameters<typeof useAgentAutocomplete>[0],
    "userInput" | "cursorIndex" | "onAutocompleteApplied"
  >;
  inputRef: React.RefObject<MessageInputRef | null>;
  children: React.ReactNode;
  anchorStyle: React.ComponentProps<typeof View>["style"];
  show: boolean;
  ref: React.Ref<ComposerAutocompleteHandle>;
}) {
  const userInput = useSyncExternalStore(text.subscribe, text.getSnapshot, text.getSnapshot);
  const cursorIndex = useStore(cursor);
  const autocomplete = useAgentAutocomplete({
    ...configuration,
    userInput,
    cursorIndex: Math.min(cursorIndex, userInput.length),
    onAutocompleteApplied: () => inputRef.current?.focus(),
  });
  // A recalled message is sent as is; its leading `/command` must not open the picker.
  const isShown = show && !recall.isShowing(userInput);
  const handleKeyPress = autocomplete.onKeyPress;
  useImperativeHandle(ref, () => ({ onKeyPress: (event) => isShown && handleKeyPress(event) }), [
    isShown,
    handleKeyPress,
  ]);
  const selectOption = autocomplete.onSelectOption;
  const onSelect = useCallback(
    (option: AutocompleteOption) => selectOption(option, inputRef.current?.getInputSnapshot()),
    [selectOption, inputRef],
  );
  return (
    <ComposerAutocomplete
      visible={autocomplete.isVisible && isShown}
      anchorStyle={anchorStyle}
      options={autocomplete.options}
      selectedIndex={autocomplete.selectedIndex}
      onSelect={onSelect}
      status={autocomplete.status}
    >
      {children}
    </ComposerAutocomplete>
  );
}

function ComposerForgeBinding({
  text,
  configuration,
  ref,
  onResolvingChange,
}: {
  text: ComposerTextSource;
  configuration: Omit<Parameters<typeof useComposerForgeAutoAttach>[0], "text">;
  ref: React.Ref<ReturnType<typeof useComposerForgeAutoAttach>>;
  onResolvingChange: (resolving: boolean) => void;
}) {
  const value = useSyncExternalStore(text.subscribe, text.getSnapshot, text.getSnapshot);
  const binding = useComposerForgeAutoAttach({ ...configuration, text: value });
  useImperativeHandle(ref, () => binding, [binding]);
  useLayoutEffect(
    () => onResolvingChange(binding.isResolving),
    [binding.isResolving, onResolvingChange],
  );
  return null;
}

interface ComposerCancelButtonProps {
  discGlyphSize: number;
  cancelButtonStyle: (state: PressableStateCallbackType) => object[];
  handleCancelAgent: () => void;
  isConnected: boolean;
  isCancellingAgent: boolean;
  agentInterruptKeys: ReturnType<typeof useShortcutKeys>;
  t: TFunction;
}

function ComposerCancelButton({
  discGlyphSize,
  cancelButtonStyle,
  handleCancelAgent,
  isConnected,
  isCancellingAgent,
  agentInterruptKeys,
  t,
}: ComposerCancelButtonProps) {
  const accessibilityLabel = isCancellingAgent
    ? t("composer.cancel.cancelingAgent")
    : t("composer.cancel.stopAgent");
  const icon = isCancellingAgent ? (
    <LoadingSpinner size="small" color="white" />
  ) : (
    <Square size={discGlyphSize} color="white" fill="white" />
  );
  const shortcutNode = agentInterruptKeys ? <Shortcut chord={agentInterruptKeys} /> : null;
  return (
    <Tooltip delayDuration={0} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger
        onPress={handleCancelAgent}
        disabled={!isConnected || isCancellingAgent}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        style={cancelButtonStyle}
      >
        <View style={styles.cancelButtonDisc}>{icon}</View>
      </TooltipTrigger>
      <TooltipContent side="top" align="center" offset={8}>
        <View style={styles.tooltipRow}>
          <Text style={styles.tooltipText}>{t("composer.cancel.interrupt")}</Text>
          {shortcutNode}
        </View>
      </TooltipContent>
    </Tooltip>
  );
}

interface ComposerVoiceModeButtonProps {
  glyph: ToolbarGlyph;
  handleToggleRealtimeVoice: () => void;
  isConnected: boolean;
  isVoiceSwitching: boolean;
  realtimeVoiceButtonStyle: (
    state: PressableStateCallbackType & { hovered?: boolean },
  ) => (object | undefined)[];
  voiceToggleKeys: ReturnType<typeof useShortcutKeys>;
  t: TFunction;
}

function showsVoiceModeButton(input: {
  isVoiceModeForAgent: boolean;
  hasAgent: boolean;
  isAgentRunning: boolean;
  hasSendableContent: boolean;
  showVoice: boolean;
}): boolean {
  // Voice mode holds the trailing disc until there is something to send, then Send takes it.
  return (
    input.showVoice &&
    !input.isVoiceModeForAgent &&
    input.hasAgent &&
    !input.isAgentRunning &&
    !input.hasSendableContent
  );
}

function ComposerVoiceModeButton({
  glyph,
  handleToggleRealtimeVoice,
  isConnected,
  isVoiceSwitching,
  realtimeVoiceButtonStyle,
  voiceToggleKeys,
  t,
}: ComposerVoiceModeButtonProps) {
  const shortcutNode = voiceToggleKeys ? <Shortcut chord={voiceToggleKeys} /> : null;
  const renderTriggerContent = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => {
      const colorMapping =
        toolbarGlyphTone(glyph, Boolean(hovered)) === "foreground"
          ? iconForegroundMapping
          : iconForegroundMutedMapping;
      return (
        <View style={styles.voiceModeDisc}>
          {isVoiceSwitching ? (
            <LoadingSpinner size="small" color="white" />
          ) : (
            <ThemedAudioLines
              size={glyph.size}
              strokeWidth={glyph.strokeWidth}
              uniProps={colorMapping}
            />
          )}
        </View>
      );
    },
    [glyph, isVoiceSwitching],
  );
  return (
    <Tooltip delayDuration={0} enabledOnDesktop enabledOnMobile={false}>
      <TooltipTrigger
        onPress={handleToggleRealtimeVoice}
        disabled={!isConnected || isVoiceSwitching}
        accessibilityLabel={t("composer.voice.enableVoiceMode")}
        accessibilityRole="button"
        style={realtimeVoiceButtonStyle}
      >
        {renderTriggerContent}
      </TooltipTrigger>
      <TooltipContent side="top" align="center" offset={8}>
        <View style={styles.tooltipRow}>
          <Text style={styles.tooltipText}>{t("composer.voice.voiceMode")}</Text>
          {shortcutNode}
        </View>
      </TooltipContent>
    </Tooltip>
  );
}

function ComposerBase({ isPaneFocused, ...props }: ComposerProps) {
  // A compact overlay panel (agent list, explorer) covers the pane without taking its
  // focus. The composer gives up input from the moment the user asks for the panel,
  // not when its motion settles, so the exit action and autocomplete never race it.
  // Pane focus stays put, so the keyboard the panel dismisses is a blur in the
  // user's own pane: closing the panel does not bring focus back.
  const isCompact = useIsCompactFormFactor();
  const overlayPanelRequested = usePanelStore((state) => state.mobilePanel.target !== "agent");
  const coveredByOverlayPanel = isCompact && overlayPanelRequested;
  const slotContext = useMemo(
    () => ({ serverId: props.serverId, agentId: props.agentId }),
    [props.serverId, props.agentId],
  );
  return (
    <ComposerKeyboardScopeProvider
      isPaneFocused={isPaneFocused}
      isActiveComposer={isPaneFocused && !coveredByOverlayPanel}
    >
      <Slot id="chat.beforeComposer" context={slotContext} />
      <RenderProfile id="ComposerContent">
        <ComposerContent {...props} />
      </RenderProfile>
    </ComposerKeyboardScopeProvider>
  );
}

export const Composer = overridable("composer.root", ComposerBase, {
  toPlugin: ({ serverId, agentId, workspaceId }) => ({
    serverId,
    agentId,
    workspaceId: workspaceId ?? null,
  }),
  merge: (core) => core,
});

type ComposerContentProps = Omit<ComposerProps, "isPaneFocused">;

const ComposerContent = memo(ComposerContentImpl);

// oxlint-disable-next-line complexity
function ComposerContentImpl({
  agentId,
  serverId,
  workspaceId,
  projectId = null,
  onSubmitMessage,
  onClientSlashCommand,
  hasExternalContent = false,
  allowEmptySubmit = false,
  submitButtonAccessibilityLabel,
  submitButtonTestID,
  submitIcon = "arrow",
  isSubmitLoading = false,
  waitForForgeAutoAttachOnSubmit = false,
  submitBehavior = "clear",
  blurOnSubmit = false,
  textSource,
  onChangeText,
  textReplacement,
  attachments,
  attachmentScopeKeys = EMPTY_ATTACHMENT_SCOPE_KEYS,
  onOpenWorkspaceAttachment,
  onChangeAttachments,
  onForgeChangeRequestDetected,
  onForgeChangeRequestAutoAttach,
  cwd,
  clearDraft,
  autoFocus = false,
  autoFocusKey,
  onFocusInput,
  commandDraft,
  onMessageSent,
  onComposerHeightChange,
  onAttentionInputFocus,
  onAttentionPromptSend,
  agentControls,
  inputWrapperStyle,
  isCompactLayout: isCompactLayoutOverride,
  inputMode = "chat",
  editingSession: providedEditingSession,
  readOnly = false,
  submitLabel,
  placeholder,
  suggestedPrompt = null,
  suggestedPromptIsOpening = false,
  onStartTyping,
}: ComposerContentProps) {
  const mode = resolveComposerInputMode(inputMode);
  const { t } = useTranslation();
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  const agentDirectoryStatus = useHostRuntimeAgentDirectoryStatus(serverId);
  const toast = useToast();
  const toastErrorRef = useRef(toast.error);
  toastErrorRef.current = toast.error;
  const voice = useVoiceOptional();
  const voiceToggleKeys = useShortcutKeys("voice-toggle");
  const agentInterruptKeys = useShortcutKeys("agent-interrupt");
  const isDictationReady = useIsDictationReady({
    serverId,
    isConnected,
    agentDirectoryStatus,
  });

  const { settings: appSettings } = useAppSettings();

  const agentState = useSessionStore(useShallow(buildAgentStateSelector(serverId, agentId)));

  const queuedMessagesRaw = useSessionStore((state) =>
    state.sessions[serverId]?.queuedMessages?.get(agentId),
  );
  const queuedMessages = queuedMessagesRaw ?? EMPTY_ARRAY;

  const setQueuedMessages = useSessionStore((state) => state.setQueuedMessages);

  const workspaceProjectId = useSessionStore((state) =>
    workspaceId
      ? (state.sessions[serverId]?.workspaces?.get(workspaceId)?.projectId ?? null)
      : null,
  );
  // Fetched here, not only when the menu opens: `/name text` typed and sent without opening the
  // menu must still expand, or the agent receives the bare command.
  const promptCommands = usePromptSlashCommands(serverId, projectId ?? workspaceProjectId, {
    enabled: inputMode === "chat",
  });

  const isCompactFormFactor = useIsCompactFormFactor();
  const isCompactLayout = resolveCompactLayout(isCompactLayoutOverride, isCompactFormFactor);
  const controlSizing = controlSizingForLayout(isCompactFormFactor);
  const toolbarGlyph = toolbarGlyphsFor(controlSizing).icon;
  const discGlyphSize = TOOLBAR_DISC_GLYPH_SIZES[controlSizing];
  const isDesktopWebBreakpoint = resolveIsDesktopWebBreakpoint(isCompactFormFactor);
  const { finePointer: hasFinePointer } = usePointerCapabilities();
  const showsGhostPrompt = useSuggestedPromptIsGhost(isCompactLayoutOverride);
  const isDesktopLayout = resolveIsDesktopWebBreakpoint(isCompactLayout);
  const hasText = useSyncExternalStore(
    textSource.subscribe,
    () => textSource.getSnapshot().trim().length > 0,
    () => textSource.getSnapshot().trim().length > 0,
  );
  // Offered only over an empty draft, so accepting it can never add to text that is there.
  const offeredPrompt =
    !hasText && attachments.length === 0 && !readOnly && inputMode === "chat"
      ? suggestedPrompt
      : null;
  // A keyboard gets ghost text and Tab; a touch screen gets a chip to tap.
  const ghostPrompt = showsGhostPrompt ? offeredPrompt : null;
  const chipPrompt = ghostPrompt ? null : offeredPrompt;
  const messagePlaceholder =
    ghostPrompt ?? resolveMessagePlaceholder(inputMode, isDesktopLayout, t, placeholder);
  const setUserInput = onChangeText;
  const workspaceAttachments = useWorkspaceAttachmentsForScopes(attachmentScopeKeys);
  const {
    selectedAttachments,
    buildOutgoingAttachments,
    removeAttachment,
    openAttachment,
    preview: workspaceAttachmentPreview,
    beginSubmit,
    clearSentAttachments,
    completeSubmit,
    resetSuppression,
  } = composerWorkspaceAttachment.useBinding({
    normalAttachments: attachments,
    workspaceAttachments,
    onOpenWorkspaceAttachment,
  });
  const setSelectedAttachments = onChangeAttachments;
  const checkoutStatusQuery = useCheckoutStatusQuery({ serverId, cwd });
  const forgeAutoAttachRef = useRef<ReturnType<typeof useComposerForgeAutoAttach>>(null);
  const [isForgeResolving, setIsForgeResolving] = useState(false);
  const forgeConfiguration = useMemo(
    () => ({
      remoteUrl: resolveCheckoutRemoteUrl(checkoutStatusQuery.status),
      attachments,
      client,
      isConnected,
      serverId,
      cwd,
      setAttachments: setSelectedAttachments,
      onChangeRequestDetected: onForgeChangeRequestDetected,
      onChangeRequestAdded: onForgeChangeRequestAutoAttach,
    }),
    [
      checkoutStatusQuery.status,
      attachments,
      client,
      isConnected,
      serverId,
      cwd,
      setSelectedAttachments,
      onForgeChangeRequestDetected,
      onForgeChangeRequestAutoAttach,
    ],
  );
  const cursor = useMemo(() => createStore<number>(() => 0), []);
  const cursorPublication = useMemo(
    () => new AfterPaintPublication<number>((position) => cursor.setState(position)),
    [cursor],
  );
  useEffect(() => () => cursorPublication.cancel(), [cursorPublication]);
  const autocompleteRef = useRef<ComposerAutocompleteHandle>(null);
  // Only a timeline the daemon has served can be paged; a draft's id names no agent it knows.
  const canPageSentMessages = useSessionStore((state) => {
    return state.sessions[serverId]?.agentTimelineCursor.has(agentId) ?? false;
  });
  const sentMessageHistory = useMemo(
    () =>
      new SentMessageHistory(
        canPageSentMessages
          ? (request) => fetchSentMessagePage({ serverId, agentId }, request)
          : null,
      ),
    [agentId, canPageSentMessages, serverId],
  );
  const recall = useMemo(() => new ComposerRecall(sentMessageHistory), [sentMessageHistory]);
  const readLoadedSentMessages = useCallback(
    () => selectAgentSentMessages(useSessionStore.getState().sessions[serverId], agentId),
    [agentId, serverId],
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingFileAttachment[]>([]);
  const nextPendingFileId = useRef(0);
  const isUploadingFile = pendingFiles.length > 0;
  const [pendingNativeImagePastes, setPendingNativeImagePastes] = useState(0);
  const editingSession = useComposerEditingSession(inputMode, providedEditingSession);
  const isFullscreen = useComposerFullscreen(editingSession);
  const [sendError, setSendError] = useState<string | null>(null);
  const [isMessageInputFocused, setIsMessageInputFocused] = useState(false);
  const [isGithubPickerOpen, setIsGithubPickerOpen] = useState(false);
  const [githubSearchQuery, setGithubSearchQuery] = useState("");
  const [lightboxMetadata, setLightboxMetadata] = useState<AttachmentMetadata | null>(null);
  const attachButtonRef = useRef<View | null>(null);
  const messageInputRef = useRef<MessageInputRef>(null);
  const pluginAttachments = usePluginAttachmentPicker({
    serverId,
    client,
    connected: isConnected,
    attachments,
    onChangeAttachments: setSelectedAttachments,
    anchorRef: attachButtonRef,
  });
  const queryClient = useQueryClient();
  const pluginClientSlashCommands = usePluginClientSlashCommands({
    serverId,
    workspaceId,
    agentId,
  });
  const isComposerLocked = resolveIsComposerLocked(submitBehavior, isSubmitLoading);
  const keyboardHandlerIdRef = useRef(
    `message-input:${serverId}:${agentId}:${Math.random().toString(36).slice(2)}`,
  );

  const replaceUserInput = useCallback(
    (text: string, selection?: { start: number; end: number }) => {
      if (messageInputRef.current) {
        messageInputRef.current.replaceText(text, selection);
        return;
      }
      onChangeText(text);
    },
    [onChangeText],
  );

  const { isActiveComposer } = useComposerKeyboardScope();
  const pluginComposer = usePluginComposerBinding({
    enabled: inputMode === "chat",
    isActive: isActiveComposer,
    identity: {
      serverId,
      workspaceId: workspaceId ?? null,
      agentId: commandDraft ? null : agentId,
      kind: commandDraft ? "draft" : "agent",
    },
    surface: {
      getText: () => messageInputRef.current?.getText() ?? textSource.getSnapshot(),
      getSelection: () => {
        const snapshot = messageInputRef.current?.getInputSnapshot();
        if (snapshot) return snapshot.selection;
        const end = textSource.getSnapshot().length;
        return { start: end, end };
      },
      replaceText: replaceUserInput,
      setSelection: (selection) => messageInputRef.current?.setSelection(selection),
      focus: () => messageInputRef.current?.focus(),
      getAttachments: () => attachments,
      updateAttachments: setSelectedAttachments,
    },
    textSource,
    attachments,
  });

  const runClientSlashCommand = useCallback(
    ({ command, args: typedArgs }: ResolvedClientSlashCommand): boolean => {
      if (command.execution !== "immediate" || !onClientSlashCommand) {
        return false;
      }
      const args = stripChips(typedArgs);

      setSendError(null);
      setIsProcessing(true);
      if (command.keepsAttachments) {
        // The input is cleared only once the command succeeded, so a bad argument leaves the
        // text and its pending attachments for the user to fix.
        void onClientSlashCommand(command, args)
          // Chips stay: they keep their place among the attachments the command did not take.
          .then(() => replaceUserInput(chipsOnly(messageInputRef.current?.getText() ?? "")))
          .catch((error) => {
            console.error("[Composer] Failed to run client slash command:", error);
            setSendError(error instanceof Error ? error.message : String(error));
          })
          .finally(() => {
            setIsProcessing(false);
          });
        return true;
      }

      if (blurOnSubmit) {
        messageInputRef.current?.blur();
      }
      clearDraft("sent");
      replaceUserInput("");
      setSelectedAttachments([]);
      resetSuppression();
      void onClientSlashCommand(command, args)
        .catch((error) => {
          console.error("[Composer] Failed to run client slash command:", error);
          setSendError(error instanceof Error ? error.message : String(error));
        })
        .finally(() => {
          setIsProcessing(false);
        });
      return true;
    },
    [
      blurOnSubmit,
      clearDraft,
      onClientSlashCommand,
      resetSuppression,
      setSelectedAttachments,
      replaceUserInput,
    ],
  );

  // A selection from autocomplete or the palette carries no arguments; a command that takes
  // some is inserted for the user to complete instead.
  const runClientSlashCommandFromMenu = useCallback(
    (command: ClientSlashCommand): boolean => {
      const blockedByAttachments =
        !command.keepsAttachments && buildOutgoingAttachments(attachments).length > 0;
      return !command.acceptsArgs && !blockedByAttachments
        ? runClientSlashCommand({ command, args: "" })
        : false;
    },
    [attachments, buildOutgoingAttachments, runClientSlashCommand],
  );

  const runPluginClientSlashCommand = useCallback(
    (resolved: { command: (typeof pluginClientSlashCommands)[number]; args: string }): boolean => {
      if (blurOnSubmit) messageInputRef.current?.blur();
      clearDraft("sent");
      replaceUserInput("");
      setSelectedAttachments([]);
      resetSuppression();
      setSendError(null);
      executePluginClientSlashCommand({
        command: resolved.command,
        args: resolved.args,
        onError(error) {
          console.error("[Composer] Failed to run plugin client slash command:", error);
          toastErrorRef.current(error instanceof Error ? error.message : String(error));
        },
      });
      return true;
    },
    [blurOnSubmit, clearDraft, replaceUserInput, resetSuppression, setSelectedAttachments],
  );

  // `/name input` for a saved flow in an existing chat puts the flow's run card in the timeline,
  // ready to start. No message is sent and no agent turn happens.
  const runFlowSlashCommand = useCallback(
    (resolved: { name: string; input: string }) => {
      if (blurOnSubmit) messageInputRef.current?.blur();
      clearDraft("sent");
      replaceUserInput("");
      setSelectedAttachments([]);
      resetSuppression();
      setSendError(null);
      requireFlowClient(serverId)
        .flowRunPrepare({ name: resolved.name, input: resolved.input, agentId })
        .catch((error: unknown) => {
          console.error("[Composer] Failed to prepare flow run:", error);
          toastErrorRef.current(error instanceof Error ? error.message : String(error));
        });
    },
    [
      agentId,
      blurOnSubmit,
      clearDraft,
      replaceUserInput,
      resetSuppression,
      serverId,
      setSelectedAttachments,
    ],
  );

  const { pickImages } = useImageAttachmentPicker();
  const { pickFiles } = useFilePicker();
  const agentIdRef = useRef(agentId);
  const sendAgentMessageRef = useRef<
    | ((
        agentId: string,
        text: string,
        attachments: ComposerAttachment[],
        activeTurnBehavior: "interrupt" | "steer",
      ) => Promise<void>)
    | null
  >(null);
  const onSubmitMessageRef = useRef(onSubmitMessage);

  const addImages = useCallback(
    (images: ImageAttachment[]) => {
      setSelectedAttachments((prev) => [
        ...prev,
        ...images.map((metadata) => ({ kind: "image" as const, metadata })),
      ]);
    },
    [setSelectedAttachments],
  );

  const addFiles = useCallback(
    (files: UserComposerAttachment[]) => {
      setSelectedAttachments((prev) => [...prev, ...files]);
    },
    [setSelectedAttachments],
  );

  const focusInput = useCallback(() => {
    if (isNative) return;
    focusWithRetries({
      focus: () => messageInputRef.current?.focus(),
      isFocused: () => {
        const el = messageInputRef.current?.getNativeElement?.() ?? null;
        return el != null && document.activeElement === el;
      },
    });
  }, []);

  const handleWorkspaceFileDropped = useCallback(
    (payload: WorkspaceFileDragPayload) => {
      if (!workspaceId) {
        return;
      }
      const attachment = resolveWorkspaceFileDrop({ payload, serverId, workspaceId });
      if (!attachment) {
        return;
      }
      setSelectedAttachments((current) => appendWorkspaceFileAttachment(current, attachment));
      focusInput();
    },
    [focusInput, serverId, setSelectedAttachments, workspaceId],
  );

  useEffect(() => {
    onFocusInput?.(focusInput);
  }, [focusInput, onFocusInput]);

  const submitMessage = useCallback(
    async (
      text: string,
      submitAttachments: ComposerAttachment[],
      activeTurnBehavior?: MessagePayload["activeTurnBehavior"],
    ) => {
      onMessageSent?.();
      if (onSubmitMessageRef.current) {
        await onSubmitMessageRef.current({ text, attachments: submitAttachments, cwd });
        return;
      }
      if (!sendAgentMessageRef.current) {
        throw new Error(t("workspace.terminal.hostDisconnected"));
      }
      await sendAgentMessageRef.current(
        agentIdRef.current,
        text,
        submitAttachments,
        activeTurnBehavior ?? (appSettings.sendBehavior === "steer" ? "steer" : "interrupt"),
      );
    },
    [appSettings.sendBehavior, cwd, onMessageSent, t],
  );

  useEffect(() => {
    agentIdRef.current = agentId;
  }, [agentId]);

  const retryMessageIdRef = useRef<{ key: string; clientMessageId: string } | null>(null);

  useEffect(() => {
    sendAgentMessageRef.current = async (
      targetAgentId: string,
      text: string,
      sendAttachments: ComposerAttachment[],
      activeTurnBehavior: "interrupt" | "steer",
    ) => {
      if (!client) {
        throw new Error(t("workspace.terminal.hostDisconnected"));
      }
      // Include full attachment/annotation signatures so editing an annotation's note or swapping
      // an annotation never collides on the same PUA chip text and reuses an old clientMessageId.
      const attachmentSignature = sendAttachments
        .map((att) => {
          if (att.kind === "annotation") {
            return `ann:${att.id}:${att.slot}:${att.quote}:${att.note}`;
          }
          if (att.kind === "file") return `file:${att.attachment.id}`;
          if (att.kind === "image") return `img:${att.metadata.id}`;
          if ("id" in att && typeof att.id === "string") return `${att.kind}:${att.id}`;
          return att.kind;
        })
        .join("\u001f");
      const retryKey = `${targetAgentId}\0${activeTurnBehavior}\0${text}\0${attachmentSignature}`;
      const clientMessageId =
        retryMessageIdRef.current?.key === retryKey
          ? retryMessageIdRef.current.clientMessageId
          : generateAnnotationId();
      retryMessageIdRef.current = { key: retryKey, clientMessageId };
      await dispatchComposerAgentMessage({
        client,
        agentId: targetAgentId,
        text,
        attachments: sendAttachments,
        encodeImages,
        submission: createMessageSubmissionWriter(serverId),
        clientMessageId,
        activeTurnBehavior,
        activeTurnId:
          activeTurnBehavior === "steer"
            ? (selectAgentTurnPresentation(
                useSessionStore.getState().sessions[serverId],
                targetAgentId,
              ).turnId ?? undefined)
            : undefined,
      });
      retryMessageIdRef.current = null;
      onAttentionPromptSend?.();
    };
  }, [appSettings.sendBehavior, client, onAttentionPromptSend, serverId, t]);

  useEffect(() => {
    onSubmitMessageRef.current = onSubmitMessage;
  }, [onSubmitMessage]);

  const hasActiveTurn = useSessionStore(
    (state) => selectAgentTurnPresentation(state.sessions[serverId], agentId).isActive,
  );
  const isCancellingAgent = useSessionStore(
    (state) => selectAgentTurnPresentation(state.sessions[serverId], agentId).isCancelling,
  );
  const isAgentRunning = hasActiveTurn;
  // Told again when a turn starts or ends over a draft: the host forgets it at each turn start.
  useEffect(() => {
    if (hasText) onStartTyping?.();
  }, [hasText, isAgentRunning, onStartTyping]);
  // An idle chat can still stop: Stop reaches its working subagents.
  const hasWorkingSubagents = useHasWorkingSubagents(serverId, agentId);
  const showPimiQueueControls = Boolean(getDesktopHost()?.showPimiWorkspace) || isPimiAndroid();
  // Queueing behind a permission prompt would strand the message: the turn is
  // parked until the request is answered.
  const hasPendingPermission = useSessionStore((state) => {
    const pendingPermissions = state.sessions[serverId]?.pendingPermissions;
    if (!pendingPermissions) return false;
    for (const permission of pendingPermissions.values()) {
      if (permission.agentId === agentId) return true;
    }
    return false;
  });
  const activeSendBehavior = resolveActiveSendBehavior(
    appSettings.sendBehavior,
    hasPendingPermission,
  );
  const hasAgent = agentState.status !== null;

  const queueWriter = useMemo<QueueWriter>(
    () => ({
      read: (id) => useSessionStore.getState().sessions[serverId]?.queuedMessages?.get(id) ?? [],
      write: (updater) => setQueuedMessages(serverId, updater),
    }),
    [serverId, setQueuedMessages],
  );

  const patchQueuedItem = useCallback(
    (messageId: string, patch: Partial<QueuedComposerMessage> | null) => {
      queueWriter.write((prev) => {
        const list = prev.get(agentId) ?? [];
        const next = new Map(prev);
        if (patch === null) {
          const filtered = list.filter((entry) => entry.id !== messageId);
          if (filtered.length === 0) next.delete(agentId);
          else next.set(agentId, filtered);
          return next;
        }
        const updated: QueuedComposerMessage[] = [];
        for (const entry of list) {
          updated.push(entry.id === messageId ? Object.assign({}, entry, patch) : entry);
        }
        next.set(agentId, updated);
        return next;
      });
    },
    [agentId, queueWriter],
  );

  // Serialize per-agent queue RPCs so slow image encoding never reorders queued items, and track
  // locally removed/edited optimistic IDs so an in-flight enqueue never resurrects a deleted item.
  const queueMutationTailRef = useRef<Map<string, Promise<void>>>(new Map());
  const canceledOptimisticIdsRef = useRef<Set<string>>(new Set());
  const selectedAttachmentsRef = useRef(selectedAttachments);
  selectedAttachmentsRef.current = selectedAttachments;

  const enqueueQueueMutation = useCallback(
    <T,>(targetAgentId: string, operation: () => Promise<T>): Promise<T> => {
      const previous = queueMutationTailRef.current.get(targetAgentId) ?? Promise.resolve();
      const run = previous.catch(() => undefined).then(operation);
      const tail = run.then(
        () => undefined,
        () => undefined,
      );
      queueMutationTailRef.current.set(targetAgentId, tail);
      void tail.finally(() => {
        if (queueMutationTailRef.current.get(targetAgentId) === tail) {
          queueMutationTailRef.current.delete(targetAgentId);
        }
      });
      return run;
    },
    [],
  );

  const persistQueuedMessage = useCallback(
    async (queuedItem: QueuedComposerMessage) => {
      if (!client) return;
      const targetAgentId = agentId;
      await enqueueQueueMutation(targetAgentId, async () => {
        if (canceledOptimisticIdsRef.current.delete(queuedItem.id)) {
          return;
        }
        try {
          const wirePayload = prepareComposerSubmission({
            text: queuedItem.text,
            attachments: queuedItem.attachments,
          });
          const imagesData = await encodeImages(wirePayload.images);
          if (canceledOptimisticIdsRef.current.delete(queuedItem.id)) {
            return;
          }
          const response = await client.queueAgentMessage(targetAgentId, wirePayload.text, {
            messageId: queuedItem.id,
            images: imagesData ?? [],
            attachments: wirePayload.attachments,
          });
          if (canceledOptimisticIdsRef.current.delete(queuedItem.id)) {
            if (!response.dispatched) {
              void client
                .removeQueuedAgentMessage(targetAgentId, queuedItem.id)
                .catch(() => undefined);
            }
            return;
          }
          if (response.dispatched) {
            patchQueuedItem(queuedItem.id, null);
            return;
          }
          patchQueuedItem(queuedItem.id, {
            ...(response.queuedMessage?.attachments?.length
              ? { sentAttachments: response.queuedMessage.attachments }
              : {}),
            ...(response.queuedMessage?.images?.length
              ? { sentImages: response.queuedMessage.images }
              : {}),
            syncedFromServer: true,
            optimistic: false,
          });
        } catch (error) {
          canceledOptimisticIdsRef.current.delete(queuedItem.id);
          patchQueuedItem(queuedItem.id, null);
          if (
            agentIdRef.current === targetAgentId &&
            !textSource.getSnapshot().trim() &&
            selectedAttachmentsRef.current.length === 0
          ) {
            // Restore attachments before text so native chip reconciliation keeps inline annotation chips.
            setSelectedAttachments(
              composerWorkspaceAttachment.userAttachmentsOnly(queuedItem.attachments),
            );
            replaceUserInput(queuedItem.text);
          }
          setSendError(error instanceof Error ? error.message : t("composer.errors.failedToSend"));
        }
      });
    },
    [
      agentId,
      client,
      enqueueQueueMutation,
      patchQueuedItem,
      replaceUserInput,
      setSelectedAttachments,
      t,
      textSource,
    ],
  );

  const queueMessage = useCallback(
    (queuedMessage: string, queuedAttachments: ComposerAttachment[]) => {
      const result = queueComposerMessage({
        agentId,
        text: queuedMessage,
        attachments: queuedAttachments,
        queue: queueWriter,
      });
      if (!result.queued) return;
      const queuedItem = result.queued;

      if (client) {
        patchQueuedItem(queuedItem.id, { optimistic: true });
      }

      replaceUserInput("");
      setSelectedAttachments([]);
      clearDraft("sent");
      resetSuppression();
      clearSentAttachments(queuedAttachments);

      void persistQueuedMessage(queuedItem);
    },
    [
      agentId,
      clearDraft,
      clearSentAttachments,
      client,
      patchQueuedItem,
      persistQueuedMessage,
      queueWriter,
      resetSuppression,
      setSelectedAttachments,
      replaceUserInput,
    ],
  );

  const sendMessageWithContent = useCallback(
    async (
      outgoingMessage: string,
      outgoingAttachments: ComposerAttachment[],
      forceSend?: boolean,
      activeTurnBehavior?: MessagePayload["activeTurnBehavior"],
    ) => {
      const result = await submitAgentInput({
        message: outgoingMessage,
        attachments: outgoingAttachments,
        hasExternalContent,
        allowEmptySubmit,
        forceSend,
        submitBehavior,
        isAgentRunning,
        // Parent-managed submits are still valid submit paths even when the
        // transport is disconnected, because the parent decides the failure mode.
        canSubmit: Boolean(sendAgentMessageRef.current || onSubmitMessageRef.current),
        queueMessage: ({ message: queuedText, attachments: queuedAttachments }) => {
          queueMessage(queuedText, queuedAttachments);
        },
        submitMessage: async ({ message: submitText, attachments: submitAttachments }) => {
          if (submitBehavior !== "preserve-and-lock") {
            beginSubmit(submitAttachments);
          }
          await submitMessage(submitText, submitAttachments, activeTurnBehavior);
        },
        clearDraft,
        setUserInput: replaceUserInput,
        setAttachments: (nextAttachments) => {
          setSelectedAttachments(composerWorkspaceAttachment.userAttachmentsOnly(nextAttachments));
        },
        setSendError,
        setIsProcessing,
        onSubmitError: (error) => {
          console.error("[AgentInput] Failed to send message:", error);
        },
        failedToSendMessage: t("composer.errors.failedToSend"),
      });
      completeSubmit({
        result,
        outgoingAttachments,
      });
    },
    [
      allowEmptySubmit,
      beginSubmit,
      clearDraft,
      completeSubmit,
      hasExternalContent,
      isAgentRunning,
      queueMessage,
      setSelectedAttachments,
      replaceUserInput,
      submitBehavior,
      submitMessage,
      t,
    ],
  );

  const handleSubmit = useCallback(
    (payload: MessagePayload) => {
      const outgoingAttachments = buildOutgoingAttachments(attachments);
      const clientSlashCommand = resolveClientSlashCommand({
        text: payload.text,
        hasAttachments: outgoingAttachments.length > 0,
      });
      if (clientSlashCommand && runClientSlashCommand(clientSlashCommand)) {
        return;
      }
      const pluginSlashCommand = resolvePluginClientSlashCommand({
        text: payload.text,
        hasAttachments: outgoingAttachments.length > 0,
        commands: pluginClientSlashCommands,
      });
      if (pluginSlashCommand && runPluginClientSlashCommand(pluginSlashCommand)) return;
      const flowCommands = readCachedFlowSlashCommands(queryClient, serverId);
      const flowCommand = hasAgent
        ? parseFlowSlashCommand({
            text: payload.text,
            hasAttachments: outgoingAttachments.length > 0,
            commands: flowCommands,
          })
        : null;
      if (flowCommand) {
        runFlowSlashCommand(flowCommand);
        return;
      }
      const flowPrompt = resolveFlowSlashPrompt({
        text: payload.text,
        hasAttachments: outgoingAttachments.length > 0,
        commands: flowCommands,
        t,
      });

      if (blurOnSubmit) {
        messageInputRef.current?.blur();
      }
      void sendMessageWithContent(
        flowPrompt ??
          expandPromptSlashCommand({ text: payload.text, commands: promptCommands }) ??
          payload.text,
        outgoingAttachments,
        payload.forceSend,
        payload.activeTurnBehavior,
      );
    },
    [
      attachments,
      blurOnSubmit,
      buildOutgoingAttachments,
      hasAgent,
      queryClient,
      runFlowSlashCommand,
      runClientSlashCommand,
      pluginClientSlashCommands,
      promptCommands,
      runPluginClientSlashCommand,
      sendMessageWithContent,
      serverId,
      t,
    ],
  );

  const handlePickImage = useCallback(async () => {
    const newImages = await pickAndPersistImages({
      pickImages,
      persister: composerImageAttachmentPersister,
    });
    if (newImages.length === 0) return;
    addImages(newImages);
  }, [addImages, pickImages]);

  const handlePasteImage = useCallback(async () => {
    try {
      const newImages = await pickAndPersistImages({
        pickImages: async () => {
          const image = await readClipboardImage(Clipboard);
          return image ? [image] : null;
        },
        persister: composerImageAttachmentPersister,
      });
      if (newImages.length === 0) {
        toastErrorRef.current(t("composer.errors.noClipboardImage"));
        return;
      }
      addImages(newImages);
    } catch (error) {
      console.error("[Composer] Failed to paste clipboard image:", error);
      toastErrorRef.current(t("composer.errors.pasteImageFailed"));
    }
  }, [addImages, t]);

  const handleNativePasteImages = useCallback(
    (files: readonly NativePastedFile[]) => {
      setPendingNativeImagePastes((pending) => pending + 1);
      void pickAndPersistImages({
        pickImages: async () => normalizeNativePastedImages(files),
        persister: composerImageAttachmentPersister,
      })
        .then((newImages) => {
          if (newImages.length > 0) {
            addImages(newImages);
          }
          return undefined;
        })
        .catch((error) => {
          console.error("[Composer] Failed to persist pasted image:", error);
          toastErrorRef.current(t("composer.errors.pasteImageFailed"));
        })
        .finally(() => {
          setPendingNativeImagePastes((pending) => Math.max(0, pending - 1));
        });
    },
    [addImages, t],
  );

  const uploadSelectedFiles = useCallback(
    async (files: SelectedFile[]) => {
      if (files.length === 0) return;
      if (!client) {
        toastErrorRef.current(t("composer.errors.daemonClientDisconnected"));
        return;
      }

      const placeholders = files.map((file) => ({ id: nextPendingFileId.current++, file }));
      setPendingFiles((pending) => [...pending, ...placeholders]);
      try {
        const uploaded = await uploadFileAttachments({ client, files });
        addFiles(uploaded);
      } catch (error) {
        console.error("[Composer] Failed to upload file:", error);
        toastErrorRef.current(
          error instanceof Error ? error.message : t("composer.errors.uploadFailed"),
        );
      } finally {
        setPendingFiles((pending) => pending.filter((entry) => !placeholders.includes(entry)));
      }
    },
    [addFiles, client, t],
  );

  const handlePickFile = useCallback(async () => {
    if (!client) {
      toastErrorRef.current(t("composer.errors.daemonClientDisconnected"));
      return;
    }
    try {
      const files = await pickFiles();
      if (!files) return;
      await uploadSelectedFiles(files);
    } catch (error) {
      console.error("[Composer] Failed to upload file:", error);
      toastErrorRef.current(
        error instanceof Error ? error.message : t("composer.errors.uploadFailed"),
      );
    }
  }, [client, pickFiles, t, uploadSelectedFiles]);

  const handleGenericFilesDropped = useCallback(
    async (items: DroppedItem[]) => {
      try {
        const files = droppedItemsToSelectedFiles(items);
        if (files.length === 0) return;
        if (!client || !isConnected) {
          toastErrorRef.current(t("composer.errors.daemonClientDisconnected"));
          return;
        }
        await uploadSelectedFiles(files);
      } catch (error) {
        console.error("[Composer] Failed to upload dropped files:", error);
        toastErrorRef.current(
          error instanceof Error ? error.message : t("composer.errors.uploadFailed"),
        );
      }
    },
    [client, isConnected, t, uploadSelectedFiles],
  );

  const handleRemoveAttachment = useCallback(
    (index: number) => {
      forgeAutoAttachRef.current?.markForgeAttachmentRemoved(selectedAttachments[index]);
      const didRemoveWorkspaceAttachment = removeAttachment({
        selectedAttachments,
        index,
      });
      if (didRemoveWorkspaceAttachment) {
        return;
      }
      setSelectedAttachments((prev) =>
        removeComposerAttachmentAtIndex({ attachments: prev, index, deleteAttachments }),
      );
    },
    [removeAttachment, selectedAttachments, setSelectedAttachments],
  );

  const handleChangeAnnotationNote = useCallback(
    (id: string, note: string) => {
      setSelectedAttachments((current) =>
        current.map((attachment) =>
          attachment.kind === "annotation" && attachment.id === id
            ? { ...attachment, note }
            : attachment,
        ),
      );
    },
    [setSelectedAttachments],
  );

  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const removeChip = useCallback((slot: number) => {
    const input = messageInputRef.current;
    if (!input) return;
    const { text, selection } = input.getInputSnapshot();
    const index = text.indexOf(chipChar(slot));
    if (index < 0) return;
    const caret = selection.start > index ? selection.start - 1 : selection.start;
    input.replaceText(text.slice(0, index) + text.slice(index + 1), { start: caret, end: caret });
  }, []);
  const chips = useMemo<ComposerEditorChips | undefined>(() => {
    if (!isWeb || inputMode !== "chat") return undefined;
    const annotations = annotationsOf(attachments);
    return {
      render: (slot) => {
        const annotation = annotations.find((candidate) => candidate.slot === slot);
        if (!annotation) return null;
        return (
          <InlineAnnotationChip
            serverId={serverId}
            controller={pluginComposer}
            annotation={annotation}
            index={annotations.indexOf(annotation)}
            disabled={isComposerLocked}
            onRemoveSlot={removeChip}
            onChangeNote={handleChangeAnnotationNote}
            onFocusComposer={focusInput}
          />
        );
      },
      plainText: (slot) => {
        const annotation = annotations.find((candidate) => candidate.slot === slot);
        return annotation ? `[${annotationChipLabel(annotation)}]` : "";
      },
      copy: (text) => {
        const slots = new Set(chipPositions(text).map((chip) => chip.slot));
        return JSON.stringify({
          text,
          annotations: annotations.filter((annotation) => slots.has(annotation.slot)),
        });
      },
      paste: (payload) => {
        const parsed = parseCopiedChips(payload);
        if (!parsed) return null;
        const newSlotFor = new Map<number, number>();
        setSelectedAttachments((current, { reservedSlots }) => {
          const used = new Set([...annotationsOf(current).map((a) => a.slot), ...reservedSlots]);
          const clones: AnnotationAttachment[] = [];
          for (const annotation of parsed.annotations) {
            const slot = lowestFreeSlot(used);
            if (slot === null) break;
            used.add(slot);
            newSlotFor.set(annotation.slot, slot);
            clones.push({ ...annotation, id: generateAnnotationId(), slot });
          }
          return [...current, ...clones];
        });
        return parsed.text.replace(CHIP_CHARACTERS, (char) => {
          const slot = newSlotFor.get(chipSlot(char));
          return slot === undefined ? "" : chipChar(slot);
        });
      },
    };
  }, [
    attachments,
    focusInput,
    handleChangeAnnotationNote,
    inputMode,
    isComposerLocked,
    pluginComposer,
    removeChip,
    serverId,
    setSelectedAttachments,
  ]);

  // The editor owns the text; this keeps its chips and the draft's annotations in step. Run again
  // when the draft's text is replaced, since a hydrated draft may predate its chips.
  useEffect(() => {
    const input = messageInputRef.current;
    if (!isWeb || !input) return;
    const { text, selection } = input.getInputSnapshot();
    const placement = reconcileAfterAttachmentsChange({
      text,
      caret: selection.end,
      annotations: annotationsOf(attachments),
    });
    if (placement) {
      input.replaceText(placement.text, { start: placement.caret, end: placement.caret });
    }
  }, [attachments, textReplacement.key]);

  const annotationCount = annotationsOf(attachments).length;
  const previousAnnotationCount = useRef(annotationCount);
  useEffect(() => {
    const previous = previousAnnotationCount.current;
    previousAnnotationCount.current = annotationCount;
    if (annotationCount === previous) return;
    AccessibilityInfo.announceForAccessibility(
      t(annotationCount > previous ? "chips.announceAdded" : "chips.announceRemoved"),
    );
  }, [annotationCount, t]);

  const handleOpenAttachment = useCallback(
    (attachment: ComposerAttachment) => {
      openComposerAttachment({
        attachment,
        setLightboxMetadata,
        openWorkspaceAttachment: openAttachment,
        openExternalUrl: (url) => {
          void openExternalUrl(url);
        },
      });
    },
    [openAttachment],
  );

  const handleCancelAgent = useCallback(() => {
    const targetAgentId = agentIdRef.current;
    const cancellation = cancelComposerAgent({
      client,
      agentId: targetAgentId,
      isAgentRunning: isAgentRunning || hasWorkingSubagents,
      isCancellingAgent,
      isConnected,
    });
    if (!cancellation) return;
    const requestId = getHostRuntimeStore().beginAgentCancellation(serverId, targetAgentId);
    void cancellation
      .catch((error) => {
        const message = resolveErrorMessage(error);
        if (message && message.trim().length > 0) {
          toastErrorRef.current(message);
        }
      })
      .finally(() => {
        getHostRuntimeStore().settleAgentCancellation(serverId, targetAgentId, requestId);
      });
    messageInputRef.current?.focus();
  }, [client, hasWorkingSubagents, isAgentRunning, isCancellingAgent, isConnected, serverId]);

  const focusMessageInputForKeyboardAction = useCallback(() => {
    focusMessageInputWithPlatformStrategy(messageInputRef);
  }, []);

  const isVoiceModeForAgent = resolveIsVoiceModeForAgent(voice, serverId, agentId);

  const handleToggleRealtimeVoice = useCallback(() => {
    attemptStartRealtimeVoice({
      voice,
      isConnected,
      hasAgent,
      serverId,
      agentId,
      toastErrorRef,
    });
  }, [agentId, hasAgent, isConnected, serverId, voice]);

  const handleEditQueuedMessage = useCallback(
    (id: string) => {
      if (textSource.getSnapshot().trim() || selectedAttachments.length) {
        toastErrorRef.current(t("composer.errors.finishDraftBeforeEditingQueue"));
        return;
      }
      const existing = queueWriter.read(agentId).find((entry) => entry.id === id);
      const result = editQueuedComposerMessage({
        agentId,
        messageId: id,
        queue: queueWriter,
      });
      if (!result) return;
      if (existing?.optimistic) {
        canceledOptimisticIdsRef.current.add(id);
      }
      if ((existing?.syncedFromServer || existing?.optimistic) && client) {
        const targetAgentId = agentId;
        void enqueueQueueMutation(targetAgentId, () =>
          client.removeQueuedAgentMessage(targetAgentId, id).catch(() => undefined),
        );
      }
      // Restore attachments before text so native chip reconciliation keeps inline annotation chips.
      setSelectedAttachments(result.attachments);
      replaceUserInput(result.text);
    },
    [
      agentId,
      client,
      enqueueQueueMutation,
      queueWriter,
      replaceUserInput,
      selectedAttachments.length,
      setSelectedAttachments,
      t,
      textSource,
    ],
  );

  const handleRemoveQueuedMessage = useCallback(
    (id: string) => {
      const removed = removeQueuedComposerMessage({ agentId, messageId: id, queue: queueWriter });
      if (removed?.optimistic) {
        canceledOptimisticIdsRef.current.add(id);
      }
      if ((removed?.syncedFromServer || removed?.optimistic) && client) {
        const targetAgentId = agentId;
        void enqueueQueueMutation(targetAgentId, () =>
          client.removeQueuedAgentMessage(targetAgentId, id).catch(() => undefined),
        );
      }
    },
    [agentId, client, enqueueQueueMutation, queueWriter],
  );

  const handleReorderQueuedMessages = useCallback(
    (orderedIds: string[]) => {
      const result = reorderQueuedComposerMessages({
        agentId,
        orderedIds,
        queue: queueWriter,
      });
      if (!result.changed || !client) return;
      const targetAgentId = agentId;
      void enqueueQueueMutation(targetAgentId, () =>
        client.reorderQueuedAgentMessages(targetAgentId, result.nextIds).catch(() => {
          reorderQueuedComposerMessages({
            agentId: targetAgentId,
            orderedIds: result.previousIds,
            queue: queueWriter,
          });
        }),
      );
    },
    [agentId, client, enqueueQueueMutation, queueWriter],
  );

  const handleMoveQueuedMessage = useCallback(
    (id: string, direction: "up" | "down") => {
      const current = queueWriter.read(agentId);
      const index = current.findIndex((entry) => entry.id === id);
      if (index < 0) return;
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= current.length) return;
      const nextIds = current.map((entry) => entry.id);
      const [moved] = nextIds.splice(index, 1);
      if (!moved) return;
      nextIds.splice(targetIndex, 0, moved);
      handleReorderQueuedMessages(nextIds);
    },
    [agentId, handleReorderQueuedMessages, queueWriter],
  );

  const handleSendQueuedNow = useCallback(
    async (id: string) => {
      if (!sendAgentMessageRef.current && !onSubmitMessageRef.current) return;
      const existing = queueWriter.read(agentId).find((entry) => entry.id === id);
      if (
        (existing?.syncedFromServer || existing?.optimistic) &&
        client &&
        !onSubmitMessageRef.current
      ) {
        const targetAgentId = agentId;
        removeQueuedComposerMessage({ agentId: targetAgentId, messageId: id, queue: queueWriter });
        setSendError(null);
        const restoreExisting = () => {
          queueWriter.write((prev) => {
            const list = prev.get(targetAgentId) ?? [];
            if (list.some((entry) => entry.id === existing.id)) return prev;
            const next = new Map(prev);
            next.set(targetAgentId, [existing, ...list]);
            return next;
          });
        };
        try {
          const response = await enqueueQueueMutation(targetAgentId, () =>
            client.sendQueuedAgentMessageNow(targetAgentId, id, {
              activeTurnBehavior: "steer",
            }),
          );
          if (response.status === "submitted") {
            onMessageSent?.();
            onAttentionPromptSend?.();
          } else if (response.status === "failed") {
            restoreExisting();
            setSendError(response.error ?? t("composer.errors.failedToSend"));
          }
        } catch (error) {
          restoreExisting();
          setSendError(error instanceof Error ? error.message : t("composer.errors.failedToSend"));
        }
        return;
      }
      const result = await sendQueuedComposerMessageNow({
        agentId,
        messageId: id,
        queue: queueWriter,
        submitMessage: ({ text, attachments: queuedAttachments }) =>
          submitMessage(text, queuedAttachments, "steer"),
        failedToSendMessage: t("composer.errors.failedToSend"),
      });
      if (result.status === "failed") {
        setSendError(result.errorMessage);
      }
    },
    [
      agentId,
      client,
      enqueueQueueMutation,
      onAttentionPromptSend,
      onMessageSent,
      queueWriter,
      submitMessage,
      t,
    ],
  );

  const handleQueue = useCallback(
    (payload: MessagePayload) => {
      const outgoingAttachments = buildOutgoingAttachments(attachments);
      const clientSlashCommand = resolveClientSlashCommand({
        text: payload.text,
        hasAttachments: outgoingAttachments.length > 0,
      });
      if (clientSlashCommand && runClientSlashCommand(clientSlashCommand)) {
        return;
      }
      const pluginSlashCommand = resolvePluginClientSlashCommand({
        text: payload.text,
        hasAttachments: outgoingAttachments.length > 0,
        commands: pluginClientSlashCommands,
      });
      if (pluginSlashCommand && runPluginClientSlashCommand(pluginSlashCommand)) return;
      const flowCommands = readCachedFlowSlashCommands(queryClient, serverId);
      const flowCommand = hasAgent
        ? parseFlowSlashCommand({
            text: payload.text,
            hasAttachments: outgoingAttachments.length > 0,
            commands: flowCommands,
          })
        : null;
      if (flowCommand) {
        runFlowSlashCommand(flowCommand);
        return;
      }
      const flowPrompt = resolveFlowSlashPrompt({
        text: payload.text,
        hasAttachments: outgoingAttachments.length > 0,
        commands: flowCommands,
        t,
      });
      queueMessage(
        flowPrompt ??
          expandPromptSlashCommand({ text: payload.text, commands: promptCommands }) ??
          payload.text,
        outgoingAttachments,
      );
    },
    [
      attachments,
      buildOutgoingAttachments,
      hasAgent,
      pluginClientSlashCommands,
      promptCommands,
      queryClient,
      queueMessage,
      runFlowSlashCommand,
      runClientSlashCommand,
      runPluginClientSlashCommand,
      serverId,
      t,
    ],
  );

  const hasSendableContent = hasText || selectedAttachments.length > 0;

  // An open autocomplete owns the arrows; otherwise they may recall sent messages.
  // A recalled message comes back with its annotations as chips.
  const showRecalled = useCallback(
    (sentText: string) => {
      const message = readLoadedSentMessages().find((candidate) => candidate.text === sentText);
      // The text being replaced takes its chips with it; their annotations go too, so the sync
      // above does not mistake them for annotations still waiting for a chip.
      const replaced = new Set(
        chipPositions(messageInputRef.current?.getText() ?? "").map((chip) => chip.slot),
      );
      let restoredText = sentText;
      setSelectedAttachments((current, { reservedSlots }) => {
        const kept = current.filter(
          (attachment) => attachment.kind !== "annotation" || !replaced.has(attachment.slot),
        );
        const restored = restoreSentChips({
          text: sentText,
          attachments: message?.attachments ?? [],
          reserved: [...annotationsOf(kept).map((annotation) => annotation.slot), ...reservedSlots],
          newId: generateAnnotationId,
        });
        restoredText = restored.text;
        return [...kept, ...restored.annotations];
      });
      replaceUserInput(restoredText);
      recall.setShown(restoredText);
    },
    [readLoadedSentMessages, recall, replaceUserInput, setSelectedAttachments],
  );

  const acceptSuggestedPrompt = useCallback(() => {
    if (!offeredPrompt) return;
    const text = suggestedPromptIsOpening ? `${offeredPrompt} ` : offeredPrompt;
    replaceUserInput(text, { start: text.length, end: text.length });
    messageInputRef.current?.focus();
  }, [offeredPrompt, replaceUserInput, suggestedPromptIsOpening]);

  const handleCommandKeyPress = useCallback(
    (event: ComposerKeyPressEvent) => {
      if (autocompleteRef.current?.onKeyPress(event)) return true;
      if (
        ghostPrompt &&
        !isFullscreen &&
        event.key === "Tab" &&
        !event.hasModifier &&
        event.input.text === ""
      ) {
        event.preventDefault();
        acceptSuggestedPrompt();
        return true;
      }
      const pluginConsumed = pluginComposer.handleKey({
        key: event.key,
        hasModifier: event.hasModifier,
        text: event.input.text,
        selection: event.input.selection,
      });
      if (pluginConsumed) {
        event.preventDefault();
        return true;
      }
      const recalled = recall.handleKeyPress(event, readLoadedSentMessages);
      if (recalled === null) return false;
      event.preventDefault();
      if (recalled.kind === "show") showRecalled(recalled.text);
      return true;
    },
    [
      acceptSuggestedPrompt,
      ghostPrompt,
      isFullscreen,
      pluginComposer,
      readLoadedSentMessages,
      recall,
      showRecalled,
    ],
  );

  // An Up pressed ahead of an older page shows its message once the page arrives.
  useEffect(
    () =>
      sentMessageHistory.subscribe(() => {
        const input = messageInputRef.current?.getInputSnapshot();
        if (!input) return;
        const recalledText = recall.resume(input, readLoadedSentMessages);
        if (recalledText !== null) showRecalled(recalledText);
      }),
    [readLoadedSentMessages, recall, showRecalled, sentMessageHistory],
  );

  const cancelButtonStyle = useCallback(
    (state: PressableStateCallbackType) =>
      buildCancelButtonStyle(state.pressed, isConnected, isCancellingAgent),
    [isConnected, isCancellingAgent],
  );

  const isVoiceSwitching = voice?.isVoiceSwitching ?? false;
  const voiceButtonDisabled = !isConnected || isVoiceSwitching;
  const realtimeVoiceButtonStyle = useCallback(
    (state: PressableStateCallbackType & { hovered?: boolean }) =>
      buildRealtimeVoiceButtonStyle(state.pressed, voiceButtonDisabled),
    [voiceButtonDisabled],
  );

  const activeActionContent = useMemo(
    () => (
      <ComposerCancelButton
        discGlyphSize={discGlyphSize}
        cancelButtonStyle={cancelButtonStyle}
        handleCancelAgent={handleCancelAgent}
        isConnected={isConnected}
        isCancellingAgent={isCancellingAgent}
        agentInterruptKeys={agentInterruptKeys}
        t={t}
      />
    ),
    [
      agentInterruptKeys,
      discGlyphSize,
      cancelButtonStyle,
      handleCancelAgent,
      isCancellingAgent,
      isConnected,
      t,
    ],
  );

  const voiceModeContent = useMemo(
    () =>
      showsVoiceModeButton({
        isVoiceModeForAgent,
        hasAgent,
        isAgentRunning,
        hasSendableContent,
        showVoice: mode.showVoice,
      }) ? (
        <View style={styles.rightControls}>
          <ComposerVoiceModeButton
            glyph={toolbarGlyph}
            handleToggleRealtimeVoice={handleToggleRealtimeVoice}
            isConnected={isConnected}
            isVoiceSwitching={isVoiceSwitching}
            realtimeVoiceButtonStyle={realtimeVoiceButtonStyle}
            voiceToggleKeys={voiceToggleKeys}
            t={t}
          />
        </View>
      ) : null,
    [
      toolbarGlyph,
      handleToggleRealtimeVoice,
      hasAgent,
      hasSendableContent,
      isAgentRunning,
      isConnected,
      isVoiceModeForAgent,
      isVoiceSwitching,
      mode.showVoice,
      realtimeVoiceButtonStyle,
      t,
      voiceToggleKeys,
    ],
  );

  const beforeVoiceContent = useMemo(
    () =>
      hasAgent ? (
        <View style={styles.contextWindowMeterSlot}>
          <ContextWindowMeter
            serverId={serverId}
            agentId={agentId}
            maxTokens={agentState.contextWindowMaxTokens}
            usedTokens={agentState.contextWindowUsedTokens}
            totalCostUsd={agentState.totalCostUsd}
            cacheHitPercentage={agentState.cacheHitPercentage}
            toolbarRing={TOOLBAR_RINGS[controlSizing]}
          />
        </View>
      ) : null,
    [
      hasAgent,
      serverId,
      agentId,
      agentState.contextWindowMaxTokens,
      agentState.contextWindowUsedTokens,
      agentState.totalCostUsd,
      agentState.cacheHitPercentage,
      controlSizing,
    ],
  );

  const hasGithubAttachment = useMemo(
    () =>
      selectedAttachments.some(
        (attachment) =>
          attachment.kind === "forge_change_request" ||
          attachment.kind === "forge_issue" ||
          attachment.kind === "github_pr" ||
          attachment.kind === "github_issue",
      ),
    [selectedAttachments],
  );
  // Composer stays mounted for each focused agent, so avoid a forge CLI call
  // until the forge-specific picker or attachment presentation is visible.
  const { forge } = useCheckoutPrStatusQuery({
    serverId,
    cwd,
    enabled: isConnected && cwd.trim().length > 0 && (isGithubPickerOpen || hasGithubAttachment),
  });
  const forgePresentation = useMemo(() => getForgePresentation(forge), [forge]);

  const githubSearchQueryTrimmed = githubSearchQuery.trim();
  const githubSearchResultsQuery = useForgeSearchQuery({
    client,
    serverId,
    cwd,
    query: githubSearchQueryTrimmed,
    enabled: resolveGithubSearchEnabled(isGithubPickerOpen, isConnected, cwd),
  });

  const githubSearchItemsRaw = githubSearchResultsQuery.data?.items;
  const githubSearchItems = useMemo(() => githubSearchItemsRaw ?? [], [githubSearchItemsRaw]);
  const githubSearchOptions: ComboboxOption[] = useMemo(
    () =>
      githubSearchItems.map((item) => {
        const presentation = getForgePresentation(item.forge ?? "github");
        const numberPrefix =
          item.kind === "change_request"
            ? presentation.numberPrefix
            : presentation.issueNumberPrefix;
        return {
          id: `${item.kind}:${item.number}`,
          label: `${numberPrefix}${item.number} ${item.title}`,
          description: githubSearchQueryTrimmed,
        };
      }),
    [githubSearchItems, githubSearchQueryTrimmed],
  );

  const attachmentMenuItems = useMemo<AttachmentMenuItem[]>(() => {
    const items: AttachmentMenuItem[] = [
      {
        id: "image",
        label: t("composer.attachments.addImage"),
        icon: <ThemedImageIcon size={ICON_SIZE.md} uniProps={iconForegroundMutedMapping} />,
        onSelect: () => {
          void handlePickImage();
        },
      },
    ];
    if (isNative) {
      items.push({
        id: "paste-image",
        label: t("composer.attachments.pasteImage"),
        icon: <ThemedClipboardPaste size={ICON_SIZE.md} uniProps={iconForegroundMutedMapping} />,
        onSelect: () => {
          void handlePasteImage();
        },
      });
    }
    items.push(
      {
        id: "github",
        label: t("composer.attachments.addIssueOrPr", {
          context: forgePresentation.changeRequestContext,
        }),
        icon: renderForgeAttachmentIcon(forgePresentation.icon),
        onSelect: () => {
          setIsGithubPickerOpen(true);
        },
      },
      ...pluginAttachments.menuItems,
      {
        id: "file",
        label: t("composer.attachments.addFile"),
        icon: <ThemedPaperclip size={ICON_SIZE.md} uniProps={iconForegroundMutedMapping} />,
        onSelect: () => {
          void handlePickFile();
        },
      },
    );
    return items;
  }, [
    forgePresentation,
    handlePasteImage,
    handlePickFile,
    handlePickImage,
    pluginAttachments.menuItems,
    t,
  ]);

  const handleToggleGithubItem = useCallback(
    (item: ForgeSearchItem) => {
      const nextAttachments = toggleForgeAttachmentFromPicker({
        current: attachments,
        item,
        markForgeAttachmentRemoved: (attachment) =>
          forgeAutoAttachRef.current?.markForgeAttachmentRemoved(attachment),
      });
      setSelectedAttachments(nextAttachments);
      setIsGithubPickerOpen(false);
      setGithubSearchQuery("");
    },
    [attachments, setSelectedAttachments, setGithubSearchQuery, setIsGithubPickerOpen],
  );

  const leftContent = useMemo(
    () =>
      renderLeftContent({
        agentControls,
        agentId,
        serverId,
        focusInput,
        isCompactLayout,
        showAgentControls: mode.showAgentControls,
      }),
    [agentControls, agentId, focusInput, isCompactLayout, mode.showAgentControls, serverId],
  );

  const handleAttachButtonRef = useCallback((node: View | null) => {
    attachButtonRef.current = node;
  }, []);

  const handleSelectionChange = useCallback(
    (selection: { start: number; end: number }) => {
      if (isWeb) {
        cursorPublication.stage(selection.start);
      } else {
        cursor.setState(selection.start);
      }
      pluginComposer.notifyInput();
    },
    [cursorPublication, cursor, pluginComposer],
  );

  const handleFocusChange = useCallback(
    (focused: boolean) => {
      setIsMessageInputFocused(focused);
      if (focused) {
        onAttentionInputFocus?.();
      }
    },
    [onAttentionInputFocus],
  );

  const handleLightboxClose = useCallback(() => {
    setLightboxMetadata(null);
  }, []);
  const lightboxSource = useMemo<ImageLightboxSource | null>(
    () => (lightboxMetadata ? { type: "attachment", metadata: lightboxMetadata } : null),
    [lightboxMetadata],
  );

  const handleGithubPickerOpenChange = useCallback(
    (open: boolean) => {
      setIsGithubPickerOpen(open);
      if (!open) {
        setGithubSearchQuery("");
      }
    },
    [setGithubSearchQuery],
  );

  const renderGithubPickerOption = useCallback(
    ({ option, active }: { option: ComboboxOption; selected: boolean; active: boolean }) => {
      const item = findForgeItemByOption(githubSearchItems, option.id);
      if (!item) {
        return <View key={option.id} />;
      }
      const selected = isAttachmentSelectedForForgeItem(selectedAttachments, item);
      return (
        <GithubPickerOption
          key={option.id}
          testID={`composer-github-option-${option.id}`}
          label={option.label}
          selected={selected}
          active={active}
          item={item}
          onToggle={handleToggleGithubItem}
        />
      );
    },
    [githubSearchItems, selectedAttachments, handleToggleGithubItem],
  );

  const isIdeChat = useIdeChatDensity();
  // Fullscreen fills the dock slot: the chain down to the input stretches and drops
  // the inline padding, which the fullscreen presentation supplies itself.
  const inputAreaContainerStyle = useMemo(
    () => [
      styles.inputAreaContainer,
      isIdeChat && styles.inputAreaContainerIde,
      isComposerLocked && styles.inputAreaLocked,
      isFullscreen && styles.inputAreaFullscreen,
    ],
    [isComposerLocked, isFullscreen, isIdeChat],
  );
  const inputAreaContentStyle = useMemo(
    () => [styles.inputAreaContent, isFullscreen && styles.fullscreenFill],
    [isFullscreen],
  );
  const messageInputContainerStyle = useMemo(
    () => [styles.messageInputContainer, isFullscreen && styles.fullscreenFill],
    [isFullscreen],
  );

  const attachmentTray = useMemo(
    () =>
      renderAttachmentTray({
        serverId,
        pluginComposer,
        selectedAttachments,
        pendingFiles,
        isComposerLocked,
        handleOpenAttachment,
        handleRemoveAttachment,
        handleChangeAnnotationNote,
        focusInput,
        labels: {
          openImage: t("composer.attachments.openImage"),
          removeImage: t("composer.attachments.removeImage"),
          removeFile: t("composer.attachments.removeFile"),
          openGithub: (kind: string, numberLabel: string) =>
            t("composer.attachments.openGithub", { kind, number: numberLabel }),
          removeGithub: (kind: string, numberLabel: string) =>
            t("composer.attachments.removeGithub", { kind, number: numberLabel }),
        },
      }),
    [
      handleOpenAttachment,
      handleRemoveAttachment,
      handleChangeAnnotationNote,
      focusInput,
      isComposerLocked,
      serverId,
      pluginComposer,
      selectedAttachments,
      pendingFiles,
      t,
    ],
  );

  const queueList = useMemo(
    () => (
      <QueuedMessagesTray
        queuedMessages={queuedMessages}
        onEdit={handleEditQueuedMessage}
        onSendNow={handleSendQueuedNow}
        onMove={handleMoveQueuedMessage}
        onReorder={handleReorderQueuedMessages}
        onRemove={handleRemoveQueuedMessage}
        editLabel={t("composer.attachments.editQueuedMessage")}
        sendNowLabel={t(
          isAgentRunning
            ? "composer.attachments.steerQueuedMessageNow"
            : "composer.attachments.sendQueuedMessageNow",
        )}
        moveUpLabel={t("composer.attachments.moveQueuedMessageUp")}
        moveDownLabel={t("composer.attachments.moveQueuedMessageDown")}
        dragLabel={t("composer.attachments.dragToReorderQueuedMessage")}
        removeLabel={t("composer.attachments.removeQueuedMessage")}
        heading={showPimiQueueControls ? t("composer.input.queued") : undefined}
        glyph={showPimiQueueControls ? toolbarGlyph : undefined}
      />
    ),
    [
      handleEditQueuedMessage,
      handleMoveQueuedMessage,
      handleRemoveQueuedMessage,
      handleReorderQueuedMessages,
      handleSendQueuedNow,
      isAgentRunning,
      queuedMessages,
      showPimiQueueControls,
      t,
      toolbarGlyph,
    ],
  );

  const autocompleteConfiguration = useMemo(
    () => ({
      setUserInput: replaceUserInput,
      serverId,
      agentId,
      projectId: projectId ?? workspaceProjectId,
      draft: commandDraft,
      onClientSlashCommand: runClientSlashCommandFromMenu,
      pluginClientSlashCommands,
    }),
    [
      replaceUserInput,
      serverId,
      agentId,
      projectId,
      workspaceProjectId,
      commandDraft,
      runClientSlashCommandFromMenu,
      pluginClientSlashCommands,
    ],
  );

  const isSubmitLoadingVisible =
    isProcessing || isSubmitLoading || isUploadingFile || pendingNativeImagePastes > 0;
  const isSubmitDisabled =
    isSubmitLoadingVisible || (waitForForgeAutoAttachOnSubmit && isForgeResolving);

  // Disable drops while submitting/uploading: the submit path clears and restores attachments,
  // so a drop in that window would be lost or land on a locked draft. `disabled` hides the
  // backdrop and rejects the drop atomically, instead of accepting a drop with no feedback.
  useFileDrop(
    {
      onFiles: addImages,
      onGenericFiles: handleGenericFilesDropped,
      onWorkspaceFile: handleWorkspaceFileDropped,
    },
    { disabled: isSubmitLoadingVisible },
  );

  // Focusing the composer on a touch screen raises the on-screen keyboard over the conversation.
  const messageInputAutoFocus = autoFocus && isDesktopWebBreakpoint && hasFinePointer;
  const submitLoadingPressHandler = isAgentRunning ? handleCancelAgent : undefined;
  const sendErrorNode = useMemo(
    () =>
      sendError ? (
        <Text accessibilityRole="alert" style={styles.sendErrorText}>
          {sendError}
        </Text>
      ) : null,
    [sendError],
  );
  const githubEmptyText = githubSearchResultsQuery.isFetching
    ? t("composer.github.searching")
    : t("composer.github.noResults");

  return (
    <>
      <ComposerKeyboardRegistration
        handlerId={keyboardHandlerIdRef.current}
        messageInputRef={messageInputRef}
        isAgentRunning={isAgentRunning}
        isCancellingAgent={isCancellingAgent}
        isConnected={isConnected}
        handleCancelAgent={handleCancelAgent}
        focusMessageInputForKeyboardAction={focusMessageInputForKeyboardAction}
        isMessageInputFocused={isMessageInputFocused}
      />
      <View
        style={
          isFullscreen ? animatedStaticStyles.fullscreenContainer : animatedStaticStyles.container
        }
      >
        <AttachmentLightbox source={lightboxSource} onClose={handleLightboxClose} />
        {workspaceAttachmentPreview}
        {/* Input area */}
        <View style={inputAreaContainerStyle}>
          <View style={inputAreaContentStyle}>
            {isFullscreen ? null : queueList}
            {!isFullscreen && sendErrorNode}
            {!isFullscreen && chipPrompt ? (
              <View style={styles.suggestedPromptRow}>
                <Button
                  variant="secondary"
                  size="sm"
                  numberOfLines={1}
                  onPress={acceptSuggestedPrompt}
                  style={styles.suggestedPromptChip}
                  accessibilityLabel={t("composer.suggestion.use", { prompt: chipPrompt })}
                  testID="composer-suggested-prompt-chip"
                >
                  {chipPrompt}
                </Button>
              </View>
            ) : null}

            <ComposerAutocompleteBinding
              text={textSource}
              cursor={cursor}
              recall={recall}
              inputRef={messageInputRef}
              anchorStyle={messageInputContainerStyle}
              show={mode.showAutocomplete && !isFullscreen}
              ref={autocompleteRef}
              configuration={autocompleteConfiguration}
            >
              <ComposerForgeBinding
                text={textSource}
                configuration={forgeConfiguration}
                ref={forgeAutoAttachRef}
                onResolvingChange={setIsForgeResolving}
              />

              {inputMode === "chat" && agentId ? (
                <SlashCommandCenterActions
                  serverId={serverId}
                  agentId={agentId}
                  draft={commandDraft}
                  editingSession={editingSession}
                  runClient={runClientSlashCommandFromMenu}
                />
              ) : null}
              {/* MessageInput handles everything: text, dictation, attachments, all buttons */}
              <RenderProfile id="MessageInput">
                <StableMessageInput
                  ref={messageInputRef}
                  editingSession={editingSession}
                  submissionError={sendErrorNode}
                  value={textSource.getSnapshot()}
                  onChangeText={setUserInput}
                  onSubmit={handleSubmit}
                  hasExternalContent={hasExternalContent}
                  allowEmptySubmit={allowEmptySubmit}
                  submitButtonAccessibilityLabel={submitButtonAccessibilityLabel}
                  submitButtonTestID={submitButtonTestID}
                  submitIcon={submitIcon}
                  isSubmitDisabled={isSubmitDisabled}
                  isSubmitLoading={isSubmitLoadingVisible}
                  preserveHeightOnSubmit={submitBehavior === "preserve-and-lock"}
                  attachments={selectedAttachments}
                  chips={chips}
                  cwd={cwd}
                  attachmentMenuItems={attachmentMenuItems}
                  onAttachButtonRef={handleAttachButtonRef}
                  onAddImages={addImages}
                  onPasteImages={handleNativePasteImages}
                  client={client}
                  isReadyForDictation={isDictationReady}
                  placeholder={messagePlaceholder}
                  acceptHintLabel={ghostPrompt ? t("composer.suggestion.tab") : undefined}
                  autoFocus={messageInputAutoFocus}
                  autoFocusKey={`${serverId}:${agentId}:${autoFocusKey ?? ""}`}
                  disabled={isSubmitLoading}
                  leftContent={leftContent}
                  beforeVoiceContent={beforeVoiceContent}
                  voiceModeContent={voiceModeContent}
                  activeActionContent={activeActionContent}
                  voiceServerId={serverId}
                  voiceAgentId={agentId}
                  isAgentRunning={isAgentRunning}
                  canStopIdle={hasWorkingSubagents}
                  defaultSendBehavior={activeSendBehavior}
                  sendShortcut={appSettings.sendShortcut}
                  onQueue={handleQueue}
                  onSubmitLoadingPress={submitLoadingPressHandler}
                  onKeyPress={handleCommandKeyPress}
                  onSelectionChange={handleSelectionChange}
                  onFocusChange={handleFocusChange}
                  onHeightChange={onComposerHeightChange}
                  inputWrapperStyle={inputWrapperStyle}
                  attachmentSlot={attachmentTray}
                  inputMode={inputMode}
                  readOnly={readOnly}
                  textReplacement={textReplacement}
                  submitLabel={submitLabel}
                />
              </RenderProfile>
              <Combobox
                options={githubSearchOptions}
                value=""
                onSelect={noop}
                keepOpenOnSelect
                searchable
                searchPlaceholder={t("composer.github.searchPlaceholder", {
                  context: forgePresentation.changeRequestContext,
                })}
                title={t("composer.github.title", {
                  context: forgePresentation.changeRequestContext,
                })}
                open={isGithubPickerOpen}
                onOpenChange={handleGithubPickerOpenChange}
                onSearchQueryChange={setGithubSearchQuery}
                desktopPlacement="top-start"
                anchorRef={attachButtonRef}
                emptyText={githubEmptyText}
                renderOption={renderGithubPickerOption}
              />
              {pluginAttachments.picker}
            </ComposerAutocompleteBinding>
          </View>
        </View>
      </View>
    </>
  );
}

const animatedStaticStyles = RNStyleSheet.create({
  container: {
    flexDirection: "column",
    // Propagate the viewport's height constraint down to the scrolling input.
    flexShrink: 1,
    position: "relative",
  },
  fullscreenContainer: {
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    position: "relative",
  },
});

const styles = StyleSheet.create((theme: Theme) => ({
  suggestedPromptRow: {
    flexDirection: "row",
    paddingBottom: theme.spacing[2],
  },
  suggestedPromptChip: {
    borderRadius: theme.borderRadius.full,
    maxWidth: "100%",
    flexShrink: 1,
  },
  borderSeparator: {
    height: theme.borderWidth[1],
    backgroundColor: theme.colors.border,
  },
  inputAreaContainer: {
    flexShrink: 1,
    position: "relative",
    minHeight: FOOTER_HEIGHT,
    marginHorizontal: "auto",
    alignItems: "center",
    width: "100%",
    overflow: "visible",
    paddingHorizontal: theme.spacing[4],
  },
  inputAreaContainerIde: {
    paddingHorizontal: theme.spacing[2],
  },
  inputAreaLocked: {
    opacity: 0.6,
  },
  inputAreaFullscreen: {
    flex: 1,
    minHeight: 0,
    alignItems: "stretch",
    paddingHorizontal: 0,
  },
  fullscreenFill: {
    flex: 1,
    minHeight: 0,
    maxWidth: "100%",
  },
  inputAreaContent: {
    flexShrink: 1,
    width: "100%",
    maxWidth: theme.contentMaxWidth,
    gap: theme.spacing[3],
  },
  messageInputContainer: {
    flexShrink: 1,
    position: "relative",
    width: "100%",
    gap: theme.spacing[3],
  },
  cancelButton: {
    ...toolbarSlot(COMPOSER_TOOLBAR_SHAPES.disc),
    alignItems: "center",
    justifyContent: "center",
  },
  cancelButtonDisc: {
    width: TOOLBAR_DISC_SIZE,
    height: TOOLBAR_DISC_SIZE,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.palette.red[600],
    alignItems: "center",
    justifyContent: "center",
  },
  rightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: TOOLBAR_CONTROL_GAP,
  },
  contextWindowMeterSlot: {
    ...toolbarSlot(COMPOSER_TOOLBAR_SHAPES.ring),
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  voiceModeDisc: {
    width: TOOLBAR_DISC_SIZE,
    height: TOOLBAR_DISC_SIZE,
    borderRadius: skinRadius(theme, 7),
    backgroundColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  realtimeVoiceButton: {
    ...toolbarSlot(COMPOSER_TOOLBAR_SHAPES.disc),
    borderRadius: skinRadius(theme, 7),
    alignItems: "center",
    justifyContent: "center",
  },
  realtimeVoiceButtonActive: {
    backgroundColor: theme.colors.palette.green[600],
    borderColor: theme.colors.palette.green[800],
  },
  discPressed: {
    opacity: 0.7,
  },
  attachmentTray: {
    flexDirection: "row",
    gap: theme.spacing[2],
    flexWrap: "wrap",
  },
  tooltipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  queueTrack: {
    flexDirection: "column",
    gap: theme.spacing[2],
  },
  compactQueue: {
    gap: theme.spacing[1],
  },
  compactQueueScroll: {
    maxHeight: 112,
  },
  compactQueueRows: {
    gap: theme.spacing[1],
  },
  queueHeading: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  queueItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.colors.surface1,
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    gap: theme.spacing[2],
  },
  compactQueueItem: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[0.5],
  },
  queueText: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  queueActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  compactQueueActions: {
    gap: theme.spacing[1],
  },
  compactQueueActionButton: {
    width: TOOLBAR_DISC_SIZE,
    height: TOOLBAR_DISC_SIZE,
    borderRadius: skinRadius(theme, 7),
    alignItems: "center",
    justifyContent: "center",
  },
  compactQueueActionHovered: {
    backgroundColor: theme.colors.surface2,
  },
  queueActionButton: {
    width: 32,
    height: 32,
    borderRadius: skinRadius(theme, 7),
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface2,
  },
  queueSendButton: {
    backgroundColor: theme.colors.accent,
  },
  sendErrorText: {
    color: theme.colors.palette.red[500],
    fontSize: theme.fontSize.base,
  },
})) as unknown as Record<string, object>;

const ThemedAttachmentSpinner = withUnistyles(LoadingSpinner);
const ThemedGitPullRequest = withUnistyles(GitPullRequest);
const ThemedCircleDot = withUnistyles(CircleDot);
const ThemedAudioLines = withUnistyles(AudioLines);
const ThemedPaperclip = withUnistyles(Paperclip);
const ThemedImageIcon = withUnistyles(ImageIcon);
const ThemedClipboardPaste = withUnistyles(ClipboardPaste);
const ThemedFileText = withUnistyles(FileText);
const iconForegroundMapping = (theme: Theme) => ({ color: theme.colors.foreground });
const iconForegroundMutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

function renderForgeAttachmentIcon(icon: string): ReactElement {
  return (
    <ForgeBrandIcon iconKind={icon} size={ICON_SIZE.md} uniProps={iconForegroundMutedMapping} />
  );
}

const githubPrPillIcon = (
  <ThemedGitPullRequest size={ICON_SIZE.sm} uniProps={iconForegroundMutedMapping} />
);
const githubIssuePillIcon = (
  <ThemedCircleDot size={ICON_SIZE.sm} uniProps={iconForegroundMutedMapping} />
);
const filePillIcon = <ThemedFileText size={ICON_SIZE.sm} uniProps={iconForegroundMutedMapping} />;

const pendingFilePillIcon = (
  <ThemedAttachmentSpinner size={18} uniProps={iconForegroundMutedMapping} />
);
