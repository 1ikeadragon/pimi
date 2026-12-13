import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { StyleSheet } from "react-native-unistyles";
import { getErrorMessage } from "@pimi/protocol/error-utils";
import type { ScmGitHubAccount } from "@pimi/protocol/messages";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "@/components/ui/external-link";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/contexts/toast-context";
import { useFetchQuery } from "@/data/query";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { defineSettingsPage } from "@/settings-index/define";
import { SettingAnchor } from "@/settings-index/anchor";
import type { Theme } from "@/styles/theme";

const CLONE_PROTOCOL_OPTIONS: SegmentedControlOption<"https" | "ssh">[] = [
  { value: "https", label: "HTTPS" },
  { value: "ssh", label: "SSH" },
];

export const hostGitHubSettings = defineSettingsPage({ kind: "host", section: "github" }, () => [
  {
    id: "accounts",
    title: "GitHub accounts",
    keywords: ["github", "scm", "token", "pat", "pr", "pull request", "enterprise", "auth"],
  },
  {
    id: "cloneProtocol",
    title: "Clone protocol",
    keywords: ["git", "clone", "https", "ssh", "github"],
  },
]);

function parseOwnersCsv(value: string): string[] {
  return value
    .split(/[,\s]+/)
    .map((entry) => entry.trim().replace(/^@/, ""))
    .filter(Boolean);
}

function buildCreateTokenUrl(host: string): string {
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  const effectiveHost = normalized || "github.com";
  return `https://${effectiveHost}/settings/tokens/new?description=Pimi&scopes=repo,read:org`;
}

function invalidateGitHubQueries(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ["scm", "github"] });
  void queryClient.invalidateQueries({ queryKey: ["checkoutPrStatus"] });
  void queryClient.invalidateQueries({ queryKey: ["forgeSearch"] });
  void queryClient.invalidateQueries({ queryKey: ["review"] });
}

interface AccountRowProps {
  account: ScmGitHubAccount;
  busy: boolean;
  onTest: (accountId: string) => void;
  onSetDefault: (accountId: string) => void;
  onSaveOwners: (accountId: string, owners: string[]) => void;
  onRemove: (accountId: string) => void;
}

