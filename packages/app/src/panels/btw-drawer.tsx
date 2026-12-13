import * as Clipboard from "expo-clipboard";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Sparkles,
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
  type TextInputKeyPressEventData,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { Button } from "@/components/ui/button";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { buildBtwThreadKey, useBtwStore, useBtwThread, type BtwMessage } from "@/stores/btw-store";
import type { Theme } from "@/styles/theme";

const ThemedSparkles = withUnistyles(Sparkles);
const ThemedX = withUnistyles(X);
const ThemedTrash2 = withUnistyles(Trash2);
const ThemedArrowUp = withUnistyles(ArrowUp);
const ThemedSquare = withUnistyles(Square);

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const accentColorMapping = (theme: Theme) => ({ color: theme.colors.accent });
const fgColorMapping = (theme: Theme) => ({ color: theme.colors.foreground });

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
    body = <Text style={styles.thinkingText}>Thinking…</Text>;
  }

  return (
    <View style={styles.assistantBlock}>
      {body}
      {!message.streaming && message.text && !message.error ? (
        <View style={styles.msgActions}>
          <Button size="xs" variant="ghost" leftIcon={copied ? Check : Copy} onPress={handleCopy}>
            {copied ? "Copied" : "Copy"}
          </Button>
          {onSendToMain ? (
            <Button size="xs" variant="ghost" leftIcon={ArrowUpRight} onPress={handleSend}>
              To main chat
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const inputRef = useRef<EditingTextInputHandle | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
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

  const handleScrollContentSizeChange = useCallback(() => {
    scrollRef.current?.scrollToEnd({ animated: false });
  }, []);

  const handleSendPress = useCallback(() => {
    void submitQuestion(draft);
  }, [draft, submitQuestion]);

  if (!thread.open) return null;

  const isStreaming = Boolean(thread.streamingTurnId);

  const drawerBody = (
    <View style={styles.container} testID="btw-drawer">
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ThemedSparkles size={14} uniProps={accentColorMapping} />
          <Text style={styles.headerTitle}>By the way</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>/btw</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          {thread.messages.length > 0 ? (
            <HeaderToggleButton
              onPress={handleClear}
              tooltipLabel="Clear side thread"
              tooltipSide="bottom"
              accessibilityLabel="Clear side thread"
            >
              <ThemedTrash2 size={14} uniProps={mutedColorMapping} />
            </HeaderToggleButton>
          ) : null}
          <HeaderToggleButton
            onPress={handleClose}
            tooltipLabel="Close /btw (Esc)"
            tooltipSide="bottom"
            accessibilityLabel="Close /btw sidebar"
            testID="btw-drawer-close"
          >
            <ThemedX size={14} uniProps={mutedColorMapping} />
          </HeaderToggleButton>
        </View>
      </View>

      <View style={styles.contextBar}>
        <Text style={styles.contextBarText}>
          Reads live context from this chat · Tools off · Won’t interrupt active run
        </Text>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.messagesScroll}
        contentContainerStyle={styles.messagesContent}
        onContentSizeChange={handleScrollContentSizeChange}
      >
        {thread.messages.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>Ask a quick side question</Text>
            <Text style={styles.emptyBody}>
              Type <Text style={styles.codeInline}>/btw your question</Text> in the main chat
              anytime — even while the agent is mid-turn — or ask right here. Nothing here pollutes
              your main conversation.
            </Text>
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
        <View style={styles.composerBox}>
          <EditingTextInput
            ref={inputRef}
            style={styles.input}
            initialValue=""
            onChangeText={setDraft}
            onKeyPress={handleKeyPress}
            multiline
            placeholder="Ask a side question…"
            placeholderTextColor={styles.placeholder.color}
            testID="btw-drawer-input"
          />
          {isStreaming ? (
            <ToolbarButton label="Stop response" onPress={handleStop} testID="btw-drawer-stop">
              <ThemedSquare size={12} uniProps={fgColorMapping} />
            </ToolbarButton>
          ) : (
            <ToolbarButton
              label="Send side question"
              disabled={!draft.trim()}
              onPress={handleSendPress}
              testID="btw-drawer-send"
            >
              <ThemedArrowUp size={14} uniProps={accentColorMapping} />
            </ToolbarButton>
          )}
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
    width: 368,
    flexShrink: 0,
    height: "100%",
    borderLeftWidth: theme.borderWidth[1],
    borderLeftColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceSidebar,
  },
  container: {
    flex: 1,
    minHeight: 0,
    backgroundColor: theme.colors.surfaceSidebar,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.border,
    gap: theme.spacing[2],
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: theme.colors.foreground,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  contextBar: {
    paddingHorizontal: theme.spacing[3],
    paddingVertical: 6,
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  contextBarText: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
  },
  messagesScroll: {
    flex: 1,
    minHeight: 0,
  },
  messagesContent: {
    padding: theme.spacing[3],
    gap: theme.spacing[3],
  },
  emptyState: {
    paddingVertical: theme.spacing[3],
    gap: 6,
  },
  emptyTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: theme.colors.foreground,
  },
  emptyBody: {
    fontSize: 12.5,
    lineHeight: 18,
    color: theme.colors.foregroundMuted,
  },
  codeInline: {
    fontFamily: theme.fontFamily.mono,
    fontSize: 11.5,
    color: theme.colors.foreground,
  },
  userRow: {
    alignItems: "flex-end",
  },
  userBubble: {
    maxWidth: "92%",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
  },
  userText: {
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.foreground,
  },
  assistantBlock: {
    gap: 6,
  },
  thinkingText: {
    fontSize: 12.5,
    fontStyle: "italic",
    color: theme.colors.foregroundMuted,
  },
  errorBox: {
    padding: 8,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.destructive,
  },
  errorText: {
    fontSize: 12,
    color: theme.colors.destructive,
  },
  msgActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  composerBar: {
    padding: theme.spacing[2],
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceSidebar,
  },
  composerBox: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.borderAccent,
    backgroundColor: theme.colors.surface0,
  },
  input: {
    flex: 1,
    minHeight: 34,
    maxHeight: 112,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.foreground,
    paddingVertical: 0,
  },
  placeholder: {
    color: theme.colors.foregroundMuted,
  },
}));
