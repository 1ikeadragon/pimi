import { router, useGlobalSearchParams, usePathname } from "expo-router";
import {
  MessageSquareText,
  Rocket,
  History,
  Plus,
  Search,
  SquarePen,
  Workflow,
} from "lucide-react-native";
import { memo, useCallback, useMemo, useRef, type ComponentType, type ReactNode } from "react";
import { useTranslation } from "@/i18n/use-translation";
import { Text, View, type StyleProp, type ViewStyle } from "react-native";
import { PressHighlight } from "@/components/ui/press-highlight";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Shortcut } from "@/components/ui/shortcut";
import { bySizing } from "@/components/ui/control-geometry";
import { StyleSheet } from "react-native-unistyles";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { DensityIcon } from "@/components/ui/density-icon";
import { SidebarHeaderRow } from "@/components/sidebar/sidebar-header-row";
import { getDesktopHost } from "@/desktop/host";
import { useShortcutKeys } from "@/hooks/use-shortcut-keys";
import { openPimiLibrary, PIMI_LIBRARY_ROUTE } from "@/navigation/pimi-library";
import { PluginSidebarItem } from "@/plugins/sidebar-items";
import {
  builtinSidebarNavLabelKey,
  builtinSidebarNavShortcutAction,
  type BuiltinSidebarNavId,
} from "@/sidebar-nav/model";
import { useSidebarNavItems } from "@/sidebar-nav/use-sidebar-nav-items";
import { useKeyboardShortcutsStore } from "@/stores/keyboard-shortcuts-store";
import { useActiveWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useWorkspace } from "@/stores/session-store-hooks";
import {
  buildNewWorkspaceRoute,
  buildAutomationsRoute,
  buildSessionsRoute,
} from "@/utils/host-routes";

interface SidebarNavRowProps {
  onBeforeNavigate?: () => void;
  iconOnly?: boolean;
}

interface SidebarNavRowsProps extends SidebarNavRowProps {
  /** Style for the group wrapper, which the sidebar owns. */
  style?: StyleProp<ViewStyle>;
  /** Pimi separates creation/search from destinations; visibility and plugin order stay shared. */
  pimiSection?: "actions" | "destinations" | "create";
  /** Sits to the right of the first row, which shrinks to make room. */
  firstRowTrailing?: ReactNode;
}

/**
 * Top-level sidebar navigation, ordered and filtered by the user's
 * `sidebarNavItems` preference. Renders nothing — not even the bordered group
 * wrapper — when every item is hidden and there is no `firstRowTrailing`.
 */
export function SidebarNavRows({
  style,
  onBeforeNavigate,
  firstRowTrailing,
  pimiSection,
}: SidebarNavRowsProps) {
  const { items } = useSidebarNavItems("header");
  const visibleItems = useMemo(() => items.filter((item) => item.visible), [items]);
  const groupRef = useRef<View | null>(null);

  if (visibleItems.length === 0 && !firstRowTrailing) return null;

  const renderItem = (item: (typeof visibleItems)[number]) => {
    if (item.kind === "plugin") {
      return (
        <PluginSidebarItem
          key={item.key}
          group={item.group}
          section="header"
          fallbackAnchorRef={groupRef}
          onBeforeNavigate={onBeforeNavigate}
        />
      );
    }
    const Row = BUILTIN_ROWS[item.id];
    return <Row key={item.key} onBeforeNavigate={onBeforeNavigate} />;
  };

  if (pimiSection) {
    const newWorkspace = visibleItems.find((item) => item.key === "new-workspace");
    if (pimiSection === "create")
      return newWorkspace ? (
        <SidebarNewWorkspaceRow iconOnly onBeforeNavigate={onBeforeNavigate} />
      ) : null;
    const search = visibleItems.find((item) => item.key === "search");
    const history = visibleItems.find((item) => item.key === "history");
    return (
      <View ref={groupRef} collapsable={false} style={style}>
        {pimiSection === "actions" ? (
          <View style={styles.pimiActions}>
            {search ? <SidebarSearchRow iconOnly /> : null}
            {history ? <SidebarHistoryRow iconOnly onBeforeNavigate={onBeforeNavigate} /> : null}
          </View>
        ) : (
          visibleItems
            .filter(
              (item) =>
                !["new-workspace", "search", "history", "flows", "prompts"].includes(item.key),
            )
            .map(renderItem)
        )}
      </View>
    );
  }

  // One search field with the new-chat button beside it, then a single line of destination icons.
  // Plugin items keep their labelled rows underneath, so nothing a plugin adds becomes unreachable.
  const has = (key: string) => visibleItems.some((item) => item.key === key);
  const quickKeys = QUICK_ICON_KEYS.filter(has);
  const pluginRows = visibleItems.filter((item) => item.kind === "plugin").map(renderItem);
  return (
    <View ref={groupRef} collapsable={false} style={style}>
      <View style={styles.searchLine}>
        {has("search") ? <SidebarSearchField /> : <View style={styles.firstRowItem} />}
        {has("new-workspace") ? (
          <SidebarNewWorkspaceRow iconOnly onBeforeNavigate={onBeforeNavigate} />
        ) : null}
        {firstRowTrailing}
      </View>
      {quickKeys.length > 0 ? (
        <View style={styles.quickLine}>
          {quickKeys.map((key) => (
            <SidebarQuickIcon key={key} id={key} onBeforeNavigate={onBeforeNavigate} />
          ))}
        </View>
      ) : null}
      {pluginRows}
    </View>
  );
}

