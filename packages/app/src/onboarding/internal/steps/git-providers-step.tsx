import { getForgeDefinitionOrNeutral } from "@pimi/protocol/forge-manifest";
import { getErrorMessage } from "@pimi/protocol/error-utils";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { Check, Copy, RotateCw } from "lucide-react-native";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "@/components/ui/external-link";
import { ToolbarButton } from "@/components/ui/pane-content-toolbar";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/contexts/toast-context";
import { useFetchQuery } from "@/data/query";
import { getDesktopHost, type PimiGitAuthStatus, type PimiGitProvider } from "@/desktop/host";
import { buildForgeSignInCommand } from "@/git/forge";
import { ForgeBrandIcon, getForgeBrandColorMapping } from "@/git/forge-icon";
import { useHostRuntimeClient, useHosts } from "@/runtime/host-runtime";
import { settingsStyles } from "@/styles/settings";
import type { Theme } from "@/styles/theme";
import { buildSettingsHostSectionRoute } from "@/utils/host-routes";

const GIT_PROVIDER_DOCS = {
  github: "https://github.com/settings/tokens/new?description=Pimi&scopes=repo,read:org",
  gitlab: "https://docs.gitlab.com/cli/",
} satisfies Record<PimiGitProvider, string>;

const GIT_STATUS_LABELS = {
  connected: "Connected",
  "cli-missing": "CLI needed",
  unverified: "Not connected",
} satisfies Record<PimiGitAuthStatus, string>;

const ThemedCheck = withUnistyles(Check);
const ThemedCopy = withUnistyles(Copy);
const ThemedRotateCw = withUnistyles(RotateCw);
const foreground = (theme: Theme) => ({ color: theme.colors.foreground });
const foregroundMuted = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const connectedIcon = <ThemedCheck size={12} uniProps={foregroundMuted} />;

export function GitProvidersStep() {
  const getStatus = getDesktopHost()?.getPimiGitAuthStatus;
  const hosts = useHosts();
  const primaryServerId = hosts[0]?.serverId ?? "";
  const client = useHostRuntimeClient(primaryServerId);
  const { data, isFetching, refetch } = useFetchQuery({
    queryKey: ["pimi", "git-provider-status", primaryServerId],
    dataShape: "value",
    staleTimeMs: 0,
    queryFn: async () => {
      const [githubStatus, gitlab] = await Promise.all([
        primaryServerId && client
          ? client
              .getScmGitHubStatus()
              .then((res) =>
                res.accounts.length > 0 || res.envFallbackHosts.length > 0
                  ? ("connected" as const)
                  : ("unverified" as const),
              )
              .catch(() => "unverified" as const)
          : Promise.resolve("unverified" as const),
        getStatus?.("gitlab").catch(() => "unverified" as const),
      ]);
      return { github: githubStatus, gitlab };
    },
    refetchOnWindowFocus: true,
  });
  const recheck = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <View style={styles.container}>
      <View style={styles.heading}>
        <Text style={styles.note}>
          Connect GitHub directly in Pimi (no gh CLI needed), or sign in to GitLab via Terminal.
        </Text>
        <ToolbarButton
          label="Recheck Git provider connections"
          disabled={isFetching}
          onPress={recheck}
        >
          <ThemedRotateCw size={14} uniProps={foregroundMuted} />
        </ToolbarButton>
      </View>
      <View style={settingsStyles.card}>
        <GitHubNativeRow
          serverId={primaryServerId}
          status={data?.github}
          checking={isFetching}
          onChanged={recheck}
        />
        <GitProviderRow provider="gitlab" status={data?.gitlab} checking={isFetching} divider />
      </View>
      <Text style={styles.note}>You can continue setup and connect a provider later.</Text>
    </View>
  );
}

