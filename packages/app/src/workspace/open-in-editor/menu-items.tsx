import { useCallback, useMemo } from "react";
import { withUnistyles } from "react-native-unistyles";
import { Check } from "lucide-react-native";
import { useTranslation } from "@/i18n/use-translation";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { EditorTargetIcon } from "@/components/icons/editor-target-icon";
import { useToast } from "@/contexts/toast-context";
import { useIsLocalDaemon } from "@/hooks/use-is-local-daemon";
import { resolvePreferredEditorId, usePreferredEditor } from "@/hooks/use-preferred-editor";
import { openDesktopTarget, useDesktopOpenTargets } from "@/workspace/desktop-open-targets";
import {
  planWorkspaceOpenTargets,
  type PlannedDesktopOpenTarget,
} from "@/workspace/open-in-editor/planner";
import type { Theme } from "@/styles/theme";

const ThemedEditorTargetIcon = withUnistyles(EditorTargetIcon);
const ThemedCheck = withUnistyles(Check);
const mutedColorMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const PREFERRED_MARK = <ThemedCheck size={16} uniProps={mutedColorMapping} />;

interface OpenInEditorMenuItemsProps {
  serverId: string;
  cwd: string;
  projectId: string | null;
}

/**
 * "Open in VS Code", "Open in Zed", … rows for the workspace ⋯ menu. Opening one also makes it the
 * project's default editor, which file links and the explorer use. Renders nothing off the desktop
 * app or for a remote host, where there is nothing local to open.
 */
export function OpenInEditorMenuItems({ serverId, cwd, projectId }: OpenInEditorMenuItemsProps) {
  const isLocalExecution = useIsLocalDaemon(serverId);
  const { preferredEditorId, updatePreferredEditor } = usePreferredEditor({ serverId, projectId });
  const { targets, isAvailable } = useDesktopOpenTargets({ isLocalExecution, workspacePath: cwd });
  const planned = useMemo(
    () =>
      planWorkspaceOpenTargets({
        workspaceDirectory: cwd,
        desktopTargets: targets,
        canUseDesktopBridge: isAvailable,
        isLocalExecution,
      }).filter((target) => target.source === "desktop"),
    [cwd, targets, isAvailable, isLocalExecution],
  );
  const preferredId = resolvePreferredEditorId(
    planned.map((target) => target.id),
    preferredEditorId,
  );
  return (
    <>
      {planned.map((target) => (
        <OpenInEditorMenuItem
          key={target.id}
          target={target}
          isPreferred={target.id === preferredId}
          onPrefer={updatePreferredEditor}
        />
      ))}
    </>
  );
}

function OpenInEditorMenuItem({
  target,
  isPreferred,
  onPrefer,
}: {
  target: PlannedDesktopOpenTarget;
  isPreferred: boolean;
  onPrefer: (editorId: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const leading = useMemo(
    () => <ThemedEditorTargetIcon icon={target.icon} size={16} uniProps={mutedColorMapping} />,
    [target.icon],
  );
  const handleSelect = useCallback(() => {
    void openDesktopTarget(target.openInput).catch((error: unknown) => {
      toast.error(
        error instanceof Error ? error.message : t("workspace.git.openInEditor.failedOpen"),
      );
    });
    if (!isPreferred) {
      void onPrefer(target.id).catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : t("common.errors.unableToSave"));
      });
    }
  }, [target, isPreferred, onPrefer, toast, t]);
  return (
    <DropdownMenuItem
      testID={`workspace-open-in-editor-item-${target.id}`}
      leading={leading}
      trailing={isPreferred ? PREFERRED_MARK : undefined}
      onSelect={handleSelect}
    >
      {t("workspace.git.openInEditor.openIn", { target: target.label })}
    </DropdownMenuItem>
  );
}
