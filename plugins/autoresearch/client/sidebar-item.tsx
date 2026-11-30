import { useTopic, type PluginSidebarItemProps } from "@pimi/plugin/client";
import { SidebarRow } from "@pimi/plugin/client/ui";
import { useCallback } from "react";
import { runsTopic } from "../shared/contracts.js";

export function AutoresearchItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const topic = useTopic(runsTopic);
  const active = topic?.runs.filter((run) => run.status === "running").length ?? 0;
  const open = useCallback(() => openScreen({ screenId: "autoresearch" }), [openScreen]);
  return (
    <SidebarRow
      icon="FlaskConical"
      label="Autoresearch"
      active={currentScreen?.screenId === "autoresearch"}
      badge={active > 0 ? active : undefined}
      status={active > 0 ? "warning" : undefined}
      onPress={open}
    />
  );
}
