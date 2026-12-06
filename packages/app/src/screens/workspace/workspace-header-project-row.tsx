import { GitBranch } from "lucide-react-native";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useAppSettings } from "@/hooks/use-settings";
import { HostBadge } from "@/hosts/host-badge";
import { useHostBadges } from "@/hosts/use-host-badges";
import { LabelChips } from "@/labels";
import { useWorkspaceChatTarget } from "@/labels/workspace-chat";
import { useTargetLabelIds } from "@/labels/store";

/**
 * Which project the workspace belongs to, and which machine it runs on.
 *
 * Compact gets both, on their own line under the workspace name: this header is the only thing on
 * screen that says where the workspace lives, because the sidebar that normally carries the host
 * badge is closed. It still follows the host's own badge setting, so a purely local setup stays
 * quiet. A project name that only repeats the workspace name is dropped on wide, where the two sit
 * side by side, and kept on compact, where the line exists for the host anyway.
 */
const ThemedGitBranch = withUnistyles(GitBranch);
const branchIconMapping = (theme: { colors: { foregroundMuted: string } }) => ({
  color: theme.colors.foregroundMuted,
});

function isSingleChip(input: {
  isCompact: boolean;
  branch: string | null;
  hasHostBadge: boolean;
  hasLabels: boolean;
}) {
  return !input.isCompact && Boolean(input.branch) && !input.hasHostBadge && !input.hasLabels;
}

export function WorkspaceHeaderProjectRow({
  subtitle,
  isSubtitleDistinct,
  branch,
  serverId,
  workspaceId,
}: {
  subtitle: string;
  isSubtitleDistinct: boolean;
  /** The checked-out branch, shown as a chip next to the project. */
  branch: string | null;
  serverId: string;
  workspaceId: string;
}) {
  const isCompact = useIsCompactFormFactor();
  const { settings } = useAppSettings();
  const effectiveBranch = settings.workspaceMode === "research" ? null : branch;
  // The header names the workspace's chat, so it shows that chat's labels.
  const labelTarget = useWorkspaceChatTarget(serverId, workspaceId);
  const hasLabels = useTargetLabelIds(serverId, labelTarget).length > 0;
  const hostBadge = useHostBadges({ enabled: isCompact }).get(serverId) ?? null;
  const showProject = isSubtitleDistinct || isCompact;
  if (!showProject && !hostBadge && !effectiveBranch && !hasLabels) {
    return null;
  }
  if (
    isSingleChip({
      isCompact,
      branch: effectiveBranch,
      hasHostBadge: hostBadge !== null,
      hasLabels,
    })
  ) {
    // One chip, as in the mock: "billing-api / main" with the branch glyph.
    return (
      <View style={styles.crumbChip} testID="workspace-header-branch">
        <ThemedGitBranch size={12} uniProps={branchIconMapping} />
        <Text style={styles.branchText} numberOfLines={1}>
          {showProject ? `${subtitle} / ${effectiveBranch}` : effectiveBranch}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.row}>
      {showProject ? (
        <Text
          testID="workspace-header-subtitle"
          style={hostBadge ? styles.projectBesideHost : styles.project}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      ) : null}
      {showProject && effectiveBranch ? <Text style={styles.separator}>·</Text> : null}
      {effectiveBranch ? (
        <View style={styles.branch} testID="workspace-header-branch">
          <ThemedGitBranch size={12} uniProps={branchIconMapping} />
          <Text style={styles.branchText} numberOfLines={1}>
            {effectiveBranch}
          </Text>
        </View>
      ) : null}
      {(showProject || effectiveBranch) && hostBadge ? (
        <Text style={styles.separator}>·</Text>
      ) : null}
      {hostBadge ? <HostBadge badge={hostBadge} /> : null}
      {hasLabels ? <LabelChips serverId={serverId} target={labelTarget} /> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // The compact header stretches this row to its available title width. Within that width,
  // HostBadge yields its label first while retaining its fixed icon. Beside a host the project
  // does not shrink below its cap: even a weighted shrink takes a subpixel off it, which is enough
  // for the browser to ellipsize a short name ("re…" for "repo").
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    minWidth: 0,
    flexShrink: 1,
  },
  project: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 1,
    minWidth: 0,
  },
  projectBesideHost: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 0,
    maxWidth: "60%",
  },
  branch: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    // The branch outranks the host: the host badge gives way first (see HostBadge).
    flexShrink: 0,
    maxWidth: "45%",
    minWidth: 0,
  },
  branchText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 1,
    minWidth: 0,
  },
  crumbChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minWidth: 0,
    flexShrink: 1,
  },
  separator: {
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 0,
  },
}));
