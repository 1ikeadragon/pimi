import { useRpc, useTopic } from "@pimi/plugin/client";
import { Loading, ScrollView, useToast } from "@pimi/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  deleteRun,
  finalizeRun,
  getRun,
  runsTopic,
  steerRun,
  type RunConfig,
  type RunState,
  type SteerConfig,
} from "../shared/contracts.js";
import { ActionButton } from "./action-button.js";
import { OpenFullView } from "./parts.js";
import { CandidateDetail } from "./candidate-detail.js";
import { CandidatesTable } from "./candidates-table.js";
import { ConfigView } from "./config-view.js";
import { EventLog } from "./event-log.js";
import { LabContext, type Lab } from "./lab-context.js";
import { useStructure, useWidth } from "./lab.js";
import { Overview } from "./overview.js";
import { RunHeader } from "./run-header.js";
import { DeleteModal, FinalizeModal, SteerModal } from "./run-modals.js";
import { defaultChoice, Samples, useSamples } from "./samples.js";
import { WIDE_MIN_WIDTH, type Styles } from "./styles.js";
import { Tabs, type TabItem } from "./tabs.js";
import { Tree } from "./tree.js";

type TabId = "overview" | "tree" | "table" | "samples" | "log" | "config";

const BASE_TABS: readonly TabItem<TabId>[] = [
  { id: "overview", label: "Overview" },
  { id: "tree", label: "Tree" },
  { id: "table", label: "Table" },
  { id: "samples", label: "Samples" },
  { id: "log", label: "Log" },
  { id: "config", label: "Config" },
];

function TabBody(props: { tab: TabId; focusId: string | undefined; onCopy(): void }) {
  switch (props.tab) {
    case "overview":
      return <Overview />;
    case "tree":
      return <Tree />;
    case "table":
      return <CandidatesTable />;
    case "samples":
      return <Samples key={props.focusId ?? "none"} focusId={props.focusId} />;
    case "log":
      return <EventLog />;
    case "config":
      return <ConfigView onCopy={props.onCopy} />;
  }
}

function DetailPane(props: { candidateId: string; styles: Styles; onClose(): void }) {
  const { styles } = props;
  return (
    <View style={styles.detailPane}>
      <ScrollView contentContainerStyle={styles.paneContent}>
        <View style={styles.spread}>
          <ActionButton label="Close" styles={styles} onPress={props.onClose} />
          <OpenFullView id={props.candidateId} />
        </View>
        <CandidateDetail key={props.candidateId} candidateId={props.candidateId} />
      </ScrollView>
    </View>
  );
}