function GitHubNativeRow({
  serverId,
  status,
  checking,
  onChanged,
}: {
  serverId: string;
  status?: PimiGitAuthStatus;
  checking: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const router = useRouter();
  const client = useHostRuntimeClient(serverId);
  const [importing, setImporting] = useState(false);
  const forge = getForgeDefinitionOrNeutral("github");
  const connected = status === "connected";
  const label = checking ? "Checking…" : GIT_STATUS_LABELS[status ?? "unverified"];

  const handleImport = useCallback(async () => {
    if (!client) return;
    setImporting(true);
    try {
      const res = await client.importScmGitHubLocal();
      if (res.importedCount > 0) {
        toast.show(`Connected ${res.importedCount} GitHub account(s)`, { variant: "success" });
        onChanged();
      } else {
        toast.error(res.error ?? "No local GitHub credentials found.");
      }
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setImporting(false);
    }
  }, [client, onChanged, toast]);

  const handleOpenSettings = useCallback(() => {
    if (!serverId) return;
    router.push(buildSettingsHostSectionRoute(serverId, "github"));
  }, [router, serverId]);

  return (
    <View style={styles.provider}>
      <View style={styles.providerHeader}>
        <ForgeBrandIcon
          iconKind={forge.iconKind}
          size={20}
          uniProps={getForgeBrandColorMapping(forge.iconKind) ?? foreground}
        />
        <Text style={styles.providerName}>{forge.displayName}</Text>
        <View accessibilityLiveRegion="polite">
          <StatusBadge label={label} leading={connected && !checking ? connectedIcon : undefined} />
        </View>
      </View>
      {!connected ? (
        <View style={styles.githubActions}>
          {client ? (
            <Button size="sm" variant="secondary" disabled={importing} onPress={handleImport}>
              Import local credentials
            </Button>
          ) : null}
          {serverId ? (
            <Button size="sm" variant="primary" onPress={handleOpenSettings}>
              Connect in Settings
            </Button>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function GitProviderRow({
  provider,
  status,
  checking,
  divider,
}: {
  provider: PimiGitProvider;
  status?: PimiGitAuthStatus;
  checking: boolean;
  divider?: boolean;
}) {
  const toast = useToast();
  const forge = getForgeDefinitionOrNeutral(provider);
  const hostname = forge.cloudHosts?.[0] ?? null;
  const command = buildForgeSignInCommand(provider, hostname);
  const handleCopy = useCallback(async () => {
    if (!command) return;
    try {
      if (await Clipboard.setStringAsync(command)) {
        toast.show("Sign-in command copied", { variant: "success" });
        return;
      }
    } catch {
      // Preserve the selectable command when the system clipboard is unavailable.
    }
    toast.error("Couldn’t copy the sign-in command");
  }, [command, toast]);

  const connected = status === "connected";
  const missing = status === "cli-missing";
  const label = checking ? "Checking…" : GIT_STATUS_LABELS[status ?? "unverified"];

  return (
    <View style={[styles.provider, divider && settingsStyles.rowBorder]}>
      <View style={styles.providerHeader}>
        <ForgeBrandIcon
          iconKind={forge.iconKind}
          size={20}
          uniProps={getForgeBrandColorMapping(forge.iconKind) ?? foreground}
        />
        <Text style={styles.providerName}>{forge.displayName}</Text>
        <View accessibilityLiveRegion="polite">
          <StatusBadge label={label} leading={connected && !checking ? connectedIcon : undefined} />
        </View>
      </View>
      {missing ? (
        <ExternalLink href={GIT_PROVIDER_DOCS[provider]} label={`Install ${forge.signIn?.cli}`} />
      ) : null}
      {command && !connected && (!checking || status) ? (
        <View style={styles.command}>
          <Text style={styles.commandText} selectable>
            {command}
          </Text>
          <ToolbarButton label={`Copy ${forge.displayName} sign-in command`} onPress={handleCopy}>
            <ThemedCopy size={14} uniProps={foregroundMuted} />
          </ToolbarButton>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { gap: theme.spacing[2] },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    justifyContent: "space-between",
  },
  note: {
    flex: 1,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  provider: {
    padding: theme.spacing[3],
    gap: theme.spacing[2],
  },
  providerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  providerName: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  githubActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexWrap: "wrap",
  },
  command: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.borderRadius.md,
    paddingLeft: theme.spacing[2],
    paddingRight: theme.spacing[1],
    paddingVertical: theme.spacing[1],
  },
  commandText: {
    flex: 1,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
  },
}));
