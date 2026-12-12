import { useCallback, useMemo, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useWorkspaceTabDrag } from "@/components/workspace-tab-drag-context";
import { StyleSheet } from "react-native-unistyles";
import { RetainedPanel } from "@/components/retained-panel";
import { TitlebarDragRegion } from "@/components/desktop/titlebar-drag-region";
import { WorkspacePanelHost } from "@/screens/workspace/workspace-panel-host";
import { deriveWorkspacePaneState } from "@/screens/workspace/workspace-pane-state";
import {
  WorkspaceDesktopTabsRow,
  type WorkspaceDesktopTabRowItem,
  type WorkspaceDesktopTabsRowProps,
} from "@/screens/workspace/workspace-desktop-tabs-row";
import type { WorkspacePaneContentModel } from "@/screens/workspace/workspace-pane-content";
import type { WorkspaceTabDescriptor } from "@/screens/workspace/workspace-tabs-types";
import type { SplitPane } from "@/stores/workspace-layout-store";
import { buildWorkspaceTabPersistenceKey, type WorkspaceTab } from "@/workspace-tabs/model";
import { useTranslation } from "@/i18n/use-translation";
import { IdeActivityBar, ideViewOfTarget } from "@/screens/workspace/ide-activity-bar";
import { WindowChromeRegion, WindowChromeSafeArea } from "@/utils/desktop-window";

interface ExplorerSidebarDockProps extends Pick<
  WorkspaceDesktopTabsRowProps,
  | "setHoveredCloseTabKey"
  | "onCopyResumeCommand"
  | "onCopyAgentId"
  | "onCopyTerminalId"
  | "onCopyFilePath"
  | "onReloadAgent"
  | "onRenameTab"
  | "onCreateNewTab"
  | "onExitFocusMode"
> {
  editorChrome?: boolean;
  hoveredCloseTabKey: string | null;
  onCloseTabsToLeft: (tabId: string, tabs: WorkspaceTabDescriptor[]) => Promise<void> | void;
  onCloseTabsToRight: (tabId: string, tabs: WorkspaceTabDescriptor[]) => Promise<void> | void;
  onCloseOtherTabs: (tabId: string, tabs: WorkspaceTabDescriptor[]) => Promise<void> | void;
  pane: SplitPane;
  uiTabs: WorkspaceTab[];
  normalizedServerId: string;
  normalizedWorkspaceId: string;
  isWorkspaceFocused: boolean;
  closingTabIds: Set<string>;
  onSelectTab: (paneId: string, tabId: string) => void;
  onCloseTab: (tabId: string) => Promise<void> | void;
  onReorderTabsInPane: (paneId: string, tabIds: string[]) => void;
  buildPaneContentModel: (input: {
    paneId: string;
    tab: WorkspaceTabDescriptor;
  }) => WorkspacePaneContentModel;
  headerAction?: ReactNode;
}

