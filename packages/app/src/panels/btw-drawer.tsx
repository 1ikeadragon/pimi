import * as Clipboard from "expo-clipboard";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  MessageSquareDashed,
  Square,
  Trash2,
  X,
} from "lucide-react-native";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  ScrollView,
  Text,
  View,
  type NativeSyntheticEvent,
  type PressableStateCallbackType,
  type TextInputKeyPressEventData,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { PressHighlight } from "@/components/ui/press-highlight";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import { HEADER_INNER_HEIGHT, useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { buildBtwThreadKey, useBtwStore, useBtwThread, type BtwMessage } from "@/stores/btw-store";
import type { Theme } from "@/styles/theme";

const ThemedSideIcon = withUnistyles(MessageSquareDashed);
const ThemedX = withUnistyles(X);
const ThemedTrash2 = withUnistyles(Trash2);
const ThemedArrowUp = withUnistyles(ArrowUp);
const ThemedArrowUpRight = withUnistyles(ArrowUpRight);
const ThemedCopy = withUnistyles(Copy);
const ThemedCheck = withUnistyles(Check);
const ThemedSquare = withUnistyles(Square);

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const extraMutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundExtraMuted });
const accentFgColorMapping = (theme: Theme) => ({ color: theme.colors.accentForeground });
const stopIconColorMapping = (theme: Theme) => ({
  color: theme.colors.surface0,
  fill: theme.colors.surface0,
});

const BTW_ANIMATION_STYLE_ID = "pimi-btw-animations";

function ensureBtwAnimations() {
  if (!isWeb || typeof document === "undefined" || document.getElementById(BTW_ANIMATION_STYLE_ID))
    return;
  const style = document.createElement("style");
  style.id = BTW_ANIMATION_STYLE_ID;
  style.textContent = `@media (prefers-reduced-motion: no-preference) {
  @keyframes pimi-btw-slide-in {
    from { opacity: 0; transform: translateX(10px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes pimi-btw-dot-pulse {
    0%, 80%, 100% { opacity: 0.28; transform: scale(0.85); }
    40% { opacity: 0.92; transform: scale(1); }
  }
}`;
  document.head.appendChild(style);
}

const DOT_WEB_STYLES = isWeb
  ? [0, 140, 280].map(
      (delay) =>
        ({
          animationName: "pimi-btw-dot-pulse",
          animationDuration: "1.15s",
          animationIterationCount: "infinite",
          animationTimingFunction: "ease-in-out",
          animationDelay: `${delay}ms`,
        }) as object,
    )
  : [undefined, undefined, undefined];

function ThinkingDots() {
  return (
    <View style={styles.thinkingRow} accessibilityLabel="Thinking">
      <View style={[styles.thinkingDot, DOT_WEB_STYLES[0]]} />
      <View style={[styles.thinkingDot, DOT_WEB_STYLES[1]]} />
      <View style={[styles.thinkingDot, DOT_WEB_STYLES[2]]} />
    </View>
  );
}

type WebPressableState = PressableStateCallbackType & { hovered?: boolean };

function microActionStyle(state: WebPressableState) {
  return [
    styles.microAction,
    state.hovered && styles.microActionHovered,
    state.pressed && styles.microActionPressed,
  ];
}

interface BtwDrawerProps {
  serverId: string;
  agentId: string;
  onSendToMainChat?: (text: string) => void;
}

