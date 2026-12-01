import { Play, Target, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { PressHighlight } from "@/components/ui/press-highlight";
import { EditingTextInput, type EditingTextInputHandle } from "@/components/ui/text-input";
import { useToast } from "@/contexts/toast-context";
import { useGoalMutations } from "@/goals/use-goals";
import type { Theme } from "@/styles/theme";
import { toErrorMessage } from "@/utils/error-messages";

const ThemedTarget = withUnistyles(Target);
const ThemedClose = withUnistyles(X);
const primaryIconMapping = (theme: Theme) => ({ color: theme.colors.foreground });
const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

function closeButtonStyle() {
  return styles.closeButton;
}

function backdropDismissStyle() {
  return styles.backdropDismiss;
}

function basenameOf(cwd: string): string {
  const parts = cwd.replace(/\/+$/, "").split(/[/\\]/);
  return parts[parts.length - 1] || cwd;
}

export interface GoalQuickModalProps {
  visible: boolean;
  serverId: string;
  cwd: string;
  agentSpec?: string;
  initialObjective?: string;
  onClose: () => void;
  onCreated?: (goalId: string) => void;
}

export function GoalQuickModal({
  visible,
  serverId,
  cwd,
  agentSpec,
  initialObjective = "",
  onClose,
  onCreated,
}: GoalQuickModalProps): ReactElement {
  const toast = useToast();
  const { createGoal } = useGoalMutations();

  const objectiveRef = useRef<EditingTextInputHandle>(null);
  const notesRef = useRef<EditingTextInputHandle>(null);
  const [objective, setObjective] = useState(initialObjective);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setObjective(initialObjective);
    setNotes("");
    objectiveRef.current?.replaceText(initialObjective);
    notesRef.current?.replaceText("");
  }, [initialObjective, visible]);

  const handleStart = useCallback(async () => {
    const trimmed = objective.trim();
    if (!trimmed) {
      toast.error("Describe what you want the goal to accomplish");
      return;
    }
    if (!cwd.trim()) {
      toast.error("Open a project or workspace first");
      return;
    }
    setSubmitting(true);
    try {
      const goal = await createGoal(serverId, {
        objective: trimmed,
        cwd: cwd.trim(),
        contextNotes: notes.trim() || undefined,
        workerAgent: agentSpec || undefined,
        verifierAgent: agentSpec || undefined,
        workspaceMode: "worktree",
        independentVerifier: true,
      });
      toast.show(`Goal started: ${goal.title}`);
      onClose();
      onCreated?.(goal.id);
    } catch (error) {
      toast.error(toErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }, [agentSpec, createGoal, cwd, notes, objective, onClose, onCreated, serverId, toast]);

  const handleStartPress = useCallback(() => {
    void handleStart();
  }, [handleStart]);

  const contextSummary = [
    cwd ? basenameOf(cwd) : null,
    agentSpec || "default agent",
    "auto-checks & verifier",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <PressHighlight
          style={backdropDismissStyle}
          onPress={onClose}
          accessibilityLabel="Close dialog"
        />
        <View style={styles.card} testID="goal-quick-modal">
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <View style={styles.iconBadge}>
                <ThemedTarget size={16} uniProps={primaryIconMapping} />
              </View>
              <Text style={styles.title}>Goal Mode</Text>
            </View>
            <PressHighlight
              onPress={onClose}
              style={closeButtonStyle}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <ThemedClose size={16} uniProps={mutedIconMapping} />
            </PressHighlight>
          </View>

          <Text style={styles.subtitle}>
            Say what you want done in plain English. Pimi automatically picks checks, verifies
            independently, and keeps iterating until it passes.
          </Text>

          <View style={styles.field}>
            <Text style={styles.label}>Goal</Text>
            <EditingTextInput
              ref={objectiveRef}
              initialValue={initialObjective}
              onChangeText={setObjective}
              placeholder="e.g. Migrate auth refresh to PKCE and keep all tests green"
              placeholderTextColor={styles.placeholder.color}
              multiline
              autoFocus
              style={[styles.input, styles.objectiveInput]}
              testID="goal-quick-objective"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Extra notes (optional)</Text>
            <EditingTextInput
              ref={notesRef}
              initialValue=""
              onChangeText={setNotes}
              placeholder="Constraints, preferences, or plain-English instructions (e.g. use pytest, keep PR small, ask me before schema changes)"
              placeholderTextColor={styles.placeholder.color}
              multiline
              style={[styles.input, styles.notesInput]}
              testID="goal-quick-notes"
            />
          </View>

          <View style={styles.footer}>
            <Text style={styles.contextText} numberOfLines={1}>
              {contextSummary}
            </Text>
            <View style={styles.actions}>
              <Button variant="ghost" size="sm" onPress={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={Play}
                loading={submitting}
                onPress={handleStartPress}
                testID="goal-quick-submit"
              >
                Start Goal
              </Button>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create((theme) => ({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: theme.spacing[4],
  },
  backdropDismiss: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  card: {
    width: "100%",
    maxWidth: 480,
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  iconBadge: {
    width: 28,
    height: 28,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
  },
  closeButton: {
    padding: theme.spacing[1],
    borderRadius: theme.borderRadius.sm,
  },
  subtitle: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: 19,
  },
  field: { gap: theme.spacing[1.5] },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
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
  objectiveInput: { minHeight: 78, textAlignVertical: "top" },
  notesInput: { minHeight: 62, textAlignVertical: "top" },
  placeholder: { color: theme.colors.foregroundMuted },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
    paddingTop: theme.spacing[1],
    flexWrap: "wrap",
  },
  contextText: {
    flex: 1,
    minWidth: 140,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
}));
