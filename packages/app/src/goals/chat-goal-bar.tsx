import { Compass, ExternalLink, Pause, Play, Target } from "lucide-react-native";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { EditingTextInput } from "@/components/ui/text-input";
import { useToast } from "@/contexts/toast-context";
import { goalStatusLabel, goalStatusVariant, isActiveGoalStatus } from "@/goals/goal-status";
import { useGoalMutations, useGoals } from "@/goals/use-goals";
import { pushPimiGoal } from "@/navigation/pimi-goals";
import type { Theme } from "@/styles/theme";
import { toErrorMessage } from "@/utils/error-messages";

const ThemedTarget = withUnistyles(Target);
const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

export interface ChatGoalBarProps {
  serverId: string;
  cwd: string | undefined;
}

function normalizePath(value: string | undefined): string {
  return (value ?? "").replace(/\/+$/, "");
}

export function ChatGoalBar({ serverId, cwd }: ChatGoalBarProps): ReactElement | null {
  const toast = useToast();
  const { goals } = useGoals();
  const { pauseGoal, resumeGoal, steerGoal } = useGoalMutations();

  const [steerOpen, setSteerOpen] = useState(false);
  const [steerText, setSteerText] = useState("");
  const [busy, setBusy] = useState(false);

  const activeGoal = useMemo(() => {
    const normalizedCwd = normalizePath(cwd);
    if (!normalizedCwd) return null;
    const matching = goals.filter(
      (goal) =>
        goal.serverId === serverId &&
        (normalizePath(goal.cwd) === normalizedCwd ||
          normalizePath(goal.workDir) === normalizedCwd),
    );
    return matching.find((goal) => isActiveGoalStatus(goal.status)) ?? null;
  }, [cwd, goals, serverId]);

  const handleOpenDetail = useCallback(() => {
    if (!activeGoal) return;
    pushPimiGoal(activeGoal.serverId, activeGoal.id);
  }, [activeGoal]);

  const handleTogglePause = useCallback(() => {
    if (!activeGoal) return;
    const isLive = activeGoal.status === "running" || activeGoal.status === "verifying";
    setBusy(true);
    const op = isLive
      ? pauseGoal(activeGoal.serverId, activeGoal.id)
      : resumeGoal(activeGoal.serverId, activeGoal.id);
    void op
      .then(() => {
        toast.show(isLive ? "Goal pausing after current iteration" : "Goal resumed");
        return undefined;
      })
      .catch((error: unknown) => {
        toast.error(toErrorMessage(error));
      })
      .finally(() => {
        setBusy(false);
      });
  }, [activeGoal, pauseGoal, resumeGoal, toast]);

  const handleOpenSteer = useCallback(() => {
    setSteerText("");
    setSteerOpen(true);
  }, []);

  const handleCloseSteer = useCallback(() => {
    setSteerOpen(false);
  }, []);

  const handleApplySteer = useCallback(() => {
    if (!activeGoal) return;
    const note = steerText.trim();
    if (!note) {
      toast.error("Type what you want the goal to change");
      return;
    }
    setBusy(true);
    void steerGoal(activeGoal.serverId, activeGoal.id, { note, resume: true })
      .then(() => {
        setSteerOpen(false);
        setSteerText("");
        toast.show("Steering sent to goal");
        return undefined;
      })
      .catch((error: unknown) => {
        toast.error(toErrorMessage(error));
      })
      .finally(() => {
        setBusy(false);
      });
  }, [activeGoal, steerGoal, steerText, toast]);

  if (!activeGoal) return null;

  const isLive = activeGoal.status === "running" || activeGoal.status === "verifying";
  const progressText =
    activeGoal.totalCriteria > 0
      ? `${activeGoal.verifiedCriteria}/${activeGoal.totalCriteria} · #${activeGoal.iterationCount}/${activeGoal.maxIterations}`
      : `#${activeGoal.iterationCount}/${activeGoal.maxIterations}`;

  return (
    <View style={styles.wrapper} testID="chat-goal-bar">
      <View style={styles.bar}>
        <View style={styles.left}>
          <View style={styles.iconSlot}>
            <ThemedTarget size={15} uniProps={mutedIconMapping} />
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {activeGoal.title}
          </Text>
          <StatusBadge
            label={goalStatusLabel(activeGoal.status)}
            variant={goalStatusVariant(activeGoal.status)}
            size="xs"
          />
          <Text style={styles.meta} numberOfLines={1}>
            {progressText}
          </Text>
        </View>
        <View style={styles.actions}>
          <Button
            variant="ghost"
            size="xs"
            leftIcon={Compass}
            onPress={handleOpenSteer}
            disabled={busy}
          >
            Steer
          </Button>
          <Button
            variant="ghost"
            size="xs"
            leftIcon={isLive ? Pause : Play}
            onPress={handleTogglePause}
            disabled={busy}
          >
            {isLive ? "Pause" : "Resume"}
          </Button>
          <Button variant="ghost" size="xs" leftIcon={ExternalLink} onPress={handleOpenDetail}>
            Details
          </Button>
        </View>
      </View>

      <Modal visible={steerOpen} transparent animationType="fade" onRequestClose={handleCloseSteer}>
        <View style={styles.backdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Steer Goal</Text>
            <Text style={styles.modalSubtitle}>
              Give instructions in plain English — the agent will adjust criteria, checks, or
              approach automatically.
            </Text>
            <EditingTextInput
              initialValue=""
              onChangeText={setSteerText}
              placeholder="e.g. Focus on latency first, run pytest -k auth instead of the full suite"
              placeholderTextColor={styles.placeholder.color}
              multiline
              autoFocus
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Button variant="ghost" size="sm" onPress={handleCloseSteer}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" loading={busy} onPress={handleApplySteer}>
                Send
              </Button>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  wrapper: {
    paddingHorizontal: theme.spacing[3],
    paddingBottom: theme.spacing[1.5],
  },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1.5],
    flexWrap: "wrap",
  },
  left: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flex: 1,
    minWidth: 200,
  },
  iconSlot: {
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    flexShrink: 1,
  },
  meta: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    flexShrink: 0,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: theme.spacing[4],
  },
  modalCard: {
    width: "100%",
    maxWidth: 460,
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  modalTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
  },
  modalSubtitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: 19,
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
    minHeight: 80,
    textAlignVertical: "top",
  },
  placeholder: { color: theme.colors.foregroundMuted },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
  },
}));
