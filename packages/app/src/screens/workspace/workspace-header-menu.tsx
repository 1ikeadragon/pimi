import type { WorkspaceCompactHeaderActions } from "./adaptive-workspace-chrome";
import React, { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useTranslation } from "@/i18n/use-translation";
import {
  Copy,
  Ellipsis,
  Globe,
  Import as ImportIcon,
  KeyRound,
  Layers,
  Pencil,
  Settings,
} from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { TerminalProfile } from "@pimi/protocol/messages";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type MenuPageDefinition,
} from "@/components/ui/dropdown-menu";
import {
  extraMutedIconColorMapping,
  iconButtonChromeGlyphSize,
  useIconButtonChromeStyle,
} from "@/components/ui/icon-button-chrome";
import { TerminalProfileIcon } from "@/components/terminal-profile-icon";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { getTerminalProfileIcon, resolveTerminalProfiles } from "@pimi/protocol/terminal-profiles";
import { buildHostWorkspaceAttackRoute, buildSettingsHostSectionRoute } from "@/utils/host-routes";
import type { Theme } from "@/styles/theme";
import {
  useWorkspaceScriptsMenuPages,
  type UseWorkspaceScriptsMenuPagesInput,
} from "@/screens/workspace/scripts";
import { usePluginWorkspaceMenu } from "@/plugins";
import { useChatLabelMenu } from "@/labels/chat-label-menu";
import { useChatTaskMenu } from "@/tasks/use-chat-task-menu";
import { VaultMenuItem } from "@/screens/settings/vault/vault-menu-item";
import { openExplorerSidebarView } from "@/workspace-tabs/explorer-sidebar";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { OpenInEditorMenuItems } from "@/workspace/open-in-editor/menu-items";

const ThemedEllipsis = withUnistyles(Ellipsis);
const ThemedCopy = withUnistyles(Copy);
const ThemedGlobe = withUnistyles(Globe);
const ThemedImport = withUnistyles(ImportIcon);
const ThemedSettings = withUnistyles(Settings);
const ThemedPencil = withUnistyles(Pencil);
const ThemedLayers = withUnistyles(Layers);
const ThemedKeyRound = withUnistyles(KeyRound);

const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const MENU_NEW_BROWSER_ICON = <ThemedGlobe size={16} uniProps={mutedColorMapping} />;
const MENU_IMPORT_ICON = <ThemedImport size={16} uniProps={mutedColorMapping} />;
const MENU_COPY_ICON = <ThemedCopy size={16} uniProps={mutedColorMapping} />;
const MENU_RENAME_ICON = <ThemedPencil size={16} uniProps={mutedColorMapping} />;
const MENU_INSTRUCTIONS_ICON = <ThemedLayers size={16} uniProps={mutedColorMapping} />;
const MENU_VAULT_ICON = <ThemedKeyRound size={16} uniProps={mutedColorMapping} />;
const MENU_SETTINGS_ICON = <ThemedSettings size={16} uniProps={mutedColorMapping} />;
function WorkspaceHeaderMenuTriggerIcon() {
  return (
    <ThemedEllipsis
      size={iconButtonChromeGlyphSize("large")}
      uniProps={extraMutedIconColorMapping}
    />
  );
}

/** The ⋯ with a dot on it, for when something inside the menu needs looking at. */
function WorkspaceHeaderMenuAttentionTriggerIcon() {
  return (
    <View>
      <WorkspaceHeaderMenuTriggerIcon />
      <View style={styles.attentionDot} testID="workspace-header-menu-attention" />
    </View>
  );
}

/**
 * The compact header buttons draw at 32pt, under the 44pt touch minimum, and sit flush against
 * each other — so the slop can only grow vertically. Widening it would put two buttons' slop over
 * the same pixels, which is a worse miss than a small target.
 */
const COMPACT_HEADER_BUTTON_HIT_SLOP = { top: 8, bottom: 8 } as const;

/**
 * Actions that belong to the workspace itself rather than to a tab. Both header menus render them,
 * from the same callbacks, so the two surfaces can't drift.
 */
export interface WorkspaceHeaderWorkspaceActions {
  serverId: string;
  workspaceId: string;
  currentBranchName: string | null;
  showWorkspaceSetup: boolean;
  importAgentDisabled: boolean;
  copyPathDisabled: boolean;
  instructionsDisabled: boolean;
  onOpenImportSheet: () => void;
  onCopyWorkspacePath: () => void;
  onCopyBranchName: () => void;
  onOpenSetupTab: () => void;
  onRenameChat: () => void;
  onShowInstructions: () => void;
}

