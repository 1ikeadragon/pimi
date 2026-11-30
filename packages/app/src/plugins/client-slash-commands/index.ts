import { useMemo } from "react";
import { createPluginAgentActionContext, createPluginWorkspaceActionContext } from "../actions";
import { createPluginClientStateSource } from "../client-state/source";
import { createClientNavigation } from "../client-runtime";
import { createPluginNavigation } from "../navigation";
import { useInstalledPlugins } from "../registry";

export interface PluginClientSlashCommand {
  pluginId: string;
  name: string;
  description: string;
  argumentHint: string;
  run(args: string): Promise<void>;
}

export function usePluginClientSlashCommands(input: {
  serverId: string;
  workspaceId: string | null | undefined;
  agentId: string;
}): PluginClientSlashCommand[] {
  const installed = useInstalledPlugins();
  return useMemo(() => {
    const workspaceId = input.workspaceId ?? null;
    const state = createPluginClientStateSource(input.serverId);
    const navigation = createPluginNavigation({ serverId: input.serverId, workspaceId });
    // A new-chat composer has no agent yet; its draft id is not one the host knows.
    const agentId = state.getAgent(input.agentId) ? input.agentId : undefined;
    return installed
      .filter((plugin) => plugin.serverId === input.serverId)
      .flatMap((plugin) =>
        plugin.clientSlashCommands.flatMap((contribution) => {
          if (contribution.context !== "any") {
            if (!workspaceId || !state.getWorkspace(workspaceId)) return [];
            if (contribution.context === "agent" && !agentId) return [];
          }
          return [
            {
              pluginId: plugin.id,
              name: contribution.name,
              description: plugin.i18n.resolve(contribution.description, plugin.locale),
              argumentHint: plugin.i18n.resolve(contribution.argumentHint, plugin.locale),
              async run(args: string) {
                if (contribution.context === "any") {
                  await contribution.onSubmit({
                    args,
                    serverId: input.serverId,
                    ...(workspaceId ? { workspaceId } : null),
                    ...(agentId ? { agentId } : null),
                    navigation: createClientNavigation(plugin, state),
                  });
                  return;
                }
                if (!workspaceId) return;
                if (contribution.context === "agent") {
                  if (!agentId) return;
                  const context = createPluginAgentActionContext({
                    plugin,
                    navigation,
                    state,
                    workspaceId,
                    agentId,
                  });
                  if (context?.context === "agent")
                    await contribution.onSubmit({ ...context, args });
                  return;
                }
                const context = createPluginWorkspaceActionContext({
                  plugin,
                  navigation,
                  state,
                  workspaceId,
                });
                if (context?.context === "workspace")
                  await contribution.onSubmit({ ...context, args });
              },
            },
          ];
        }),
      );
  }, [input.agentId, input.serverId, input.workspaceId, installed]);
}
