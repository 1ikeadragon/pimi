// Pimi. PolyForm-Noncommercial-1.0.0.
import {
  createContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { PimiWorkspaceSection } from "@pimi/protocol/pimi-task";
import { Text, View } from "react-native";
import { CodeXml, FolderOpen, LayoutGrid, MessageSquare, Swords } from "lucide-react-native";
import { usePathname } from "expo-router";
import { useTranslation } from "@/i18n/use-translation";
import type { PimiSidebarControls } from "@/components/sidebar/pimi-workspace-navigation";
import { DensityIcon } from "@/components/ui/density-icon";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import type { WorkbenchMode } from "@/stores/workspace-workbench";
import { StyleSheet } from "react-native-unistyles";
import {
  TitlebarDragDisabledContext,
  TitlebarDragRegion,
} from "@/components/desktop/titlebar-drag-region";
import { PimiTitlebarSlot } from "@/components/headers/menu-header";
import { ScreenTitle } from "@/components/headers/screen-title";
import { DESKTOP_TRAFFIC_LIGHT_WIDTH, HEADER_INNER_HEIGHT } from "@/constants/layout";
import {
  useHasWindowChromeObstruction,
  WindowChromeRegion,
  WindowChromeSafeArea,
} from "@/utils/desktop-window";
import { isWeb } from "@/constants/platform";
import { insertPromptIntoActiveComposer } from "@/composer/editing-session";
import { useAppSettings } from "@/hooks/use-settings";
import { getDesktopHost, usesPimiMacTitlebar } from "./host";
import { PimiNavigationHistory, usePimiNavigationHistoryTracker } from "./pimi-navigation-history";
import { PimiDraftEditorAction, usePimiWorkbench } from "./use-pimi-workbench";
import { parseHostWorkspaceRouteFromPathname } from "@/utils/host-routes";
import {
  closePimiAgentGrid,
  openPimiAgentGrid,
  PIMI_AGENT_GRID_ROUTE,
} from "@/navigation/pimi-agent-grid";

export const PIMI_CONSOLE_CONTENT_ID = "pimi-console-content";
const fill = { flex: 1 } as const;
const PIMI_GLASS = { "pimi-glass": "" };
type ProjectPickerControls = Pick<PimiSidebarControls, "mode" | "openPeek" | "closePeek">;
const SLOT_STYLE = { flex: 1, minWidth: 0, height: "100%", display: "flex" } as const;
const SECTION_TITLES: Record<PimiWorkspaceSection, string> = {
  memory: "Memory",
  spaces: "Spaces",
};
const subscribe = (listener: () => void) =>
  getDesktopHost()?.pimiWorkspaceSection?.subscribe(listener) ?? (() => {});
const getSection = () => getDesktopHost()?.pimiWorkspaceSection?.get() ?? null;

/**
 * In Agent mode the workspace's tab bar is the window's only top row: its back/forward pair and
 * the mode switch ride in that bar instead of a second strip above it.
 */
export const PimiInlineChrome = createContext<{
  history: ReactNode;
  switcher: ReactNode;
} | null>(null);

export function usePimiWorkspaceSection() {
  return useSyncExternalStore(subscribe, getSection, () => null);
}

function shouldShowPimiTitlebar(pathname: string, covered: boolean): boolean {
  return isWeb && Boolean(getDesktopHost()?.showPimiWorkspace) && (pathname !== "/" || covered);
}

const WORKBENCH_OPTIONS: SegmentedControlOption<WorkbenchMode>[] = [
  {
    value: "agent",
    label: "Agent",
    accessibilityLabel: "Agent Mode",
    icon: (props) => <MessageSquare {...props} />,
    testID: "pimi-agent-mode",
  },
  {
    value: "editor",
    label: "IDE",
    accessibilityLabel: "IDE Mode",
    icon: (props) => <CodeXml {...props} />,
    testID: "pimi-ide-mode",
  },
];

// The agent grid is one press away from every screen, beside the mode switch.
function AgentsTitlebarButton() {
  const section = usePimiWorkspaceSection();
  const pathname = usePathname();
  const covered = section !== null;
  const open = !covered && pathname === PIMI_AGENT_GRID_ROUTE;
  const handlePress = useCallback(() => {
    if (covered) {
      getDesktopHost()?.dismissPimiWorkspace?.();
      openPimiAgentGrid();
      return;
    }
    if (open) closePimiAgentGrid();
    else openPimiAgentGrid();
  }, [covered, open]);
  return (
    <ToolbarButton
      label="Agents"
      selected={open}
      onPress={handlePress}
      testID="pimi-titlebar-agents"
    >
      <DensityIcon icon={LayoutGrid} size="sm" color={open ? "foreground" : "foregroundMuted"} />
    </ToolbarButton>
  );
}

function PimiWorkbenchToggle() {
  const { t } = useTranslation();
  const { mode, select, available } = usePimiWorkbench();
  const section = usePimiWorkspaceSection();
  const covered = section !== null;
  const { settings } = useAppSettings();
  const isResearchMode = settings.workspaceMode === "research";
  const options = useMemo<SegmentedControlOption<WorkbenchMode>[]>(
    () => [
      ...WORKBENCH_OPTIONS,
      {
        value: "attack",
        label: t("attack.mode.label"),
        accessibilityLabel: t("attack.mode.accessibilityLabel"),
        icon: (props) => <Swords {...props} />,
        testID: "pimi-attack-mode",
      },
    ],
    [t],
  );
  const handleSelectMode = useCallback(
    (next: WorkbenchMode) => {
      if (covered) getDesktopHost()?.dismissPimiWorkspace?.();
      select(next);
    },
    [covered, select],
  );
  return (
    <WindowChromeRegion corners="top-right">
      <WindowChromeSafeArea placement="inline" style={styles.workbenchActions}>
        <AgentsTitlebarButton />
        {available && !isResearchMode ? (
          <SegmentedControl
            options={options}
            value={covered ? null : mode}
            allowReselect={covered}
            onValueChange={handleSelectMode}
            size="sm"
            appearance="track"
            hideLabels
            accessibilityLabel={t("ideMode.modeSwitcher")}
            testID="pimi-workbench-switch"
          />
        ) : null}
      </WindowChromeSafeArea>
    </WindowChromeRegion>
  );
}

function PimiTitlebar({
  section,
  padding,
  slotRef,
  projects,
}: {
  section: PimiWorkspaceSection | null;
  padding: number;
  slotRef: (element: HTMLDivElement | null) => void;
  projects?: ProjectPickerControls;
}) {
  const projectsOpen = projects?.mode === "peek";
  const isIdeBar = Boolean(projects);
  return (
    <View
      style={[styles.historyBar, isIdeBar && styles.historyBarIde, { paddingLeft: padding }]}
      testID="pimi-titlebar-history"
      dataSet={PIMI_GLASS}
    >
      <TitlebarDragRegion />
      <PimiNavigationHistory />
      {projects ? (
        <ToolbarButton
          testID="pimi-ide-projects"
          label="Projects"
          aria-expanded={projectsOpen}
          selected={projectsOpen}
          onPress={projectsOpen ? projects.closePeek : projects.openPeek}
          style={styles.projectsButton}
        >
          <DensityIcon icon={FolderOpen} size="sm" color="foregroundMuted" />
          <Text style={styles.projectsLabel}>Projects</Text>
        </ToolbarButton>
      ) : null}
      {section ? (
        <ScreenTitle testID="pimi-view-title">{SECTION_TITLES[section]}</ScreenTitle>
      ) : null}
      <div ref={slotRef} style={SLOT_STYLE} />
      <PimiWorkbenchToggle />
    </View>
  );
}

const INLINE_CHROME_VALUE = {
  history: <PimiNavigationHistory />,
  switcher: <PimiWorkbenchToggle />,
};

function useInlineChrome(pathname: string, covered: boolean) {
  const { mode: workbenchMode } = usePimiWorkbench();
  const titlebar = shouldShowPimiTitlebar(pathname, covered);
  const inline =
    titlebar &&
    !covered &&
    workbenchMode === "agent" &&
    parseHostWorkspaceRouteFromPathname(pathname) !== null;
  return {
    hasHistoryBar: titlebar && !inline,
    inlineChromeValue: inline ? INLINE_CHROME_VALUE : null,
  };
}

function deliverAskAgentPrompt(prompt: string) {
  requestAnimationFrame(() => {
    if (!insertPromptIntoActiveComposer(prompt)) {
      void navigator.clipboard?.writeText?.(prompt).catch(() => undefined);
    }
  });
}

export function PimiConsoleContent({
  children,
  sidebar,
  pathname,
  projects,
}: {
  children: ReactNode;
  sidebar: boolean;
  pathname: string;
  projects?: ProjectPickerControls;
}) {
  const host = getDesktopHost();
  const publishBounds = host?.setPimiContentBounds;
  const section = usePimiWorkspaceSection();
  usePimiNavigationHistoryTracker(pathname, section);
  const covered = section !== null;
  const { hasHistoryBar, inlineChromeValue } = useInlineChrome(pathname, covered);
  const macTitlebar = usesPimiMacTitlebar();
  const hasTopLeftControls = useHasWindowChromeObstruction("top-left");
  const topInset = !hasHistoryBar && macTitlebar && hasTopLeftControls ? HEADER_INNER_HEIGHT : 0;
  const [leftOffset, setLeftOffset] = useState(0);
  const [titlebarSlot, setTitlebarSlot] = useState<HTMLDivElement | null>(null);
  const previousPath = useRef(pathname);
  const openDraftInEditor = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (pathname === previousPath.current) return;
    previousPath.current = pathname;
    host?.dismissPimiWorkspace?.();
  }, [host, pathname]);

  useEffect(() => {
    if (!host?.onPimiWorkspaceAskAgent) return;
    return host.onPimiWorkspaceAskAgent(deliverAskAgentPrompt);
  }, [host]);

  useLayoutEffect(() => {
    if (!publishBounds) return;
    const element = document.getElementById(PIMI_CONSOLE_CONTENT_ID);
    if (!element) return;
    // Sidebar drag and dock transitions change the content rect without resizing the window.
    const measure = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      if (macTitlebar) setLeftOffset(Math.min(DESKTOP_TRAFFIC_LIGHT_WIDTH, Math.max(0, x)));
      publishBounds({ x, y: y + topInset, width, height: height - topInset, sidebar });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [covered, hasHistoryBar, macTitlebar, publishBounds, sidebar, topInset]);

  useLayoutEffect(() => {
    if (!publishBounds) return;
    const element = document.getElementById(PIMI_CONSOLE_CONTENT_ID);
    if (!element) return;
    // No fade on uncover: the workspace view is already gone, and an opacity ramp from 0.84 reads
    // as a dim flash of the whole console.
    element.inert = covered;
  }, [covered, publishBounds]);

  const slot = covered ? null : titlebarSlot;
  const console = (
    <View
      style={fill}
      nativeID={publishBounds ? PIMI_CONSOLE_CONTENT_ID : undefined}
      dataSet={PIMI_CONTENT}
    >
      <TitlebarDragDisabledContext.Provider value={covered}>
        <PimiInlineChrome.Provider value={inlineChromeValue}>
          <PimiTitlebarSlot.Provider value={hasHistoryBar ? slot : undefined}>
            {children}
          </PimiTitlebarSlot.Provider>
        </PimiInlineChrome.Provider>
      </TitlebarDragDisabledContext.Provider>
    </View>
  );
  if (!macTitlebar && !hasHistoryBar) return console;
  const ownsTopLeft = macTitlebar && leftOffset < DESKTOP_TRAFFIC_LIGHT_WIDTH;
  const consoleCorners = ownsTopLeft ? "both" : "top-right";
  const historyPadding =
    ownsTopLeft && hasTopLeftControls ? DESKTOP_TRAFFIC_LIGHT_WIDTH - leftOffset : 0;
  return (
    <PimiDraftEditorAction.Provider value={openDraftInEditor}>
      <View style={fill}>
        {hasHistoryBar ? (
          <PimiTitlebar
            section={section}
            padding={historyPadding}
            slotRef={setTitlebarSlot}
            projects={projects}
          />
        ) : null}
        <WindowChromeRegion
          corners={hasHistoryBar ? "none" : consoleCorners}
          topLeftOffset={!hasHistoryBar && ownsTopLeft ? leftOffset : 0}
        >
          {console}
        </WindowChromeRegion>
        {covered && topInset > 0 ? (
          <View style={styles.titlebar} testID="pimi-workspace-titlebar">
            <TitlebarDragRegion />
          </View>
        ) : null}
      </View>
    </PimiDraftEditorAction.Provider>
  );
}

// appearance.css washes this one element under an ASCII theme, so nested screens cannot stack it.
const PIMI_CONTENT = { "pimi-content": "" };

const styles = StyleSheet.create((theme) => ({
  projectsButton: {
    width: "auto",
    height: 24,
    flexDirection: "row",
    paddingHorizontal: theme.spacing[1.5],
    gap: theme.spacing[1],
  },
  projectsLabel: { color: theme.colors.foreground, fontSize: 12, fontWeight: "500" },
  workbenchActions: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1.5] },
  historyBar: {
    position: "relative",
    height: HEADER_INNER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: theme.spacing[3],
    gap: theme.spacing[2],
    backgroundColor: theme.colors.surfaceChrome,
  },
  historyBarIde: {
    height: 34,
    paddingRight: theme.spacing[2],
    gap: theme.spacing[1.5],
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.borderWindow,
  },
  titlebar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: HEADER_INNER_HEIGHT,
    backgroundColor: theme.colors.surfaceChrome,
    zIndex: 2,
  },
}));
