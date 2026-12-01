import { Plus, Target } from "lucide-react-native";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { MenuHeader } from "@/components/headers/menu-header";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PressHighlight } from "@/components/ui/press-highlight";
import { StatusBadge } from "@/components/ui/status-badge";
import { GoalDetailView } from "@/goals/goal-detail-view";
import { GoalNewForm } from "@/goals/goal-new-form";
import {
  formatShortTime,
  goalStatusLabel,
  goalStatusVariant,
  isActiveGoalStatus,
} from "@/goals/goal-status";
import { useGoals, type AggregatedGoal } from "@/goals/use-goals";
import { closePimiGoalView, pushNewPimiGoal, pushPimiGoal } from "@/navigation/pimi-goals";
import type { Theme } from "@/styles/theme";

const PIMI_BACKGROUND = { "pimi-background": "" };
const ThemedTarget = withUnistyles(Target);
const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

type FilterKind = "active" | "all" | "ended";

const FILTERS: ReadonlyArray<{ value: FilterKind; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "ended", label: "Ended" },
];

export interface PimiGoalsScreenProps {
  serverId?: string;
  goalId?: string;
  newGoal?: boolean;
  objective?: string;
  cwd?: string;
  agent?: string;
}

function filterPillStyle() {
  return styles.filterPill;
}

function filterPillActiveStyle() {
  return [styles.filterPill, styles.filterPillActive];
}

function goalCardStyle() {
  return styles.goalCard;
}

function FilterPill({
  value,
  label,
  active,
  onSelect,
}: {
  value: FilterKind;
  label: string;
  active: boolean;
  onSelect: (value: FilterKind) => void;
}): ReactElement {
  const handlePress = useCallback(() => {
    onSelect(value);
  }, [onSelect, value]);

  return (
    <PressHighlight
      onPress={handlePress}
      style={active ? filterPillActiveStyle : filterPillStyle}
      accessibilityRole="button"
    >
      <Text style={active ? styles.filterTextActive : styles.filterText}>{label}</Text>
    </PressHighlight>
  );
}

function GoalRowCard({
  goal,
  showHost,
}: {
  goal: AggregatedGoal;
  showHost: boolean;
}): ReactElement {
  const handlePress = useCallback(() => {
    pushPimiGoal(goal.serverId, goal.id);
  }, [goal.id, goal.serverId]);

  return (
    <PressHighlight
      onPress={handlePress}
      style={goalCardStyle}
      testID={`goal-row-${goal.id}`}
      accessibilityRole="button"
    >
      <View style={styles.rowHeader}>
        <Text style={[styles.goalTitle, styles.flex1]} numberOfLines={1}>
          {goal.title}
        </Text>
        <StatusBadge
          label={goalStatusLabel(goal.status)}
          variant={goalStatusVariant(goal.status)}
          size="xs"
        />
      </View>
      <Text style={styles.goalObjective} numberOfLines={2}>
        {goal.objective}
      </Text>
      <View style={styles.metaRow}>
        <Text style={styles.metaText}>
          Iter {goal.iterationCount}/{goal.maxIterations}
        </Text>
        {goal.totalCriteria > 0 ? (
          <Text style={styles.metaText}>
            Criteria {goal.verifiedCriteria}/{goal.totalCriteria}
          </Text>
        ) : null}
        <Text style={styles.metaText}>{goal.workspaceMode}</Text>
        {goal.branch ? <Text style={styles.monoText}>{goal.branch}</Text> : null}
        {showHost ? <Text style={styles.metaText}>{goal.serverName}</Text> : null}
        <Text style={styles.metaText}>{formatShortTime(goal.updatedAt)}</Text>
      </View>
      {goal.statusReason ? (
        <Text style={styles.reasonText} numberOfLines={2}>
          {goal.statusReason}
        </Text>
      ) : null}
    </PressHighlight>
  );
}

