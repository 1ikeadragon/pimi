import { useTopic, type PluginSidebarItemProps } from "@pimi/plugin/client";
import { SidebarRow } from "@pimi/plugin/client/ui";
import { useCallback } from "react";
import { runStatus } from "../shared/contracts";
import { STATE_TONE } from "./monitor-view";

export function MonitorItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const status = useTopic(runStatus);
  const open = useCallback(() => openScreen({ screenId: "monitor" }), [openScreen]);
  return (
    <SidebarRow
      icon="Activity"
      label={status?.label}
      active={currentScreen?.screenId === "monitor"}
      badge={status && status.runningCount > 0 ? status.runningCount : undefined}
      status={status ? STATE_TONE[status.state] : undefined}
      onPress={open}
    />
  );
}
