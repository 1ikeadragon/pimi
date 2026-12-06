import { useCallback, useMemo, type ReactElement, type ReactNode, type RefObject } from "react";
import { View } from "react-native";
import { useTranslation } from "@/i18n/use-translation";
import { StyleSheet } from "react-native-unistyles";
import type { TerminalProfile } from "@pimi/protocol/messages";
import { Combobox, type ComboboxOption, type ComboboxProps } from "@/components/ui/combobox";
import { HostStatusDot } from "@/components/host-status-dot";
import { HostPicker } from "@/components/hosts/host-picker";
import { useAppSettings } from "@/hooks/use-settings";
import type { LaunchTarget } from "@/new-workspace-launch/target";
import type { HostProjectListItem } from "@/projects/host-projects";
import type { HostProfile } from "@/types/host-connection";
import type { PickerItem } from "../../new-workspace-picker-item";
import {
  FIELD_BADGE_HEIGHT,
  FIELD_HEIGHT,
  FieldTrigger,
  type FieldTriggerVariant,
} from "./field-trigger";
import { branchIcon, folderIcon, ProjectIcon, pullRequestIcon } from "./icons";
import { LaunchControl } from "./launch-control";
import {
  AddProjectOption,
  IsolationOption,
  ProjectOption,
  RefOption,
  UseCurrentBranchOption,
} from "./options";

type Isolation = "local" | "worktree";
type RenderOption = NonNullable<ComboboxProps["renderOption"]>;

interface PickerControl {
  anchorRef: RefObject<View | null>;
  open: () => void;
  openState: boolean;
  onOpenChange: (open: boolean) => void;
}

export interface NewWorkspaceFormProps {
  isCompact: boolean;
  isPending: boolean;
  project: PickerControl & {
    options: ComboboxOption[];
    projectByOptionId: Map<string, HostProjectListItem>;
    iconDataByProjectViewKey: Map<string, string | null>;
    selectedProject: HostProjectListItem | null;
    selectedOptionId: string;
    triggerLabel: string;
    selectedServerId: string;
    /** The selected host's project list is still loading, so an empty list is not final. */
    isLoading: boolean;
    onSelect: (id: string) => void;
    onAddProject: () => void;
  };
  host: PickerControl & {
    allHosts: HostProfile[];
    selectedServerId: string;
    onSelect: (id: string) => void;
    onAddHost: () => void;
  };
  isolation: PickerControl & {
    effectiveIsolation: Isolation;
    canCreateWorktree: boolean;
    onSelect: (isolation: Isolation) => void;
  };
  base: PickerControl & {
    selectedSourceDirectory: string | null;
    selectedItem: PickerItem | null;
    triggerLabel: string;
    options: ComboboxOption[];
    itemById: Map<string, PickerItem>;
    selectedOptionId: string;
    onSelect: (id: string) => void;
    setSearchQuery: (query: string) => void;
    emptyText: string;
    showRefPicker: boolean;
    hasRememberedBase: boolean;
    onUseCurrentBranch: () => void;
  };
  launch: {
    serverId: string;
    target: LaunchTarget;
    onChange: (target: LaunchTarget) => void;
    profiles: readonly TerminalProfile[];
    disabled: boolean;
  };
}

function hostOptionTestID(serverId: string): string {
  return `new-workspace-host-picker-option-${serverId}`;
}

function useProjectPicker(
  project: NewWorkspaceFormProps["project"],
  isPending: boolean,
): { renderOption: RenderOption; footer: ReactNode } {
  const { projectByOptionId, iconDataByProjectViewKey, selectedServerId } = project;
  const { onAddProject } = project;
  const renderOption = useCallback<RenderOption>(
    (row) => {
      const item = projectByOptionId.get(row.option.id);
      return (
        <ProjectOption
          {...row}
          project={item}
          iconDataUri={item ? (iconDataByProjectViewKey.get(item.viewKey) ?? null) : null}
          selectedServerId={selectedServerId}
          disabled={isPending || !item}
        />
      );
    },
    [iconDataByProjectViewKey, isPending, projectByOptionId, selectedServerId],
  );
  const footer = useMemo(() => <AddProjectOption onPress={onAddProject} />, [onAddProject]);
  return { renderOption, footer };
}

function useIsolationPicker(
  isolation: NewWorkspaceFormProps["isolation"],
  isPending: boolean,
): { options: ComboboxOption[]; onSelect: (id: string) => void; renderOption: RenderOption } {
  const { t } = useTranslation();
  const { canCreateWorktree, onSelect, onOpenChange } = isolation;
  // "New worktree" is omitted entirely (not disabled) when the project isn't a
  // git checkout, since worktree isolation is impossible there.
  const options = useMemo<ComboboxOption[]>(() => {
    const local = { id: "local", label: t("newWorkspace.isolation.local") };
    if (!canCreateWorktree) return [local];
    return [local, { id: "worktree", label: t("newWorkspace.isolation.worktree") }];
  }, [canCreateWorktree, t]);
  const handleSelect = useCallback(
    (id: string) => {
      onSelect(id === "worktree" ? "worktree" : "local");
      onOpenChange(false);
    },
    [onOpenChange, onSelect],
  );
  const renderOption = useCallback<RenderOption>(
    (row) => <IsolationOption {...row} disabled={isPending} />,
    [isPending],
  );
  return { options, onSelect: handleSelect, renderOption };
}

