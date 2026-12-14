import { useAddHost } from "@/hosts/add-host";
import { noProps, overridable, Slot } from "@/extension-points";
import { router } from "expo-router";
import { FolderPlus, GitBranch, Server, Settings, type LucideIcon } from "lucide-react-native";
import { useTranslation } from "@/i18n/use-translation";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet as RNStyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Gesture, ScrollView as GHScrollView } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import { TitlebarDragRegion } from "@/components/desktop/titlebar-drag-region";
import { SidebarCloseButton } from "@/components/headers/sidebar-close-button";
import {
  resolveDesktopSidebarInsetLeft,
  resolveDesktopSidebarWidth,
} from "@/components/desktop-sidebar-layout";
import { useWindowLayout, resolveDesktopDivisionLayout } from "@/window-layout";
import {
  SIDEBAR_RESIZE_ACTIVATION_OFFSET,
  SIDEBAR_RESIZE_FAIL_OFFSET,
} from "@/components/sidebar-resize-handle-layout";
import { HostPicker } from "@/components/hosts/host-picker";
import { SidebarDisplayPreferencesMenu } from "@/components/sidebar/display-preferences/menu";
import { SidebarNavRows } from "@/components/sidebar/sidebar-nav-rows";
import { PimiMobileNavigation } from "@/components/sidebar/pimi-mobile-navigation";
import {
  PIMI_NAV_RAIL_WIDTH,
  PimiSidebarPeekActions,
  PimiSidebarRail,
  PimiWorkspaceNavigation,
  type PimiSidebarControls,
} from "@/components/sidebar/pimi-workspace-navigation";
import { getDesktopHost, usesPimiMacTitlebar } from "@/desktop/host";
import { SidebarFooterIconHighlight } from "@/components/sidebar/sidebar-footer-icon-highlight";
import { SidebarHelpMenu } from "@/components/sidebar/sidebar-help-menu";
import { SidebarFooterOverflowMenu } from "@/components/sidebar/sidebar-footer-overflow-menu";
import {
  resolveSidebarFooterLayout,
  SIDEBAR_FOOTER_ACTIONS,
  type SidebarFooterAction,
} from "@/components/sidebar-footer-layout";
import {
  controlSizingForLayout,
  mapLayout,
  TOOLBAR_CONTROL_SIZES,
} from "@/components/ui/control-geometry";
import { SidebarResizeHandle } from "@/components/sidebar-resize-handle";
import { DensityIcon } from "@/components/ui/density-icon";
import { SidebarSectionHeader } from "@/components/sidebar/sidebar-section-header";
import { Shortcut } from "@/components/ui/shortcut";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HEADER_INNER_HEIGHT, useIsCompactFormFactor } from "@/constants/layout";
import { isNative as platformIsNative } from "@/constants/platform";
import { useOpenAddProject } from "@/hooks/use-open-add-project";
import { useImportSession } from "@/hooks/use-import-session";
import { useShortcutKeys } from "@/hooks/use-shortcut-keys";
import {
  type SidebarProjectEntry,
  type SidebarWorkspaceEntry,
} from "@/hooks/use-sidebar-workspaces-list";
import { density } from "@/styles/density";
import { SPACING } from "@/styles/theme";
import { useSidebarModel } from "@/components/sidebar/sidebar-model";
import type { PinnedSidebarGroups } from "@/hooks/use-sidebar-pins";
import { RetainedPanelActivity } from "@/components/retained-panel";
import type { SidebarWorkspaceGroup } from "@/components/sidebar/sidebar-labels";
import type { SidebarProjectIconTarget } from "@/utils/sidebar-project-row-model";
import { type SidebarGroupMode, useSidebarViewStore } from "@/stores/sidebar-view-store";
import { useHosts } from "@/runtime/host-runtime";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav/model";
import { useSidebarNavItems } from "@/sidebar-nav/use-sidebar-nav-items";
import { usePanelStore } from "@/stores/panel-store";
import { useOwnsWindowChromeCorner, WindowChromeSafeArea } from "@/utils/desktop-window";
import { useCloseAgentListGesture } from "@/mobile-panels/gestures";
import { useLeftPanelWidth } from "@/mobile-panels/provider";
import { MobilePanelOverlay } from "@/mobile-panels/presentation";
import { buildSettingsRoute } from "@/utils/host-routes";
import { openHostOverview } from "@/navigation/settings-navigation";
import { UsageSidebarItem, UsageSidebarRoot, useUsageSummary } from "@/usage";
import { UsageIcon } from "@/usage/icon";
import { UsagePopover } from "@/usage/popover";
import { usageHoverDetails } from "@/usage/sidebar-item";
import { SidebarAgentListSkeleton } from "./sidebar-agent-list-skeleton";
import { SidebarCalloutSlot } from "./sidebar-callout-slot";
import { SidebarWorkspaceList } from "./sidebar-workspace-list";

import { skinRadius } from "@/styles/skin";
type SidebarTheme = ReturnType<typeof useUnistyles>["theme"];

/** The footer icon line's inset; the overflow layout counts it as space the buttons can't use. */
const FOOTER_ROW_PADDING = SPACING[2];

const PIMI_SIDEBAR_CONTENT = { pimiSidebarContent: "" };

const DEV_BUILD_LABEL = process.env.EXPO_PUBLIC_PIMI_DEV_BUILD_LABEL?.trim() || null;