function quickIconStyle({ hovered }: { hovered?: boolean }) {
  return hovered ? [styles.quickIcon, styles.quickIconActive] : styles.quickIcon;
}
function quickIconActiveStyle() {
  return [styles.quickIcon, styles.quickIconActive];
}

const SELECTED_STATE = { selected: true } as const;

const QUICK_ICON_KEYS = ["history", "automations", "flows", "prompts"] as const;

const SidebarSearchField = memo(function SidebarSearchField() {
  const { t } = useTranslation();
  const shortcutKeys = useShortcutKeys(builtinSidebarNavShortcutAction("search"));
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const handlePress = useCallback(() => setCommandCenterOpen(true), [setCommandCenterOpen]);
  const label = t(builtinSidebarNavLabelKey("search"));
  return (
    <PressHighlight
      onPress={handlePress}
      testID="sidebar-search"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.searchField}
    >
      <DensityIcon icon={Search} size="xs" color="foregroundExtraMuted" />
      <Text style={styles.searchText} numberOfLines={1}>
        {label}
      </Text>
      {shortcutKeys ? <Shortcut chord={shortcutKeys} /> : null}
    </PressHighlight>
  );
});

/** A destination as an icon in the quick line; the active one takes the container fill. */
function SidebarQuickIcon({
  id,
  onBeforeNavigate,
}: SidebarNavRowProps & { id: (typeof QUICK_ICON_KEYS)[number] }) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { section } = useGlobalSearchParams<{ section?: string }>();
  const inLibrary = pathname === PIMI_LIBRARY_ROUTE;
  const spec = QUICK_ICONS[id];
  const active = spec.isActive({ pathname, inLibrary, section });
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    spec.open({ inLibrary });
  }, [onBeforeNavigate, spec, inLibrary]);
  const label = t(builtinSidebarNavLabelKey(id));
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>
        <PressHighlight
          onPress={handlePress}
          testID={spec.testID}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={active ? SELECTED_STATE : undefined}
          style={active ? quickIconActiveStyle : quickIconStyle}
        >
          {({ hovered }) => (
            <DensityIcon
              icon={spec.icon}
              size="md"
              color={hovered || active ? "foreground" : "foregroundMuted"}
            />
          )}
        </PressHighlight>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="center" offset={6}>
        <Text style={styles.tooltipText}>{label}</Text>
      </TooltipContent>
    </Tooltip>
  );
}

const QUICK_ICONS = {
  history: {
    icon: History,
    testID: "sidebar-sessions",
    isActive: ({ pathname }: { pathname: string }) => pathname.includes("/sessions"),
    open: () => router.push(buildSessionsRoute()),
  },
  automations: {
    icon: Rocket,
    testID: "sidebar-automations",
    isActive: ({ pathname }: { pathname: string }) => pathname.includes("/automations"),
    open: () => router.push(buildAutomationsRoute()),
  },
  flows: {
    icon: Workflow,
    testID: "sidebar-flows",
    isActive: ({ inLibrary, section }: { inLibrary: boolean; section?: string }) =>
      inLibrary && section === "flows",
    open: ({ inLibrary }: { inLibrary: boolean }) => openPimiLibrary("flows", inLibrary),
  },
  prompts: {
    icon: MessageSquareText,
    testID: "sidebar-prompts",
    isActive: ({ inLibrary, section }: { inLibrary: boolean; section?: string }) =>
      inLibrary && section === "prompts",
    open: ({ inLibrary }: { inLibrary: boolean }) => openPimiLibrary("prompts", inLibrary),
  },
} as const;

