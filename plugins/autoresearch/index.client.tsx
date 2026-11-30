import type { PluginClientContext } from "@pimi/plugin/client";
import { AutoresearchScreen } from "./client/screen.js";
import { AutoresearchItem } from "./client/sidebar-item.js";

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "autoresearch", title: "Autoresearch", Component: AutoresearchScreen });
  client.addSidebarHeaderItem({
    id: "autoresearch",
    title: "Autoresearch",
    Component: AutoresearchItem,
  });
  client.addSlashCommand({
    name: "autoresearch",
    description: "Open Autoresearch",
    argumentHint: "",
    context: "any",
    onSubmit({ navigation }) {
      navigation.openScreen({ screenId: "autoresearch" });
    },
  });
  return () => {};
}
