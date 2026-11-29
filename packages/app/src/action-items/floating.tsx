import { ActionItemsIcon } from "@/components/icons/action-items-icon";
import { ChevronsDownUp, Pin } from "lucide-react-native";
import { useCallback, useEffect, useRef, type ReactElement } from "react";
import { Text, View, type PressableStateCallbackType } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { ActionItem } from "@pimi/protocol/action-items/types";
import { Enter } from "@/action-items/enter";
import { useActionItemsPreferences } from "@/action-items/preferences";
import { useActionItems } from "@/action-items/use-action-items";
import { ActionItemsContent } from "@/action-items/view";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { Button } from "@/components/ui/button";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useIsCompactFormFactor } from "@/constants/layout";
import { usePimiWorkbenchMode } from "@/desktop/use-pimi-workbench";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useTranslation } from "@/i18n/use-translation";
import { findPaneById } from "@/stores/workspace-layout-actions";
import {
  selectExplorerSidebarPaneId,
  useWorkspaceLayoutStore,
} from "@/stores/workspace-layout-store";
import type { Theme } from "@/styles/theme";
import { openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";
import { buildDeterministicWorkspaceTabId } from "@/workspace-tabs/identity";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";

import { skinRadius } from "@/styles/skin";
const ACTION_ITEMS_TAB_ID = buildDeterministicWorkspaceTabId({ kind: "action_items" });
const ThemedActionItemsIcon = withUnistyles(ActionItemsIcon);
const mutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

/** True while the Explorer is on screen with Action items in front: the list is docked there. */
function useIsDocked(workspaceKey: string | null): boolean {
  return useWorkspaceLayoutStore((state) => {
    if (!workspaceKey) return false;
    const layout = state.layoutByWorkspace[workspaceKey];
    const paneId = layout ? selectExplorerSidebarPaneId(state, workspaceKey) : null;
    const pane = layout && paneId ? findPaneById(layout.root, paneId) : null;
    if (!pane || pane.hidden === true) return false;
    return pane.focusedTabId === ACTION_ITEMS_TAB_ID;
  });
}

/**
 * Where the list lives. IDE Mode keeps the file sidebar for files, so the list stays over the
 * chat there whatever was pinned or docked in Agent Mode.
 */
function useDocking(workspaceKey: string | null) {
  const ide = usePimiWorkbenchMode(workspaceKey) === "editor";
  const docked = useIsDocked(workspaceKey);
  const pinned = useActionItemsPreferences((state) => state.docked);
  return { ide, isDocked: docked && !ide, prefersDocked: pinned && !ide };
}

/** An opened card wins over the narrow-pane pill and over having no items yet. */
function floatingDisplay(input: {
  enabled: boolean;
  isDocked: boolean;
  hasItems: boolean;
  opened: boolean;
  collapsed: boolean;
  narrow: boolean;
}): "none" | "pill" | "card" {
  if (!input.enabled || input.isDocked) return "none";
  if (input.opened) return "card";
  if (!input.hasItems) return "none";
  return input.collapsed || input.narrow ? "pill" : "card";
}

/** The pane width below which the note collapses to its pill: the transcript keeps this much. */
export const ACTION_ITEMS_CARD_MIN_PANE_WIDTH = 880;

export type ActionItemsFloatingState =
  | { display: "none" }
  | {
      display: "pill" | "card";
      serverId: string;
      agentId: string;
      model: ReturnType<typeof useActionItems>;
      items: readonly ActionItem[];
      sawEmpty: boolean;
      /** Null in IDE Mode, where the list never docks into the file sidebar. */
      pin: (() => void) | null;
      collapse: () => void;
      expand: () => void;
    };

/**
 * State of the floating note over a chat's transcript: the same list as the Explorer tab, shown
 * while the list is not docked there. It appears once the chat has an item and collapses to a
 * pill with the open count, also when the pane is `narrow`. Opened by hand (the pill, or the
 * header button in IDE Mode) it is a card whatever the width or item count. Compact layouts use
 * the header menu instead. The chat pane reads `display` to keep the transcript clear of an open
 * card.
 */
export function useActionItemsFloating({
  serverId,
  workspaceId,
  agentId,
  narrow,
  disabled,
}: {
  serverId: string;
  workspaceId: string;
  agentId: string;
  narrow: boolean;
  disabled: boolean;
}): ActionItemsFloatingState {
  const isCompact = useIsCompactFormFactor();
  const paneActive = useRetainedPanelActive();
  const { config } = useDaemonConfig(serverId);
  const workspaceKey = buildWorkspaceTabPersistenceKey({ serverId, workspaceId });
  const { ide, isDocked, prefersDocked } = useDocking(workspaceKey);
  const collapsed = useActionItemsPreferences((state) => state.collapsed);
  const opened = useActionItemsPreferences(
    (state) => workspaceKey !== null && state.openFor === workspaceKey,
  );
  const enabled = !disabled && !isCompact && config?.metadataGeneration.actionItems !== false;
  const model = useActionItems({ serverId, agentId, active: enabled && paneActive && !isDocked });
  const state = model.state?.agentId === agentId ? model.state : null;
  const hasItems = state !== null && state.items.length > 0;

  // A note over a chat that already has items appears in place. One whose first item arrives
  // while the chat is on screen enters.
  const sawEmpty = useRef(false);
  if (state && !hasItems) sawEmpty.current = true;
  const display = floatingDisplay({ enabled, isDocked, hasItems, opened, collapsed, narrow });
  const showsCard = display === "card";
  useEffect(() => {
    // Collapsing and expanding afterwards must not replay the entrance.
    if (showsCard) sawEmpty.current = false;
  }, [showsCard]);

  // The pinned preference docks the list once per chat pane; hiding the sidebar afterwards
  // floats it again without fighting the user.
  const appliedDock = useRef(false);
  useEffect(() => {
    if (!enabled || !prefersDocked || !hasItems || isDocked || appliedDock.current) return;
    appliedDock.current = true;
    openExplorerSidebarView({ isCompact: false, workspaceKey, view: "actionItems" });
  }, [enabled, hasItems, isDocked, prefersDocked, workspaceKey]);

  const pin = useCallback(() => {
    useActionItemsPreferences.getState().setDocked(true);
    openExplorerSidebarView({ isCompact: false, workspaceKey, view: "actionItems" });
  }, [workspaceKey]);
  const collapse = useCallback(() => useActionItemsPreferences.getState().collapseCard(), []);
  const expand = useCallback(
    () => useActionItemsPreferences.getState().openCard(workspaceKey),
    [workspaceKey],
  );

  if (!state || display === "none") return { display: "none" };
  // Pinned and not docked yet: the effect above is about to dock it.
  if (prefersDocked && !appliedDock.current) return { display: "none" };
  return {
    display,
    serverId,
    agentId,
    model,
    items: state.items,
    sawEmpty: sawEmpty.current,
    pin: ide ? null : pin,
    collapse,
    expand,
  };
}

/** The floating note itself: a card over the transcript's top right, or the pill. */
export function ActionItemsFloating({
  floating,
}: {
  floating: ActionItemsFloatingState;
}): ReactElement | null {
  const { t } = useTranslation();
  if (floating.display === "none") return null;
  const openCount = floating.items.filter((item) => !item.done).length;
  if (floating.display === "pill") return <Pill items={floating.items} onPress={floating.expand} />;

  return (
    <View style={styles.anchor} pointerEvents="box-none">
      <Enter kind="card" animate={floating.sawEmpty} style={enterStyle}>
        <View style={styles.card} testID="action-items-floating">
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>
              {t("actionItems.label")}
            </Text>
            <Text style={styles.count}>{t("actionItems.openCount", { count: openCount })}</Text>
            <View style={styles.headerSpacer} />
            {floating.pin ? (
              <Button
                variant="ghost"
                size="xs"
                leftIcon={Pin}
                accessibilityLabel={t("actionItems.pin")}
                onPress={floating.pin}
                testID="action-items-pin"
              />
            ) : null}
            <Button
              variant="ghost"
              size="xs"
              leftIcon={ChevronsDownUp}
              accessibilityLabel={t("actionItems.collapse")}
              onPress={floating.collapse}
              testID="action-items-collapse"
            />
          </View>
          <ActionItemsContent
            serverId={floating.serverId}
            agentId={floating.agentId}
            model={floating.model}
            variant="card"
          />
        </View>
      </Enter>
    </View>
  );
}

function Pill({
  items,
  onPress,
}: {
  items: readonly ActionItem[];
  onPress: () => void;
}): ReactElement {
  const { t } = useTranslation();
  const openCount = items.filter((item) => !item.done).length;
  return (
    <View style={styles.anchor} pointerEvents="box-none">
      <PressHighlight
        style={pillStyle}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={t("actionItems.pillLabel", { count: openCount })}
        testID="action-items-pill"
      >
        <ThemedActionItemsIcon size={14} uniProps={mutedMapping} />
        <Text style={styles.pillText}>{openCount}</Text>
      </PressHighlight>
    </View>
  );
}

// Plain objects: the entering node carries no Unistyles style.
const enterStyle = {
  flexShrink: 1,
  minHeight: 0,
  maxWidth: "100%",
  transformOrigin: "top right",
} as const;

function pillStyle({ hovered = false }: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.pill, hovered && styles.pillHovered];
}

