import { TasksIcon } from "@/components/icons/tasks-icon";
// Pimi. PolyForm-Noncommercial-1.0.0.
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import { router, useGlobalSearchParams, usePathname } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { PressHighlight } from "@/components/ui/press-highlight";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  FileDiff,
  IdCard,
  LayoutGrid,
  MessageSquare,
  NotebookText,
  PanelLeftOpen,
  Pin,
  Zap,
  Settings,
  ChevronRight,
  History,
  StickyNote,
  SquarePen,
  MessageSquareText,
  Workflow,
  X,
} from "lucide-react-native";
import { useTranslation } from "@/i18n/use-translation";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { PimiActivitySection } from "@pimi/protocol/pimi-task";
import { getDesktopHost, usesPimiMacTitlebar } from "@/desktop/host";
import { usePimiWorkspaceSection } from "@/desktop/pimi-console-content";
import { DensityIcon } from "@/components/ui/density-icon";
import { PimiMark } from "@/components/icons/pimi-mark";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { TitlebarDragRegion } from "@/components/desktop/titlebar-drag-region";
import { HEADER_INNER_HEIGHT } from "@/constants/layout";
import {
  buildNewWorkspaceRoute,
  buildOpenProjectRoute,
  buildAutomationsRoute,
  buildProfilesRoute,
  buildSessionsRoute,
} from "@/utils/host-routes";
import { useSidebarNavItems } from "@/sidebar-nav/use-sidebar-nav-items";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav/model";
import {
  closePimiAgentGrid,
  openPimiAgentGrid,
  PIMI_AGENT_GRID_ROUTE,
} from "@/navigation/pimi-agent-grid";
import { closePimiReview, openPimiReview, PIMI_REVIEW_ROUTE } from "@/navigation/pimi-review";
import { openPimiTasks, PIMI_TASKS_ROUTE } from "@/navigation/pimi-tasks";
import { closePimiUsage, PIMI_USAGE_ROUTE } from "@/navigation/pimi-usage";
import { closePimiLibrary, openPimiLibrary, PIMI_LIBRARY_ROUTE } from "@/navigation/pimi-library";
import { SidebarHeaderRow, type SidebarRowIcon } from "./sidebar-header-row";
import { UsageIcon } from "@/usage/icon";
import { UsagePopover } from "@/usage/popover";
import { usageHoverDetails } from "@/usage/sidebar-item";

import { skinRadius } from "@/styles/skin";
import { SELECTED_CLASS_NAME } from "@/styles/motion";
export interface PimiSidebarControls {
  mode: "dock" | "rail" | "peek";
  ide: boolean;
  openPeek: () => void;
  closePeek: () => void;
  pin: () => void;
}

const NO_SHORTCUT: [] = [];
const SELECTED = { selected: true } as const;
const SidebarPimiMark = withUnistyles(PimiMark, (theme) => ({ color: theme.colors.foreground }));
export const PIMI_NAV_RAIL_WIDTH = 52;
// The Library group is collapsed until the user opens it, and stays as they left it.
const useLibraryGroup = create<{ open: boolean; toggle: () => void }>()(
  persist((set) => ({ open: false, toggle: () => set((state) => ({ open: !state.open })) }), {
    name: "pimi-sidebar-library",
    storage: createJSONStorage(() => AsyncStorage),
  }),
);
const useWorkspaceActivity = create<Record<PimiActivitySection, boolean>>(() => ({
  review: false,
}));

// The Flows and Prompts rows are the Library screen opened on their own section.
function useLibrarySectionActive(
  workspaceSection: unknown,
  librarySection: "flows" | "prompts",
): boolean {
  const pathname = usePathname();
  const { section } = useGlobalSearchParams<{ section?: string }>();
  return !workspaceSection && pathname === PIMI_LIBRARY_ROUTE && section === librarySection;
}