function useBasePickerFooter(base: NewWorkspaceFormProps["base"]): ReactNode {
  const { selectedItem, hasRememberedBase, onUseCurrentBranch } = base;
  // A picked or remembered base is in effect, so there is something to reset.
  const canUseCurrentBranch = selectedItem !== null || hasRememberedBase;
  return useMemo(
    () => (canUseCurrentBranch ? <UseCurrentBranchOption onPress={onUseCurrentBranch} /> : null),
    [canUseCurrentBranch, onUseCurrentBranch],
  );
}

function useRefRenderOption(itemById: Map<string, PickerItem>, isPending: boolean): RenderOption {
  return useCallback<RenderOption>(
    (row) => <RefOption {...row} item={itemById.get(row.option.id)} disabled={isPending} />,
    [isPending, itemById],
  );
}

/**
 * The New workspace setup fields, one trigger per field, each opening its picker. Compact: a stack
 * of full-width fields with the label inside. Desktop: one meta row of badges. Either way, a field
 * that does not apply to the selected project is left out. Host always shows, even with one host, so
 * its Add host action keeps multi-host discoverable.
 */
function buildGitFields({
  isResearchMode,
  variant,
  isPending,
  isolation,
  base,
  isWorktree,
  isolationValue,
  refIcon,
  t,
}: {
  isResearchMode: boolean;
  variant: FieldTriggerVariant;
  isPending: boolean;
  isolation: NewWorkspaceFormProps["isolation"];
  base: NewWorkspaceFormProps["base"];
  isWorktree: boolean;
  isolationValue: string;
  refIcon: ReactElement;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  if (isResearchMode) {
    return { isolationField: null, baseField: null };
  }
  const isolationField = isolation.canCreateWorktree ? (
    <FieldTrigger
      ref={isolation.anchorRef}
      variant={variant}
      label={t("newWorkspace.isolation.label")}
      accessibilityLabel="Workspace isolation"
      tooltip={t("newWorkspace.tooltips.isolation")}
      icon={isWorktree ? branchIcon : folderIcon}
      value={isolationValue}
      onPress={isolation.open}
      disabled={isPending}
      testID="workspace-create-isolation-trigger"
    />
  ) : null;
  const baseField = base.showRefPicker ? (
    <FieldTrigger
      ref={base.anchorRef}
      variant={variant}
      label={t("newWorkspace.fields.branch")}
      accessibilityLabel={t("newWorkspace.refPicker.startingRef")}
      tooltip={t("newWorkspace.tooltips.startingRef")}
      icon={refIcon}
      value={base.triggerLabel}
      onPress={base.open}
      disabled={isPending || !base.selectedSourceDirectory}
      testID="new-workspace-ref-picker-trigger"
    />
  ) : null;
  return { isolationField, baseField };
}

export function useNewWorkspaceForm(props: NewWorkspaceFormProps): ReactElement {
  const { t } = useTranslation();
  const { isCompact, isPending, project, host, isolation, base, launch } = props;
  const variant: FieldTriggerVariant = isCompact ? "field" : "badge";
  const projectPicker = useProjectPicker(project, isPending);
  const isolationPicker = useIsolationPicker(isolation, isPending);
  const renderRefOption = useRefRenderOption(base.itemById, isPending);
  const baseFooter = useBasePickerFooter(base);

  const selectedHostLabel =
    host.allHosts.find((h) => h.serverId === host.selectedServerId)?.label ?? "Host";
  const selectedProject = project.selectedProject;
  const selectedProjectIconUri = selectedProject
    ? (project.iconDataByProjectViewKey.get(selectedProject.viewKey) ?? null)
    : null;
  const projectIcon = useMemo(
    () =>
      selectedProject ? (
        <ProjectIcon
          projectViewKey={selectedProject.viewKey}
          projectName={selectedProject.projectName}
          iconDataUri={selectedProjectIconUri}
        />
      ) : (
        folderIcon
      ),
    [selectedProject, selectedProjectIconUri],
  );
  const hostIcon = useMemo(
    () => <HostStatusDot serverId={host.selectedServerId} />,
    [host.selectedServerId],
  );
  const isWorktree = isolation.effectiveIsolation === "worktree";
  const isolationValue = isWorktree
    ? t("newWorkspace.isolation.worktree")
    : t("newWorkspace.isolation.local");
  const refIcon = base.selectedItem?.kind === "github-pr" ? pullRequestIcon : branchIcon;

  const projectField = (
    <FieldTrigger
      ref={project.anchorRef}
      variant={variant}
      label={t("newWorkspace.fields.project")}
      accessibilityLabel="Workspace project"
      tooltip={t("newWorkspace.tooltips.project")}
      icon={projectIcon}
      value={project.triggerLabel}
      onPress={project.open}
      disabled={isPending}
      testID="new-workspace-project-picker-trigger"
    />
  );
  const hostField = (
    <HostPicker
      hosts={host.allHosts}
      value={host.selectedServerId}
      onSelect={host.onSelect}
      open={host.openState}
      onOpenChange={host.onOpenChange}
      anchorRef={host.anchorRef}
      includeAddHost
      onAddHost={host.onAddHost}
      addHostTestID="new-workspace-host-picker-add-host"
      searchable={false}
      title={t("newWorkspace.fields.host")}
      desktopPlacement="bottom-start"
      desktopMinWidth={200}
      hostOptionTestID={hostOptionTestID}
    >
      <FieldTrigger
        ref={host.anchorRef}
        variant={variant}
        label={t("newWorkspace.fields.host")}
        tooltip={t("newWorkspace.tooltips.host")}
        icon={hostIcon}
        value={selectedHostLabel}
        onPress={host.open}
        disabled={isPending}
        testID="host-picker-trigger"
      />
    </HostPicker>
  );
  const { settings } = useAppSettings();
  const isResearchMode = settings.workspaceMode === "research";
  const { isolationField, baseField } = buildGitFields({
    isResearchMode,
    variant,
    isPending,
    isolation,
    base,
    isWorktree,
    isolationValue,
    refIcon,
    t,
  });
  const launchField = isResearchMode ? null : (
    <LaunchControl
      variant={variant}
      serverId={launch.serverId}
      target={launch.target}
      onChange={launch.onChange}
      profiles={launch.profiles}
      disabled={launch.disabled}
    />
  );

  const pickers = (
    <>
      <Combobox
        options={project.options}
        value={project.selectedOptionId}
        onSelect={project.onSelect}
        searchable
        searchPlaceholder="Search projects"
        title={t("newWorkspace.fields.project")}
        open={project.openState}
        onOpenChange={project.onOpenChange}
        desktopPlacement="bottom-start"
        desktopMinWidth={360}
        anchorRef={project.anchorRef}
        emptyText={project.isLoading ? t("common.loading") : "No projects available."}
        renderOption={projectPicker.renderOption}
        footer={projectPicker.footer}
      />
      <Combobox
        options={isolationPicker.options}
        value={isolation.effectiveIsolation}
        onSelect={isolationPicker.onSelect}
        title={t("newWorkspace.isolation.label")}
        open={isolation.openState}
        onOpenChange={isolation.onOpenChange}
        desktopPlacement="bottom-start"
        anchorRef={isolation.anchorRef}
        renderOption={isolationPicker.renderOption}
      />
      <Combobox
        options={base.options}
        value={base.selectedOptionId}
        onSelect={base.onSelect}
        searchable
        searchPlaceholder={t("newWorkspace.refPicker.searchPlaceholder")}
        title={t("newWorkspace.refPicker.title")}
        open={base.openState}
        onOpenChange={base.onOpenChange}
        onSearchQueryChange={base.setSearchQuery}
        desktopPlacement="bottom-start"
        anchorRef={base.anchorRef}
        emptyText={base.emptyText}
        renderOption={renderRefOption}
        footer={baseFooter}
      />
    </>
  );

  if (isCompact) {
    return (
      <View testID="new-workspace-ref-picker-row" style={styles.compactStack}>
        {projectField}
        {hostField}
        {isolationField}
        {baseField}
        {launchField}
        {/* Isolation and Base come and go with the project; their rows stay reserved so the
            stack keeps one height and nothing above the composer jumps. */}
        {!isResearchMode && !isolationField ? (
          <View style={styles.reservedField} pointerEvents="none" />
        ) : null}
        {!isResearchMode && !baseField ? (
          <View style={styles.reservedField} pointerEvents="none" />
        ) : null}
        {pickers}
      </View>
    );
  }

  return (
    <View testID="new-workspace-ref-picker-row" style={styles.desktopRow} pointerEvents="box-none">
      <View style={styles.desktopControl}>{projectField}</View>
      <View style={styles.desktopControl}>{hostField}</View>
      {isolationField ? <View style={styles.desktopControl}>{isolationField}</View> : null}
      {baseField ? <View style={styles.desktopControl}>{baseField}</View> : null}
      <View style={styles.launchSpacer} pointerEvents="none" />
      {launchField}
      {pickers}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  compactStack: {
    marginBottom: theme.spacing[4],
    paddingHorizontal: theme.spacing[4],
    gap: theme.spacing[2],
  },
  reservedField: {
    height: FIELD_HEIGHT,
  },
  desktopRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: FIELD_BADGE_HEIGHT,
    // Matches the gap between the composer and the Import session pill below it.
    marginBottom: theme.spacing[4],
    // The badge adds its own left padding; offset it so the project icon's left
    // edge lands exactly on the "New workspace" title's left edge. The trailing
    // inset mirrors it so the launch chip stops on the composer's inner content
    // rather than running out to the composer's border.
    paddingHorizontal: theme.spacing[4],
    gap: theme.spacing[2],
  },
  desktopControl: {
    minWidth: 0,
    flexShrink: 1,
  },
  // Pushes the launch control to the trailing edge of the desktop meta row.
  launchSpacer: {
    flex: 1,
  },
}));
