import { ArrowLeft, ChevronDown, ChevronRight, Play } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState, type ReactElement } from "react";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { GoalWorkspaceMode } from "@pimi/protocol/goal/types";
import { Button } from "@/components/ui/button";
import { PressHighlight } from "@/components/ui/press-highlight";
import { Switch } from "@/components/ui/switch";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import { useToast } from "@/contexts/toast-context";
import { useGoalMutations } from "@/goals/use-goals";
import { pushPimiGoal } from "@/navigation/pimi-goals";
import { useSessionStore } from "@/stores/session-store";
import type { Theme } from "@/styles/theme";
import { toErrorMessage } from "@/utils/error-messages";

const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedChevronRight = withUnistyles(ChevronRight);
const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

export interface GoalNewFormProps {
  hosts: ReadonlyArray<{ serverId: string; label: string }>;
  defaultServerId: string;
  initialObjective?: string;
  initialCwd?: string;
  initialAgent?: string;
  onCancel: () => void;
}

function splitLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);
}

function parsePositiveInt(raw: string, fallback: number): number {
  const num = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function chipStyle() {
  return styles.chip;
}

function chipActiveStyle() {
  return [styles.chip, styles.chipActive];
}

function advancedToggleStyle() {
  return styles.advancedToggle;
}

function SelectChip({
  value,
  label,
  active,
  onSelect,
}: {
  value: string;
  label: string;
  active: boolean;
  onSelect: (value: string) => void;
}): ReactElement {
  const handlePress = useCallback(() => {
    onSelect(value);
  }, [onSelect, value]);

  return (
    <PressHighlight
      onPress={handlePress}
      style={active ? chipActiveStyle : chipStyle}
      accessibilityRole="button"
    >
      <Text style={active ? styles.chipTextActive : styles.chipText}>{label}</Text>
    </PressHighlight>
  );
}

const WORKSPACE_MODES: ReadonlyArray<{ value: GoalWorkspaceMode; label: string }> = [
  { value: "worktree", label: "Worktree (isolated branch)" },
  { value: "local", label: "Local (in-place)" },
];

export function GoalNewForm({
  hosts,
  defaultServerId,
  initialObjective = "",
  initialCwd = "",
  initialAgent = "",
  onCancel,
}: GoalNewFormProps): ReactElement {
  const toast = useToast();
  const { createGoal } = useGoalMutations();

  const [serverId, setServerId] = useState(defaultServerId);
  const effectiveServerId = serverId || defaultServerId || hosts[0]?.serverId || "";

  const sessionProjects = useSessionStore((state) => {
    const session = effectiveServerId ? state.sessions[effectiveServerId] : undefined;
    return session?.projects;
  });

  const projectSuggestions = useMemo(() => {
    if (!sessionProjects) return [];
    const seen = new Set<string>();
    const out: Array<{ label: string; cwd: string }> = [];
    for (const [, project] of sessionProjects) {
      const root = project.projectRootPath;
      if (!root || seen.has(root)) continue;
      seen.add(root);
      out.push({
        label: project.projectCustomName || project.projectDisplayName || root,
        cwd: root,
      });
    }
    return out.slice(0, 8);
  }, [sessionProjects]);

  const initialDir = initialCwd || projectSuggestions[0]?.cwd || "";
  const cwdInputRef = useRef<EditingTextInputHandle>(null);

  const [objective, setObjective] = useState(initialObjective);
  const [contextNotes, setContextNotes] = useState("");
  const [cwd, setCwd] = useState(initialDir);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [title, setTitle] = useState("");
  const [criteriaText, setCriteriaText] = useState("");
  const [verifyCommandsText, setVerifyCommandsText] = useState("");
  const [workspaceMode, setWorkspaceMode] = useState<GoalWorkspaceMode>("worktree");
  const [branchName, setBranchName] = useState("");
  const [workerAgent, setWorkerAgent] = useState(initialAgent);
  const [verifierAgent, setVerifierAgent] = useState(initialAgent);
  const [independentVerifier, setIndependentVerifier] = useState(true);
  const [maxIterations, setMaxIterations] = useState("12");
  const [maxWallClockMin, setMaxWallClockMin] = useState("120");
  const [maxStallIterations, setMaxStallIterations] = useState("3");
  const [submitting, setSubmitting] = useState(false);

  const handleToggleAdvanced = useCallback(() => {
    setShowAdvanced((prev) => !prev);
  }, []);

  const handleSelectProject = useCallback((nextCwd: string) => {
    setCwd(nextCwd);
    cwdInputRef.current?.replaceText(nextCwd);
  }, []);

  const handleSelectMode = useCallback((mode: string) => {
    if (mode === "worktree" || mode === "local") {
      setWorkspaceMode(mode);
    }
  }, []);

  const handleSubmit = useCallback(async () => {
    if (!effectiveServerId) {
      toast.error("No online host available");
      return;
    }
    if (!objective.trim()) {
      toast.error("Describe the goal you want achieved");
      return;
    }
    if (!cwd.trim()) {
      toast.error("Choose a project directory");
      return;
    }
    setSubmitting(true);
    try {
      const goal = await createGoal(effectiveServerId, {
        title: title.trim() || undefined,
        objective: objective.trim(),
        cwd: cwd.trim(),
        acceptanceCriteria: splitLines(criteriaText),
        verifyCommands: splitLines(verifyCommandsText),
        workspaceMode,
        branchName: branchName.trim() || undefined,
        workerAgent: workerAgent.trim() || undefined,
        verifierAgent: verifierAgent.trim() || undefined,
        independentVerifier,
        maxIterations: parsePositiveInt(maxIterations, 12),
        maxWallClockMin: parsePositiveInt(maxWallClockMin, 120),
        maxStallIterations: parsePositiveInt(maxStallIterations, 3),
        contextNotes: contextNotes.trim() || undefined,
      });
      toast.show(`Goal started: ${goal.title}`);
      pushPimiGoal(effectiveServerId, goal.id);
    } catch (error) {
      toast.error(toErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }, [
    branchName,
    contextNotes,
    createGoal,
    criteriaText,
    cwd,
    effectiveServerId,
    independentVerifier,
    maxIterations,
    maxStallIterations,
    maxWallClockMin,
    objective,
    title,
    toast,
    verifierAgent,
    verifyCommandsText,
    workerAgent,
    workspaceMode,
  ]);

  const handleSubmitPress = useCallback(() => {
    void handleSubmit();
  }, [handleSubmit]);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.topRow}>
        <Button variant="ghost" size="sm" leftIcon={ArrowLeft} onPress={onCancel}>
          Back to Goals
        </Button>
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>New Goal</Text>
        <Text style={styles.subtitle}>
          Describe what you want done in plain English. Pimi automatically inspects the repo, picks
          checks and acceptance criteria, and verifies independently before finishing.
        </Text>

        {hosts.length > 1 ? (
          <View style={styles.field}>
            <Text style={styles.label}>Host</Text>
            <View style={styles.chipRow}>
              {hosts.map((host) => (
                <SelectChip
                  key={host.serverId}
                  value={host.serverId}
                  label={host.label}
                  active={host.serverId === effectiveServerId}
                  onSelect={setServerId}
                />
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>Goal</Text>
          <EditingTextInput
            initialValue={initialObjective}
            onChangeText={setObjective}
            placeholder="Describe the end state you want achieved..."
            placeholderTextColor={styles.placeholder.color}
            multiline
            autoFocus
            style={[styles.input, styles.textarea]}
            testID="goal-new-objective"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Extra notes or preferences (optional)</Text>
          <EditingTextInput
            initialValue=""
            onChangeText={setContextNotes}
            placeholder="Plain-English rules, e.g. keep PR small, run fast tests, don't touch migrations..."
            placeholderTextColor={styles.placeholder.color}
            multiline
            style={[styles.input, styles.notesArea]}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Project</Text>
          {projectSuggestions.length > 0 ? (
            <View style={styles.chipRow}>
              {projectSuggestions.map((proj) => (
                <SelectChip
                  key={proj.cwd}
                  value={proj.cwd}
                  label={proj.label}
                  active={cwd.trim() === proj.cwd}
                  onSelect={handleSelectProject}
                />
              ))}
            </View>
          ) : null}
          <EditingTextInput
            ref={cwdInputRef}
            initialValue={initialDir}
            onChangeText={setCwd}
            placeholder="/path/to/repo"
            placeholderTextColor={styles.placeholder.color}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, styles.mono]}
            testID="goal-new-cwd"
          />
        </View>

        <PressHighlight
          onPress={handleToggleAdvanced}
          style={advancedToggleStyle}
          accessibilityRole="button"
          testID="goal-new-advanced-toggle"
        >
          {showAdvanced ? (
            <ThemedChevronDown size={15} uniProps={mutedIconMapping} />
          ) : (
            <ThemedChevronRight size={15} uniProps={mutedIconMapping} />
          )}
          <Text style={styles.advancedLabel}>Customize verification, agents &amp; limits</Text>
        </PressHighlight>

        {showAdvanced ? (
          <View style={styles.advancedBody}>
            <View style={styles.field}>
              <Text style={styles.label}>Title (optional)</Text>
              <EditingTextInput
                initialValue=""
                onChangeText={setTitle}
                placeholder="Auto-derived from goal if blank"
                placeholderTextColor={styles.placeholder.color}
                style={styles.input}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>
                Acceptance criteria (optional — agent fills if blank)
              </Text>
              <EditingTextInput
                initialValue=""
                onChangeText={setCriteriaText}
                placeholder={"One criterion per line"}
                placeholderTextColor={styles.placeholder.color}
                multiline
                style={[styles.input, styles.notesArea]}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>
                Verification commands (optional — agent detects if blank)
              </Text>
              <EditingTextInput
                initialValue=""
                onChangeText={setVerifyCommandsText}
                placeholder={"npm test\nnpm run typecheck"}
                placeholderTextColor={styles.placeholder.color}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                style={[styles.input, styles.notesArea, styles.mono]}
              />
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Workspace isolation</Text>
              <View style={styles.chipRow}>
                {WORKSPACE_MODES.map((mode) => (
                  <SelectChip
                    key={mode.value}
                    value={mode.value}
                    label={mode.label}
                    active={workspaceMode === mode.value}
                    onSelect={handleSelectMode}
                  />
                ))}
              </View>
            </View>

            {workspaceMode === "worktree" ? (
              <View style={styles.field}>
                <Text style={styles.label}>Branch name (optional)</Text>
                <EditingTextInput
                  initialValue=""
                  onChangeText={setBranchName}
                  placeholder="goal/my-objective"
                  placeholderTextColor={styles.placeholder.color}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, styles.mono]}
                />
              </View>
            ) : null}

            <View style={styles.twoCol}>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>Worker agent</Text>
                <EditingTextInput
                  initialValue={initialAgent}
                  onChangeText={setWorkerAgent}
                  placeholder="Default"
                  placeholderTextColor={styles.placeholder.color}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, styles.mono]}
                />
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>Verifier agent</Text>
                <EditingTextInput
                  initialValue={initialAgent}
                  onChangeText={setVerifierAgent}
                  placeholder="Same as worker"
                  placeholderTextColor={styles.placeholder.color}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, styles.mono]}
                />
              </View>
            </View>

            <View style={styles.switchRow}>
              <View style={styles.flex1}>
                <Text style={styles.label}>Independent verifier</Text>
                <Text style={styles.hint}>
                  Fresh agent audits the diff before marking the goal achieved.
                </Text>
              </View>
              <Switch value={independentVerifier} onValueChange={setIndependentVerifier} />
            </View>

            <View style={styles.threeCol}>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>Max iterations</Text>
                <EditingTextInput
                  initialValue="12"
                  onChangeText={setMaxIterations}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>Max minutes</Text>
                <EditingTextInput
                  initialValue="120"
                  onChangeText={setMaxWallClockMin}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
              <View style={[styles.field, styles.flex1]}>
                <Text style={styles.label}>Max stalls</Text>
                <EditingTextInput
                  initialValue="3"
                  onChangeText={setMaxStallIterations}
                  keyboardType="number-pad"
                  style={styles.input}
                />
              </View>
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Button variant="ghost" onPress={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            leftIcon={Play}
            loading={submitting}
            onPress={handleSubmitPress}
            testID="goal-new-submit"
          >
            Start Goal
          </Button>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create((theme) => ({
  scroll: { flex: 1 },
  content: {
    padding: { xs: theme.spacing[3], md: theme.spacing[6] },
    gap: theme.spacing[4],
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
  },
  topRow: { flexDirection: "row", alignItems: "center" },
  card: {
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[4],
  },
  heading: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
  },
  subtitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
  field: { gap: theme.spacing[1.5] },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  input: {
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  textarea: { minHeight: 88, textAlignVertical: "top" },
  notesArea: { minHeight: 68, textAlignVertical: "top" },
  mono: { fontFamily: theme.fontFamily.mono },
  placeholder: { color: theme.colors.foregroundMuted },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[1.5] },
  chip: {
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.borderRadius.full,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
  },
  chipActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.surface3,
  },
  chipText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  chipTextActive: { color: theme.colors.foreground },
  advancedToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    paddingVertical: theme.spacing[1],
    borderRadius: theme.borderRadius.md,
  },
  advancedLabel: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  advancedBody: {
    gap: theme.spacing[3],
    paddingTop: theme.spacing[1],
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  twoCol: { flexDirection: "row", gap: theme.spacing[3], flexWrap: "wrap" },
  threeCol: { flexDirection: "row", gap: theme.spacing[3], flexWrap: "wrap" },
  flex1: { flex: 1, minWidth: 160 },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
    paddingVertical: theme.spacing[1],
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
    paddingTop: theme.spacing[1],
  },
}));