function SidebarIcon({
  icon,
  label,
  onPress,
  active = false,
  unread = false,
  testID,
  tooltipContent,
}: {
  icon: SidebarRowIcon;
  label: string;
  onPress: () => void;
  active?: boolean;
  unread?: boolean;
  testID?: string;
  tooltipContent?: ReactNode;
}) {
  return (
    <HeaderToggleButton
      onPress={onPress}
      tooltipLabel={label}
      tooltipContent={tooltipContent}
      tooltipKeys={NO_SHORTCUT}
      tooltipSide="right"
      accessibilityRole="button"
      accessibilityLabel={unread ? `${label}, new activity` : label}
      accessibilityState={active ? SELECTED : undefined}
      style={[styles.railButton, active && styles.railButtonSelected]}
      testID={testID}
    >
      <DensityIcon icon={icon} size="sm" color={active ? "foreground" : "foregroundMuted"} />
      {unread ? <View style={[styles.activityDot, styles.railActivityDot]} /> : null}
    </HeaderToggleButton>
  );
}

function usePimiSidebarActivity() {
  const host = getDesktopHost();
  const activity = useWorkspaceActivity();
  // Review is an app route, not a Pimi window section, so being on it is what reads its activity.
  const inReview = usePathname() === PIMI_REVIEW_ROUTE;
  useEffect(() => {
    if (inReview) useWorkspaceActivity.setState({ review: false });
    return host?.onPimiWorkspaceActivity?.((target) => {
      if (!inReview) useWorkspaceActivity.setState({ [target]: true });
    });
  }, [host, inReview]);
  return activity;
}

function IdeSidebarNavigation({ close }: { close: () => void }) {
  const section = usePimiWorkspaceSection();
  const activity = usePimiSidebarActivity();
  const inReview = usePathname() === PIMI_REVIEW_ROUTE;
  const openReview = useCallback(() => {
    close();
    openPimiReview();
  }, [close]);
  return (
    <>
      <SidebarIcon icon={LayoutGrid} label="Agent Grid" onPress={openPimiAgentGrid} />
      <SidebarIcon
        icon={FileDiff}
        label="Review"
        onPress={openReview}
        active={!section && inReview}
        unread={activity.review}
      />
    </>
  );
}

export function PimiSidebarRail({
  controls,
  onSettings,
}: {
  controls: PimiSidebarControls;
  onSettings: () => void;
}) {
  const { t } = useTranslation();
  const macTitlebar = usesPimiMacTitlebar();
  return (
    <View style={[styles.rail, macTitlebar && styles.pimiMacChrome]} testID="pimi-sidebar-rail">
      <View style={styles.railChrome}>
        <TitlebarDragRegion />
      </View>
      <View style={[styles.railCard, macTitlebar && styles.pimiMacRail]}>
        <SidebarIcon
          icon={PanelLeftOpen}
          label={t("sidebar.actions.peekSidebar")}
          onPress={controls.openPeek}
          testID="pimi-sidebar-peek"
        />
        <ScrollView
          style={styles.railScroll}
          contentContainerStyle={styles.railScrollContent}
          showsVerticalScrollIndicator={false}
        >
          <PimiWorkspaceNavigation rail />
        </ScrollView>
        <SidebarIcon icon={Pin} label={t("sidebar.actions.pinSidebar")} onPress={controls.pin} />
        <SidebarIcon icon={Settings} label={t("sidebar.actions.settings")} onPress={onSettings} />
      </View>
    </View>
  );
}

export function PimiSidebarPeekActions({ controls }: { controls: PimiSidebarControls }) {
  const { t } = useTranslation();
  return (
    <View style={styles.peekActions}>
      {controls.ide ? (
        <IdeSidebarNavigation close={controls.closePeek} />
      ) : (
        <SidebarIcon icon={Pin} label={t("sidebar.actions.pinSidebar")} onPress={controls.pin} />
      )}
      <SidebarIcon
        icon={X}
        label={t("sidebar.actions.closeSidebar")}
        onPress={controls.closePeek}
        testID="pimi-sidebar-close-peek"
      />
    </View>
  );
}