interface SidebarSharedProps {
  theme: SidebarTheme;
  workspaceGroups: SidebarWorkspaceGroup[];
  projectIconTargets: SidebarProjectIconTarget[];
  pinnedGroups: PinnedSidebarGroups;
  projects: SidebarProjectEntry[];
  hasProjectsBeforeFilter: boolean;
  hasActiveProjectFilter: boolean;
  workspaceEntriesByKey: ReadonlyMap<string, SidebarWorkspaceEntry>;
  isInitialLoad: boolean;
  isRevalidating: boolean;
  isManualRefresh: boolean;
  groupMode: SidebarGroupMode;
  collapsedProjectKeys: ReadonlySet<string>;
  shortcutIndexByWorkspaceKey: Map<string, number>;
  toggleProjectCollapsed: (projectViewKey: string) => void;
  handleRefresh: () => void;
  handleOpenProject: () => void;
  handleImportSession: () => void;
  handleSettings: () => void;
  labels: SidebarLabels;
  handleAddHost: () => void;
  handleOpenHostSettings: (serverId: string) => void;
}

interface SidebarLabels {
  addProject: string;
  hosts: string;
  settings: string;
  searchHosts: string;
  usage: string;
  closeSidebar: string;
}

interface MobileSidebarProps extends SidebarSharedProps {
  active: boolean;
  insetsTop: number;
  insetsBottom: number;
  closeSidebar: () => void;
}

interface DesktopSidebarProps extends SidebarSharedProps {
  insetsTop: number;
  active: boolean;
  overlay: boolean;
  pimiSidebar?: PimiSidebarControls;
}

const LeftSidebarBase = memo(function LeftSidebar({
  active,
  desktopOverlay,
  pimiSidebar,
}: {
  active: boolean;
  desktopOverlay: boolean;
  pimiSidebar?: PimiSidebarControls;
}) {
  const { theme } = useUnistyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const isCompactLayout = useIsCompactFormFactor();
  const showMobileAgent = usePanelStore((state) => state.showMobileAgent);

  const {
    projects,
    hasProjectsBeforeFilter,
    resolvedProjectFilters,
    workspaceEntriesByKey,
    isInitialLoad,
    isRevalidating,
    refreshAll,
    workspaceGroups,
    projectIconTargets,
    pinnedGroups,
    collapsedProjectKeys,
    toggleProjectCollapsed,
    groupMode,
    shortcutModel,
  } = useSidebarModel();
  const { shortcutIndexByWorkspaceKey } = shortcutModel;

  const [isManualRefresh, setIsManualRefresh] = useState(false);

  const handleRefresh = useCallback(() => {
    setIsManualRefresh(true);
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!isRevalidating && isManualRefresh) {
      setIsManualRefresh(false);
    }
  }, [isRevalidating, isManualRefresh]);

  const openProjectPicker = useOpenAddProject();
  const { open: openImportSession, sheet: importSessionSheet } = useImportSession();
  const closePeek = pimiSidebar?.closePeek;

  // Each destination closes the navigation overlay first. Closing is idempotent, so a docked
  // sidebar runs the same handler.
  const handleOpenProject = useCallback(() => {
    closePeek?.();
    getDesktopHost()?.dismissPimiWorkspace?.();
    void openProjectPicker();
  }, [closePeek, openProjectPicker]);

  const handleSettings = useCallback(() => {
    closePeek?.();
    getDesktopHost()?.dismissPimiWorkspace?.();
    showMobileAgent();
    router.push(buildSettingsRoute());
  }, [closePeek, showMobileAgent]);

  const handleAddHost = useAddHost();

  const handleOpenHostSettings = useCallback(
    (serverId: string) => {
      showMobileAgent();
      openHostOverview(serverId);
    },
    [showMobileAgent],
  );

  const labels = useMemo(
    (): SidebarLabels => ({
      addProject: t("sidebar.actions.addProject"),
      hosts: t("sidebar.actions.hosts"),
      settings: t("sidebar.actions.settings"),
      searchHosts: t("sidebar.host.searchPlaceholder"),
      usage: t(builtinSidebarNavLabelKey("usage")),
      closeSidebar: t("sidebar.actions.closeSidebar"),
    }),
    [t],
  );

  const sharedProps = {
    theme,
    workspaceGroups,
    projectIconTargets,
    pinnedGroups,
    projects,
    hasProjectsBeforeFilter,
    hasActiveProjectFilter: resolvedProjectFilters.length > 0,
    workspaceEntriesByKey,
    isInitialLoad,
    isRevalidating,
    isManualRefresh,
    groupMode,
    collapsedProjectKeys,
    shortcutIndexByWorkspaceKey,
    toggleProjectCollapsed,
    handleRefresh,
    labels,
  };

  const handlers = {
    handleOpenProject,
    handleImportSession: openImportSession,
    handleSettings,
    handleAddHost,
    handleOpenHostSettings,
  };

  return (
    <>
      <RetainedPanelActivity active={active}>
        {isCompactLayout ? (
          <MobileSidebar
            {...sharedProps}
            {...handlers}
            active={active}
            insetsTop={insets.top}
            insetsBottom={insets.bottom}
            closeSidebar={showMobileAgent}
          />
        ) : (
          <DesktopSidebar
            {...sharedProps}
            {...handlers}
            insetsTop={insets.top}
            active={active}
            overlay={desktopOverlay}
            pimiSidebar={pimiSidebar}
          />
        )}
      </RetainedPanelActivity>
      {importSessionSheet}
    </>
  );
});

