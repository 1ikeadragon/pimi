import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  GitFork,
  PanelLeft,
  RefreshCw,
} from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type {
  ReviewWalkthroughGraph,
  WalkthroughStep,
  WalkthroughSymbolNode,
} from "@pimi/protocol/review-walkthrough";
import type { CanvasReveal } from "@/components/automations/automation-canvas-viewport";
import { Button } from "@/components/ui/button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { useIsCompactFormFactor } from "@/constants/layout";
import type { Theme } from "@/styles/theme";
import type { ReviewJumpTo, ReviewSource } from "../types";
import { WalkthroughGraphCanvas } from "./graph-canvas";
import { WalkthroughInspector } from "./inspector";
import {
  layoutFileWalkthrough,
  layoutSymbolWalkthrough,
  type WalkthroughGranularity,
} from "./layout";
import { useReviewWalkthrough } from "./use-walkthrough";

const ThemedAlertTriangle = withUnistyles(AlertTriangle);
const ThemedChevronLeft = withUnistyles(ChevronLeft);
const ThemedChevronRight = withUnistyles(ChevronRight);
const ThemedGitFork = withUnistyles(GitFork);
const ThemedPanelLeft = withUnistyles(PanelLeft);
const ThemedRefreshCw = withUnistyles(RefreshCw);
const ThemedSpinner = withUnistyles(LoadingSpinner);

const fgIconProps = (theme: Theme) => ({ color: theme.colors.foreground });
const mutedIconProps = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const warningIconProps = (theme: Theme) => ({ color: theme.colors.statusWarning });

type ScopeMode = "step" | "all";
type SymbolFilter = "all" | "schemas" | "signatures" | "breaking";

interface ReviewWalkthroughProps {
  source: ReviewSource;
  onJumpTo: ReviewJumpTo;
}

const GRANULARITY_OPTIONS: SegmentedControlOption<WalkthroughGranularity>[] = [
  { value: "symbols", label: "Symbols & Schemas", testID: "walkthrough-granularity-symbols" },
  { value: "files", label: "Files", testID: "walkthrough-granularity-files" },
];

const SCOPE_OPTIONS: SegmentedControlOption<ScopeMode>[] = [
  { value: "step", label: "Current Step", testID: "walkthrough-scope-step" },
  { value: "all", label: "Full PR", testID: "walkthrough-scope-all" },
];

function categoryLabel(cat: WalkthroughStep["category"]): string {
  if (cat === "schema") return "SCHEMA";
  if (cat === "core") return "CORE";
  if (cat === "api") return "API";
  if (cat === "ui") return "UI";
  if (cat === "test") return "TESTS";
  if (cat === "config") return "CONFIG";
  return "OTHER";
}

function matchesFilter(node: WalkthroughSymbolNode, filter: SymbolFilter): boolean {
  if (filter === "all") return true;
  if (filter === "schemas") return node.kind === "schema";
  if (filter === "signatures") {
    return (
      node.changeKind === "signature_changed" || node.inputs.some((i) => i.status !== "unchanged")
    );
  }
  return node.breakingChange;
}

function addContextPeers(
  graph: ReviewWalkthroughGraph,
  byId: Map<string, WalkthroughSymbolNode>,
  baseIds: Set<string>,
): void {
  let addedPeers = 0;
  for (const e of graph.edges) {
    if (addedPeers >= 8) break;
    if (baseIds.has(e.from) && !baseIds.has(e.to) && byId.has(e.to)) {
      baseIds.add(e.to);
      addedPeers++;
    } else if (baseIds.has(e.to) && !baseIds.has(e.from) && byId.has(e.from)) {
      baseIds.add(e.from);
      addedPeers++;
    }
  }
}

function trimLargeFullGraph(byId: Map<string, WalkthroughSymbolNode>, baseIds: Set<string>): void {
  if (baseIds.size <= 72) return;
  const scoreOf = (n: WalkthroughSymbolNode) =>
    (n.breakingChange ? 50 : 0) + (n.kind === "schema" ? 25 : 0) + n.blastRadius * 3;
  const ranked = [...baseIds]
    .map((id) => byId.get(id)!)
    .sort((a, b) => scoreOf(b) - scoreOf(a) || a.layer - b.layer)
    .slice(0, 72);
  baseIds.clear();
  for (const n of ranked) baseIds.add(n.id);
}