const BtwMessageBubble = memo(function BtwMessageBubble({
  message,
  copied,
  onCopy,
  onSendToMain,
}: {
  message: BtwMessage;
  copied: boolean;
  onCopy: (id: string, text: string) => void;
  onSendToMain?: (text: string) => void;
}) {
  const handleCopy = useCallback(
    () => onCopy(message.id, message.text),
    [message.id, message.text, onCopy],
  );
  const handleSend = useCallback(() => onSendToMain?.(message.text), [message.text, onSendToMain]);

  if (message.role === "user") {
    return (
      <View style={styles.userRow}>
        <View style={styles.userBubble}>
          <Text style={styles.userText}>{message.text}</Text>
        </View>
      </View>
    );
  }

  let body: React.ReactNode;
  if (message.error) {
    body = (
      <View style={styles.errorBox}>
        <Text style={styles.errorText}>{message.error}</Text>
      </View>
    );
  } else if (message.text) {
    body = (
      <MarkdownRenderer
        text={message.text}
        compact
        streaming={Boolean(message.streaming)}
        selectable
      />
    );
  } else {
    body = <ThinkingDots />;
  }

  return (
    <View style={styles.assistantBlock}>
      {body}
      {!message.streaming && message.text && !message.error ? (
        <View style={styles.msgActions}>
          <PressHighlight
            onPress={handleCopy}
            style={microActionStyle}
            accessibilityRole="button"
            accessibilityLabel={copied ? "Copied" : "Copy answer"}
          >
            {copied ? (
              <ThemedCheck size={12} strokeWidth={2.2} uniProps={mutedColorMapping} />
            ) : (
              <ThemedCopy size={12} strokeWidth={1.85} uniProps={mutedColorMapping} />
            )}
            <Text style={styles.microActionLabel}>{copied ? "Copied" : "Copy"}</Text>
          </PressHighlight>
          {onSendToMain ? (
            <PressHighlight
              onPress={handleSend}
              style={microActionStyle}
              accessibilityRole="button"
              accessibilityLabel="Insert into main chat"
            >
              <ThemedArrowUpRight size={12.5} strokeWidth={1.9} uniProps={mutedColorMapping} />
              <Text style={styles.microActionLabel}>Insert in chat</Text>
            </PressHighlight>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

function BtwSubmitButton({
  isStreaming,
  canSend,
  onSend,
  onStop,
}: {
  isStreaming: boolean;
  canSend: boolean;
  onSend: () => void;
  onStop: () => void;
}) {
  const sendStyle = useCallback(
    (state: WebPressableState) => [
      styles.sendDisc,
      canSend ? styles.sendDiscReady : styles.sendDiscIdle,
      canSend && state.hovered && styles.sendDiscHovered,
      canSend && state.pressed && styles.sendDiscPressed,
    ],
    [canSend],
  );
  const stopStyle = useCallback(
    (state: WebPressableState) => [
      styles.sendDisc,
      styles.stopDisc,
      state.hovered && styles.sendDiscHovered,
      state.pressed && styles.sendDiscPressed,
    ],
    [],
  );

  if (isStreaming) {
    return (
      <PressHighlight
        onPress={onStop}
        style={stopStyle}
        accessibilityRole="button"
        accessibilityLabel="Stop response"
        testID="btw-drawer-stop"
      >
        <ThemedSquare size={9} strokeWidth={2.2} uniProps={stopIconColorMapping} />
      </PressHighlight>
    );
  }

  return (
    <PressHighlight
      onPress={onSend}
      disabled={!canSend}
      style={sendStyle}
      accessibilityRole="button"
      accessibilityLabel="Send side question"
      testID="btw-drawer-send"
    >
      <ThemedArrowUp
        size={14.5}
        strokeWidth={2.25}
        uniProps={canSend ? accentFgColorMapping : extraMutedColorMapping}
      />
    </PressHighlight>
  );
}

export const BtwDrawer = memo(function BtwDrawer({
  serverId,
  agentId,
  onSendToMainChat,
}: BtwDrawerProps) {
  const threadKey = buildBtwThreadKey(serverId, agentId);
  const thread = useBtwThread(serverId, agentId);
  const isCompact = useIsCompactFormFactor();
  const client = useHostRuntimeClient(serverId);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const inputRef = useRef<EditingTextInputHandle | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    ensureBtwAnimations();
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!client) return undefined;
    const unsubDelta = client.on("agent.btw.delta", (msg) => {
      if (msg.payload.agentId !== agentId) return;
      useBtwStore.getState().appendDelta(threadKey, msg.payload.turnId, msg.payload.text);
    });
    const unsubDone = client.on("agent.btw.done", (msg) => {
      if (msg.payload.agentId !== agentId) return;
      useBtwStore
        .getState()
        .finishTurn(
          threadKey,
          msg.payload.turnId,
          msg.payload.finalText,
          msg.payload.provider,
          msg.payload.model,
        );
    });
    const unsubError = client.on("agent.btw.error", (msg) => {
      if (msg.payload.agentId !== agentId) return;
      useBtwStore.getState().failTurn(threadKey, msg.payload.turnId, msg.payload.error);
    });
    return () => {
      unsubDelta();
      unsubDone();
      unsubError();
    };
  }, [agentId, client, threadKey]);

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || !client) return;
      const store = useBtwStore.getState();
      const current = store.threads[threadKey];
      if (current?.streamingTurnId) return;

      const history = (current?.messages ?? [])
        .filter((m) => !m.error && m.text.trim().length > 0)
        .slice(-14)
        .map((m) => ({ role: m.role, text: m.text }));
      const turnId = `btw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      store.startTurn(threadKey, turnId, question);
      setDraft("");
      inputRef.current?.replaceText("");
      try {
        const res = await client.askAgentBtw({ turnId, agentId, question, history });
        if (res.error) {
          useBtwStore.getState().failTurn(threadKey, turnId, res.error);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        useBtwStore.getState().failTurn(threadKey, turnId, message);
      }
    },
    [agentId, client, threadKey],
  );

  // Auto-fire question when opened via `/btw <question>` slash command
  useEffect(() => {
    if (!thread.open || !thread.pendingQuestion || thread.streamingTurnId) return;
    const question = useBtwStore.getState().consumePendingQuestion(threadKey);
    if (question) {
      void submitQuestion(question);
    }
  }, [submitQuestion, thread.open, thread.pendingQuestion, thread.streamingTurnId, threadKey]);

  useEffect(() => {
    if (!thread.open) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [thread.open]);

  const handleClose = useCallback(() => {
    useBtwStore.getState().closeBtw(threadKey);
  }, [threadKey]);

  const handleClear = useCallback(() => {
    const activeTurnId = useBtwStore.getState().threads[threadKey]?.streamingTurnId;
    if (activeTurnId && client) {
      void client.cancelAgentBtw(activeTurnId).catch(() => undefined);
    }
    useBtwStore.getState().clearBtw(threadKey);
  }, [client, threadKey]);

  const handleStop = useCallback(() => {
    const activeTurnId = useBtwStore.getState().threads[threadKey]?.streamingTurnId;
    if (!activeTurnId) return;
    useBtwStore.getState().stopTurn(threadKey, activeTurnId);
    if (client) {
      void client.cancelAgentBtw(activeTurnId).catch(() => undefined);
    }
  }, [client, threadKey]);

  const clearCopiedId = useCallback(() => setCopiedId(null), []);
  const handleCopy = useCallback(
    async (id: string, text: string) => {
      await Clipboard.setStringAsync(text);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(clearCopiedId, 1400);
    },
    [clearCopiedId],
  );

  const handleKeyPress = useCallback(
    (e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      if (!isWeb) return;
      const native = e.nativeEvent as TextInputKeyPressEventData & { shiftKey?: boolean };
      if (native.key === "Escape") {
        handleClose();
      } else if (native.key === "Enter" && !native.shiftKey) {
        e.preventDefault();
        void submitQuestion(draft);
      }
    },
    [draft, handleClose, submitQuestion],
  );

  const handleFocus = useCallback(() => setFocused(true), []);
  const handleBlur = useCallback(() => setFocused(false), []);
  const handleScrollContentSizeChange = useCallback(() => {
    scrollRef.current?.scrollToEnd({ animated: false });
  }, []);
  const handleSendPress = useCallback(() => {
    void submitQuestion(draft);
  }, [draft, submitQuestion]);

  if (!thread.open) return null;

  const isStreaming = Boolean(thread.streamingTurnId);
  const canSend = draft.trim().length > 0;
  const isEmpty = thread.messages.length === 0;

  const drawerBody = (
    <View style={styles.container} testID="btw-drawer">
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ThemedSideIcon size={14} strokeWidth={1.85} uniProps={mutedColorMapping} />
          <Text style={styles.headerTitle}>Side thread</Text>
          <Text style={styles.slashHint}>/btw</Text>
        </View>
        <View style={styles.headerActions}>
          {!isEmpty ? (
            <HeaderToggleButton
              size="small"
              onPress={handleClear}
              tooltipLabel="Clear thread"
              tooltipSide="bottom"
              accessibilityLabel="Clear side thread"
            >
              <ThemedTrash2 size={13.5} strokeWidth={1.8} uniProps={mutedColorMapping} />
            </HeaderToggleButton>
          ) : null}
          <HeaderToggleButton
            size="small"
            onPress={handleClose}
            tooltipLabel="Close (Esc)"
            tooltipSide="bottom"
            accessibilityLabel="Close side thread"
            testID="btw-drawer-close"
          >
            <ThemedX size={14} strokeWidth={1.85} uniProps={mutedColorMapping} />
          </HeaderToggleButton>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.messagesScroll}
        contentContainerStyle={isEmpty ? styles.messagesContentEmpty : styles.messagesContent}
        onContentSizeChange={handleScrollContentSizeChange}
      >
        {isEmpty ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyEmblem}>
              <ThemedSideIcon size={16} strokeWidth={1.7} uniProps={mutedColorMapping} />
            </View>
            <Text style={styles.emptyTitle}>Side thread</Text>
            <Text style={styles.emptyBody}>Ask without interrupting the main chat.</Text>
          </View>
        ) : (
          thread.messages.map((msg) => (
            <BtwMessageBubble
              key={msg.id}
              message={msg}
              copied={copiedId === msg.id}
              onCopy={handleCopy}
              onSendToMain={onSendToMainChat}
            />
          ))
        )}
      </ScrollView>

      <View style={styles.composerBar}>
        <View style={[styles.composerBox, focused && styles.composerBoxFocused]}>
          <EditingTextInput
            ref={inputRef}
            style={styles.input}
            initialValue=""
            onChangeText={setDraft}
            onKeyPress={handleKeyPress}
            onFocus={handleFocus}
            onBlur={handleBlur}
            multiline
            placeholder="Ask a side question…"
            placeholderTextColor={styles.placeholder.color}
            testID="btw-drawer-input"
          />
          <View style={styles.composerFooter}>
            <Text style={styles.composerHint}>{isStreaming ? "Answering…" : "↵ Send"}</Text>
            <BtwSubmitButton
              isStreaming={isStreaming}
              canSend={canSend}
              onSend={handleSendPress}
              onStop={handleStop}
            />
          </View>
        </View>
      </View>
    </View>
  );

  if (isCompact) {
    return (
      <AdaptiveModalSheet visible={thread.open} onClose={handleClose}>
        {drawerBody}
      </AdaptiveModalSheet>
    );
  }

  return <View style={styles.dockedRail}>{drawerBody}</View>;
});

const styles = StyleSheet.create((theme: Theme) => ({
  dockedRail: {
    width: 356,
    flexShrink: 0,
    height: "100%",
    borderLeftWidth: theme.borderWidth[1],
    borderLeftColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceWindow,
    ...(isWeb
      ? ({
          animationName: "pimi-btw-slide-in",
          animationDuration: "140ms",
          animationTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        } as object)
      : {}),
  },
  container: {
    flex: 1,
    minHeight: 0,
    backgroundColor: theme.colors.surfaceWindow,
  },
  header: {
    height: HEADER_INNER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[3],
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.border,
    gap: theme.spacing[2],
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  headerTitle: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: -0.15,
    color: theme.colors.foreground,
  },
  slashHint: {
    fontSize: 11.5,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundExtraMuted,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  messagesScroll: {
    flex: 1,
    minHeight: 0,
  },
  messagesContent: {
    paddingHorizontal: theme.spacing[3.5],
    paddingVertical: theme.spacing[3.5],
    gap: theme.spacing[3.5],
  },
  messagesContentEmpty: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: theme.spacing[6],
    paddingVertical: theme.spacing[6],
  },
  emptyState: {
    alignItems: "center",
    gap: 6,
  },
  emptyEmblem: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 13.5,
    fontWeight: "500",
    letterSpacing: -0.15,
    color: theme.colors.foreground,
  },
  emptyBody: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    maxWidth: 230,
    color: theme.colors.foregroundMuted,
  },
  userRow: {
    alignItems: "flex-end",
  },
  userBubble: {
    maxWidth: "88%",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    backgroundColor: theme.colors.surface2,
  },
  userText: {
    fontSize: 13,
    lineHeight: 18.5,
    color: theme.colors.foreground,
  },
  assistantBlock: {
    gap: 6,
  },
  thinkingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  thinkingDot: {
    width: 5,
    height: 5,
    borderRadius: 999,
    backgroundColor: theme.colors.foregroundMuted,
  },
  errorBox: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.statusDangerTint,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.statusDanger,
  },
  errorText: {
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.statusDanger,
  },
  msgActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  microAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 6,
    ...(isWeb
      ? ({
          cursor: "pointer",
          transitionProperty: "background-color, opacity",
          transitionDuration: "120ms",
        } as object)
      : {}),
  },
  microActionHovered: {
    backgroundColor: theme.colors.surface2,
  },
  microActionPressed: {
    opacity: 0.72,
  },
  microActionLabel: {
    fontSize: 11.5,
    fontWeight: "500",
    color: theme.colors.foregroundMuted,
  },
  composerBar: {
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[2],
    paddingBottom: theme.spacing[3],
    backgroundColor: theme.colors.surfaceWindow,
  },
  composerBox: {
    flexDirection: "column",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    borderRadius: 14,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceRaised,
    ...theme.shadow.sm,
    ...(isWeb
      ? ({
          transitionProperty: "border-color, box-shadow",
          transitionDuration: "150ms",
          transitionTimingFunction: "cubic-bezier(0.23, 1, 0.32, 1)",
        } as object)
      : {}),
  },
  composerBoxFocused: {
    borderColor: theme.colors.foregroundExtraMuted,
    ...(isWeb
      ? ({
          boxShadow: `0 0 0 2.5px color-mix(in srgb, ${theme.colors.foreground} 5%, transparent), 0 ${theme.shadow.sm.shadowOffset.height}px ${theme.shadow.sm.shadowRadius}px ${theme.shadow.sm.shadowColor}`,
        } as object)
      : {}),
  },
  input: {
    width: "100%",
    minHeight: 22,
    maxHeight: 120,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.foreground,
    paddingVertical: 0,
    paddingHorizontal: 0,
    ...(isWeb
      ? ({
          outlineStyle: "none",
          outlineWidth: 0,
          outlineColor: "transparent",
          boxShadow: "none",
          resize: "none",
        } as object)
      : {}),
  },
  composerFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  composerHint: {
    fontSize: 11,
    color: theme.colors.foregroundExtraMuted,
  },
  sendDisc: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    ...(isWeb
      ? ({
          cursor: "pointer",
          transitionProperty: "background-color, transform, opacity",
          transitionDuration: "130ms",
        } as object)
      : {}),
  },
  sendDiscReady: {
    backgroundColor: theme.colors.accent,
  },
  sendDiscIdle: {
    backgroundColor: theme.colors.surface2,
    ...(isWeb ? ({ cursor: "default" } as object) : {}),
  },
  stopDisc: {
    backgroundColor: theme.colors.foreground,
  },
  sendDiscHovered: {
    opacity: 0.9,
  },
  sendDiscPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.94 }],
  },
  placeholder: {
    color: theme.colors.foregroundExtraMuted,
  },
}));