export const LeftSidebar = overridable("sidebar.root", LeftSidebarBase, {
  toPlugin: ({ active, desktopOverlay }) => ({ active, desktopOverlay }),
  merge: (core, patch) => ({
    ...core,
    active: patch.active ?? core.active,
    desktopOverlay: patch.desktopOverlay ?? core.desktopOverlay,
  }),
});

const COMPACT_SIDEBAR_SLOT_CONTEXT = { compact: true };
const WIDE_SIDEBAR_SLOT_CONTEXT = { compact: false };

function sidebarHostOptionTestID(serverId: string): string {
  return `sidebar-host-row-${serverId}`;
}

function FooterIconButton({
  buttonRef,
  onPress,
  testID,
  label,
  icon,
  iconSizeAdjustment = 0,
  shortcutKeys,
  tooltipContent,
  tooltipSide = "top",
}: {
  tooltipSide?: "top" | "right";
  onPress: () => void;
  testID: string;
  label: string;
  icon: LucideIcon;
  /** Only for a glyph that reads larger than the others at the same size. */
  iconSizeAdjustment?: number;
  shortcutKeys?: ReturnType<typeof useShortcutKeys>;
  tooltipContent?: ReactNode;
  buttonRef?: RefObject<View | null>;
}) {
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <Pressable
          ref={buttonRef}
          style={styles.footerIconButton}
          testID={testID}
          nativeID={testID}
          collapsable={false}
          accessible
          accessibilityLabel={label}
          accessibilityRole="button"
          onPress={onPress}
        >
          {({ hovered, pressed }) => (
            <>
              <SidebarFooterIconHighlight visible={pressed} />
              <DensityIcon
                icon={icon}
                size="md"
                sizeAdjustment={iconSizeAdjustment}
                color={hovered ? "foreground" : "foregroundMuted"}
              />
            </>
          )}
        </Pressable>
      </TooltipTrigger>
      <TooltipContent side={tooltipSide} align="center" offset={8} testID={`${testID}-tooltip`}>
        {tooltipContent ?? <IconTooltipContent label={label} shortcutKeys={shortcutKeys} />}
      </TooltipContent>
    </Tooltip>
  );
}

function SidebarHostPicker({
  label,
  onAddHost,
  onOpenHostSettings,
  tooltipSide,
}: {
  tooltipSide?: "top" | "right";
  label: string;
  onAddHost: () => void;
  onOpenHostSettings: (serverId: string) => void;
}) {
  const hosts = useHosts();
  const triggerRef = useRef<View | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const handleSelect = useCallback(
    (id: string) => {
      onOpenHostSettings(id);
    },
    [onOpenHostSettings],
  );

  const handleOpen = useCallback(() => setIsOpen(true), []);

  return (
    <HostPicker
      hosts={hosts}
      value=""
      onSelect={handleSelect}
      open={isOpen}
      onOpenChange={setIsOpen}
      anchorRef={triggerRef}
      includeAddHost
      onAddHost={onAddHost}
      showActiveConnection
      onOpenHostSettings={onOpenHostSettings}
      searchable
      desktopPlacement="top-start"
      desktopMinWidth={240}
      addHostTestID="sidebar-host-add"
      hostOptionTestID={sidebarHostOptionTestID}
    >
      <FooterIconButton
        buttonRef={triggerRef}
        onPress={handleOpen}
        testID="sidebar-hosts-trigger"
        tooltipSide={tooltipSide}
        label={label}
        icon={Server}
        // Server's two boxes fill more of the square than the other glyphs.
        iconSizeAdjustment={-1}
      />
    </HostPicker>
  );
}

function IconTooltipContent({
  label,
  shortcutKeys,
}: {
  label: string;
  shortcutKeys?: ReturnType<typeof useShortcutKeys>;
}) {
  return (
    <View style={styles.tooltipRow}>
      <Text style={styles.tooltipText}>{label}</Text>
      {shortcutKeys ? <Shortcut chord={shortcutKeys} /> : null}
    </View>
  );
}