function WorkspaceHeaderWorkspaceActionItems({
  serverId,
  labelsTrigger,
  taskRows,
  editorItems,
  currentBranchName,
  showWorkspaceSetup,
  importAgentDisabled,
  copyPathDisabled,
  instructionsDisabled,
  onOpenImportSheet,
  onCopyWorkspacePath,
  onCopyBranchName,
  onOpenSetupTab,
  onRenameChat,
  onShowInstructions,
}: Omit<WorkspaceHeaderWorkspaceActions, "workspaceId"> & {
  labelsTrigger: ReactNode;
  taskRows: ReactNode;
  editorItems?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <DropdownMenuLabel>{t("workspace.header.actions.sectionChat")}</DropdownMenuLabel>
      <DropdownMenuItem
        testID="workspace-header-rename-chat"
        leading={MENU_RENAME_ICON}
        onSelect={onRenameChat}
      >
        {t("workspace.header.actions.renameChat")}
      </DropdownMenuItem>
      {labelsTrigger}
      {taskRows}
      <DropdownMenuItem
        testID="workspace-header-instructions"
        leading={MENU_INSTRUCTIONS_ICON}
        disabled={instructionsDisabled}
        onSelect={onShowInstructions}
      >
        {t("workspace.header.actions.instructions")}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("workspace.header.actions.sectionWorkspace")}</DropdownMenuLabel>
      {editorItems}
      <DropdownMenuItem
        testID="workspace-header-copy-path"
        leading={MENU_COPY_ICON}
        disabled={copyPathDisabled}
        onSelect={onCopyWorkspacePath}
      >
        {t("workspace.header.actions.copyPath")}
      </DropdownMenuItem>
      {currentBranchName ? (
        <DropdownMenuItem
          testID="workspace-header-copy-branch-name"
          leading={MENU_COPY_ICON}
          onSelect={onCopyBranchName}
        >
          {t("workspace.header.actions.copyBranchName")}
        </DropdownMenuItem>
      ) : null}
      <DropdownMenuItem
        testID="workspace-header-import-agent"
        leading={MENU_IMPORT_ICON}
        disabled={importAgentDisabled}
        onSelect={onOpenImportSheet}
      >
        {t("workspace.header.actions.importSession")}
      </DropdownMenuItem>
      <VaultMenuItem serverId={serverId} leading={MENU_VAULT_ICON} />
      {showWorkspaceSetup ? (
        <DropdownMenuItem
          testID="workspace-header-show-setup"
          leading={MENU_SETTINGS_ICON}
          onSelect={onOpenSetupTab}
        >
          {t("workspace.header.actions.showSetup")}
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

interface WorkspaceActionsMenuValue {
  pages: readonly MenuPageDefinition[];
  items: ReactNode;
}

const WorkspaceActionsMenuContext = createContext<WorkspaceActionsMenuValue | null>(null);

/**
 * Wide layouts have one ⋯ menu, the pane toolbar's. The workspace screen owns the chat and
 * workspace handlers, so it provides them here and the toolbar renders them as sections above the
 * pane's own split actions.
 */
export function WorkspaceActionsMenuProvider({
  children,
  workspaceDirectory,
  projectId,
  ...props
}: WorkspaceHeaderWorkspaceActions & {
  children: ReactNode;
  workspaceDirectory: string | null;
  projectId: string | null;
}) {
  const { serverId, workspaceId, ...actions } = props;
  const labelMenu = useChatLabelMenu(serverId, workspaceId);
  const taskMenu = useChatTaskMenu(serverId, workspaceId);
  const pages = useMemo(
    () => [...labelMenu.pages, ...taskMenu.pages],
    [labelMenu.pages, taskMenu.pages],
  );
  const {
    currentBranchName,
    showWorkspaceSetup,
    importAgentDisabled,
    copyPathDisabled,
    instructionsDisabled,
    onOpenImportSheet,
    onCopyWorkspacePath,
    onCopyBranchName,
    onOpenSetupTab,
    onRenameChat,
    onShowInstructions,
  } = actions;
  const labelsTrigger = labelMenu.trigger;
  const taskRows = taskMenu.rows;
  const editorItems = useMemo(
    () =>
      workspaceDirectory ? (
        <OpenInEditorMenuItems serverId={serverId} cwd={workspaceDirectory} projectId={projectId} />
      ) : null,
    [serverId, workspaceDirectory, projectId],
  );
  const value = useMemo(
    () => ({
      pages,
      items: (
        <WorkspaceHeaderWorkspaceActionItems
          serverId={serverId}
          labelsTrigger={labelsTrigger}
          taskRows={taskRows}
          editorItems={editorItems}
          currentBranchName={currentBranchName}
          showWorkspaceSetup={showWorkspaceSetup}
          importAgentDisabled={importAgentDisabled}
          copyPathDisabled={copyPathDisabled}
          instructionsDisabled={instructionsDisabled}
          onOpenImportSheet={onOpenImportSheet}
          onCopyWorkspacePath={onCopyWorkspacePath}
          onCopyBranchName={onCopyBranchName}
          onOpenSetupTab={onOpenSetupTab}
          onRenameChat={onRenameChat}
          onShowInstructions={onShowInstructions}
        />
      ),
    }),
    [
      pages,
      serverId,
      editorItems,
      labelsTrigger,
      taskRows,
      currentBranchName,
      showWorkspaceSetup,
      importAgentDisabled,
      copyPathDisabled,
      instructionsDisabled,
      onOpenImportSheet,
      onCopyWorkspacePath,
      onCopyBranchName,
      onOpenSetupTab,
      onRenameChat,
      onShowInstructions,
    ],
  );
  return (
    <WorkspaceActionsMenuContext.Provider value={value}>
      {children}
    </WorkspaceActionsMenuContext.Provider>
  );
}

export function useWorkspaceActionsMenu(): WorkspaceActionsMenuValue | null {
  return useContext(WorkspaceActionsMenuContext);
}

interface HeaderMenuProfileItemProps {
  profile: TerminalProfile;
  disabled: boolean;
  onCreateTerminalWithProfile: (profile: TerminalProfile) => void;
}

function HeaderMenuProfileItem({
  profile,
  disabled,
  onCreateTerminalWithProfile,
}: HeaderMenuProfileItemProps) {
  const handleSelect = useCallback(() => {
    onCreateTerminalWithProfile(profile);
  }, [onCreateTerminalWithProfile, profile]);

  const leading = useMemo(
    () => (
      <View style={styles.headerMenuProfileIconWrapper}>
        <TerminalProfileIcon iconKey={getTerminalProfileIcon(profile)} size={16} />
      </View>
    ),
    [profile],
  );

  return (
    <DropdownMenuItem leading={leading} disabled={disabled} onSelect={handleSelect}>
      {profile.name}
    </DropdownMenuItem>
  );
}

export interface WorkspaceHeaderMenuMobileProps extends Omit<
  WorkspaceHeaderWorkspaceActions,
  "serverId" | "workspaceId"
> {
  pane?: WorkspaceCompactHeaderActions["pane"];
  onExitFocusMode?: () => void;
  normalizedServerId: string;
  normalizedWorkspaceId: string;
  scripts: UseWorkspaceScriptsMenuPagesInput;
  showCreateBrowserTab: boolean;
  createTerminalDisabled: boolean;
  onCreateTerminalWithProfile: (profile: TerminalProfile, paneId?: string) => void;
  onCreateBrowser: (input?: { paneId?: string }) => void;
}

/**
 * Compact layouts have no tab strip. New agent and New terminal sit in the tab switcher's footer;
 * the rarer launches stay here alongside the workspace actions.
 *
 * The header has no room for a scripts button either, so scripts are a page of this menu, and the
 * ⋯ carries a dot while a running service is unhealthy. Plugin header buttons are rows here for the
 * same reason.
 */
export function WorkspaceHeaderMenuMobile({
  normalizedServerId,
  normalizedWorkspaceId,
  scripts,
  showCreateBrowserTab,
  createTerminalDisabled,
  onCreateTerminalWithProfile,
  onCreateBrowser,
  pane,
  onExitFocusMode,
  ...workspaceActions
}: WorkspaceHeaderMenuMobileProps) {
  const paneId = pane?.id;
  const handleCreateBrowser = useCallback(
    () => onCreateBrowser({ paneId }),
    [onCreateBrowser, paneId],
  );
  const handleCreateTerminalWithProfile = useCallback(
    (profile: TerminalProfile) => onCreateTerminalWithProfile(profile, paneId),
    [onCreateTerminalWithProfile, paneId],
  );
  const { t } = useTranslation();
  const router = useRouter();
  const triggerStyle = useIconButtonChromeStyle({ size: "large" });
  const { config } = useDaemonConfig(normalizedServerId);
  const profiles = useMemo(
    () => resolveTerminalProfiles(config?.terminalProfiles),
    [config?.terminalProfiles],
  );

  const handleEditProfiles = useCallback(() => {
    router.push(buildSettingsHostSectionRoute(normalizedServerId, "terminals") as Href);
  }, [normalizedServerId, router]);
  const handleOpenAttack = useCallback(() => {
    router.push(buildHostWorkspaceAttackRoute(normalizedServerId, normalizedWorkspaceId) as Href);
  }, [normalizedServerId, normalizedWorkspaceId, router]);
  const handleOpenActionItems = useCallback(() => {
    openExplorerSidebarView({
      isCompact: true,
      workspaceKey: buildWorkspaceTabPersistenceKey({
        serverId: normalizedServerId,
        workspaceId: normalizedWorkspaceId,
      }),
      view: "actionItems",
    });
  }, [normalizedServerId, normalizedWorkspaceId]);
  const scriptsMenu = useWorkspaceScriptsMenuPages(scripts);
  const pluginMenu = usePluginWorkspaceMenu(normalizedServerId, normalizedWorkspaceId);
  const labelMenu = useChatLabelMenu(normalizedServerId, normalizedWorkspaceId);
  const taskMenu = useChatTaskMenu(normalizedServerId, normalizedWorkspaceId);
  const pages = useMemo(
    () => [...scriptsMenu.pages, ...pluginMenu.pages, ...labelMenu.pages, ...taskMenu.pages],
    [scriptsMenu.pages, pluginMenu.pages, labelMenu.pages, taskMenu.pages],
  );

  return (
    <DropdownMenu compactMode="sheet">
      <DropdownMenuTrigger
        testID="workspace-header-menu-trigger"
        style={triggerStyle}
        hitSlop={COMPACT_HEADER_BUTTON_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={
          scriptsMenu.needsAttention
            ? t("workspace.header.actions.workspaceActionsUnhealthy")
            : t("workspace.header.actions.workspaceActions")
        }
      >
        {scriptsMenu.needsAttention ? (
          <WorkspaceHeaderMenuAttentionTriggerIcon />
        ) : (
          <WorkspaceHeaderMenuTriggerIcon />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        width={220}
        testID="workspace-header-menu"
        pages={pages}
        sheetTitle={t("workspace.header.actions.workspaceActions")}
      >
        {onExitFocusMode ? (
          <DropdownMenuItem onSelect={onExitFocusMode}>
            {t("workspace.tabs.actions.exitFocusMode")}
          </DropdownMenuItem>
        ) : null}
        {pane?.splitRight ? (
          <DropdownMenuItem onSelect={pane.splitRight}>
            {t("workspace.tabs.actions.splitRight")}
          </DropdownMenuItem>
        ) : null}
        {pane?.splitDown ? (
          <DropdownMenuItem onSelect={pane.splitDown}>
            {t("workspace.tabs.actions.splitDown")}
          </DropdownMenuItem>
        ) : null}
        {pane?.toggleMaximized ? (
          <DropdownMenuItem onSelect={pane.toggleMaximized}>
            {t(
              pane.maximized
                ? "workspace.tabs.actions.restorePane"
                : "workspace.tabs.actions.maximizePane",
            )}
          </DropdownMenuItem>
        ) : null}
        {config?.metadataGeneration.actionItems === false ? null : (
          <DropdownMenuItem
            testID="workspace-header-menu-action-items"
            onSelect={handleOpenActionItems}
          >
            {t("actionItems.label")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem testID="workspace-header-menu-attack" onSelect={handleOpenAttack}>
          {t("attack.phone.entry")}
        </DropdownMenuItem>
        {scriptsMenu.trigger}
        {pluginMenu.rows}
        {pluginMenu.rows.length > 0 ? <DropdownMenuSeparator /> : null}
        {showCreateBrowserTab ? (
          <DropdownMenuItem
            testID="workspace-header-new-browser"
            leading={MENU_NEW_BROWSER_ICON}
            onSelect={handleCreateBrowser}
          >
            {t("workspace.header.actions.newBrowser")}
          </DropdownMenuItem>
        ) : null}
        <WorkspaceHeaderWorkspaceActionItems
          {...workspaceActions}
          serverId={normalizedServerId}
          labelsTrigger={labelMenu.trigger}
          taskRows={taskMenu.rows}
        />
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t("workspace.tabs.actions.terminalProfilesMenu")}</DropdownMenuLabel>
        {profiles.map((profile) => (
          <HeaderMenuProfileItem
            key={profile.id}
            profile={profile}
            disabled={createTerminalDisabled}
            onCreateTerminalWithProfile={handleCreateTerminalWithProfile}
          />
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          testID="workspace-header-edit-terminal-profiles"
          onSelect={handleEditProfiles}
        >
          {t("workspace.tabs.actions.editTerminalProfiles")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ATTENTION_DOT_SIZE = 6;

const styles = StyleSheet.create((theme) => ({
  headerMenuProfileIconWrapper: {
    width: 16,
    height: 16,
  },
  // Same red as the Scripts row's unhealthy ▶, so the dot and the row it leads to agree.
  attentionDot: {
    position: "absolute",
    top: -1,
    right: -2,
    width: ATTENTION_DOT_SIZE,
    height: ATTENTION_DOT_SIZE,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.palette.red[500],
  },
}));
