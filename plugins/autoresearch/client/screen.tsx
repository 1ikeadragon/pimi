import {
  useActiveContext,
  useAgents,
  useWorkspaces,
  type PluginScreenProps,
} from "@pimi/plugin/client";
import { useCallback, useMemo, useState } from "react";
import { ScrollView } from "react-native";
import type { RunConfig } from "../shared/contracts.js";
import { NewRun } from "./new-run.js";
import { RunList } from "./run-list.js";
import { RunView } from "./run-view.js";
import { makeStyles } from "./styles.js";

type View =
  | { kind: "list" }
  | { kind: "new"; initial?: RunConfig }
  | { kind: "run"; runId: string };

export function AutoresearchScreen({ theme, layout, params, navigation }: PluginScreenProps) {
  const styles = useMemo(() => makeStyles(theme, layout.compact), [theme, layout.compact]);
  const [view, setView] = useState<View>(
    params.runId ? { kind: "run", runId: params.runId } : { kind: "list" },
  );
  const context = useActiveContext();
  const workspaces = useWorkspaces();
  const agents = useAgents();
  const directory = workspaces.find((entry) => entry.id === context.workspaceId)?.directory ?? "";
  const activeAgent =
    agents.find((entry) => entry.id === context.agentId) ??
    agents.find((entry) => entry.workspaceId === context.workspaceId) ??
    agents[0];
  let defaultProvider = "";
  if (activeAgent) {
    defaultProvider = activeAgent.model
      ? `${activeAgent.provider}/${activeAgent.model}`
      : activeAgent.provider;
  }
  const navOpenAgent = navigation?.openAgent;
  const openAgent = useCallback((agentId: string) => navOpenAgent?.({ agentId }), [navOpenAgent]);
  const openRun = useCallback((runId: string) => setView({ kind: "run", runId }), []);
  const openNew = useCallback(() => setView({ kind: "new" }), []);
  const openCopy = useCallback((initial: RunConfig) => setView({ kind: "new", initial }), []);
  const openList = useCallback(() => setView({ kind: "list" }), []);
  if (view.kind === "run") {
    return (
      <RunView
        runId={view.runId}
        styles={styles}
        compact={layout.compact}
        onBack={openList}
        onCopy={openCopy}
        openAgent={navOpenAgent ? openAgent : undefined}
      />
    );
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {view.kind === "list" ? <RunList styles={styles} onOpen={openRun} onNew={openNew} /> : null}
      {view.kind === "new" ? (
        <NewRun
          styles={styles}
          defaultDirectory={directory}
          defaultProvider={defaultProvider}
          initial={view.initial}
          onCancel={openList}
          onCreated={openRun}
        />
      ) : null}
    </ScrollView>
  );
}