function SidebarFooterBase({
  handleOpenProject,
  handleSettings,
  labels,
  handleAddHost,
  handleOpenHostSettings,
  onBeforeNavigate,
  pimiLayout = false,
}: {
  handleOpenProject: () => void;
  handleSettings: () => void;
  pimiLayout?: boolean;
  labels: {
    addProject: string;
    hosts: string;
    settings: string;
    searchHosts: string;
    usage: string;
  };
  handleAddHost: () => void;
  handleOpenHostSettings: (serverId: string) => void;
  onBeforeNavigate?: () => void;
}) {
  const newAgentKeys = useShortcutKeys("new-agent");
  const settingsKeys = useShortcutKeys("toggle-settings");
  const isCompactLayout = useIsCompactFormFactor();
  const [rowWidth, setRowWidth] = useState(0);
  const handleRowLayout = useCallback((event: LayoutChangeEvent) => {
    setRowWidth(event.nativeEvent.layout.width);
  }, []);
  const { inline, overflow } = useMemo(
    () =>
      resolveSidebarFooterLayout({
        rowWidth,
        controlSize: TOOLBAR_CONTROL_SIZES[controlSizingForLayout(isCompactLayout)],
        rowPadding: FOOTER_ROW_PADDING,
        actions: pimiLayout
          ? SIDEBAR_FOOTER_ACTIONS.filter((action) => action !== "add-project" && action !== "help")
          : SIDEBAR_FOOTER_ACTIONS,
      }),
    [rowWidth, isCompactLayout, pimiLayout],
  );
  const isInline = (action: SidebarFooterAction) => inline.includes(action);

  const hostPicker = isInline("hosts") ? (
    <SidebarHostPicker
      label={labels.hosts}
      onAddHost={handleAddHost}
      onOpenHostSettings={handleOpenHostSettings}
    />
  ) : null;

  // Pimi keeps project creation in the list header and utilities at the trailing edge.
  // Actions that do not fit retain their existing overflow menu.
  return (
    <UsageSidebarRoot>
      <View testID="sidebar-footer">
        <SidebarFooterRows onBeforeNavigate={onBeforeNavigate} />
        <View
          style={styles.sidebarFooter}
          onLayout={handleRowLayout}
          testID="sidebar-footer-bottom-line"
        >
          {isInline("add-project") ? (
            <FooterIconButton
              onPress={handleOpenProject}
              testID="sidebar-add-project"
              label={labels.addProject}
              icon={FolderPlus}
              shortcutKeys={newAgentKeys}
            />
          ) : null}
          {isInline("usage") ? <SidebarUsageIcon label={labels.usage} /> : null}
          {pimiLayout ? null : hostPicker}
          <View style={styles.footerSpacer} />
          {isInline("help") ? <SidebarHelpMenu /> : null}
          {overflow.length > 0 ? (
            <SidebarFooterOverflowMenu
              actions={overflow}
              labels={labels}
              onAddProject={handleOpenProject}
              onSettings={handleSettings}
              onAddHost={handleAddHost}
              onOpenHostSettings={handleOpenHostSettings}
            />
          ) : null}
          {pimiLayout ? hostPicker : null}
          {isInline("settings") ? (
            <FooterIconButton
              onPress={handleSettings}
              testID="sidebar-settings"
              label={labels.settings}
              icon={Settings}
              shortcutKeys={settingsKeys}
            />
          ) : null}
        </View>
      </View>
    </UsageSidebarRoot>
  );
}

function SidebarUsageIcon({
  label,
  tooltipSide,
}: {
  label: string;
  tooltipSide?: "top" | "right";
}) {
  return (
    <UsagePopover>
      {(toggle) => (
        <FooterIconButton
          onPress={toggle}
          testID="sidebar-usage-icon"
          tooltipSide={tooltipSide}
          label={label}
          icon={UsageIcon}
          tooltipContent={usageHoverDetails}
        />
      )}
    </UsagePopover>
  );
}

/**
 * IDE Mode hides the project sidebar, so the activity bar carries its footer utilities: Usage,
 * hosts, and Settings, stacked at the bottom.
 */
export function IdeSidebarUtilities() {
  const { t } = useTranslation();
  const settingsKeys = useShortcutKeys("toggle-settings");
  const handleAddHost = useAddHost();
  const handleSettings = useCallback(() => {
    getDesktopHost()?.dismissPimiWorkspace?.();
    router.push(buildSettingsRoute());
  }, []);
  return (
    <UsageSidebarRoot>
      <View style={styles.ideUtilities} testID="ide-activity-utilities">
        <SidebarUsageIcon label={t(builtinSidebarNavLabelKey("usage"))} tooltipSide="right" />
        <SidebarHostPicker
          label={t("sidebar.actions.hosts")}
          onAddHost={handleAddHost}
          onOpenHostSettings={openHostOverview}
          tooltipSide="right"
        />
        <FooterIconButton
          onPress={handleSettings}
          testID="ide-activity-settings"
          label={t("sidebar.actions.settings")}
          icon={Settings}
          shortcutKeys={settingsKeys}
          tooltipSide="right"
        />
      </View>
    </UsageSidebarRoot>
  );
}

/**
 * The footer rows in the user's `sidebarFooterItems` order: the Usage item and plugin rows. The
 * Usage item is left out while it has no summary to show.
 */
const SidebarFooter = overridable("sidebar.footer", SidebarFooterBase, noProps());

function SidebarFooterRows({ onBeforeNavigate }: { onBeforeNavigate?: () => void }) {
  const { items } = useSidebarNavItems("footer");
  const usageSummary = useUsageSummary();
  const rowsRef = useRef<View | null>(null);
  const visibleItems = items.filter(
    (item) => item.visible && (item.kind === "plugin" || usageSummary.length > 0),
  );
  if (visibleItems.length === 0) return null;
  return (
    <View ref={rowsRef} collapsable={false} style={styles.footerRows}>
      {visibleItems.map((item) =>
        item.kind === "plugin" ? (
          <PluginSidebarItem
            key={item.key}
            group={item.group}
            section="footer"
            fallbackAnchorRef={rowsRef}
            onBeforeNavigate={onBeforeNavigate}
          />
        ) : (
          <UsageSidebarItem key={item.key} sources={usageSummary} />
        ),
      )}
    </View>
  );
}