function selectVisibleSymbolSubgraph(
  graph: ReviewWalkthroughGraph,
  activeStep: WalkthroughStep | null,
  scope: ScopeMode,
  filter: SymbolFilter,
): { nodes: WalkthroughSymbolNode[]; edges: ReviewWalkthroughGraph["edges"] } {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const baseIds = new Set<string>();

  if (scope === "step" && activeStep && activeStep.nodeIds.length > 0) {
    for (const id of activeStep.nodeIds) {
      const node = byId.get(id);
      if (node && matchesFilter(node, filter)) baseIds.add(id);
    }
    addContextPeers(graph, byId, baseIds);
  } else {
    for (const n of graph.nodes) {
      if (matchesFilter(n, filter)) baseIds.add(n.id);
    }
    trimLargeFullGraph(byId, baseIds);
  }

  const nodes = graph.nodes.filter((n) => baseIds.has(n.id));
  const edges = graph.edges.filter((e) => baseIds.has(e.from) && baseIds.has(e.to));
  return { nodes, edges };
}

const SymbolPill = memo(function SymbolPill({
  symbol,
  selected,
  onSelect,
}: {
  symbol: WalkthroughSymbolNode;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const handlePress = useCallback(() => onSelect(symbol.id), [onSelect, symbol.id]);
  return (
    <PressHighlight
      onPress={handlePress}
      style={selected ? styles.symbolPillSelected : styles.symbolPill}
    >
      <Text style={styles.symbolPillName} numberOfLines={1}>
        {symbol.qualifiedName}
      </Text>
      {symbol.breakingChange ? <Text style={styles.symbolPillBreaking}>!</Text> : null}
    </PressHighlight>
  );
});

const StepCard = memo(function StepCard({
  step,
  index,
  active,
  nodeById,
  selectedNodeId,
  onSelectStep,
  onSelectNode,
}: {
  step: WalkthroughStep;
  index: number;
  active: boolean;
  nodeById: ReadonlyMap<string, WalkthroughSymbolNode>;
  selectedNodeId: string | null;
  onSelectStep: (idx: number) => void;
  onSelectNode: (id: string) => void;
}) {
  const handleSelectStep = useCallback(() => onSelectStep(index), [index, onSelectStep]);
  const stepSymbols = useMemo(
    () =>
      step.nodeIds
        .map((id) => nodeById.get(id))
        .filter((n): n is WalkthroughSymbolNode => Boolean(n)),
    [nodeById, step.nodeIds],
  );

  return (
    <View
      style={active ? styles.stepCardActive : styles.stepCard}
      testID={`walkthrough-step-${index}`}
    >
      <PressHighlight onPress={handleSelectStep} style={styles.stepCardHead}>
        <View style={active ? styles.stepNumActive : styles.stepNum}>
          <Text style={active ? styles.stepNumTextActive : styles.stepNumText}>{index + 1}</Text>
        </View>
        <View style={styles.stepMeta}>
          <View style={styles.stepTopRow}>
            <Text style={styles.stepCat}>{categoryLabel(step.category)}</Text>
            <Text style={styles.stepCount}>{step.nodeIds.length} sym</Text>
          </View>
          <Text style={styles.stepTitle} numberOfLines={2}>
            {step.title}
          </Text>
        </View>
      </PressHighlight>

      {active ? (
        <View style={styles.stepBody}>
          <Text style={styles.stepSummary}>{step.summary}</Text>
          {step.highlights.length > 0 ? (
            <View style={styles.highlightList}>
              {step.highlights.map((h) => (
                <Text key={h} style={styles.highlightText} numberOfLines={2}>
                  · {h}
                </Text>
              ))}
            </View>
          ) : null}
          {stepSymbols.length > 0 ? (
            <View style={styles.symbolList}>
              {stepSymbols.map((sym) => (
                <SymbolPill
                  key={sym.id}
                  symbol={sym}
                  selected={sym.id === selectedNodeId}
                  onSelect={onSelectNode}
                />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

function StepRail({
  graph,
  steps,
  stepIndex,
  selectedNodeId,
  onSelectStep,
  onSelectNode,
}: {
  graph: ReviewWalkthroughGraph;
  steps: WalkthroughStep[];
  stepIndex: number;
  selectedNodeId: string | null;
  onSelectStep: (idx: number) => void;
  onSelectNode: (id: string) => void;
}) {
  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);
  const handlePrev = useCallback(
    () => onSelectStep(Math.max(0, stepIndex - 1)),
    [onSelectStep, stepIndex],
  );
  const handleNext = useCallback(
    () => onSelectStep(Math.min(steps.length - 1, stepIndex + 1)),
    [onSelectStep, stepIndex, steps.length],
  );

  return (
    <View style={styles.rail} testID="walkthrough-step-rail">
      <View style={styles.railHeader}>
        <Text style={styles.railTitle}>Walkthrough</Text>
        <View style={styles.stepNav}>
          <ToolbarButton label="Previous step" onPress={handlePrev} disabled={stepIndex <= 0}>
            <ThemedChevronLeft size={14} uniProps={fgIconProps} />
          </ToolbarButton>
          <Text style={styles.stepCounter}>
            {steps.length > 0 ? `${stepIndex + 1} / ${steps.length}` : "0 / 0"}
          </Text>
          <ToolbarButton
            label="Next step"
            onPress={handleNext}
            disabled={stepIndex >= steps.length - 1}
          >
            <ThemedChevronRight size={14} uniProps={fgIconProps} />
          </ToolbarButton>
        </View>
      </View>

      <ScrollView style={styles.railScroll} contentContainerStyle={styles.railScrollContent}>
        {steps.map((step, idx) => (
          <StepCard
            key={step.id}
            step={step}
            index={idx}
            active={idx === stepIndex}
            nodeById={nodeById}
            selectedNodeId={selectedNodeId}
            onSelectStep={onSelectStep}
            onSelectNode={onSelectNode}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const FilterChip = memo(function FilterChip({
  value,
  label,
  active,
  danger,
  onSelect,
}: {
  value: SymbolFilter;
  label: string;
  active: boolean;
  danger?: boolean;
  onSelect: (value: SymbolFilter) => void;
}) {
  const handlePress = useCallback(() => onSelect(value), [onSelect, value]);
  let chipStyle = styles.filterChip;
  if (active) chipStyle = styles.filterChipActive;
  else if (danger) chipStyle = styles.filterChipDanger;
  return (
    <PressHighlight onPress={handlePress} style={chipStyle}>
      <Text style={active ? styles.filterChipTextActive : styles.filterChipText}>{label}</Text>
    </PressHighlight>
  );
});

function WalkthroughToolbar({
  graph,
  granularity,
  scope,
  filter,
  railOpen,
  isCompact,
  isFetching,
  onToggleRail,
  onGranularityChange,
  onScopeChange,
  onFilterChange,
  onRefresh,
}: {
  graph: ReviewWalkthroughGraph;
  granularity: WalkthroughGranularity;
  scope: ScopeMode;
  filter: SymbolFilter;
  railOpen: boolean;
  isCompact: boolean;
  isFetching: boolean;
  onToggleRail: () => void;
  onGranularityChange: (next: WalkthroughGranularity) => void;
  onScopeChange: (next: ScopeMode) => void;
  onFilterChange: (next: SymbolFilter) => void;
  onRefresh: () => void;
}) {
  const cstPart = graph.stats.analyzedCstFiles > 0 ? ` · ${graph.stats.analyzedCstFiles} CST` : "";
  const fidelityText = `${graph.stats.analyzedAstFiles} TS AST${cstPart} · ${graph.stats.changedSymbols} symbols · ${graph.stats.edgeCount} edges`;

  return (
    <View style={styles.toolbar}>
      <ToolbarButton
        label="Toggle walkthrough steps"
        onPress={onToggleRail}
        selected={railOpen}
        testID="walkthrough-toggle-rail"
      >
        <ThemedPanelLeft size={15} uniProps={fgIconProps} />
      </ToolbarButton>

      <SegmentedControl
        options={GRANULARITY_OPTIONS}
        value={granularity}
        onValueChange={onGranularityChange}
        size="sm"
        appearance="track"
        accessibilityLabel="Walkthrough granularity"
      />

      {granularity === "symbols" ? (
        <SegmentedControl
          options={SCOPE_OPTIONS}
          value={scope}
          onValueChange={onScopeChange}
          size="sm"
          appearance="track"
          accessibilityLabel="Walkthrough scope"
        />
      ) : null}

      {granularity === "symbols" && !isCompact ? (
        <View style={styles.filterGroup}>
          <FilterChip value="all" label="All" active={filter === "all"} onSelect={onFilterChange} />
          <FilterChip
            value="schemas"
            label={`Schemas (${graph.stats.schemaChanges})`}
            active={filter === "schemas"}
            onSelect={onFilterChange}
          />
          <FilterChip
            value="signatures"
            label={`Signatures (${graph.stats.signatureChanges})`}
            active={filter === "signatures"}
            onSelect={onFilterChange}
          />
          {graph.stats.breakingChanges > 0 ? (
            <FilterChip
              value="breaking"
              label={`Breaking (${graph.stats.breakingChanges})`}
              active={filter === "breaking"}
              danger
              onSelect={onFilterChange}
            />
          ) : null}
        </View>
      ) : null}

      <View style={styles.spacer} />

      {!isCompact ? (
        <View style={styles.metaGroup}>
          {graph.stats.cycleCount > 0 ? (
            <View style={styles.cyclePill}>
              <Text style={styles.cyclePillText}>{graph.stats.cycleCount} cycle</Text>
            </View>
          ) : null}
          <Text style={styles.fidelityText} numberOfLines={1}>
            {fidelityText}
          </Text>
        </View>
      ) : null}

      <ToolbarButton
        label="Re-run static analysis"
        onPress={onRefresh}
        testID="walkthrough-refresh"
      >
        {isFetching ? (
          <ThemedSpinner size={14} uniProps={mutedIconProps} />
        ) : (
          <ThemedRefreshCw size={14} uniProps={mutedIconProps} />
        )}
      </ToolbarButton>
    </View>
  );
}

export function ReviewWalkthrough({ source, onJumpTo }: ReviewWalkthroughProps) {
  const isCompact = useIsCompactFormFactor();
  const { graph, isLoading, isFetching, error, refresh } = useReviewWalkthrough(source);

  const [granularity, setGranularity] = useState<WalkthroughGranularity>("symbols");
  const [scope, setScope] = useState<ScopeMode>("step");
  const [scopeTouched, setScopeTouched] = useState(false);
  const [filter, setFilter] = useState<SymbolFilter>("all");
  const [stepIndex, setStepIndex] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<CanvasReveal | null>(null);
  const [railOpen, setRailOpen] = useState(!isCompact);

  useEffect(() => {
    setStepIndex(0);
    setSelectedNodeId(null);
    setFilter("all");
    setScopeTouched(false);
  }, [source]);

  useEffect(() => {
    if (!graph || scopeTouched) return;
    setScope(graph.nodes.length > 24 ? "step" : "all");
  }, [graph, scopeTouched]);

  const activeStep = graph?.steps[stepIndex] ?? null;

  const activeStepNodeSet = useMemo(
    () => new Set(activeStep?.nodeIds ?? []),
    [activeStep?.nodeIds],
  );

  const layout = useMemo(() => {
    if (!graph) {
      return { nodes: [], edges: [], width: 400, height: 240, nodeById: new Map() };
    }
    if (granularity === "files") {
      return layoutFileWalkthrough(graph.files, graph.fileEdges);
    }
    const { nodes, edges } = selectVisibleSymbolSubgraph(graph, activeStep, scope, filter);
    return layoutSymbolWalkthrough(nodes, edges);
  }, [activeStep, filter, granularity, graph, scope]);

  const fitKey = `${granularity}:${scope}:${filter}:${stepIndex}:${layout.nodes.length}`;

  const handleToggleRail = useCallback(() => setRailOpen((v) => !v), []);
  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);
  const handleResetFilter = useCallback(() => setFilter("all"), []);
  const handleCloseInspector = useCallback(() => setSelectedNodeId(null), []);

  const handleGranularityChange = useCallback((next: WalkthroughGranularity) => {
    setGranularity(next);
    setSelectedNodeId(null);
  }, []);

  const handleScopeChange = useCallback((next: ScopeMode) => {
    setScopeTouched(true);
    setScope(next);
  }, []);

  const focusNode = useCallback(
    (id: string) => {
      setSelectedNodeId(id);
      const box = layout.nodeById.get(id);
      if (box) {
        setReveal((cur) => ({
          key: (cur?.key ?? 0) + 1,
          box: { x: box.x, y: box.y, width: box.w, height: box.h },
        }));
      }
    },
    [layout.nodeById],
  );

  const handleRailSelectNode = useCallback(
    (id: string) => {
      if (granularity === "files") setGranularity("symbols");
      focusNode(id);
    },
    [focusNode, granularity],
  );

  const handleSelectStep = useCallback(
    (idx: number) => {
      setStepIndex(idx);
      const nextStep = graph?.steps[idx];
      if (nextStep && nextStep.nodeIds.length > 0 && granularity === "symbols") {
        setSelectedNodeId(nextStep.nodeIds[0] ?? null);
      }
    },
    [granularity, graph?.steps],
  );

  if (isLoading && !graph) {
    return (
      <View style={styles.centerState} testID="walkthrough-loading">
        <ThemedSpinner size={24} uniProps={mutedIconProps} />
        <Text style={styles.stateTitle}>Analyzing AST, schemas & dataflow…</Text>
        <Text style={styles.stateSub}>
          Extracting symbol contracts, schema field diffs, and cross-file dependencies.
        </Text>
      </View>
    );
  }

  if (error && !graph) {
    return (
      <View style={styles.centerState} testID="walkthrough-error">
        <ThemedAlertTriangle size={22} uniProps={warningIconProps} />
        <Text style={styles.stateTitle}>Could not build PR walkthrough</Text>
        <Text style={styles.stateSub}>{error}</Text>
        <Button size="sm" variant="secondary" onPress={handleRefresh}>
          Retry analysis
        </Button>
      </View>
    );
  }

  if (!graph || (graph.files.length === 0 && graph.nodes.length === 0)) {
    return (
      <View style={styles.centerState} testID="walkthrough-empty">
        <ThemedGitFork size={22} uniProps={mutedIconProps} />
        <Text style={styles.stateTitle}>No changes to graph</Text>
        <Text style={styles.stateSub}>
          Switch compare modes or modify files to inspect their schema and dataflow graph.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root} testID="review-walkthrough">
      <WalkthroughToolbar
        graph={graph}
        granularity={granularity}
        scope={scope}
        filter={filter}
        railOpen={railOpen}
        isCompact={isCompact}
        isFetching={isFetching}
        onToggleRail={handleToggleRail}
        onGranularityChange={handleGranularityChange}
        onScopeChange={handleScopeChange}
        onFilterChange={setFilter}
        onRefresh={handleRefresh}
      />

      <View style={styles.workspace}>
        {railOpen && graph.steps.length > 0 ? (
          <StepRail
            graph={graph}
            steps={graph.steps}
            stepIndex={stepIndex}
            selectedNodeId={selectedNodeId}
            onSelectStep={handleSelectStep}
            onSelectNode={handleRailSelectNode}
          />
        ) : null}

        <View style={styles.canvasWrap}>
          {layout.nodes.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.stateTitle}>No nodes match this filter</Text>
              <Button size="sm" variant="secondary" onPress={handleResetFilter}>
                Show all symbols
              </Button>
            </View>
          ) : (
            <WalkthroughGraphCanvas
              layout={layout}
              fitKey={fitKey}
              selectedNodeId={selectedNodeId}
              reveal={reveal}
              highlightedNodeIds={scope === "all" ? activeStepNodeSet : undefined}
              onSelectNode={setSelectedNodeId}
            />
          )}
        </View>

        {selectedNodeId ? (
          <WalkthroughInspector
            graph={graph}
            selectedNodeId={selectedNodeId}
            granularity={granularity}
            onSelectNode={focusNode}
            onClose={handleCloseInspector}
            onJumpTo={onJumpTo}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    backgroundColor: theme.colors.surface0,
  },
  toolbar: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
  },
  filterGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  filterChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  filterChipActive: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.sm,
    borderWidth: 1,
    backgroundColor: theme.colors.foreground,
    borderColor: theme.colors.foreground,
  },
  filterChipDanger: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.sm,
    borderWidth: 1,
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.statusDanger,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.colors.foregroundMuted,
  },
  filterChipTextActive: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.colors.surface0,
  },
  spacer: { flex: 1 },
  metaGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  cyclePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.statusDangerTint,
    borderWidth: 1,
    borderColor: theme.colors.statusDanger,
  },
  cyclePillText: {
    fontSize: 10,
    fontWeight: "700",
    color: theme.colors.statusDanger,
  },
  fidelityText: {
    fontSize: 11,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
  },
  workspace: {
    flex: 1,
    flexDirection: "row",
    minWidth: 0,
    minHeight: 0,
  },
  canvasWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
  rail: {
    width: 276,
    borderRightWidth: 1,
    borderRightColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
    flexShrink: 0,
  },
  railHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  railTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: theme.colors.foreground,
  },
  stepNav: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  stepCounter: {
    fontSize: 11,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundMuted,
    minWidth: 38,
    textAlign: "center",
  },
  railScroll: { flex: 1 },
  railScrollContent: {
    padding: theme.spacing[2],
    gap: theme.spacing[2],
  },
  stepCard: {
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
    overflow: "hidden",
  },
  stepCardActive: {
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.surface0,
    overflow: "hidden",
  },
  stepCardHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 9,
  },
  stepNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface2,
    marginTop: 1,
  },
  stepNumActive: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.accent,
    marginTop: 1,
  },
  stepNumText: {
    fontSize: 10,
    fontWeight: "700",
    color: theme.colors.foregroundMuted,
  },
  stepNumTextActive: {
    fontSize: 10,
    fontWeight: "700",
    color: "#ffffff",
  },
  stepMeta: { flex: 1, minWidth: 0, gap: 2 },
  stepTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stepCat: {
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: theme.colors.foregroundExtraMuted,
  },
  stepCount: {
    fontSize: 10,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foregroundExtraMuted,
  },
  stepTitle: {
    fontSize: 12,
    fontWeight: "600",
    color: theme.colors.foreground,
  },
  stepBody: {
    paddingHorizontal: 9,
    paddingBottom: 9,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 8,
  },
  stepSummary: {
    fontSize: 11,
    lineHeight: 16,
    color: theme.colors.foregroundMuted,
  },
  highlightList: {
    gap: 3,
  },
  highlightText: {
    fontSize: 10.5,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foreground,
  },
  symbolList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
  },
  symbolPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  symbolPillSelected: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: theme.borderRadius.sm,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.surface2,
  },
  symbolPillName: {
    fontSize: 10.5,
    fontFamily: theme.fontFamily.mono,
    color: theme.colors.foreground,
  },
  symbolPillBreaking: {
    fontSize: 10,
    fontWeight: "800",
    color: theme.colors.statusDanger,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 24,
  },
  stateTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.foreground,
  },
  stateSub: {
    fontSize: 12,
    color: theme.colors.foregroundMuted,
    textAlign: "center",
    maxWidth: 360,
  },
}));
