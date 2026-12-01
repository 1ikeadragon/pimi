import {
  ArrowLeft,
  Compass,
  GitBranch,
  MessageSquare,
  Pause,
  Play,
  Square,
  Trash2,
} from "lucide-react-native";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { GoalIteration, GoalIterationPhase, GoalState } from "@pimi/protocol/goal/types";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Modal } from "@/components/ui/modal";
import { PressHighlight } from "@/components/ui/press-highlight";
import { StatusBadge, type StatusBadgeVariant } from "@/components/ui/status-badge";
import { Switch } from "@/components/ui/switch";
import { EditingTextInput } from "@/components/ui/text-input";
import { useToast } from "@/contexts/toast-context";
import {
  criterionStatusLabel,
  criterionStatusVariant,
  formatGoalDuration,
  formatShortTime,
  goalStatusLabel,
  goalStatusVariant,
} from "@/goals/goal-status";
import { useGoalDetail, useGoalMutations } from "@/goals/use-goals";
import { usePanelStore } from "@/stores/panel-store";
import { toErrorMessage } from "@/utils/error-messages";
import { navigateToAgent } from "@/utils/navigate-to-agent";

export interface GoalDetailViewProps {
  serverId: string;
  goalId: string;
  onBack: () => void;
}

function iterationPhaseVariant(phase: GoalIterationPhase): StatusBadgeVariant {
  if (phase === "failed") return "error";
  if (phase === "done") return "success";
  if (phase === "stopped") return "muted";
  return "warning";
}