function MobileSidebar({
  active,
  theme,
  workspaceGroups,
  projectIconTargets,
  pinnedGroups,
  projects,
  hasProjectsBeforeFilter,
  hasActiveProjectFilter,
  workspaceEntriesByKey,
  isInitialLoad,
  isRevalidating,
  isManualRefresh,
  groupMode,
  collapsedProjectKeys,
  shortcutIndexByWorkspaceKey,
  toggleProjectCollapsed,
  handleRefresh,
  handleOpenProject,
  handleImportSession,
  handleSettings,
  labels,
  handleAddHost,
  handleOpenHostSettings,
  insetsTop,
  insetsBottom,
  closeSidebar,
}: MobileSidebarProps) {
  const insets = useSafeAreaInsets();
  const hasActiveHostFilter = useSidebarViewStore((state) => state.hostFilters.length > 0);
  const { gesture: closeGesture, gestureRef: closeGestureRef } = useCloseAgentListGesture();

  const handleWorkspacePress = useCallback(() => {
    closeSidebar();
  }, [closeSidebar]);

  const closeButton = useMemo(
    () => (
      <SidebarCloseButton
        label={labels.closeSidebar}
        onPress={closeSidebar}
        testID="sidebar-close"
        nativeID="sidebar-close"
        style={styles.mobileCloseButton(insets.right)}
      />
    ),
    [labels.closeSidebar, closeSidebar, insets.right],
  );

  const mobileSidebarInsetStyle = useMemo(
    () => ({
      paddingTop: insetsTop,
      paddingBottom: insetsBottom,
      backgroundColor: theme.colors.surfaceSidebar,
    }),
    [insetsTop, insetsBottom, theme.colors.surfaceSidebar],
  );

  const navRows = (
    <SidebarNavRows
      style={styles.mobileNavRowsGroup}
      onBeforeNavigate={closeSidebar}
      firstRowTrailing={closeButton}
    />
  );

  return (
    <MobilePanelOverlay
      panel="agent-list"
      closeGesture={closeGesture}
      panelStyle={mobileSidebarInsetStyle}
    >
      <View style={styles.sidebarContent} pointerEvents="auto">
        <WindowChromeSafeArea placement="below" />
        {platformIsNative ? (
          <GHScrollView
            // Same contract as the workspace list: vertical drags scroll the nav
            // block, a clear horizontal intent still activates the close pan.
            simultaneousHandlers={closeGestureRef}
            style={styles.mobileNavScroll}
            showsVerticalScrollIndicator={false}
            alwaysBounceVertical={false}
            testID="sidebar-nav-scroll"
          >
            {navRows}
            <PimiMobileNavigation onNavigate={closeSidebar} />
          </GHScrollView>
        ) : (
          <ScrollView
            style={styles.mobileNavScroll}
            showsVerticalScrollIndicator={false}
            alwaysBounceVertical={false}
            testID="sidebar-nav-scroll"
          >
            {navRows}
            <PimiMobileNavigation onNavigate={closeSidebar} />
          </ScrollView>
        )}

        {isInitialLoad && !hasActiveHostFilter ? (
          <SidebarAgentListSkeleton />
        ) : (
          <SidebarWorkspaceList
            collapsedProjectKeys={collapsedProjectKeys}
            onToggleProjectCollapsed={toggleProjectCollapsed}
            shortcutIndexByWorkspaceKey={shortcutIndexByWorkspaceKey}
            groupMode={groupMode}
            workspaceGroups={workspaceGroups}
            projectIconTargets={projectIconTargets}
            pinnedGroups={pinnedGroups}
            projects={projects}
            hasProjectsBeforeFilter={hasProjectsBeforeFilter}
            hasActiveProjectFilter={hasActiveProjectFilter}
            workspaceEntriesByKey={workspaceEntriesByKey}
            isRefreshing={isManualRefresh && isRevalidating}
            onRefresh={handleRefresh}
            onWorkspacePress={handleWorkspacePress}
            onAddProject={handleOpenProject}
            onImportSession={handleImportSession}
            parentGestureRef={closeGestureRef}
            dragGestureHostActive={active}
            listHeaderComponent={workspacesSectionHeaderElement}
          />
        )}
        <Slot id="sidebar.belowWorkspaces" context={COMPACT_SIDEBAR_SLOT_CONTEXT} />

        <SidebarFooter
          handleOpenProject={handleOpenProject}
          handleSettings={handleSettings}
          labels={labels}
          handleAddHost={handleAddHost}
          handleOpenHostSettings={handleOpenHostSettings}
          onBeforeNavigate={closeSidebar}
        />
      </View>
    </MobilePanelOverlay>
  );
}