const SidebarNewWorkspaceRow = memo(function SidebarNewWorkspaceRow({
  onBeforeNavigate,
  iconOnly,
}: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pimi = Boolean(getDesktopHost()?.showPimiWorkspace);
  const shortcutKeys = useShortcutKeys(builtinSidebarNavShortcutAction("new-workspace"));
  const activeWorkspaceSelection = useActiveWorkspaceSelection();
  const activeWorkspaceServerId = activeWorkspaceSelection?.serverId ?? null;
  const activeWorkspaceId = activeWorkspaceSelection?.workspaceId ?? null;
  const activeWorkspace = useWorkspace(activeWorkspaceServerId, activeWorkspaceId);

  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    if (pimi) {
      router.navigate(buildNewWorkspaceRoute({ chooseProject: true }));
      return;
    }
    router.push(
      activeWorkspaceServerId
        ? buildNewWorkspaceRoute(
            activeWorkspace
              ? {
                  serverId: activeWorkspaceServerId,
                  sourceDirectory: activeWorkspace.projectRootPath,
                  projectId: activeWorkspace.projectId,
                }
              : { serverId: activeWorkspaceServerId },
          )
        : buildNewWorkspaceRoute(),
    );
  }, [activeWorkspace, activeWorkspaceServerId, onBeforeNavigate, pimi]);

  if (iconOnly)
    return (
      <HeaderToggleButton
        onPress={handlePress}
        tooltipLabel={t(builtinSidebarNavLabelKey("new-workspace"))}
        tooltipKeys={shortcutKeys?.[0] ?? []}
        tooltipSide="bottom"
        accessibilityRole="button"
        accessibilityLabel={t(builtinSidebarNavLabelKey("new-workspace"))}
        testID="sidebar-global-new-workspace"
      >
        <DensityIcon icon={SquarePen} size="sm" color="foregroundMuted" />
      </HeaderToggleButton>
    );
  return (
    <SidebarHeaderRow
      icon={pimi ? SquarePen : Plus}
      label={t(builtinSidebarNavLabelKey("new-workspace"))}
      onPress={handlePress}
      testID="sidebar-global-new-workspace"
      variant="compact"
      shortcutKeys={shortcutKeys}
    />
  );
});

function SidebarHistoryRow({ onBeforeNavigate, iconOnly }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    router.push(buildSessionsRoute());
  }, [onBeforeNavigate]);
  const isActive = pathname.includes("/sessions");
  const accessibilityState = useMemo(() => ({ selected: isActive }), [isActive]);

  if (iconOnly)
    return (
      <HeaderToggleButton
        onPress={handlePress}
        tooltipLabel={t(builtinSidebarNavLabelKey("history"))}
        tooltipKeys={[]}
        tooltipSide="bottom"
        accessibilityRole="button"
        accessibilityLabel={t(builtinSidebarNavLabelKey("history"))}
        testID="sidebar-sessions"
        accessibilityState={accessibilityState}
        style={isActive ? styles.pimiActionSelected : undefined}
      >
        <DensityIcon icon={History} size="sm" color="foregroundMuted" />
      </HeaderToggleButton>
    );
  return (
    <SidebarHeaderRow
      icon={History}
      label={t(builtinSidebarNavLabelKey("history"))}
      onPress={handlePress}
      isActive={isActive}
      testID="sidebar-sessions"
      variant="compact"
    />
  );
}