function IterationCard({
  iteration,
  serverId,
}: {
  iteration: GoalIteration;
  serverId: string;
}): ReactElement {
  const handleOpenWorker = useCallback(() => {
    if (!iteration.workerAgentId) return;
    usePanelStore.getState().showMobileAgent();
    navigateToAgent({ serverId, agentId: iteration.workerAgentId });
  }, [iteration.workerAgentId, serverId]);

  const handleOpenVerifier = useCallback(() => {
    if (!iteration.verifierAgentId) return;
    usePanelStore.getState().showMobileAgent();
    navigateToAgent({ serverId, agentId: iteration.verifierAgentId });
  }, [iteration.verifierAgentId, serverId]);

  return (
    <View style={styles.iterCard}>
      <View style={styles.iterHeader}>
        <Text style={styles.iterTitle}>Iteration #{iteration.index}</Text>
        <View style={styles.rowGap}>
          <Text style={styles.metaText}>{formatShortTime(iteration.startedAt)}</Text>
          <StatusBadge
            label={iteration.phase}
            variant={iterationPhaseVariant(iteration.phase)}
            size="xs"
          />
        </View>
      </View>

      <View style={styles.rowWrap}>
        {iteration.workerAgentId ? (
          <Button variant="ghost" size="xs" leftIcon={MessageSquare} onPress={handleOpenWorker}>
            Worker chat
          </Button>
        ) : null}
        {iteration.verifierAgentId ? (
          <Button variant="ghost" size="xs" leftIcon={MessageSquare} onPress={handleOpenVerifier}>
            Verifier chat
          </Button>
        ) : null}
        {iteration.commitSha ? (
          <Text style={styles.monoChip}>{iteration.commitSha.slice(0, 8)}</Text>
        ) : null}
      </View>

      {iteration.checkpoint ? (
        <View style={styles.subBlock}>
          <Text style={styles.bodyText}>{iteration.checkpoint.summary}</Text>
          {iteration.checkpoint.nextStep ? (
            <Text style={styles.metaText}>Next: {iteration.checkpoint.nextStep}</Text>
          ) : null}
        </View>
      ) : null}

      {iteration.commandChecks.length > 0 ? (
        <View style={styles.subBlock}>
          <Text style={styles.subLabel}>Verification commands</Text>
          {iteration.commandChecks.map((check) => (
            <View key={`${iteration.index}:${check.command}`} style={styles.checkRow}>
              <View style={styles.iterHeader}>
                <Text style={styles.monoText}>{check.command}</Text>
                <StatusBadge
                  label={
                    check.passed
                      ? `PASS · ${formatGoalDuration(check.durationMs)}`
                      : `FAIL (${check.exitCode ?? "timeout"})`
                  }
                  variant={check.passed ? "success" : "error"}
                  size="xs"
                />
              </View>
              {!check.passed && check.outputTail ? (
                <Text style={styles.codeBlock}>{check.outputTail}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {iteration.verdict ? (
        <View style={styles.subBlock}>
          <View style={styles.iterHeader}>
            <Text style={styles.subLabel}>Independent Verifier</Text>
            <StatusBadge
              label={iteration.verdict.approved ? "Approved" : "Rejected"}
              variant={iteration.verdict.approved ? "success" : "error"}
              size="xs"
            />
          </View>
          <Text style={styles.bodyText}>{iteration.verdict.summary}</Text>
          {iteration.verdict.blockingIssues.map((issue) => (
            <Text key={issue} style={styles.errorText}>
              • {issue}
            </Text>
          ))}
        </View>
      ) : null}

      {iteration.error ? <Text style={styles.errorText}>{iteration.error}</Text> : null}
    </View>
  );
}

function GoalHeaderActions({
  goal,
  busy,
  onPause,
  onResume,
  onStop,
  onOpenSteer,
  onOpenFinalize,
  onDelete,
}: {
  goal: GoalState;
  busy: boolean;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onOpenSteer: () => void;
  onOpenFinalize: () => void;
  onDelete: () => void;
}): ReactElement {
  const isLive = goal.status === "running" || goal.status === "verifying";
  const canResume =
    goal.status === "paused" ||
    goal.status === "needs_attention" ||
    goal.status === "failed" ||
    goal.status === "stopped";

  return (
    <View style={styles.rowWrap}>
      {isLive ? (
        <>
          <Button variant="secondary" size="sm" leftIcon={Pause} onPress={onPause} disabled={busy}>
            Pause
          </Button>
          <Button
            variant="destructive"
            size="sm"
            leftIcon={Square}
            onPress={onStop}
            disabled={busy}
          >
            Stop
          </Button>
        </>
      ) : null}
      {canResume ? (
        <Button variant="primary" size="sm" leftIcon={Play} onPress={onResume} disabled={busy}>
          Resume
        </Button>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        leftIcon={Compass}
        onPress={onOpenSteer}
        disabled={busy}
      >
        Steer
      </Button>
      {!isLive ? (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={GitBranch}
          onPress={onOpenFinalize}
          disabled={busy}
        >
          Finalize branch
        </Button>
      ) : null}
      <Button variant="ghost" size="sm" leftIcon={Trash2} onPress={onDelete} disabled={busy}>
        Delete
      </Button>
    </View>
  );
}

export function GoalDetailView({ serverId, goalId, onBack }: GoalDetailViewProps): ReactElement {
  const toast = useToast();
  const { goal, isLoading, isError, refetch } = useGoalDetail(serverId, goalId);
  const { pauseGoal, resumeGoal, stopGoal, steerGoal, finalizeGoal, deleteGoal } =
    useGoalMutations();

  const [busy, setBusy] = useState(false);
  const [steerOpen, setSteerOpen] = useState(false);
  const [steerNote, setSteerNote] = useState("");
  const [steerAddCriteria, setSteerAddCriteria] = useState("");
  const [steerResume, setSteerResume] = useState(true);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [branchInput, setBranchInput] = useState("");

  const runAction = useCallback(
    async (fn: () => Promise<unknown>, successMessage?: string) => {
      setBusy(true);
      try {
        await fn();
        if (successMessage) toast.show(successMessage);
      } catch (error) {
        toast.error(toErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );

  const handlePause = useCallback(() => {
    void runAction(() => pauseGoal(serverId, goalId), "Pause requested");
  }, [goalId, pauseGoal, runAction, serverId]);

  const handleResume = useCallback(() => {
    void runAction(() => resumeGoal(serverId, goalId), "Goal resumed");
  }, [goalId, resumeGoal, runAction, serverId]);

  const handleStop = useCallback(() => {
    void runAction(() => stopGoal(serverId, goalId), "Goal stopped");
  }, [goalId, runAction, serverId, stopGoal]);

  const handleOpenSteer = useCallback(() => {
    setSteerOpen(true);
  }, []);

  const handleCloseSteer = useCallback(() => {
    setSteerOpen(false);
  }, []);

  const handleOpenFinalize = useCallback(() => {
    setBranchInput(goal?.finalization?.branch ?? goal?.config.branchName ?? "");
    setFinalizeOpen(true);
  }, [goal?.config.branchName, goal?.finalization?.branch]);

  const handleCloseFinalize = useCallback(() => {
    setFinalizeOpen(false);
  }, []);

  const handleRetry = useCallback(() => {
    void refetch();
  }, [refetch]);

  const handleSteerSubmit = useCallback(() => {
    const added = steerAddCriteria
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (!steerNote.trim() && added.length === 0) {
      toast.error("Enter a steering note or new criteria");
      return;
    }
    void runAction(async () => {
      await steerGoal(serverId, goalId, {
        note: steerNote.trim() || undefined,
        addCriteria: added.length > 0 ? added : undefined,
        resume: steerResume,
      });
      setSteerNote("");
      setSteerAddCriteria("");
      setSteerOpen(false);
    }, "Steering applied");
  }, [goalId, runAction, serverId, steerAddCriteria, steerGoal, steerNote, steerResume, toast]);

  const handleFinalizeSubmit = useCallback(() => {
    void runAction(async () => {
      const updated = await finalizeGoal(serverId, goalId, branchInput.trim() || undefined);
      setFinalizeOpen(false);
      if (updated.finalization) {
        toast.show(`Finalized branch ${updated.finalization.branch}`);
      }
    });
  }, [branchInput, finalizeGoal, goalId, runAction, serverId, toast]);

  const handleDelete = useCallback(() => {
    void runAction(async () => {
      await deleteGoal(serverId, goalId);
      onBack();
    }, "Goal deleted");
  }, [deleteGoal, goalId, onBack, runAction, serverId]);

  const reversedIterations = useMemo(() => (goal ? goal.iterations.toReversed() : []), [goal]);

  if (isLoading && !goal) {
    return (
      <View style={styles.centered}>
        <LoadingSpinner size="large" color={styles.spinner.color} />
      </View>
    );
  }

  if (isError || !goal) {
    return (
      <View style={styles.centered}>
        <Text style={styles.bodyText}>Could not load goal details.</Text>
        <View style={styles.rowGap}>
          <Button variant="ghost" onPress={onBack}>
            Back
          </Button>
          <Button variant="secondary" onPress={handleRetry}>
            Retry
          </Button>
        </View>
      </View>
    );
  }

  const verifiedCount = goal.criteria.filter((c) => c.status === "verified").length;
  const pendingSteering = goal.steering.filter((n) => n.consumedAtIteration === undefined);
  const branchBadge = goal.finalization?.branch
    ? `Branch: ${goal.finalization.branch}`
    : goal.config.branchName;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.topRow}>
        <Button variant="ghost" size="sm" leftIcon={ArrowLeft} onPress={onBack}>
          Back to Goals
        </Button>
      </View>

      <View style={styles.card}>
        <View style={styles.iterHeader}>
          <View style={styles.flex1}>
            <Text style={styles.title}>{goal.title}</Text>
            <Text style={styles.monoText}>{goal.workDir}</Text>
          </View>
          <StatusBadge
            label={goalStatusLabel(goal.status)}
            variant={goalStatusVariant(goal.status)}
          />
        </View>

        <View style={styles.rowWrap}>
          <Text style={styles.metaText}>
            Iterations: {goal.iterations.length}/{goal.config.maxIterations}
          </Text>
          {goal.criteria.length > 0 ? (
            <Text style={styles.metaText}>
              Criteria: {verifiedCount}/{goal.criteria.length} verified
            </Text>
          ) : null}
          <Text style={styles.metaText}>Mode: {goal.config.workspaceMode}</Text>
          {branchBadge ? <Text style={styles.monoChip}>{branchBadge}</Text> : null}
        </View>

        {goal.statusReason ? (
          <View style={styles.banner}>
            <Text style={styles.bodyText}>{goal.statusReason}</Text>
          </View>
        ) : null}

        <GoalHeaderActions
          goal={goal}
          busy={busy}
          onPause={handlePause}
          onResume={handleResume}
          onStop={handleStop}
          onOpenSteer={handleOpenSteer}
          onOpenFinalize={handleOpenFinalize}
          onDelete={handleDelete}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Objective</Text>
        <Text style={styles.bodyText}>{goal.config.objective}</Text>
        {goal.config.verifyCommands.length > 0 ? (
          <View style={styles.subBlock}>
            <Text style={styles.subLabel}>Verification Commands</Text>
            {goal.config.verifyCommands.map((cmd) => (
              <Text key={cmd} style={styles.monoText}>
                $ {cmd}
              </Text>
            ))}
          </View>
        ) : null}
      </View>

      {goal.criteria.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Acceptance Criteria</Text>
          {goal.criteria.map((criterion) => (
            <View key={criterion.id} style={styles.criterionRow}>
              <View style={styles.iterHeader}>
                <Text style={[styles.bodyText, styles.flex1]}>{criterion.text}</Text>
                <StatusBadge
                  label={criterionStatusLabel(criterion.status)}
                  variant={criterionStatusVariant(criterion.status)}
                  size="xs"
                />
              </View>
              {criterion.note ? <Text style={styles.metaText}>{criterion.note}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}

      {pendingSteering.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Queued Steering Notes</Text>
          {pendingSteering.map((note) => (
            <Text key={note.id} style={styles.bodyText}>
              • {note.text}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.sectionList}>
        <Text style={styles.sectionTitle}>Iterations ({goal.iterations.length})</Text>
        {reversedIterations.length === 0 ? (
          <Text style={styles.metaText}>Waiting for iteration #1 to start...</Text>
        ) : (
          reversedIterations.map((iteration) => (
            <IterationCard key={iteration.index} iteration={iteration} serverId={serverId} />
          ))
        )}
      </View>

      <Modal visible={steerOpen} transparent animationType="fade" onRequestClose={handleCloseSteer}>
        <View style={styles.modalBackdrop}>
          <PressHighlight
            style={modalBackdropDismissStyle}
            onPress={handleCloseSteer}
            accessibilityLabel="Close dialog"
          />
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Steer Goal</Text>
            <EditingTextInput
              initialValue=""
              onChangeText={setSteerNote}
              placeholder="Guidance for the next worker iteration..."
              placeholderTextColor={styles.placeholder.color}
              multiline
              style={[styles.input, styles.textarea]}
            />
            <EditingTextInput
              initialValue=""
              onChangeText={setSteerAddCriteria}
              placeholder="Add acceptance criteria (optional, one per line)"
              placeholderTextColor={styles.placeholder.color}
              multiline
              style={[styles.input, styles.textarea]}
            />
            <View style={styles.iterHeader}>
              <Text style={styles.bodyText}>Resume if paused / needs attention</Text>
              <Switch value={steerResume} onValueChange={setSteerResume} />
            </View>
            <View style={styles.modalActions}>
              <Button variant="ghost" onPress={handleCloseSteer}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} onPress={handleSteerSubmit}>
                Apply Steering
              </Button>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={finalizeOpen}
        transparent
        animationType="fade"
        onRequestClose={handleCloseFinalize}
      >
        <View style={styles.modalBackdrop}>
          <PressHighlight
            style={modalBackdropDismissStyle}
            onPress={handleCloseFinalize}
            accessibilityLabel="Close dialog"
          />
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Finalize Goal Branch</Text>
            <Text style={styles.metaText}>
              Creates or updates a git branch in the repository pointing at the goal&apos;s verified
              HEAD commit.
            </Text>
            <EditingTextInput
              initialValue={branchInput}
              onChangeText={setBranchInput}
              placeholder="goal/branch-name"
              placeholderTextColor={styles.placeholder.color}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, styles.monoText]}
            />
            <View style={styles.modalActions}>
              <Button variant="ghost" onPress={handleCloseFinalize}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy} onPress={handleFinalizeSubmit}>
                Finalize
              </Button>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

function modalBackdropDismissStyle() {
  return styles.modalBackdropDismiss;
}

const styles = StyleSheet.create((theme) => ({
  scroll: { flex: 1 },
  content: {
    padding: { xs: theme.spacing[3], md: theme.spacing[6] },
    gap: theme.spacing[4],
    maxWidth: 960,
    width: "100%",
    alignSelf: "center",
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[6],
  },
  spinner: { color: theme.colors.foregroundMuted },
  topRow: { flexDirection: "row", alignItems: "center" },
  card: {
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  iterCard: {
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[2],
  },
  iterHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
  },
  iterTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
  },
  sectionTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
  },
  sectionList: { gap: theme.spacing[3] },
  subBlock: { gap: theme.spacing[1.5] },
  subLabel: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.semibold,
    textTransform: "uppercase",
  },
  bodyText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    lineHeight: 20,
  },
  metaText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  monoText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.code,
    fontFamily: theme.fontFamily.mono,
  },
  monoChip: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.code,
    fontFamily: theme.fontFamily.mono,
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
  },
  errorText: {
    color: theme.colors.palette.red[300],
    fontSize: theme.fontSize.sm,
    lineHeight: 18,
  },
  banner: {
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing[3],
  },
  criterionRow: {
    gap: theme.spacing[1],
    paddingVertical: theme.spacing[1.5],
    borderBottomWidth: theme.borderWidth[1],
    borderBottomColor: theme.colors.border,
  },
  checkRow: { gap: theme.spacing[1] },
  codeBlock: {
    backgroundColor: theme.colors.surface2,
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.md,
  },
  rowGap: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  rowWrap: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: theme.spacing[2] },
  flex1: { flex: 1 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: theme.spacing[4],
  },
  modalBackdropDismiss: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalCard: {
    width: "100%",
    maxWidth: 520,
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
    paddingTop: theme.spacing[1],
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
  textarea: { minHeight: 76, textAlignVertical: "top" },
  placeholder: { color: theme.colors.foregroundMuted },
}));
