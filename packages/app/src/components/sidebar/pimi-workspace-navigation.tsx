// Pimi. PolyForm-Noncommercial-1.0.0.
import { ReviewIcon } from "@/components/icons/review-icon";
import { SkillsIcon } from "@/components/icons/skills-icon";
import { TasksIcon } from "@/components/icons/tasks-icon";
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { router, useGlobalSearchParams, usePathname } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { PressHighlight } from "@/components/ui/press-highlight";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  MessageSquare,
  NotebookText,
  PanelLeftOpen,
  Pin,
  Zap,
  Settings,
  History,
  StickyNote,
  SquarePen,
  X,
} from "lucide-react-native";
import { useAppSettings } from "@/hooks/use-settings";
import { useTranslation } from "@/i18n/use-translation";
import { create } from "zustand";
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
  buildSessionsRoute,
} from "@/utils/host-routes";
import { useSidebarNavItems } from "@/sidebar-nav/use-sidebar-nav-items";
import { builtinSidebarNavLabelKey } from "@/sidebar-nav/model";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import { closePimiAgentGrid, PIMI_AGENT_GRID_ROUTE } from "@/navigation/pimi-agent-grid";
import { closePimiGoalView, PIMI_GOALS_ROUTE } from "@/navigation/pimi-goals";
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
const useWorkspaceActivity = create<Record<PimiActivitySection, boolean>>(() => ({
  review: false,
}));

