import { useCallback, useRef, type ReactNode } from "react";
import { Text, View } from "react-native";
import { Diff, FileDiff, GitBranch } from "lucide-react-native";
import type { WorkspaceDescriptor } from "@/stores/session-store";
import { useWorkspaceFields } from "@/stores/session-store-hooks";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useTranslation } from "@/i18n/use-translation";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import {
  PaneContentToolbar,
  ToolbarButton,
  paneContentToolbarIconSize,
} from "@/components/ui/pane-content-toolbar";
import { extraMutedIconColorMapping } from "@/components/ui/icon-button-chrome";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { usePaneContext } from "@/panels/pane-context";
import type { Theme } from "@/styles/theme";
import { formatFileSize } from "@/utils/format-file-size";
import { languageLabel } from "./language-label";
import { FileConflictAlert, type FileConflictAlertState } from "./conflict-alert";
import type { FileEditorStatus } from "./editor/model";

const ThemedGitBranch = withUnistyles(GitBranch);
const branchIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundExtraMuted });

/** The footer's left side: the branch and blame in the editor, the file's size and lines otherwise. */
function FooterLeft({
  blame,
  size,
  lineCount,
}: {
  blame?: ReactNode;
  size: number;
  lineCount: number;
}) {
  if (!blame) return <FileStats size={size} lineCount={lineCount} />;
  return (
    <>
      <FooterBranch />
      {blame}
    </>
  );
}

function FileStats({ size, lineCount }: { size: number; lineCount: number }) {
  const { t } = useTranslation();
  return (
    <>
      <Text
        style={styles.whisper}
        numberOfLines={1}
        accessibilityLabel={t("panels.file.editor.fileSize", { size: formatFileSize(size) })}
      >
        {formatFileSize(size)}
      </Text>
      <Text
        style={styles.whisper}
        numberOfLines={1}
        accessibilityLabel={t("panels.file.editor.lines", { count: lineCount })}
      >
        {t("panels.file.editor.lines", { count: lineCount })}
      </Text>
    </>
  );
}

/** The checked-out branch at the footer's left edge, where VS Code's status bar keeps it. */
function FooterBranch() {
  const { serverId, workspaceId } = usePaneContext();
  const branch = useWorkspaceFields(serverId, workspaceId, selectCurrentBranch);
  if (!branch) return null;
  return (
    <View style={styles.branch} testID="file-footer-branch">
      <ThemedGitBranch size={12} strokeWidth={1.75} uniProps={branchIconMapping} />
      <Text style={styles.whisper} numberOfLines={1}>
        {branch}
      </Text>
    </View>
  );
}

function selectCurrentBranch(workspace: WorkspaceDescriptor) {
  return workspace.gitRuntime?.currentBranch?.trim() || null;
}

/** The file's language, as VS Code's status bar names it. */
function FileLanguage({ path }: { path: string | null }) {
  const language = path ? languageLabel(path) : null;
  if (!language) return null;
  return (
    <Text style={styles.whisper} numberOfLines={1} testID="file-language">
      {language}
    </Text>
  );
}

const ThemedSpinner = withUnistyles(LoadingSpinner);
const ThemedFileDiff = withUnistyles(FileDiff);
const ThemedDiff = withUnistyles(Diff);
const spinnerMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

export type TextFileView = "preview" | "source";

/**
 * The text file panel's toolbar: the file's size and lines, the save state, the vim mode and the
 * cursor, the Preview|Source control when the panel has a preview, and a conflict under it.
 */