function DesktopSidebar({
  theme,
  workspaceGroups,
  projectIconTargets,
  pinnedGroups,
  projects,
  hasProjectsBeforeFilter,
  hasActiveProjectFilter,
  workspaceEntriesByKey,
  isInitialLoad,
  isRevalidating,
  isManualRefresh,
  groupMode,
  collapsedProjectKeys,
  shortcutIndexByWorkspaceKey,
  toggleProjectCollapsed,
  handleRefresh,
  handleOpenProject,
  handleImportSession,
  handleSettings,
  labels,
  handleAddHost,
  handleOpenHostSettings,
  insetsTop,
  active,
  overlay,
  pimiSidebar,
}: DesktopSidebarProps) {
  const ownsTopLeft = useOwnsWindowChromeCorner("top-left");
  const hasActiveHostFilter = useSidebarViewStore((state) => state.hostFilters.length > 0);
  const setSidebarWidth = usePanelStore((state) => state.setSidebarWidth);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const viewportWidth = windowWidth - insets.left - insets.right;
  const divisionLayout = resolveDesktopDivisionLayout({
    geometry: useWindowLayout(),
    windowWidth,
    windowHeight,
    leftInset: insets.left,
    rightInset: insets.right,
  });
  const visibleSidebarWidth = useLeftPanelWidth();

  const closeSidebar = usePanelStore((state) => state.showMobileAgent);
  const closePeek = pimiSidebar?.closePeek;
  const handleWorkspacePress = useCallback(() => {
    closePeek?.();
    getDesktopHost()?.dismissPimiWorkspace?.();
    closeSidebar();
  }, [closePeek, closeSidebar]);
  const { gesture: closeGesture, gestureRef: closeGestureRef } = useCloseAgentListGesture(overlay);

  const startWidth = useSharedValue(visibleSidebarWidth);
  const resizeWidth = useSharedValue(visibleSidebarWidth);
  const [resizePressed, setResizePressed] = useState(false);
  const showResizeGrip = useCallback(() => setResizePressed(true), []);
  const hideResizeGrip = useCallback(() => setResizePressed(false), []);

  useEffect(() => {
    resizeWidth.value = visibleSidebarWidth;
  }, [resizeWidth, visibleSidebarWidth]);

  const resizeGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(divisionLayout === null)
        .hitSlop({ left: 8, right: 8, top: 0, bottom: 0 })
        .onBegin(() => {
          scheduleOnRN(showResizeGrip);
        })
        // Horizontal intent only, so a finger dragging down the touch grip scrolls
        // the workspace list instead of resizing. Anchoring the start width to the
        // activation translation keeps the extra threshold from jumping the edge.
        .activeOffsetX([-SIDEBAR_RESIZE_ACTIVATION_OFFSET, SIDEBAR_RESIZE_ACTIVATION_OFFSET])
        .failOffsetY([-SIDEBAR_RESIZE_FAIL_OFFSET, SIDEBAR_RESIZE_FAIL_OFFSET])
        .onStart((event) => {
          startWidth.value = visibleSidebarWidth - event.translationX;
          resizeWidth.value = visibleSidebarWidth;
        })
        .onUpdate((event) => {
          // Dragging right (positive translationX) increases width
          const newWidth = startWidth.value + event.translationX;
          resizeWidth.value = resolveDesktopSidebarWidth({
            requestedWidth: newWidth,
            viewportWidth,
          });
        })
        .onEnd((_event, success) => {
          if (success) runOnJS(setSidebarWidth)(resizeWidth.value);
        })
        .onFinalize(() => {
          scheduleOnRN(hideResizeGrip);
        }),
    [
      divisionLayout,
      hideResizeGrip,
      resizeWidth,
      setSidebarWidth,
      showResizeGrip,
      startWidth,
      viewportWidth,
      visibleSidebarWidth,
    ],
  );

  const resizeAnimatedStyle = useAnimatedStyle(() => ({
    width: divisionLayout?.sidebarWidth ?? resizeWidth.value,
  }));
  const pimi = Boolean(getDesktopHost()?.showPimiWorkspace);
  const projectHeader = useMemo(
    () =>
      pimi ? (
        <WorkspacesSectionHeader onAddProject={handleOpenProject} />
      ) : (
        workspacesSectionHeaderElement
      ),
    [pimi, handleOpenProject],
  );
  const rail = pimiSidebar?.mode === "rail";
  const frameWidth = useAnimatedStyle(() => ({
    width: rail ? PIMI_NAV_RAIL_WIDTH : (divisionLayout?.sidebarWidth ?? resizeWidth.value),
  }));
  // The panel host gets no width of its own: the dock sizes to this view and the overlay fills the
  // window. A Reanimated width on the host reached Android after React had switched presentation,
  // and a lost update left the workspace at the dock width after the dock collapsed.
  const desktopSidebarStyle = useMemo(
    () => [staticStyles.desktopSidebar, frameWidth],
    [frameWidth],
  );
  const pimiSidebarSurface = getPimiSidebarSurface(pimiSidebar);
  const desktopSidebarBorderStyle = useMemo(
    () => [
      pimiSidebar ? pimiSidebarSurface : styles.desktopSidebarBorder(divisionLayout !== null),
      {
        flex: 1,
        paddingTop: pimiSidebar ? 0 : insetsTop,
        paddingBottom: insets.bottom,
        paddingLeft: resolveDesktopSidebarInsetLeft({ overlay, safeAreaLeft: insets.left }),
      },
    ],
    [
      insetsTop,
      insets.bottom,
      insets.left,
      overlay,
      divisionLayout,
      pimiSidebar,
      pimiSidebarSurface,
    ],
  );
  const sidebarHeaderGroupStyle = useMemo(
    () => [styles.sidebarHeaderGroup, ownsTopLeft && styles.sidebarHeaderGroupBelowChrome],
    [ownsTopLeft],
  );
  const showFullChrome = ownsSidebarDragChrome(ownsTopLeft, pimiSidebar);
  const chrome = useMemo(
    () => <SidebarDragChrome full={showFullChrome} theme={theme} />,
    [showFullChrome, theme],
  );
  const peekActions = useMemo(
    () => (pimiSidebar?.mode === "peek" ? <PimiSidebarPeekActions controls={pimiSidebar} /> : null),
    [pimiSidebar],
  );
  const sidebarContent = (
    <View style={desktopSidebarBorderStyle}>
      <View style={styles.sidebarDragArea}>
        {pimiSidebar ? null : chrome}
        <DesktopSidebarNavigation
          pimi={pimi}
          controls={pimiSidebar}
          closePeek={closePeek}
          peekActions={peekActions}
          onNavigate={handleWorkspacePress}
          headerStyle={sidebarHeaderGroupStyle}
        />
      </View>

      {pimi ? <View style={styles.pimiProjectHeader}>{projectHeader}</View> : null}

      {isInitialLoad && !hasActiveHostFilter ? (
        <SidebarAgentListSkeleton />
      ) : (
        <SidebarWorkspaceList
          collapsedProjectKeys={collapsedProjectKeys}
          onToggleProjectCollapsed={toggleProjectCollapsed}
          shortcutIndexByWorkspaceKey={shortcutIndexByWorkspaceKey}
          groupMode={groupMode}
          workspaceGroups={workspaceGroups}
          projectIconTargets={projectIconTargets}
          pinnedGroups={pinnedGroups}
          projects={projects}
          hasProjectsBeforeFilter={hasProjectsBeforeFilter}
          hasActiveProjectFilter={hasActiveProjectFilter}
          workspaceEntriesByKey={workspaceEntriesByKey}
          isRefreshing={isManualRefresh && isRevalidating}
          onRefresh={handleRefresh}
          onAddProject={handleOpenProject}
          onImportSession={handleImportSession}
          onWorkspacePress={handleWorkspacePress}
          parentGestureRef={closeGestureRef}
          dragGestureHostActive={active}
          listHeaderComponent={pimi ? null : projectHeader}
        />
      )}
      <Slot id="sidebar.belowWorkspaces" context={WIDE_SIDEBAR_SLOT_CONTEXT} />

      <SidebarCalloutSlot />

      <SidebarFooter
        pimiLayout={pimi}
        handleOpenProject={handleOpenProject}
        handleSettings={handleSettings}
        labels={labels}
        handleAddHost={handleAddHost}
        handleOpenHostSettings={handleOpenHostSettings}
        onBeforeNavigate={handleWorkspacePress}
      />

      {!overlay && !rail && pimiSidebar?.mode !== "peek" && divisionLayout === null ? (
        <SidebarResizeHandle
          edge="right"
          gesture={resizeGesture}
          pressed={resizePressed}
          testID="left-sidebar-resize-handle"
        />
      ) : null}
    </View>
  );
  return (
    <MobilePanelOverlay
      panel="agent-list"
      presentation={overlay ? "overlay" : "dock"}
      dockVisible={active || pimiSidebar !== undefined}
      closeGesture={closeGesture}
    >
      <DesktopSidebarFrame
        style={desktopSidebarStyle}
        resizeStyle={resizeAnimatedStyle}
        pimiSidebar={pimiSidebar}
        resizePressed={resizePressed}
        chrome={chrome}
        onSettings={handleSettings}
      >
        {sidebarContent}
      </DesktopSidebarFrame>
    </MobilePanelOverlay>
  );
}