// The Skills row is the skills screen; it shares its route with Hooks.
function useLibrarySectionActive(workspaceSection: unknown, librarySection: "skills"): boolean {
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
    <SidebarIcon
      icon={ReviewIcon}
      label="Review"
      onPress={openReview}
      active={!section && inReview}
      unread={activity.review}
    />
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

/** Renders visible plugin sidebar items (e.g. Autoresearch) as icon buttons in the unpinned rail. */
function PluginRailItems({ onNavigate }: { onNavigate?: () => void }) {
  const { items: headerItems } = useSidebarNavItems("header");
  const { items: footerItems } = useSidebarNavItems("footer");
  const railAnchorRef = useRef<View | null>(null);
  const headerPlugins = useMemo(
    () =>
      headerItems.filter(
        (item): item is Extract<typeof item, { kind: "plugin" }> =>
          item.kind === "plugin" && item.visible,
      ),
    [headerItems],
  );
  const footerPlugins = useMemo(
    () =>
      footerItems.filter(
        (item): item is Extract<typeof item, { kind: "plugin" }> =>
          item.kind === "plugin" && item.visible,
      ),
    [footerItems],
  );
  if (headerPlugins.length === 0 && footerPlugins.length === 0) return null;
  return (
    <View ref={railAnchorRef} collapsable={false} style={styles.railPluginGroup}>
      {headerPlugins.map((item) => (
        <PluginSidebarItem
          key={item.key}
          group={item.group}
          section="header"
          rail
          fallbackAnchorRef={railAnchorRef}
          onBeforeNavigate={onNavigate}
        />
      ))}
      {footerPlugins.map((item) => (
        <PluginSidebarItem
          key={item.key}
          group={item.group}
          section="footer"
          rail
          fallbackAnchorRef={railAnchorRef}
          onBeforeNavigate={onNavigate}
        />
      ))}
    </View>
  );
}

// History sits beside New chat for as long as the user keeps its nav item.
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

function buildNavGroups({
  isResearchMode,
  section,
  inTasks,
  inReview,
  skillsActive,
  reviewUnread,
  showTasks,
  showReview,
  showSkills,
  showSpaces,
  showMemory,
}: {
  isResearchMode: boolean;
  section: string | null;
  inTasks: boolean;
  inReview: boolean;
  skillsActive: boolean;
  reviewUnread: boolean;
  showTasks: () => void;
  showReview: () => void;
  showSkills: () => void;
  showSpaces: () => void;
  showMemory: () => void;
}) {
  const tasks = {
    label: "Tasks",
    icon: TasksIcon,
    onPress: showTasks,
    active: !section && inTasks,
  };
  const review = {
    label: "Review",
    icon: ReviewIcon,
    onPress: showReview,
    active: !section && inReview,
    unread: reviewUnread,
  };
  const skills = { label: "Skills", icon: SkillsIcon, onPress: showSkills, active: skillsActive };
  const spaces = {
    label: "Spaces",
    icon: StickyNote,
    onPress: showSpaces,
    active: section === "spaces",
  };
  const memory = {
    label: "Memory",
    icon: NotebookText,
    onPress: showMemory,
    active: section === "memory",
  };
  return isResearchMode
    ? { workDestinations: [spaces, memory], libraryDestinations: [tasks, skills] }
    : { workDestinations: [tasks, review], libraryDestinations: [skills, spaces] };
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
  const skillsActive = useLibrarySectionActive(section, "skills");
  const inAutomations = pathname === buildAutomationsRoute();
  const inHistory = pathname === buildSessionsRoute();
  const inTasks = pathname === PIMI_TASKS_ROUTE;
  const inGoals = pathname === PIMI_GOALS_ROUTE;
  const inPlugin = /^\/h\/[^/]+\/plugin\//.test(pathname);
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
    else if (inGoals) closePimiGoalView();
    else if ((inAutomations || inHistory || inTasks || inPlugin) && !section) {
      if (router.canGoBack()) router.back();
      else router.replace(buildOpenProjectRoute());
    }
  }, [
    host,
    inAgentGrid,
    inAutomations,
    inGoals,
    inHistory,
    inLibrary,
    inPlugin,
    inReview,
    inTasks,
    inUsage,
    onNavigate,
    section,
  ]);
  const showTasks = useCallback(() => {
    onNavigate?.();
    host?.dismissPimiWorkspace?.();
    openPimiTasks();
  }, [host, onNavigate]);
  const showReview = useCallback(() => {
    onNavigate?.();
    openPimiReview();
  }, [onNavigate]);
  const showSkills = useCallback(() => {
    onNavigate?.();
    openPimiLibrary("skills", inLibrary);
  }, [inLibrary, onNavigate]);
  const showSpaces = useCallback(() => {
    onNavigate?.();
    show?.({ view: "spaces" });
  }, [onNavigate, show]);
  const showMemory = useCallback(() => {
    onNavigate?.();
    show?.({ view: "memory" });
  }, [onNavigate, show]);
  const { settings } = useAppSettings();
  const isResearchMode = settings.workspaceMode === "research";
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
      !inGoals &&
      !inPlugin &&
      !inAutomations &&
      !inHistory &&
      !inLibrary,
  };
  const { workDestinations, libraryDestinations } = buildNavGroups({
    isResearchMode,
    section,
    inTasks,
    inReview,
    skillsActive,
    reviewUnread: activity.review,
    showTasks,
    showReview,
    showSkills,
    showSpaces,
    showMemory,
  });
  if (rail) {
    return (
      <View style={styles.railDestinations}>
        <SidebarIcon
          icon={SquarePen}
          label={newWorkspaceLabel}
          onPress={openNewWorkspace}
          testID="pimi-new-workspace-rail"
        />
        {historyDestinations.map((item) => (
          <SidebarIcon key={item.label} {...item} />
        ))}
        {[chatDestination, ...workDestinations, ...libraryDestinations].map((item) => (
          <SidebarIcon key={item.label} {...item} />
        ))}
        <AutomationsRailButton active={!section && inAutomations} />
        <PluginRailItems onNavigate={onNavigate} />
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

function DockRows({
  destinations,
  activityDot,
}: {
  destinations: DockDestination[];
  activityDot: ReactNode;
}) {
  return destinations.map(({ label, icon, onPress, active, unread }) => (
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
  ));
}

function PimiDockNavigation({
  onBrandPress,
  workDestinations,
  libraryDestinations,
  activityDot,
  trailing,
  searchField,
  secondaryNavigation,
  children,
}: {
  onBrandPress: () => void;
  workDestinations: DockDestination[];
  libraryDestinations: DockDestination[];
  activityDot: ReactNode;
  trailing?: ReactNode;
  searchField?: ReactNode;
  secondaryNavigation?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <View style={styles.dockRoot}>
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
      <DockRows destinations={workDestinations} activityDot={activityDot} />
      {secondaryNavigation}
      <View style={styles.libraryGroup}>
        <DockRows destinations={libraryDestinations} activityDot={activityDot} />
      </View>
      <View style={styles.dockDivider} />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  dockRoot: {
    paddingBottom: theme.spacing[1],
  },
  libraryGroup: {
    marginTop: theme.spacing[1],
  },
  dockDivider: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginHorizontal: theme.spacing[3],
    marginTop: theme.spacing[2],
    opacity: 0.7,
  },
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
  railPluginGroup: {
    gap: 4,
    alignItems: "center",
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
    alignItems: "center",
    justifyContent: "center",
  },
  brandName: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
}));