function RunBody(props: {
  state: RunState;
  styles: Styles;
  compact: boolean;
  onBack(): void;
  onCopy(config: RunConfig): void;
  openAgent?: (agentId: string) => void;
}) {
  const { state, styles, compact, onBack, onCopy } = props;
  const toast = useToast();
  const structure = useStructure(state);
  const [width, onLayout] = useWidth();
  const wide = !compact && width >= WIDE_MIN_WIDTH;
  const [tab, setTab] = useState<TabId>("overview");
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [compareId, setCompareId] = useState<string | undefined>(undefined);
  const remove = useRpc(deleteRun);
  const finalize = useRpc(finalizeRun);
  const steer = useRpc(steerRun);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [steering, setSteering] = useState(false);
  const runId = state.id;

  const select = useCallback((id: string) => {
    setSelectedId(id);
    setCompareId(undefined);
  }, []);
  const compare = useCallback(
    (id: string) => {
      setCompareId(id);
      setSelectedId(wide ? id : undefined);
      setTab("samples");
    },
    [wide],
  );
  // Wide panes show the candidate beside the tab; expanded shows it full width like narrow panes do.
  const [expanded, setExpanded] = useState(false);
  const closeDetail = useCallback(() => {
    setSelectedId(undefined);
    setExpanded(false);
  }, []);
  const open = useCallback((id: string) => {
    setSelectedId(id);
    setCompareId(undefined);
    setExpanded(true);
  }, []);
  const collapseDetail = useCallback(() => setExpanded(false), []);
  const copyConfig = useCallback(() => onCopy(state.config), [onCopy, state.config]);

  const lab = useMemo<Lab>(
    () => ({
      runId,
      state,
      structure,
      styles,
      compact,
      wide,
      selectedId,
      select,
      open,
      compare,
      openAgent: props.openAgent,
    }),
    [
      runId,
      state,
      structure,
      styles,
      compact,
      wide,
      selectedId,
      select,
      open,
      compare,
      props.openAgent,
    ],
  );

  // The Samples tab shows only when some candidate has samples. Same chosen ids and key as the tab.
  const probeIds = useMemo(
    () => defaultChoice(structure, selectedId, compact ? 2 : 3),
    [structure, selectedId, compact],
  );
  const probe = useSamples(runId, probeIds, state.updatedAt);
  const hasSamples = (probe.data?.columns ?? []).some((column) => column.samples.length > 0);
  const tabs = useMemo(
    () => BASE_TABS.filter((item) => item.id !== "samples" || hasSamples || tab === "samples"),
    [hasSamples, tab],
  );

  const act = useCallback(
    (label: string, action: () => Promise<unknown>) => {
      action().catch((failure: unknown) =>
        toast.error(`${label}: ${failure instanceof Error ? failure.message : String(failure)}`),
      );
    },
    [toast],
  );
  const openFinalize = useCallback(() => setFinalizing(true), []);
  const openSteer = useCallback(() => setSteering(true), []);
  const openDelete = useCallback(() => setConfirmDelete(true), []);
  const confirmDeleteRun = useCallback(
    () =>
      act("Delete", async () => {
        await remove({ runId });
        setConfirmDelete(false);
        onBack();
      }),
    [act, remove, runId, onBack],
  );
  const confirmFinalize = useCallback(
    (branchName: string | undefined, candidateId: string | undefined) =>
      act("Finalize", async () => {
        const result = await finalize({ runId, branchName, candidateId });
        setFinalizing(false);
        toast.show(`Created ${result.branch}`, { variant: "success" });
      }),
    [act, finalize, runId, toast],
  );
  const confirmSteer = useCallback(
    (input: { guidance?: string; config?: SteerConfig }) =>
      act("Steer", async () => {
        if (!input.guidance && !input.config) {
          setSteering(false);
          return;
        }
        await steer({ runId, ...input });
        setSteering(false);
        toast.show("Run updated", { variant: "success" });
      }),
    [act, steer, runId, toast],
  );

  const pushed = selectedId !== undefined && (!wide || expanded);
  return (
    <LabContext.Provider value={lab}>
      <View style={styles.runRoot} onLayout={onLayout}>
        {pushed ? (
          <ScrollView contentContainerStyle={styles.pushed}>
            <View style={styles.row}>
              <ActionButton
                label="Back"
                styles={styles}
                onPress={wide ? collapseDetail : closeDetail}
              />
            </View>
            <CandidateDetail key={selectedId} candidateId={selectedId} />
          </ScrollView>
        ) : (
          <>
            <RunHeader
              state={state}
              styles={styles}
              onBack={onBack}
              onAction={act}
              onSteer={openSteer}
              onFinalize={openFinalize}
              onDelete={openDelete}
            />
            <Tabs<TabId> tabs={tabs} active={tab} styles={styles} onChange={setTab} />
            <View style={styles.body2}>
              <View style={styles.pane}>
                {tab === "log" ? (
                  <TabBody tab={tab} focusId={compareId ?? selectedId} onCopy={copyConfig} />
                ) : (
                  <ScrollView contentContainerStyle={styles.paneContent}>
                    <TabBody tab={tab} focusId={compareId ?? selectedId} onCopy={copyConfig} />
                  </ScrollView>
                )}
              </View>
              {wide && selectedId !== undefined ? (
                <DetailPane candidateId={selectedId} styles={styles} onClose={closeDetail} />
              ) : null}
            </View>
          </>
        )}
        <DeleteModal
          runId={runId}
          open={confirmDelete}
          styles={styles}
          onOpenChange={setConfirmDelete}
          onConfirm={confirmDeleteRun}
        />
        <FinalizeModal
          open={finalizing}
          styles={styles}
          onOpenChange={setFinalizing}
          onConfirm={confirmFinalize}
        />
        <SteerModal
          config={state.config}
          open={steering}
          styles={styles}
          onOpenChange={setSteering}
          onConfirm={confirmSteer}
        />
      </View>
    </LabContext.Provider>
  );
}

/** One run: header, tabs, and candidate detail beside the tab (wide) or pushed over it (narrow). */
export function RunView(props: {
  runId: string;
  styles: Styles;
  compact: boolean;
  onBack(): void;
  onCopy(config: RunConfig): void;
  openAgent?: (agentId: string) => void;
}) {
  const { runId, styles } = props;
  const topic = useTopic(runsTopic);
  const summary = topic?.runs.find((run) => run.id === runId);
  const load = useRpc(getRun);
  // The summary's updatedAt bumps on every state change, so it keys the refetch.
  const query = useQuery({
    queryKey: ["autoresearch-run", runId, summary?.updatedAt],
    queryFn: () => load({ runId }),
    enabled: summary !== undefined,
    placeholderData: (previous) => previous,
  });
  if (topic && !summary) {
    return (
      <View style={styles.runHeader}>
        <ActionButton label="Back" styles={styles} onPress={props.onBack} />
        <Text style={styles.muted}>This run no longer exists.</Text>
      </View>
    );
  }
  if (!query.data) return <Loading />;
  return (
    <RunBody
      state={query.data.state}
      styles={styles}
      compact={props.compact}
      onBack={props.onBack}
      onCopy={props.onCopy}
      openAgent={props.openAgent}
    />
  );
}