function getPimiSidebarSurface(controls?: PimiSidebarControls) {
  return controls?.mode === "dock" && usesPimiMacTitlebar()
    ? styles.pimiMacChrome
    : styles.pimiSidebarInset;
}

function ownsSidebarDragChrome(ownsTopLeft: boolean, controls?: PimiSidebarControls) {
  return ownsTopLeft || controls !== undefined;
}

function DesktopSidebarNavigation({
  pimi,
  controls,
  closePeek,
  peekActions,
  onNavigate,
  headerStyle,
}: {
  pimi: boolean;
  controls?: PimiSidebarControls;
  closePeek?: () => void;
  peekActions: React.ReactNode;
  onNavigate: () => void;
  headerStyle: React.ComponentProps<typeof SidebarNavRows>["style"];
}) {
  const destinations = useMemo(
    () => <SidebarNavRows pimiSection="destinations" onBeforeNavigate={onNavigate} />,
    [onNavigate],
  );
  const searchField = useMemo(
    () => <SidebarNavRows pimiSection="actions" onBeforeNavigate={onNavigate} />,
    [onNavigate],
  );
  if (controls?.ide) return peekActions;
  if (!pimi) return <SidebarNavRows style={headerStyle} onBeforeNavigate={onNavigate} />;
  return (
    <PimiWorkspaceNavigation
      onNavigate={closePeek}
      trailing={peekActions}
      secondaryNavigation={destinations}
      searchField={searchField}
    >
      <SidebarNavRows pimiSection="create" onBeforeNavigate={onNavigate} />
    </PimiWorkspaceNavigation>
  );
}