function AutomationsRailButton({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const { items } = useSidebarNavItems("header");
  const open = useCallback(() => {
    getDesktopHost()?.dismissPimiWorkspace?.();
    router.navigate(buildAutomationsRoute());
  }, []);
  if (!items.some((item) => item.key === "automations" && item.visible)) return null;

  return (
    <SidebarIcon
      icon={Zap}
      label={t("sidebar.sections.automations")}
      onPress={open}
      active={active}
      testID="pimi-automations-rail"
    />
  );
}

// History stays reachable from the Library group for as long as the user keeps its nav item.
function useHistoryDestination(onNavigate: (() => void) | undefined, active: boolean) {
  const { t } = useTranslation();
  const host = getDesktopHost();
  const { items } = useSidebarNavItems("header");
  const visible = items.some((item) => item.key === "history" && item.visible);
  const onPress = useCallback(() => {
    onNavigate?.();
    host?.dismissPimiWorkspace?.();
    router.navigate(buildSessionsRoute());
  }, [host, onNavigate]);
  const label = t(builtinSidebarNavLabelKey("history"));
  return useMemo(
    () => (visible ? [{ label, icon: History, onPress, active }] : []),
    [visible, label, onPress, active],
  );
}

export function PimiWorkspaceNavigation({
  rail = false,
  onNavigate,
  trailing,
  children,
  secondaryNavigation,
  searchField,
}: {
  rail?: boolean;
  onNavigate?: () => void;
  trailing?: ReactNode;
  children?: ReactNode;
  secondaryNavigation?: ReactNode;
  searchField?: ReactNode;
} = {}) {
  const host = getDesktopHost();
  const show = host?.showPimiWorkspace;
  const section = usePimiWorkspaceSection();
  const activity = usePimiSidebarActivity();
  const activityDot = useMemo(() => <View style={styles.activityDot} />, []);
  const pathname = usePathname();
  const inAgentGrid = pathname === PIMI_AGENT_GRID_ROUTE;
  const inUsage = pathname === PIMI_USAGE_ROUTE;
  const inReview = pathname === PIMI_REVIEW_ROUTE;
  const inLibrary = pathname === PIMI_LIBRARY_ROUTE;
  const flowsActive = useLibrarySectionActive(section, "flows");
  const promptsActive = useLibrarySectionActive(section, "prompts");
  const inAutomations = pathname === buildAutomationsRoute();
  const inHistory = pathname === buildSessionsRoute();
  const inTasks = pathname === PIMI_TASKS_ROUTE;
  const inProfiles = pathname.startsWith(buildProfilesRoute());
  const { t } = useTranslation();
  const newWorkspaceLabel = t("newWorkspace.title");
  const openNewWorkspace = useCallback(() => {
    onNavigate?.();
    host?.dismissPimiWorkspace?.();
    router.navigate(buildNewWorkspaceRoute({ chooseProject: true }));
  }, [host, onNavigate]);
  const showChat = useCallback(() => {
    onNavigate?.();
    host?.dismissPimiWorkspace?.();
    if (inAgentGrid) closePimiAgentGrid();
    else if (inUsage) closePimiUsage();
    else if (inReview) closePimiReview();
    else if (inLibrary) closePimiLibrary();
    else if ((inAutomations || inHistory || inProfiles || inTasks) && !section) {
      if (router.canGoBack()) router.back();
      else router.replace(buildOpenProjectRoute());
    }
  }, [
    host,
    inAgentGrid,
    inAutomations,
    inHistory,
    inLibrary,
    inProfiles,
    inReview,
    inTasks,
    inUsage,
    onNavigate,
    section,
  ]);
  const showProfiles = useCallback(() => {
    onNavigate?.();
    host?.dismissPimiWorkspace?.();
    router.navigate(buildProfilesRoute());
  }, [host, onNavigate]);
  const showAgentGrid = useCallback(() => {
    onNavigate?.();
    openPimiAgentGrid();
  }, [onNavigate]);
  const showTasks = useCallback(() => {
    onNavigate?.();
    host?.dismissPimiWorkspace?.();
    openPimiTasks();
  }, [host, onNavigate]);
  const showReview = useCallback(() => {
    onNavigate?.();
    openPimiReview();
  }, [onNavigate]);
  const showFlows = useCallback(() => {
    onNavigate?.();
    openPimiLibrary("flows", inLibrary);
  }, [inLibrary, onNavigate]);
  const showPrompts = useCallback(() => {
    onNavigate?.();
    openPimiLibrary("prompts", inLibrary);
  }, [inLibrary, onNavigate]);
  const showMemory = useCallback(() => {
    onNavigate?.();
    show?.({ view: "memory" });
  }, [onNavigate, show]);
  const showSpaces = useCallback(() => {
    onNavigate?.();
    show?.({ view: "spaces" });
  }, [onNavigate, show]);
  const historyDestinations = useHistoryDestination(onNavigate, !section && inHistory);
  if (!show) return null;

  const chatDestination = {
    label: "Chats",
    icon: MessageSquare,
    onPress: showChat,
    active:
      !section &&
      !inAgentGrid &&
      !inUsage &&
      !inReview &&
      !inTasks &&
      !inAutomations &&
      !inHistory &&
      !inLibrary &&
      !inProfiles,
  };
  const activityDestination = {
    label: "Agents",
    icon: LayoutGrid,
    onPress: showAgentGrid,
    active: !section && inAgentGrid,
  };
  const workDestinations = [
    {
      label: "Tasks",
      icon: TasksIcon,
      onPress: showTasks,
      active: !section && inTasks,
    },
    {
      label: "Review",
      icon: FileDiff,
      onPress: showReview,
      active: !section && inReview,
      unread: activity.review,
    },
  ];
  const libraryDestinations = [
    {
      label: t("profiles.title"),
      icon: IdCard,
      onPress: showProfiles,
      active: !section && inProfiles,
    },
    {
      label: t("flows.title"),
      icon: Workflow,
      onPress: showFlows,
      active: flowsActive,
    },
    {
      label: t("prompts.title"),
      icon: MessageSquareText,
      onPress: showPrompts,
      active: promptsActive,
    },
    {
      label: "Memory",
      icon: NotebookText,
      onPress: showMemory,
      active: section === "memory",
    },
    {
      label: "Spaces",
      icon: StickyNote,
      onPress: showSpaces,
      active: section === "spaces",
    },
    ...historyDestinations,
  ];
  if (rail) {
    return (
      <View style={styles.railDestinations}>
        <SidebarIcon
          icon={SquarePen}
          label={newWorkspaceLabel}
          onPress={openNewWorkspace}
          testID="pimi-new-workspace-rail"
        />
        {[chatDestination, ...workDestinations, activityDestination, ...libraryDestinations].map(
          (item) => (
            <SidebarIcon key={item.label} {...item} />
          ),
        )}
        <AutomationsRailButton active={!section && inAutomations} />
        <UsagePopover>
          {(toggle) => (
            <SidebarIcon
              icon={UsageIcon}
              label="Usage"
              onPress={toggle}
              active={!section && inUsage}
              tooltipContent={usageHoverDetails}
            />
          )}
        </UsagePopover>
      </View>
    );
  }
  return (
    <PimiDockNavigation
      onBrandPress={chatDestination.onPress}
      workDestinations={workDestinations}
      onAgents={activityDestination.onPress}
      agentsActive={activityDestination.active}
      libraryDestinations={libraryDestinations}
      activityDot={activityDot}
      trailing={trailing}
      searchField={searchField}
      secondaryNavigation={secondaryNavigation}
    >
      {children}
    </PimiDockNavigation>
  );
}

interface DockDestination {
  label: string;
  icon: SidebarRowIcon;
  onPress: () => void;
  active: boolean;
  unread?: boolean;
}

function LibraryGroup({ destinations }: { destinations: DockDestination[] }) {
  const open = useLibraryGroup((state) => state.open);
  const toggle = useLibraryGroup((state) => state.toggle);
  const leading = useMemo(
    () => (
      <View style={open ? styles.chevronOpen : undefined}>
        <DensityIcon icon={ChevronRight} size="sm" color="foregroundMuted" />
      </View>
    ),
    [open],
  );
  return (
    <>
      <SidebarHeaderRow
        label="Library"
        icon={null}
        onPress={toggle}
        variant="compact"
        accessibilityLabel={open ? "Collapse Library" : "Expand Library"}
        testID="pimi-sidebar-library"
        leading={leading}
      />
      {open
        ? destinations.map(({ label, icon, onPress, active }) => (
            <SidebarHeaderRow
              key={label}
              label={label}
              icon={icon}
              onPress={onPress}
              variant="compact"
              isActive={active}
              indent
            />
          ))
        : null}
    </>
  );
}

function PimiDockNavigation({
  onBrandPress,
  workDestinations,
  onAgents,
  agentsActive,
  libraryDestinations,
  activityDot,
  trailing,
  searchField,
  secondaryNavigation,
  children,
}: {
  onBrandPress: () => void;
  workDestinations: DockDestination[];
  onAgents: () => void;
  agentsActive: boolean;
  libraryDestinations: DockDestination[];
  activityDot: ReactNode;
  trailing?: ReactNode;
  searchField?: ReactNode;
  secondaryNavigation?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <View>
      <View style={styles.brand}>
        <PressHighlight
          style={styles.brandLabel}
          onPress={onBrandPress}
          accessibilityRole="button"
          accessibilityLabel="Back to chats"
          testID="pimi-back-to-chats"
        >
          <View style={styles.brandMark} testID="pimi-sidebar-mark">
            <SidebarPimiMark size={14} />
          </View>
          <Text style={styles.brandName}>Pimi</Text>
        </PressHighlight>
        {children}
        {trailing}
      </View>
      {searchField}
      {workDestinations.map(({ label, icon, onPress, active, unread }) => (
        <SidebarHeaderRow
          key={label}
          label={label}
          icon={icon}
          onPress={onPress}
          variant="compact"
          isActive={active}
          accessibilityLabel={unread ? `${label}, new activity` : label}
          trailing={unread ? activityDot : undefined}
        />
      ))}
      <SidebarHeaderRow
        label="Agents"
        icon={LayoutGrid}
        onPress={onAgents}
        isActive={agentsActive}
        variant="compact"
      />
      {secondaryNavigation}
      <LibraryGroup destinations={libraryDestinations} />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  activityDot: {
    width: 6,
    height: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.foreground,
  },
  railActivityDot: {
    position: "absolute",
    top: 3,
    right: 3,
  },
  rail: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
  },
  railChrome: {
    width: "100%",
    height: HEADER_INNER_HEIGHT,
  },
  pimiMacChrome: {
    backgroundColor: theme.colors.surfaceSidebar,
  },
  railCard: {
    width: 42,
    flex: 1,
    alignItems: "center",
    gap: 4,
    marginBottom: 8,
    borderRadius: skinRadius(theme, 13),
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceSidebar,
  },
  pimiMacRail: {
    width: "100%",
    marginBottom: 0,
    borderRadius: 0,
    borderWidth: 0,
  },
  railDestinations: {
    gap: 4,
    alignItems: "center",
    paddingTop: 5,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  railButton: {
    borderRadius: skinRadius(theme, 8),
  },
  railButtonSelected: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
    _web: { _classNames: SELECTED_CLASS_NAME },
  },
  railScroll: { flex: 1, width: "100%" },
  railScrollContent: { alignItems: "center" },
  peekActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 40,
    paddingLeft: 14,
    paddingRight: 8,
  },
  brandLabel: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  brandMark: {
    width: 18,
    height: 18,
    borderRadius: skinRadius(theme, 5),
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface3,
  },
  brandName: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  chevronOpen: { transform: [{ rotate: "90deg" }] },
}));
