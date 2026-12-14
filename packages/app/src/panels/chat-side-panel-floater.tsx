import { FileDiff, MessageSquareDashed } from "lucide-react-native";
import { memo, useCallback, useEffect, useRef, type ReactElement } from "react";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { ActionItem } from "@pimi/protocol/action-items/types";
import { Enter } from "@/action-items/enter";
import { useActionItemsNote } from "@/action-items/note-store";
import { useActionItems } from "@/action-items/use-action-items";
import { ActionItemsContent } from "@/action-items/view";
import { useVisibleWorkspaceDiffStat } from "@/composer/workspace-diff-stat";
import { ActionItemsIcon } from "@/components/icons/action-items-icon";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { mutedIconColorMapping } from "@/components/ui/icon-button-chrome";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import { useTranslation } from "@/i18n/use-translation";
import { useOverlayRegistration, type KeyboardInputEvent } from "@/keyboard";
import { useGlobalOverlayLayer } from "@/lib/overlay-root";
import { buildBtwThreadKey, useBtwStore, useBtwThread } from "@/stores/btw-store";
import { findPaneById } from "@/stores/workspace-layout-actions";
import {
  selectExplorerSidebarPaneId,
  useWorkspaceLayoutStore,
} from "@/stores/workspace-layout-store";
import type { Theme } from "@/styles/theme";
import { ICON_SIZE } from "@/styles/theme";
import { hideExplorerSidebar, openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";
import { buildDeterministicWorkspaceTabId } from "@/workspace-tabs/identity";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";

const ThemedFileDiff = withUnistyles(FileDiff);
const ThemedSideIcon = withUnistyles(MessageSquareDashed);
const ThemedActionItemsIcon = withUnistyles(ActionItemsIcon);
const accentMapping = (theme: Theme) => ({ color: theme.colors.accent });
const CHANGES_TAB_ID = buildDeterministicWorkspaceTabId({ kind: "changes_tree" });
const EXPANDED = { expanded: true };
const COLLAPSED = { expanded: false };
const NO_ITEMS: readonly ActionItem[] = [];
const ESCAPE_KEY = ["Escape"] as const;

/** True while the Explorer is on screen with Changes in front. */
function useChangesShown(workspaceKey: string): boolean {
  return useWorkspaceLayoutStore((state) => {
    const layout = state.layoutByWorkspace[workspaceKey];
    const paneId = layout ? selectExplorerSidebarPaneId(state, workspaceKey) : null;
    const pane = layout && paneId ? findPaneById(layout.root, paneId) : null;
    return Boolean(pane && pane.hidden !== true && pane.focusedTabId === CHANGES_TAB_ID);
  });
}

/**
 * Review and the Action items note, floating over the chat's top right. Review opens Changes in
 * the Explorer. The note is a pill that grows in place into the list and never docks. Desktop
 * layouts only: compact layouts reach both from the header menu.
 */
export const ChatSidePanelFloater = memo(function ChatSidePanelFloater({
  serverId,
  workspaceId,
  agentId,
}: {
  serverId: string;
  workspaceId: string | null;
  agentId: string;
}): ReactElement | null {
  const isCompact = useIsCompactFormFactor();
  const workspaceKey = workspaceId
    ? buildWorkspaceTabPersistenceKey({ serverId, workspaceId })
    : null;
  if (isCompact || !workspaceId || !workspaceKey) return null;
  return (
    <Floater
      serverId={serverId}
      workspaceId={workspaceId}
      workspaceKey={workspaceKey}
      agentId={agentId}
    />
  );
});

function Floater({
  serverId,
  workspaceId,
  workspaceKey,
  agentId,
}: {
  serverId: string;
  workspaceId: string;
  workspaceKey: string;
  agentId: string;
}) {
  const reviewShown = useChangesShown(workspaceKey);
  // IDE Mode keeps the chat clear: Changes is on the Explorer's activity bar, and the note
  // collapses to its icon.
  const ide = useWorkspaceLayoutStore(
    (state) => state.workbenchByWorkspace[workspaceKey]?.mode === "editor",
  );
  const hasDiff = Boolean(useVisibleWorkspaceDiffStat(serverId, workspaceId));
  const hasReview = !ide && (hasDiff || reviewShown);
  const { config } = useDaemonConfig(serverId);
  const hasActionItems = config?.metadataGeneration.actionItems !== false;
  return (
    <View style={styles.floater} pointerEvents="box-none" testID="chat-side-panel-floater">
      <BtwToggleButton serverId={serverId} agentId={agentId} />
      {hasReview ? <ReviewButton workspaceKey={workspaceKey} shown={reviewShown} /> : null}
      {hasActionItems ? (
        <ActionItemsNote serverId={serverId} agentId={agentId} workspaceKey={workspaceKey} />
      ) : null}
    </View>
  );
}

function BtwToggleButton({ serverId, agentId }: { serverId: string; agentId: string }) {
  const thread = useBtwThread(serverId, agentId);
  const handlePress = useCallback(() => {
    useBtwStore.getState().toggleBtw(buildBtwThreadKey(serverId, agentId));
  }, [agentId, serverId]);
  const hasActivity =
    !thread.open && (thread.messages.length > 0 || Boolean(thread.streamingTurnId));
  return (
    <View style={[styles.round, hasActivity && styles.roundActive]}>
      <HeaderToggleButton
        size="small"
        active={thread.open}
        onPress={handlePress}
        tooltipLabel="Side thread (/btw)"
        tooltipSide="bottom"
        accessibilityRole="button"
        accessibilityLabel="Toggle side thread"
        accessibilityState={thread.open ? EXPANDED : COLLAPSED}
        testID="composer-btw-button"
      >
        <ThemedSideIcon
          size={ICON_SIZE.sm}
          uniProps={thread.open || hasActivity ? accentMapping : mutedIconColorMapping}
        />
      </HeaderToggleButton>
    </View>
  );
}

function ReviewButton({ workspaceKey, shown }: { workspaceKey: string; shown: boolean }) {
  const { t } = useTranslation();
  const handlePress = useCallback(() => {
    if (shown) hideExplorerSidebar({ isCompact: false, workspaceKey });
    else openExplorerSidebarView({ isCompact: false, workspaceKey, view: "changes" });
  }, [shown, workspaceKey]);
  return (
    <View style={styles.round}>
      <HeaderToggleButton
        size="small"
        active={shown}
        onPress={handlePress}
        tooltipLabel={t("composer.sidePanels.review")}
        tooltipSide="bottom"
        accessibilityRole="button"
        accessibilityLabel={t("composer.sidePanels.review")}
        accessibilityState={shown ? EXPANDED : COLLAPSED}
        testID="composer-review-button"
      >
        <ThemedFileDiff size={ICON_SIZE.sm} uniProps={mutedIconColorMapping} />
      </HeaderToggleButton>
    </View>
  );
}

function itemsSignature(items: readonly ActionItem[]): string {
  return items
    .map((item) => `${item.id}:${item.done ? 1 : 0}:${item.suggestion ? 1 : 0}:${item.text}`)
    .join("\n");
}

/**
 * True when the list changed since the user last had the note open. The first list a chat loads
 * is the baseline, so opening a chat never lights the pill by itself.
 */
function useUnseenUpdate(agentId: string, items: readonly ActionItem[] | null, open: boolean) {
  const seen = useRef<{ agentId: string; signature: string } | null>(null);
  if (items === null) return false;
  const signature = itemsSignature(items);
  if (open || seen.current?.agentId !== agentId) seen.current = { agentId, signature };
  return seen.current.signature !== signature;
}

function headerStyle(state: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.header, (state.hovered || state.pressed) && styles.headerHover];
}