function SidebarSearchRow({ iconOnly }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const shortcutKeys = useShortcutKeys(builtinSidebarNavShortcutAction("search"));
  const setCommandCenterOpen = useKeyboardShortcutsStore((state) => state.setCommandCenterOpen);
  const handlePress = useCallback(() => {
    setCommandCenterOpen(true);
  }, [setCommandCenterOpen]);

  if (iconOnly)
    return (
      <HeaderToggleButton
        onPress={handlePress}
        tooltipLabel={t(builtinSidebarNavLabelKey("search"))}
        tooltipKeys={shortcutKeys?.[0] ?? []}
        tooltipSide="bottom"
        accessibilityRole="button"
        accessibilityLabel={t(builtinSidebarNavLabelKey("search"))}
        testID="sidebar-search"
      >
        <DensityIcon icon={Search} size="sm" color="foregroundMuted" />
      </HeaderToggleButton>
    );
  return (
    <SidebarHeaderRow
      icon={Search}
      label={t(builtinSidebarNavLabelKey("search"))}
      onPress={handlePress}
      testID="sidebar-search"
      variant="compact"
      shortcutKeys={shortcutKeys}
    />
  );
}

function SidebarAutomationsRow({ onBeforeNavigate }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    router.push(buildAutomationsRoute());
  }, [onBeforeNavigate]);

  return (
    <SidebarHeaderRow
      icon={Rocket}
      label={t(builtinSidebarNavLabelKey("automations"))}
      onPress={handlePress}
      isActive={pathname.includes("/automations")}
      testID="sidebar-automations"
      variant="compact"
    />
  );
}

// Flows live in the Library screen. The Pimi desktop sidebar has its own Library > Flows row, so
// this one serves the phone and the browser.
function SidebarFlowsRow({ onBeforeNavigate }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { section } = useGlobalSearchParams<{ section?: string }>();
  const inLibrary = pathname === PIMI_LIBRARY_ROUTE;
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    openPimiLibrary("flows", inLibrary);
  }, [inLibrary, onBeforeNavigate]);

  return (
    <SidebarHeaderRow
      icon={Workflow}
      label={t(builtinSidebarNavLabelKey("flows"))}
      onPress={handlePress}
      isActive={inLibrary && section === "flows"}
      testID="sidebar-flows"
      variant="compact"
    />
  );
}

// Prompts live in the Library screen too, on their own section.
function SidebarPromptsRow({ onBeforeNavigate }: SidebarNavRowProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const { section } = useGlobalSearchParams<{ section?: string }>();
  const inLibrary = pathname === PIMI_LIBRARY_ROUTE;
  const handlePress = useCallback(() => {
    onBeforeNavigate?.();
    openPimiLibrary("prompts", inLibrary);
  }, [inLibrary, onBeforeNavigate]);

  return (
    <SidebarHeaderRow
      icon={MessageSquareText}
      label={t(builtinSidebarNavLabelKey("prompts"))}
      onPress={handlePress}
      isActive={inLibrary && section === "prompts"}
      testID="sidebar-prompts"
      variant="compact"
    />
  );
}

const BUILTIN_ROWS: Record<BuiltinSidebarNavId, ComponentType<SidebarNavRowProps>> = {
  "new-workspace": SidebarNewWorkspaceRow,
  history: SidebarHistoryRow,
  search: SidebarSearchRow,
  automations: SidebarAutomationsRow,
  flows: SidebarFlowsRow,
  prompts: SidebarPromptsRow,
};

const styles = StyleSheet.create((theme) => ({
  pimiActionSelected: { backgroundColor: theme.colors.surfaceSidebarSelected },
  pimiActions: { flexDirection: "row", alignItems: "center" },
  searchLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    paddingBottom: theme.spacing[1.5],
  },
  searchField: {
    flex: 1,
    minWidth: 0,
    height: bySizing({ touch: 38, pointer: 28 }),
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.md + 1,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
  },
  searchText: {
    flex: 1,
    minWidth: 0,
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.base - 1,
  },
  quickLine: {
    flexDirection: "row",
    gap: 2,
    paddingHorizontal: theme.spacing[1.5],
    paddingBottom: theme.spacing[1],
  },
  quickIcon: {
    flex: 1,
    height: bySizing({ touch: 40, pointer: 28 }),
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.borderRadius.md + 1,
  },
  quickIconActive: {
    backgroundColor: theme.colors.surface3,
  },
  tooltipText: {
    fontSize: theme.fontSize.base,
    color: theme.colors.popoverForeground,
  },
  firstRowItem: {
    flex: 1,
    minWidth: 0,
  },
}));