/** A dock shell over the shared panel host. It owns no workspace-pane capabilities. */
export function ExplorerSidebarDock({
  editorChrome,
  pane,
  uiTabs,
  normalizedServerId,
  normalizedWorkspaceId,
  isWorkspaceFocused,
  closingTabIds,
  onSelectTab,
  onCloseTab,
  onCreateNewTab,
  hoveredCloseTabKey,
  setHoveredCloseTabKey,
  onCopyResumeCommand,
  onCopyAgentId,
  onCopyTerminalId,
  onCopyFilePath,
  onReloadAgent,
  onRenameTab,
  onCloseTabsToLeft,
  onCloseTabsToRight,
  onCloseOtherTabs,
  onExitFocusMode,
  onReorderTabsInPane,
  buildPaneContentModel,
  headerAction,
}: ExplorerSidebarDockProps) {
  const { activeDragTabId, tabDropPreview, externalDndContext } = useWorkspaceTabDrag();
  const paneState = useMemo(() => deriveWorkspacePaneState({ pane, tabs: uiTabs }), [pane, uiTabs]);
  const tabs = useMemo(() => paneState.tabs.map((tab) => tab.descriptor), [paneState.tabs]);
  const activeTabId = paneState.activeTabId;
  const tabItems = useMemo<WorkspaceDesktopTabRowItem[]>(
    () =>
      tabs.map((tab) => ({
        tab,
        isActive: tab.tabId === activeTabId,
        isCloseHovered: hoveredCloseTabKey === tab.key,
        isClosingTab: closingTabIds.has(tab.tabId),
      })),
    [activeTabId, closingTabIds, hoveredCloseTabKey, tabs],
  );
  const handleSelectTab = useCallback(
    (tabId: string) => onSelectTab(pane.id, tabId),
    [onSelectTab, pane.id],
  );
  const handleReorderTabs = useCallback(
    (nextTabs: WorkspaceTabDescriptor[]) => {
      onReorderTabsInPane(
        pane.id,
        nextTabs.map((tab) => tab.tabId),
      );
    },
    [onReorderTabsInPane, pane.id],
  );

  const handleCloseTabsToLeft = useCallback(
    (tabId: string) => onCloseTabsToLeft(tabId, tabs),
    [onCloseTabsToLeft, tabs],
  );
  const handleCloseTabsToRight = useCallback(
    (tabId: string) => onCloseTabsToRight(tabId, tabs),
    [onCloseTabsToRight, tabs],
  );
  const handleCloseOtherTabs = useCallback(
    (tabId: string) => onCloseOtherTabs(tabId, tabs),
    [onCloseOtherTabs, tabs],
  );

  const { t } = useTranslation();
  const ideViewTab = editorChrome
    ? (tabs.find((tab) => tab.tabId === activeTabId && ideViewOfTarget(tab.target) !== null) ??
      tabs.find((tab) => tab.target.kind === "files"))
    : undefined;
  if (editorChrome && ideViewTab) {
    const view = ideViewOfTarget(ideViewTab.target);
    const titles = {
      files: t("ideWorkbench.explorer"),
      search: t("ideWorkbench.search"),
      changes: t("ideWorkbench.sourceControl"),
    };
    return (
      <RetainedPanel active>
        <WindowChromeRegion corners="top-right">
          <View style={styles.ideDock} testID="workspace-explorer-sidebar">
            <IdeActivityBar
              workspaceKey={
                buildWorkspaceTabPersistenceKey({
                  serverId: normalizedServerId,
                  workspaceId: normalizedWorkspaceId,
                }) ?? ""
              }
              activeView={view}
            />
            <View style={styles.ideColumn}>
              <WindowChromeSafeArea placement="inline" style={styles.ideTitleRow}>
                <Text style={styles.ideTitle} numberOfLines={1}>
                  {view ? titles[view] : ""}
                </Text>
                {headerAction ? <View style={styles.headerAction}>{headerAction}</View> : null}
              </WindowChromeSafeArea>
              <View style={styles.content}>
                <WorkspacePanelHost
                  paneId={pane.id}
                  tabs={tabs}
                  activeTabId={ideViewTab.tabId}
                  normalizedServerId={normalizedServerId}
                  normalizedWorkspaceId={normalizedWorkspaceId}
                  isWorkspaceFocused={isWorkspaceFocused}
                  isPaneFocused
                  buildPaneContentModel={buildPaneContentModel}
                />
              </View>
            </View>
          </View>
        </WindowChromeRegion>
      </RetainedPanel>
    );
  }

  return (
    <RetainedPanel active>
      <WindowChromeRegion corners="top-right">
        <View style={styles.dock} testID="workspace-explorer-sidebar">
          <WindowChromeSafeArea placement="inline" style={styles.tabRail}>
            <TitlebarDragRegion />
            <View style={styles.tabRow}>
              <WorkspaceDesktopTabsRow
                editorChrome={editorChrome}
                host="explorer"
                launchPurpose="supporting"
                isFocused={isWorkspaceFocused}
                ownsKeyboardShortcuts={false}
                setHoveredCloseTabKey={setHoveredCloseTabKey}
                onCopyResumeCommand={onCopyResumeCommand}
                onCopyAgentId={onCopyAgentId}
                onCopyTerminalId={onCopyTerminalId}
                onCopyFilePath={onCopyFilePath}
                onReloadAgent={onReloadAgent}
                onRenameTab={onRenameTab}
                onCloseTabsToLeft={handleCloseTabsToLeft}
                onCloseTabsToRight={handleCloseTabsToRight}
                onCloseOtherTabs={handleCloseOtherTabs}
                focusModeEnabled={false}
                onExitFocusMode={onExitFocusMode}
                externalDndContext={externalDndContext}
                paneId={pane.id}
                tabs={tabItems}
                normalizedServerId={normalizedServerId}
                normalizedWorkspaceId={normalizedWorkspaceId}
                activeDragTabId={activeDragTabId}
                tabDropPreviewIndex={
                  tabDropPreview?.paneId === pane.id ? tabDropPreview.indicatorIndex : null
                }
                onNavigateTab={handleSelectTab}
                onCloseTab={onCloseTab}
                onCreateNewTab={onCreateNewTab}
                onReorderTabs={handleReorderTabs}
              />
            </View>
            {headerAction ? <View style={styles.headerAction}>{headerAction}</View> : null}
            {!editorChrome && <View pointerEvents="none" style={styles.tabRailDivider} />}
          </WindowChromeSafeArea>
          <View style={styles.content}>
            <WorkspacePanelHost
              paneId={pane.id}
              tabs={tabs}
              activeTabId={activeTabId}
              normalizedServerId={normalizedServerId}
              normalizedWorkspaceId={normalizedWorkspaceId}
              isWorkspaceFocused={isWorkspaceFocused}
              isPaneFocused
              buildPaneContentModel={buildPaneContentModel}
            />
          </View>
        </View>
      </WindowChromeRegion>
    </RetainedPanel>
  );
}

const styles = StyleSheet.create((theme) => ({
  dock: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    backgroundColor: theme.colors.surfaceChrome,
  },
  tabRail: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
    backgroundColor: theme.colors.surfaceChrome,
  },
  ideDock: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    flexDirection: "row",
    backgroundColor: theme.colors.surfaceChrome,
  },
  ideColumn: { flex: 1, minWidth: 0, minHeight: 0 },
  ideTitleRow: {
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    height: 34,
    flexShrink: 0,
    paddingLeft: 10,
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.borderWindow,
  },
  ideTitle: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.foregroundMuted,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  tabRow: {
    flex: 1,
    minWidth: 0,
  },
  headerAction: {
    marginRight: theme.spacing[1],
  },
  tabRailDivider: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    height: theme.borderWidth[1],
    backgroundColor: theme.colors.borderWindow,
  },
  content: {
    flex: 1,
    minHeight: 0,
    backgroundColor: theme.colors.surfaceChrome,
  },
}));