export function PimiGoalsScreen(props: PimiGoalsScreenProps): ReactElement {
  const { goals, isLoading, onlineHosts } = useGoals();
  const [filter, setFilter] = useState<FilterKind>("all");

  const defaultServerId = props.serverId || onlineHosts[0]?.serverId || "";

  const filteredGoals = useMemo(() => {
    if (filter === "active") return goals.filter((g) => isActiveGoalStatus(g.status));
    if (filter === "ended") return goals.filter((g) => !isActiveGoalStatus(g.status));
    return goals;
  }, [filter, goals]);

  const handleOpenNew = useCallback(() => {
    pushNewPimiGoal({ serverId: defaultServerId || undefined });
  }, [defaultServerId]);

  let body: ReactElement;
  if (props.goalId && props.serverId) {
    body = (
      <GoalDetailView serverId={props.serverId} goalId={props.goalId} onBack={closePimiGoalView} />
    );
  } else if (props.newGoal) {
    body = (
      <GoalNewForm
        hosts={onlineHosts}
        defaultServerId={defaultServerId}
        initialObjective={props.objective}
        initialCwd={props.cwd}
        initialAgent={props.agent}
        onCancel={closePimiGoalView}
      />
    );
  } else if (isLoading && goals.length === 0) {
    body = (
      <View style={styles.centered}>
        <LoadingSpinner size="large" color={styles.spinner.color} />
      </View>
    );
  } else if (goals.length === 0) {
    body = (
      <View style={styles.centered}>
        <View style={styles.emptyState}>
          <ThemedTarget size={32} uniProps={mutedIconMapping} />
          <Text style={styles.emptyTitle}>No goals yet</Text>
          <Text style={styles.emptyBody}>
            Give Pimi an objective, acceptance criteria, and verification commands. Each iteration
            runs in a fresh context and completion is gated by an independent verifier.
          </Text>
          <Button
            variant="primary"
            leftIcon={Plus}
            onPress={handleOpenNew}
            disabled={onlineHosts.length === 0}
            testID="goals-empty-new"
          >
            New Goal
          </Button>
        </View>
      </View>
    );
  } else {
    body = (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.listContent}>
        <View style={styles.toolbar}>
          <View style={styles.filterRow}>
            {FILTERS.map((item) => (
              <FilterPill
                key={item.value}
                value={item.value}
                label={item.label}
                active={filter === item.value}
                onSelect={setFilter}
              />
            ))}
          </View>
          <Button
            variant="primary"
            size="sm"
            leftIcon={Plus}
            onPress={handleOpenNew}
            disabled={onlineHosts.length === 0}
            testID="goals-new"
          >
            New Goal
          </Button>
        </View>

        {filteredGoals.length === 0 ? (
          <View style={styles.emptyFilter}>
            <Text style={styles.emptyBody}>No goals match this filter.</Text>
          </View>
        ) : (
          filteredGoals.map((goal) => (
            <GoalRowCard
              key={`${goal.serverId}:${goal.id}`}
              goal={goal}
              showHost={onlineHosts.length > 1}
            />
          ))
        )}
      </ScrollView>
    );
  }

  return (
    <View style={styles.container} dataSet={PIMI_BACKGROUND} testID="pimi-goals-screen">
      <MenuHeader title="Goals" inPimiTitlebar />
      {body}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, backgroundColor: theme.colors.surfaceWindow },
  scroll: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing[6],
  },
  spinner: { color: theme.colors.foregroundMuted },
  emptyState: {
    alignItems: "center",
    gap: theme.spacing[3],
    maxWidth: 440,
    width: "100%",
  },
  emptyTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
  },
  emptyBody: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    textAlign: "center",
    lineHeight: 20,
  },
  listContent: {
    padding: { xs: theme.spacing[3], md: theme.spacing[6] },
    gap: theme.spacing[3],
    maxWidth: 960,
    width: "100%",
    alignSelf: "center",
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[1],
  },
  filterRow: { flexDirection: "row", gap: theme.spacing[1.5] },
  filterPill: {
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.full,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
    backgroundColor: theme.colors.surface1,
  },
  filterPillActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.surface3,
  },
  filterText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  filterTextActive: { color: theme.colors.foreground },
  emptyFilter: { paddingVertical: theme.spacing[6], alignItems: "center" },
  goalCard: {
    backgroundColor: theme.colors.surface1,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[2],
  },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[2],
  },
  flex1: { flex: 1 },
  goalTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
  },
  goalObjective: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: 19,
  },
  metaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[2],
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
  reasonText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1.5],
    borderRadius: theme.borderRadius.md,
  },
}));
