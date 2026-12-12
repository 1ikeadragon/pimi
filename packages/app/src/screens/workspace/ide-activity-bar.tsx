import { useCallback, useMemo } from "react";
import { View } from "react-native";
import { Files, GitBranch, Search, type LucideIcon } from "lucide-react-native";
import { StyleSheet } from "react-native-unistyles";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { IdeSidebarUtilities } from "@/components/left-sidebar";
import { DensityIcon } from "@/components/ui/density-icon";
import { useTranslation } from "@/i18n/use-translation";
import { openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";
import type { WorkspaceTabTarget } from "@/workspace-tabs/model";

type IdeView = "files" | "search" | "changes";

const NO_SHORTCUT: [] = [];
const SELECTED = { selected: true } as const;
const VIEW_OF_KIND: Partial<Record<WorkspaceTabTarget["kind"], IdeView>> = {
  files: "files",
  search: "search",
  changes_tree: "changes",
};
const ITEMS: { view: IdeView; icon: LucideIcon }[] = [
  { view: "files", icon: Files },
  { view: "search", icon: Search },
  { view: "changes", icon: GitBranch },
];

/** The views of the IDE sidebar. Action items are not one of them: they live over the chat. */
export function ideViewOfTarget(target: WorkspaceTabTarget): IdeView | null {
  return VIEW_OF_KIND[target.kind] ?? null;
}

/** VS Code's activity bar: one icon per sidebar view, the active one marked on the left edge. */
export function IdeActivityBar({
  workspaceKey,
  activeView,
}: {
  workspaceKey: string;
  activeView: IdeView | null;
}) {
  const { t } = useTranslation();
  const labels = useMemo<Record<IdeView, string>>(
    () => ({
      files: t("ideWorkbench.explorer"),
      search: t("ideWorkbench.search"),
      changes: t("ideWorkbench.sourceControl"),
    }),
    [t],
  );
  return (
    <View style={styles.bar} testID="ide-activity-bar">
      {ITEMS.map((item) => (
        <ActivityItem
          key={item.view}
          workspaceKey={workspaceKey}
          view={item.view}
          icon={item.icon}
          label={labels[item.view]}
          active={activeView === item.view}
        />
      ))}
      <IdeSidebarUtilities />
    </View>
  );
}

function ActivityItem({
  workspaceKey,
  view,
  icon,
  label,
  active,
}: {
  workspaceKey: string;
  view: IdeView;
  icon: LucideIcon;
  label: string;
  active: boolean;
}) {
  const open = useCallback(
    () => openExplorerSidebarView({ isCompact: false, workspaceKey, view }),
    [view, workspaceKey],
  );
  return (
    <View style={styles.item}>
      {active ? <View style={styles.marker} /> : null}
      <HeaderToggleButton
        onPress={open}
        tooltipLabel={label}
        tooltipKeys={NO_SHORTCUT}
        tooltipSide="right"
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={active ? SELECTED : undefined}
        testID={`ide-activity-${view}`}
      >
        <DensityIcon
          icon={icon}
          size="md"
          strokeWidth={1.75}
          color={active ? "foreground" : "foregroundMuted"}
        />
      </HeaderToggleButton>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  bar: {
    width: 38,
    flexShrink: 0,
    alignItems: "center",
    paddingTop: 6,
    gap: 2,
    backgroundColor: theme.colors.surfaceChrome,
    borderRightWidth: theme.borderWidth[1],
    borderRightColor: theme.colors.borderWindow,
  },
  item: { width: "100%", alignItems: "center", justifyContent: "center" },
  marker: {
    position: "absolute",
    left: 0,
    top: 7,
    bottom: 7,
    width: 2,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
    backgroundColor: theme.colors.accent,
  },
}));