function GitHubAccountRow({
  account,
  busy,
  onTest,
  onSetDefault,
  onSaveOwners,
  onRemove,
}: AccountRowProps) {
  const [editingOwners, setEditingOwners] = useState(false);
  const [ownersDraft, setOwnersDraft] = useState(account.owners.join(", "));

  const handleTest = useCallback(() => onTest(account.id), [account.id, onTest]);
  const handleSetDefault = useCallback(() => onSetDefault(account.id), [account.id, onSetDefault]);
  const handleRemove = useCallback(() => onRemove(account.id), [account.id, onRemove]);
  const handleStartEditOwners = useCallback(() => {
    setOwnersDraft(account.owners.join(", "));
    setEditingOwners(true);
  }, [account.owners]);
  const handleCancelOwners = useCallback(() => setEditingOwners(false), []);
  const handleConfirmOwners = useCallback(() => {
    onSaveOwners(account.id, parseOwnersCsv(ownersDraft));
    setEditingOwners(false);
  }, [account.id, onSaveOwners, ownersDraft]);

  const subtitleParts = [
    account.host,
    account.tokenPreview,
    account.scopes.length > 0
      ? account.scopes.slice(0, 4).join(", ")
      : "fine-grained / no classic scopes",
  ];

  return (
    <View style={styles.accountRow} testID={`github-account-${account.login}`}>
      <View style={styles.accountTop}>
        <View style={styles.accountIdentity}>
          <View style={styles.accountNameRow}>
            <Text style={styles.accountLogin}>@{account.login}</Text>
            {account.isDefault ? <StatusBadge label="Default" /> : null}
          </View>
          <Text style={styles.accountMeta} numberOfLines={1}>
            {subtitleParts.join(" · ")}
          </Text>
          {account.owners.length > 0 ? (
            <Text style={styles.accountOwners} numberOfLines={1}>
              Auto-routed owners: {account.owners.join(", ")}
            </Text>
          ) : null}
        </View>
        <View style={styles.accountActions}>
          <Button size="sm" variant="secondary" disabled={busy} onPress={handleTest}>
            Test
          </Button>
          {!account.isDefault ? (
            <Button size="sm" variant="secondary" disabled={busy} onPress={handleSetDefault}>
              Make default
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" disabled={busy} onPress={handleStartEditOwners}>
            Owners
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onPress={handleRemove}>
            Remove
          </Button>
        </View>
      </View>
      {editingOwners ? (
        <View style={styles.ownersEditor}>
          <Field
            label="Organizations or owners routed to this account"
            hint="Comma-separated GitHub orgs or usernames (e.g. my-org, personal-user). Repos matching this account's own login already route here automatically."
          >
            <FormTextInput
              initialValue={ownersDraft}
              resetKey={account.id}
              onChangeText={setOwnersDraft}
              placeholder="org-one, org-two"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </Field>
          <View style={styles.ownersActions}>
            <Button size="sm" variant="primary" disabled={busy} onPress={handleConfirmOwners}>
              Save owners
            </Button>
            <Button size="sm" variant="ghost" onPress={handleCancelOwners}>
              Cancel
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function HostGitHubPage({ serverId }: { serverId: string }) {
  const connected = useHostRuntimeIsConnected(serverId);
  const client = useHostRuntimeClient(serverId);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [hostInput, setHostInput] = useState("github.com");
  const [tokenInput, setTokenInput] = useState("");
  const [ownersInput, setOwnersInput] = useState("");
  const [formResetKey, setFormResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const queryKey = useMemo(() => ["scm", "github", "status", serverId] as const, [serverId]);
  const { data, isLoading, refetch } = useFetchQuery({
    queryKey,
    dataShape: "value",
    staleTimeMs: 15_000,
    enabled: connected && Boolean(client),
    queryFn: async () => {
      if (!client) throw new Error("Host is not connected");
      return client.getScmGitHubStatus();
    },
  });

  const handleConnectPat = useCallback(async () => {
    if (!client) return;
    const token = tokenInput.trim();
    if (!token) {
      setFormError("Paste a GitHub Personal Access Token.");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const response = await client.connectScmGitHubPat({
        host: hostInput.trim() || "github.com",
        token,
        owners: parseOwnersCsv(ownersInput),
      });
      if (response.error || !response.account) {
        setFormError(response.error ?? "Could not verify GitHub token.");
        return;
      }
      setTokenInput("");
      setOwnersInput("");
      setFormResetKey((n) => n + 1);
      toast.show(`Connected GitHub as @${response.account.login}`, { variant: "success" });
      invalidateGitHubQueries(queryClient);
      void refetch();
    } catch (error) {
      setFormError(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [client, hostInput, ownersInput, queryClient, refetch, toast, tokenInput]);

  const handleImportLocal = useCallback(async () => {
    if (!client) return;
    setBusy(true);
    setFormError(null);
    try {
      const response = await client.importScmGitHubLocal();
      if (response.importedCount === 0) {
        toast.error(response.error ?? "No valid local GitHub credentials found.");
        return;
      }
      toast.show(
        `Imported ${response.importedCount} GitHub ${response.importedCount === 1 ? "account" : "accounts"}`,
        { variant: "success" },
      );
      invalidateGitHubQueries(queryClient);
      void refetch();
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [client, queryClient, refetch, toast]);

  const handleTestAccount = useCallback(
    async (accountId: string) => {
      if (!client) return;
      setBusy(true);
      try {
        const result = await client.testScmGitHubAccount({ accountId });
        if (!result.ok) {
          toast.error(result.error ?? "GitHub token verification failed.");
          return;
        }
        const quota =
          result.rateLimitRemaining !== null && result.rateLimitLimit !== null
            ? ` (${result.rateLimitRemaining}/${result.rateLimitLimit} API quota left)`
            : "";
        toast.show(`Connected as @${result.login ?? "github"}${quota}`, { variant: "success" });
      } catch (error) {
        toast.error(getErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [client, toast],
  );

  const handleSetDefault = useCallback(
    async (accountId: string) => {
      if (!client) return;
      setBusy(true);
      try {
        const result = await client.updateScmGitHubAccount({ accountId, setAsDefault: true });
        if (result.error) {
          toast.error(result.error);
          return;
        }
        toast.show("Updated default GitHub account", { variant: "success" });
        invalidateGitHubQueries(queryClient);
        void refetch();
      } catch (error) {
        toast.error(getErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [client, queryClient, refetch, toast],
  );

  const handleSaveOwners = useCallback(
    async (accountId: string, owners: string[]) => {
      if (!client) return;
      setBusy(true);
      try {
        const result = await client.updateScmGitHubAccount({ accountId, owners });
        if (result.error) {
          toast.error(result.error);
          return;
        }
        toast.show("Saved owner routing rules", { variant: "success" });
        invalidateGitHubQueries(queryClient);
        void refetch();
      } catch (error) {
        toast.error(getErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [client, queryClient, refetch, toast],
  );

  const handleRemoveAccount = useCallback(
    async (accountId: string) => {
      if (!client) return;
      setBusy(true);
      try {
        const result = await client.removeScmGitHubAccount({ accountId });
        if (result.error) {
          toast.error(result.error);
          return;
        }
        toast.show("Disconnected GitHub account", { variant: "success" });
        invalidateGitHubQueries(queryClient);
        void refetch();
      } catch (error) {
        toast.error(getErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [client, queryClient, refetch, toast],
  );

  const handleCloneProtocolChange = useCallback(
    async (cloneProtocol: "https" | "ssh") => {
      if (!client) return;
      try {
        const result = await client.updateScmGitHubAccount({ cloneProtocol });
        if (result.error) {
          toast.error(result.error);
          return;
        }
        void refetch();
      } catch (error) {
        toast.error(getErrorMessage(error));
      }
    },
    [client, refetch, toast],
  );

  const createTokenUrl = buildCreateTokenUrl(hostInput);
  const createTokenLink = useMemo(
    () => <ExternalLink href={createTokenUrl} label="Create token on GitHub" />,
    [createTokenUrl],
  );

  if (!connected) {
    return (
      <Alert
        size="md"
        variant="warning"
        title="Host offline"
        description="Connect this host to configure GitHub accounts."
      />
    );
  }

  const accounts = data?.accounts ?? [];
  const envFallbackHosts = data?.envFallbackHosts ?? [];
  const cloneProtocol = data?.cloneProtocol ?? "https";

  let accountsCardBody: React.ReactNode;
  if (isLoading && accounts.length === 0) {
    accountsCardBody = (
      <View style={styles.emptyState}>
        <Text style={styles.muted}>Loading GitHub accounts…</Text>
      </View>
    );
  } else if (accounts.length === 0) {
    accountsCardBody = (
      <View style={styles.emptyState}>
        <Text style={styles.muted}>
          No GitHub accounts saved in Pimi yet.
          {envFallbackHosts.length > 0
            ? ` Environment token detected for ${envFallbackHosts.join(", ")}.`
            : ""}
        </Text>
        <Button size="sm" variant="secondary" disabled={busy} onPress={handleImportLocal}>
          Import existing credentials
        </Button>
      </View>
    );
  } else {
    accountsCardBody = accounts.map((account, index) => (
      <View key={account.id} style={index > 0 ? styles.divider : undefined}>
        <GitHubAccountRow
          account={account}
          busy={busy}
          onTest={handleTestAccount}
          onSetDefault={handleSetDefault}
          onSaveOwners={handleSaveOwners}
          onRemove={handleRemoveAccount}
        />
      </View>
    ));
  }

  return (
    <View style={styles.page} testID="settings-github-page">
      <SettingAnchor id="accounts">
        <SettingsSection
          title="GitHub accounts"
          info="Pimi talks directly to the GitHub API—no gh CLI required. Connect multiple personal, work, or Enterprise accounts and route repositories automatically by owner."
        >
          <SettingsCard>{accountsCardBody}</SettingsCard>
        </SettingsSection>
      </SettingAnchor>

      <SettingsSection
        title="Connect an account"
        info="Tokens are verified immediately against GitHub and stored privately (0600) on this host."
      >
        <SettingsCard>
          <View style={styles.form}>
            <Field label="GitHub host" hint="Use github.com or your GitHub Enterprise hostname.">
              <FormTextInput
                initialValue={hostInput}
                onChangeText={setHostInput}
                placeholder="github.com"
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-host-input"
              />
            </Field>
            <Field
              label="Personal access token"
              hint="Classic PAT (repo, read:org) or Fine-grained token with Pull requests, Contents, Issues, and Checks read/write."
              trailing={createTokenLink}
              error={formError}
            >
              <FormTextInput
                initialValue=""
                resetKey={formResetKey}
                onChangeText={setTokenInput}
                placeholder="ghp_… or github_pat_…"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-token-input"
              />
            </Field>
            <Field
              label="Auto-route orgs / owners (optional)"
              hint="Comma-separated orgs or usernames that should always use this account."
            >
              <FormTextInput
                initialValue=""
                resetKey={formResetKey}
                onChangeText={setOwnersInput}
                placeholder="my-org, my-team"
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-owners-input"
              />
            </Field>
            <View style={styles.formActions}>
              <Button
                variant="primary"
                disabled={busy || !tokenInput.trim()}
                onPress={handleConnectPat}
                testID="github-connect-button"
              >
                Connect account
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onPress={handleImportLocal}
                testID="github-import-button"
              >
                Import existing credentials
              </Button>
            </View>
          </View>
        </SettingsCard>
      </SettingsSection>

      <SettingAnchor id="cloneProtocol">
        <SettingsSection title="Repository defaults">
          <SettingsCard>
            <SettingsRow
              label="Clone protocol"
              hint="Protocol used when cloning GitHub repositories from Pimi."
            >
              <SegmentedControl
                size="sm"
                options={CLONE_PROTOCOL_OPTIONS}
                value={cloneProtocol}
                onValueChange={handleCloneProtocolChange}
                testID="github-clone-protocol"
              />
            </SettingsRow>
          </SettingsCard>
        </SettingsSection>
      </SettingAnchor>
    </View>
  );
}

const styles = StyleSheet.create((theme: Theme) => ({
  page: {
    gap: theme.spacing[6],
  },
  emptyState: {
    padding: theme.spacing[4],
    gap: theme.spacing[3],
    alignItems: "flex-start",
  },
  muted: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  divider: {
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  accountRow: {
    padding: theme.spacing[3],
    gap: theme.spacing[3],
  },
  accountTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
    flexWrap: "wrap",
  },
  accountIdentity: {
    flex: 1,
    minWidth: 180,
    gap: 2,
  },
  accountNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  accountLogin: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  accountMeta: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  accountOwners: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
  },
  accountActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    flexWrap: "wrap",
  },
  ownersEditor: {
    gap: theme.spacing[2],
    paddingTop: theme.spacing[2],
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  ownersActions: {
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  form: {
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  formActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexWrap: "wrap",
    paddingTop: theme.spacing[1],
  },
}));