export function TextFileToolbar({
  size,
  lineCount,
  view,
  onViewChange,
  editorStatus,
  cursor,
  vimMode,
  conflict,
  blame,
  inlineDiff,
  children,
}: {
  size: number;
  lineCount: number;
  view?: TextFileView;
  onViewChange?(view: TextFileView): void;
  editorStatus?: FileEditorStatus;
  cursor?: { line: number; column: number };
  vimMode?: string | null;
  conflict?: FileConflictAlertState | null;
  blame?: ReactNode;
  /** The inline-diff toggle; omitted when the file has no HEAD version to compare against. */
  inlineDiff?: { enabled: boolean; onToggle(): void };
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { target, openPreferredTarget } = usePaneContext();
  const lastDiffRequestId = useRef(0);
  const openCurrentFileDiff = useCallback(() => {
    if (target.kind !== "file") return;
    const focusRequestId = Math.max(Date.now(), lastDiffRequestId.current + 1);
    lastDiffRequestId.current = focusRequestId;
    openPreferredTarget({ kind: "working_diff", focusPath: target.path, focusRequestId }, "diffs");
  }, [openPreferredTarget, target]);
  const views = [
    {
      value: "preview" as const,
      label: t("panels.file.editor.preview"),
      testID: "file-mode-preview",
    },
    { value: "source" as const, label: t("panels.file.editor.source"), testID: "file-mode-source" },
  ];
  const alert = conflict ? <FileConflictAlert state={conflict} /> : null;
  const toolbar = (
    <View style={styles.chrome}>
      <PaneContentToolbar testID="file-panel-bar" style={blame ? styles.footer : undefined}>
        <View style={styles.row}>
          <View style={styles.metadata}>
            <FooterLeft blame={blame} size={size} lineCount={lineCount} />
          </View>
          <View
            style={styles.status}
            accessibilityLabel={
              editorStatus
                ? t("panels.file.editor.editorStatus", { status: editorStatus })
                : undefined
            }
          >
            {editorStatus === "dirty" ? (
              <View
                style={styles.dirtyDot}
                accessibilityLabel={t("panels.file.editor.unsavedChanges")}
              />
            ) : null}
            {editorStatus === "saving" ? (
              <>
                <ThemedSpinner size={14} uniProps={spinnerMapping} />
                <Text style={styles.secondary}>{t("panels.file.editor.saving")}</Text>
              </>
            ) : null}
            {editorStatus === "error" ? (
              <Text style={styles.error}>{t("panels.file.editor.saveFailed")}</Text>
            ) : null}
            {vimMode ? (
              <Text
                style={styles.vim}
                accessibilityLabel={t("panels.file.editor.vimMode", { mode: vimMode })}
              >
                {vimMode}
              </Text>
            ) : null}
            {cursor ? (
              <Text
                style={styles.whisper}
                accessibilityLabel={t("panels.file.editor.cursor", cursor)}
              >
                Ln {cursor.line}, Col {cursor.column}
              </Text>
            ) : null}
            <FileLanguage path={blame && target.kind === "file" ? target.path : null} />
          </View>
          {view && onViewChange ? (
            <SegmentedControl
              size="sm"
              value={view}
              onValueChange={onViewChange}
              testID="file-preview-mode"
              options={views}
            />
          ) : null}
          {inlineDiff ? (
            <ToolbarButton
              label={t(
                inlineDiff.enabled
                  ? "panels.file.editor.hideInlineDiff"
                  : "panels.file.editor.showInlineDiff",
              )}
              selected={inlineDiff.enabled}
              onPress={inlineDiff.onToggle}
              testID="file-toggle-inline-diff"
            >
              <ThemedDiff
                size={paneContentToolbarIconSize(false)}
                strokeWidth={1.5}
                uniProps={extraMutedIconColorMapping}
              />
            </ToolbarButton>
          ) : null}
          {target.kind === "file" ? (
            <ToolbarButton
              label={t("workspace.git.diff.openDiffTab")}
              onPress={openCurrentFileDiff}
              testID="file-open-current-diff"
            >
              <ThemedFileDiff
                size={paneContentToolbarIconSize(false)}
                strokeWidth={1.5}
                uniProps={extraMutedIconColorMapping}
              />
            </ToolbarButton>
          ) : null}
        </View>
      </PaneContentToolbar>
      {!blame && alert}
    </View>
  );
  return (
    <>
      {blame ? alert : toolbar}
      {children}
      {blame ? toolbar : null}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  chrome: {
    flexShrink: 0,
  },
  footer: {
    height: 24,
    paddingHorizontal: 10,
    borderBottomWidth: 0,
    borderTopWidth: 1,
    borderTopColor: theme.colors.borderWindow,
    backgroundColor: theme.colors.surfaceChrome,
  },
  row: {
    height: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[3],
  },
  metadata: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  status: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  secondary: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  branch: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 },
  whisper: { color: theme.colors.foregroundExtraMuted, fontSize: theme.fontSize.sm },
  error: { color: theme.colors.palette.red[300], fontSize: theme.fontSize.sm },
  dirtyDot: {
    width: 6,
    height: 6,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.foregroundExtraMuted,
  },
  vim: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
  },
}));
