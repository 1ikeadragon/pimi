import { ActionItemsIcon } from "@/components/icons/action-items-icon";
import { useCallback } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useActionItems } from "@/action-items/use-action-items";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useTranslation } from "@/i18n/use-translation";
import type { Theme } from "@/styles/theme";
import { usePimiWorkbenchMode } from "@/desktop/use-pimi-workbench";
import { useActionItemsPreferences } from "@/action-items/preferences";
import { openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";

const ThemedActionItemsIcon = withUnistyles(ActionItemsIcon);
const mutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

/**
 * Opens the Explorer on the Action items tab; in IDE Mode, which keeps the sidebar for files, it
 * opens the card over the chat instead, where an item can be added even when there are none.
 * Hidden while the feature is off for the host. */
export function ActionItemsHeaderButton({
  serverId,
  workspaceKey,
  agentId,
}: {
  serverId: string;
  workspaceKey: string | null;
  agentId: string | null;
}) {
  const { t } = useTranslation();
  const { config } = useDaemonConfig(serverId);
  const ide = usePimiWorkbenchMode(workspaceKey) === "editor";
  const handlePress = useCallback(() => {
    if (ide) {
      if (workspaceKey) useActionItemsPreferences.getState().openCard(workspaceKey);
      return;
    }
    openExplorerSidebarView({ isCompact: false, workspaceKey, view: "actionItems" });
  }, [ide, workspaceKey]);
  const featureOff = config?.metadataGeneration.actionItems === false;
  const model = useActionItems({ serverId, agentId, active: !featureOff });
  const items = model.state?.agentId === agentId ? model.state.items : [];
  const openCount = items.filter((item) => !item.done).length;
  const doneCount = items.length - openCount;
  if (!workspaceKey || featureOff) return null;
  return (
    <ToolbarButton
      label={t("actionItems.label")}
      onPress={handlePress}
      testID="workspace-action-items-button"
    >
      <ThemedActionItemsIcon size={16} uniProps={mutedMapping} />
      {items.length > 0 ? (
        <View style={styles.counts} testID="workspace-action-items-count">
          <Text style={styles.count}>{openCount > 0 ? openCount : doneCount}</Text>
          {openCount > 0 && doneCount > 0 ? <Text style={styles.done}>{doneCount}</Text> : null}
        </View>
      ) : null}
    </ToolbarButton>
  );
}

const styles = StyleSheet.create((theme) => ({
  counts: { flexDirection: "row", alignItems: "center", gap: 4, marginLeft: 3 },
  count: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  done: {
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
}));