function SidebarDragChrome({ full, theme }: { full: boolean; theme: SidebarTheme }) {
  if (!full && !DEV_BUILD_LABEL) return <TitlebarDragRegion />;
  return (
    <View style={[styles.desktopChromeRow, usesPimiMacTitlebar() && styles.pimiMacChrome]}>
      <TitlebarDragRegion />
      {DEV_BUILD_LABEL ? (
        <View
          pointerEvents="none"
          style={styles.devBuildBadge}
          testID="dev-build-label"
          accessibilityLabel={`Development build: ${DEV_BUILD_LABEL}`}
        >
          <GitBranch size={12} color={theme.colors.accentForeground} />
          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.devBuildBadgeText}>
            {DEV_BUILD_LABEL}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function DesktopSidebarFrame({
  style,
  resizeStyle,
  pimiSidebar,
  resizePressed,
  chrome,
  onSettings,
  children,
}: {
  style: React.ComponentProps<typeof Animated.View>["style"];
  resizeStyle: React.ComponentProps<typeof Animated.View>["style"];
  pimiSidebar?: PimiSidebarControls;
  resizePressed: boolean;
  chrome: React.ReactNode;
  onSettings: () => void;
  children: React.ReactNode;
}) {
  const mode = pimiSidebar?.mode;
  const frameData = useMemo(
    () =>
      mode
        ? { pimiSidebarFrame: mode, pimiSidebarResizing: resizePressed ? "true" : undefined }
        : undefined,
    [mode, resizePressed],
  );
  if (!pimiSidebar) return <Animated.View style={style}>{children}</Animated.View>;
  const rail = mode === "rail";
  return (
    <Animated.View style={style} dataSet={frameData}>
      <Animated.View
        dataSet={PIMI_SIDEBAR_CONTENT}
        style={[staticStyles.pimiExpandedContent, resizeStyle]}
        accessibilityElementsHidden={rail}
        importantForAccessibility={rail ? "no-hide-descendants" : "auto"}
      >
        {chrome}
        {children}
      </Animated.View>
      {rail ? <PimiSidebarRail controls={pimiSidebar} onSettings={onSettings} /> : null}
    </Animated.View>
  );
}

function WorkspacesSectionHeader({ onAddProject }: { onAddProject?: () => void }) {
  const { t } = useTranslation();
  const workspaceLabel = getDesktopHost()?.showPimiWorkspace ? "Sessions" : "Projects";
  const title = onAddProject ? "Projects" : workspaceLabel;
  return (
    <SidebarSectionHeader title={title}>
      {onAddProject ? (
        <FooterIconButton
          onPress={onAddProject}
          testID="sidebar-add-project"
          label={t("sidebar.actions.addProject")}
          icon={FolderPlus}
          iconSizeAdjustment={-2}
        />
      ) : null}
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <View>
            <SidebarDisplayPreferencesMenu />
          </View>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="center" offset={8}>
          <IconTooltipContent label="Display preferences" />
        </TooltipContent>
      </Tooltip>
    </SidebarSectionHeader>
  );
}

// Stable element so the sidebar list's listHeaderComponent prop keeps identity across
// renders (WorkspacesSectionHeader takes no props).
const workspacesSectionHeaderElement = <WorkspacesSectionHeader />;

// Static styles for Animated.Views — must NOT use Unistyles dynamic theme to
// avoid the "Unable to find node on an unmounted component" crash when Unistyles
// tries to patch the native node that Reanimated also manages.
const staticStyles = RNStyleSheet.create({
  pimiExpandedContent: { position: "absolute", top: 0, bottom: 0, left: 0 },
  desktopSidebar: {
    position: "relative" as const,
    flex: 1,
  },
});

const styles = StyleSheet.create((theme) => ({
  ideUtilities: {
    marginTop: "auto",
    alignItems: "center",
    gap: 2,
    paddingBottom: theme.spacing[2],
  },
  sidebarHeaderGroup: {
    paddingTop: theme.spacing[2],
    gap: 2,
    paddingBottom: theme.spacing[3],
  },
  sidebarHeaderGroupBelowChrome: {
    paddingTop: 0,
  },
  // The nav block caps at half the sidebar; a long item list scrolls inside the
  // cap instead of crowding the workspace list off a short screen.
  mobileNavScroll: {
    flexGrow: 0,
    flexShrink: 1,
    maxHeight: "50%",
  },
  mobileNavRowsGroup: {
    paddingTop: theme.spacing[2],
    gap: 2,
    paddingBottom: theme.spacing[1.5],
  },
  sidebarContent: {
    flex: 1,
    minHeight: 0,
  },
  mobileCloseButton: (rightInset: number) => ({
    marginRight: theme.spacing[2] + rightInset,
  }),
  desktopSidebarBorder: (hasDivision: boolean) => ({
    borderRightWidth: hasDivision ? 0 : 1,
    borderRightColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceSidebar,
  }),
  pimiProjectHeader: { paddingHorizontal: 8 },
  pimiSidebarInset: {
    marginHorizontal: 6,
    marginBottom: 8,
    borderRadius: skinRadius(theme, 14),
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceSidebar,
  },
  sidebarDragArea: {
    position: "relative",
  },
  pimiMacChrome: {
    backgroundColor: theme.colors.surfaceChrome,
  },
  desktopChromeRow: {
    position: "relative",
    height: HEADER_INNER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: theme.spacing[3],
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: "transparent",
  },
  devBuildBadge: {
    maxWidth: "60%",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 2,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.accent,
  },
  devBuildBadgeText: {
    minWidth: 0,
    flexShrink: 1,
    color: theme.colors.accentForeground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  // Buttons sit edge to edge; their own inset spaces the glyphs.
  // As tall as its buttons from the first frame, which places none until the row has measured.
  sidebarFooter: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: mapLayout(density.iconButton, (height) => height + theme.spacing[1.5] * 2),
    paddingHorizontal: FOOTER_ROW_PADDING,
    paddingVertical: theme.spacing[1.5],
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  // Pushes Help and Settings to the end of the icon line.
  footerSpacer: {
    flex: 1,
  },
  // Usage and plugin rows sit above the footer's icon line, spaced like the header nav rows.
  footerRows: {
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[1.5],
    gap: 2,
  },
  footerIconButton: {
    width: density.iconButton,
    height: density.iconButton,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[1],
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
}));