function ActionItemsNote({
  serverId,
  agentId,
  workspaceKey,
}: {
  serverId: string;
  agentId: string;
  workspaceKey: string;
}) {
  const { t } = useTranslation();
  const noteRef = useRef<View>(null);
  const paneActive = useRetainedPanelActive();
  const open = useActionItemsNote((state) => state.openFor === workspaceKey);
  const model = useActionItems({ serverId, agentId, active: paneActive });
  const items = model.state?.agentId === agentId ? model.state.items : null;
  const updated = useUnseenUpdate(agentId, items, open);
  const toggle = useCallback(
    () => useActionItemsNote.getState().toggle(workspaceKey),
    [workspaceKey],
  );
  const close = useCallback(
    () => useActionItemsNote.getState().close(workspaceKey),
    [workspaceKey],
  );
  const layer = useGlobalOverlayLayer("floating", open);
  const handleEscape = useCallback(
    (event: KeyboardInputEvent) => {
      if (event.key !== "Escape") return false;
      event.preventDefault();
      close();
      return true;
    },
    [close],
  );
  useOverlayRegistration({
    active: open,
    layer,
    keys: ESCAPE_KEY,
    onKeyDown: handleEscape,
    manageFocus: false,
  });
  useEffect(() => {
    if (!isWeb || !open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const host = noteRef.current as unknown;
      if (host instanceof HTMLElement && host.contains(target)) return;
      const overlayRoot = document.getElementById("overlay-root");
      if (overlayRoot?.contains(target)) return;
      close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [close, open]);
  const openCount = (items ?? NO_ITEMS).filter((item) => !item.done).length;
  const label = t("actionItems.label");
  const tooltipLabel = openCount > 0 ? `${label} (${openCount})` : label;

  if (!open) {
    return (
      <View
        ref={noteRef}
        style={[styles.round, updated && styles.roundActive]}
        testID="action-items-note"
      >
        <HeaderToggleButton
          size="small"
          active={false}
          onPress={toggle}
          tooltipLabel={tooltipLabel}
          tooltipSide="bottom"
          accessibilityRole="button"
          accessibilityLabel={tooltipLabel}
          accessibilityState={COLLAPSED}
          testID="composer-action-items-button"
        >
          <View style={styles.iconWithDot}>
            <ThemedActionItemsIcon
              size={ICON_SIZE.sm}
              uniProps={updated ? accentMapping : mutedIconColorMapping}
            />
            {updated ? <View style={styles.cornerDot} testID="action-items-note-updated" /> : null}
          </View>
        </HeaderToggleButton>
      </View>
    );
  }

  return (
    <View
      ref={noteRef}
      style={[styles.note, styles.noteOpen, updated && styles.noteUpdated]}
      testID="action-items-note"
    >
      <PressHighlight
        onPress={toggle}
        style={headerStyle}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={EXPANDED}
        testID="composer-action-items-button"
      >
        <ThemedActionItemsIcon
          size={ICON_SIZE.sm}
          uniProps={updated ? accentMapping : mutedIconColorMapping}
        />
        <Text style={[styles.label, styles.labelStrong]}>{label}</Text>
        {openCount > 0 ? <Text style={styles.count}>{openCount}</Text> : null}
      </PressHighlight>
      <Enter kind="card" animate style={styles.body}>
        <ActionItemsContent serverId={serverId} agentId={agentId} model={model} />
      </Enter>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  floater: {
    position: "absolute",
    top: theme.spacing[2],
    left: theme.spacing[2],
    right: theme.spacing[2],
    zIndex: 2,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
  },
  round: {
    padding: 2,
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.full,
    ...theme.shadow.sm,
  },
  roundActive: {
    borderColor: theme.colors.accent,
  },
  note: {
    alignSelf: "flex-start",
    overflow: "hidden",
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.full,
    ...theme.shadow.sm,
  },
  noteOpen: {
    width: 340,
    maxWidth: "100%",
    maxHeight: 440,
    borderRadius: theme.borderRadius.xl,
    ...theme.shadow.md,
  },
  noteUpdated: { borderColor: theme.colors.accent },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    height: 34,
    paddingHorizontal: theme.spacing[3],
  },
  headerHover: { backgroundColor: theme.colors.surface2 },
  label: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  labelStrong: { color: theme.colors.foreground, fontWeight: theme.fontWeight.medium },
  count: {
    marginLeft: "auto",
    fontSize: 11,
    color: theme.colors.foregroundExtraMuted,
    fontVariant: ["tabular-nums"],
  },
  iconWithDot: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  cornerDot: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.accent,
  },
  body: {
    flexShrink: 1,
    minHeight: 160,
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
}));
