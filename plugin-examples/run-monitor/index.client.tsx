import type { PluginClientContext } from "@pimi/plugin/client";
import { MonitorView } from "./client/monitor-view";
import { MonitorSettings } from "./client/settings";
import { MonitorItem } from "./client/sidebar-item";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "monitor", title: "Run monitor", Component: MonitorView });
  client.addWorkspacePanel({
    id: "monitor",
    title: "Run monitor",
    icon: "Activity",
    Component: MonitorView,
  });
  client.addSidebarHeaderItem({ id: "monitor", title: "Run monitor", Component: MonitorItem });
  client.addSettingsScreen({
    id: "monitor-settings",
    title: "Run monitor",
    icon: "Activity",
    Component: MonitorSettings,
  });
  // context "any" also works in a new chat that has no workspace or agent yet.
  client.addSlashCommand({
    name: "runs",
    description: "Open the run monitor",
    argumentHint: "",
    context: "any",
    onSubmit({ navigation }) {
      navigation.openScreen({ screenId: "monitor" });
    },
  });
  return () => {};
}