/** Width of the open card and the room the transcript leaves for it: card, its inset and a gap. */
export const ACTION_ITEMS_CARD_WIDTH = 300;
const CARD_WIDTH = ACTION_ITEMS_CARD_WIDTH;

const styles = StyleSheet.create((theme) => ({
  // Top-right of the transcript. The transcript is padded clear of the card, so its scrollbar sits left of it; the right inset is the margin from the pane edge. The bottom inset keeps
  // a tall note off the transcript's last lines.
  anchor: {
    position: "absolute",
    top: theme.spacing[3],
    right: theme.spacing[6],
    bottom: theme.spacing[8],
    // Spans the pane so a card opened in a pane narrower than itself shrinks instead of clipping.
    left: theme.spacing[3],
    alignItems: "flex-end",
  },
  card: {
    width: CARD_WIDTH,
    maxWidth: "100%",
    flexShrink: 1,
    minHeight: 0,
    borderRadius: skinRadius(theme, 12),
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceRaised,
    overflow: "hidden",
    ...theme.shadow.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 36,
    paddingLeft: theme.spacing[3],
    paddingRight: 6,
  },
  title: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  count: {
    marginLeft: theme.spacing[2],
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  headerSpacer: { flex: 1 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    height: 26,
    borderRadius: skinRadius(theme, 7),
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceRaised,
  },
  pillHovered: { backgroundColor: theme.colors.surface2 },
  pillText: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
}));
