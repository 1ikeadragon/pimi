import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useQueryClient } from "@tanstack/react-query";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink as ExternalLinkIcon,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react-native";
import { getErrorMessage } from "@pimi/protocol/error-utils";
import type { ScmGitHubAccount } from "@pimi/protocol/messages";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PressHighlight } from "@/components/ui/press-highlight";
import { SegmentedControl, type SegmentedControlOption } from "@/components/ui/segmented-control";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToast } from "@/contexts/toast-context";
import { useFetchQuery } from "@/data/query";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { defineSettingsPage } from "@/settings-index/define";
import { SettingAnchor } from "@/settings-index/anchor";
import type { Theme } from "@/styles/theme";
import { copyToClipboard } from "@/utils/copy-to-clipboard";
import { openExternalUrl } from "@/utils/open-external-url";

const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);
const ThemedCheckCircle2 = withUnistyles(CheckCircle2);
const ThemedChevronDown = withUnistyles(ChevronDown);
const ThemedChevronRight = withUnistyles(ChevronRight);
const ThemedKeyRound = withUnistyles(KeyRound);

const successIconColor = (theme: Theme) => ({ color: theme.colors.statusSuccess });
const mutedIconColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const CLONE_PROTOCOL_OPTIONS: SegmentedControlOption<"https" | "ssh">[] = [
  { value: "https", label: "HTTPS" },
  { value: "ssh", label: "SSH" },
];

export const hostGitHubSettings = defineSettingsPage({ kind: "host", section: "github" }, () => [
  {
    id: "accounts",
    title: "GitHub accounts",
    keywords: [
      "github",
      "scm",
      "token",
      "pat",
      "oauth",
      "web",
      "sign in",
      "pr",
      "pull request",
      "enterprise",
      "auth",
    ],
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

function normalizeHostInput(host: string): string {
  const normalized = host
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
  return normalized || "github.com";
}

function buildBrowserAuthTokenUrl(host: string): string {
  const effectiveHost = normalizeHostInput(host);
  return `https://${effectiveHost}/settings/tokens/new?description=Pimi&scopes=repo,read:org,read:user`;
}

function invalidateGitHubQueries(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: ["scm", "github"] });
  void queryClient.invalidateQueries({ queryKey: ["checkoutPrStatus"] });
  void queryClient.invalidateQueries({ queryKey: ["forge-search"] });
  void queryClient.invalidateQueries({ queryKey: ["review-screen"] });
  void queryClient.invalidateQueries({ queryKey: ["review-desk"] });
  void queryClient.invalidateQueries({ queryKey: ["reviewCheckDetails"] });
  void queryClient.invalidateQueries({ queryKey: ["prPaneTimeline"] });
  void queryClient.invalidateQueries({ queryKey: ["prPanePipeline"] });
  void queryClient.invalidateQueries({ queryKey: ["pimi", "git-provider-status"] });
}

function formatSourceLabel(source: ScmGitHubAccount["source"]): string {
  switch (source) {
    case "oauth":
      return "Web OAuth";
    case "imported":
      return "Imported";
    default:
      return "Token";
  }
}

interface AccountHealthState {
  status: "ok" | "error";
  detail: string;
}

interface ActiveDeviceFlow {
  flowId: string;
  host: string;
  userCode: string;
  verificationUri: string;
  intervalSec: number;
}

interface AccountRowProps {
  account: ScmGitHubAccount;
  busy: boolean;
  testing: boolean;
  health?: AccountHealthState;
  onTest: (accountId: string) => void;
  onSetDefault: (accountId: string) => void;
  onSaveOwners: (accountId: string, owners: string[]) => void;
  onRemove: (accountId: string) => void;
}

function GitHubAccountRow({
  account,
  busy,
  testing,
  health,
  onTest,
  onSetDefault,
  onSaveOwners,
  onRemove,
}: AccountRowProps) {
  const [editingOwners, setEditingOwners] = useState(false);
  const [ownersDraft, setOwnersDraft] = useState(account.owners.join(", "));
  const avatarSource = useMemo(
    () => (account.avatarUrl ? { uri: account.avatarUrl } : null),
    [account.avatarUrl],
  );

  const handleTest = useCallback(() => onTest(account.id), [account.id, onTest]);
  const handleSetDefault = useCallback(() => onSetDefault(account.id), [account.id, onSetDefault]);
  const handleRemove = useCallback(() => onRemove(account.id), [account.id, onRemove]);
  const handleToggleOwners = useCallback(() => {
    setOwnersDraft(account.owners.join(", "));
    setEditingOwners((prev) => !prev);
  }, [account.owners]);
  const handleCancelOwners = useCallback(() => setEditingOwners(false), []);
  const handleConfirmOwners = useCallback(() => {
    onSaveOwners(account.id, parseOwnersCsv(ownersDraft));
    setEditingOwners(false);
  }, [account.id, onSaveOwners, ownersDraft]);

  const missingRepoScope =
    account.scopes.length > 0 &&
    !account.scopes.includes("repo") &&
    !account.scopes.includes("public_repo");

  const scopeSummary =
    account.scopes.length > 0 ? account.scopes.slice(0, 4).join(", ") : "fine-grained token";
  const initial = (account.name?.trim() || account.login).slice(0, 1).toUpperCase();

  return (
    <View style={styles.accountRow} testID={`github-account-${account.login}`}>
      <View style={styles.accountTop}>
        <View style={styles.accountLeading}>
          {avatarSource ? (
            <Image source={avatarSource} style={styles.avatar} />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitial}>{initial}</Text>
            </View>
          )}
          <View style={styles.accountIdentity}>
            <View style={styles.accountNameRow}>
              <Text style={styles.accountLogin} numberOfLines={1}>
                {account.name ? account.name : `@${account.login}`}
              </Text>
              {account.name ? (
                <Text style={styles.accountHandle} numberOfLines={1}>
                  @{account.login}
                </Text>
              ) : null}
              {account.isDefault ? <StatusBadge label="Default" /> : null}
              <View style={styles.sourcePill}>
                <Text style={styles.sourcePillText}>{formatSourceLabel(account.source)}</Text>
              </View>
            </View>
            <Text style={styles.accountMeta} numberOfLines={1}>
              {account.host} · {account.tokenPreview} · {scopeSummary}
            </Text>
            {account.owners.length > 0 ? (
              <Text style={styles.accountOwners} numberOfLines={1}>
                Routes: {account.owners.join(", ")}
              </Text>
            ) : null}
            {health ? (
              <View style={styles.healthRow}>
                {health.status === "ok" ? (
                  <ThemedCheckCircle2 size={12} uniProps={successIconColor} />
                ) : null}
                <Text
                  style={health.status === "ok" ? styles.healthOkText : styles.healthErrorText}
                  numberOfLines={2}
                >
                  {health.detail}
                </Text>
              </View>
            ) : null}
            {missingRepoScope ? (
              <Text style={styles.scopeWarnText}>
                Missing repo scope — private pull requests may not load.
              </Text>
            ) : null}
          </View>
        </View>
        <View style={styles.accountActions}>
          <Button
            size="xs"
            variant="secondary"
            loading={testing}
            disabled={busy}
            leftIcon={RefreshCw}
            onPress={handleTest}
          >
            Verify
          </Button>
          {!account.isDefault ? (
            <Button size="xs" variant="secondary" disabled={busy} onPress={handleSetDefault}>
              Make default
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" disabled={busy} onPress={handleToggleOwners}>
            Routing
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            leftIcon={Trash2}
            onPress={handleRemove}
          >
            Remove
          </Button>
        </View>
      </View>
      {editingOwners ? (
        <View style={styles.ownersEditor}>
          <Field
            label="Organizations or owners routed to this account"
            hint="Comma-separated GitHub orgs or usernames (e.g. acme-corp, my-team). Repos under your own username route here automatically."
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
            <Button size="xs" variant="primary" disabled={busy} onPress={handleConfirmOwners}>
              Save routing
            </Button>
            <Button size="xs" variant="ghost" onPress={handleCancelOwners}>
              Cancel
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}

interface GitHubConnectCardProps {
  hasAccounts: boolean;
  envFallbackHosts: readonly string[];
  deviceFlow: ActiveDeviceFlow | null;
  browserStepActive: boolean;
  showAdvanced: boolean;
  hostInput: string;
  oauthClientIdInput: string;
  tokenInput: string;
  ownersInput: string;
  formResetKey: number;
  formError: string | null;
  busy: boolean;
  onHostChange: (value: string) => void;
  onOAuthClientIdChange: (value: string) => void;
  onTokenChange: (value: string) => void;
  onOwnersChange: (value: string) => void;
  onSignInWithBrowser: () => void;
  onImportLocal: () => void;
  onPasteAndConnect: () => void;
  onConnectPat: () => void;
  onToggleAdvanced: () => void;
  onCopyDeviceCode: () => void;
  onReopenDeviceUrl: () => void;
  onCancelDevice: () => void;
}

function GitHubDeviceFlowCard({
  deviceFlow,
  onCopyDeviceCode,
  onReopenDeviceUrl,
  onCancelDevice,
}: {
  deviceFlow: ActiveDeviceFlow;
  onCopyDeviceCode: () => void;
  onReopenDeviceUrl: () => void;
  onCancelDevice: () => void;
}) {
  return (
    <View style={styles.deviceCard} testID="github-device-flow">
      <View style={styles.deviceHeader}>
        <ThemedLoadingSpinner size="small" uniProps={mutedIconColor} />
        <Text style={styles.deviceTitle}>Waiting for GitHub authorization…</Text>
      </View>
      <Text style={styles.muted}>Paste this code on {deviceFlow.host} to finish signing in:</Text>
      <View style={styles.deviceCodeRow}>
        <Text style={styles.deviceCode} selectable>
          {deviceFlow.userCode}
        </Text>
        <Button size="xs" variant="secondary" leftIcon={Copy} onPress={onCopyDeviceCode}>
          Copy code
        </Button>
        <Button
          size="xs"
          variant="secondary"
          leftIcon={ExternalLinkIcon}
          onPress={onReopenDeviceUrl}
        >
          Open browser
        </Button>
      </View>
      <View style={styles.deviceFooter}>
        <Button size="xs" variant="ghost" onPress={onCancelDevice}>
          Cancel
        </Button>
      </View>
    </View>
  );
}

function GitHubConnectCard(props: GitHubConnectCardProps) {
  const {
    hasAccounts,
    envFallbackHosts,
    deviceFlow,
    browserStepActive,
    showAdvanced,
    hostInput,
    oauthClientIdInput,
    tokenInput,
    ownersInput,
    formResetKey,
    formError,
    busy,
    onHostChange,
    onOAuthClientIdChange,
    onTokenChange,
    onOwnersChange,
    onSignInWithBrowser,
    onImportLocal,
    onPasteAndConnect,
    onConnectPat,
    onToggleAdvanced,
    onCopyDeviceCode,
    onReopenDeviceUrl,
    onCancelDevice,
  } = props;

  if (deviceFlow) {
    return (
      <SettingsCard>
        <View style={styles.connectBox}>
          <GitHubDeviceFlowCard
            deviceFlow={deviceFlow}
            onCopyDeviceCode={onCopyDeviceCode}
            onReopenDeviceUrl={onReopenDeviceUrl}
            onCancelDevice={onCancelDevice}
          />
        </View>
      </SettingsCard>
    );
  }

  return (
    <SettingsCard>
      <View style={styles.connectBox}>
        <View style={styles.connectHeader}>
          <Text style={styles.connectTitle}>
            {hasAccounts ? "Add another GitHub account" : "Connect GitHub"}
          </Text>
          <Text style={styles.muted}>
            Sign in via browser or import your existing local GitHub credentials.
            {envFallbackHosts.length > 0
              ? ` Active environment token detected for ${envFallbackHosts.join(", ")}.`
              : ""}
          </Text>
        </View>

        <View style={styles.primaryActions}>
          <Button
            variant="primary"
            disabled={busy}
            leftIcon={Globe}
            onPress={onSignInWithBrowser}
            testID="github-web-signin-button"
          >
            Sign in with GitHub
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            leftIcon={Download}
            onPress={onImportLocal}
            testID="github-import-button"
          >
            Import existing login
          </Button>
        </View>

        {browserStepActive ? (
          <View style={styles.browserStepCard} testID="github-browser-step">
            <Text style={styles.browserStepHint}>
              1. Click <Text style={styles.strong}>Generate token</Text> in the GitHub tab that just
              opened (scopes are pre-selected).{"\n"}
              2. Copy the token, then click <Text style={styles.strong}>Paste & connect</Text>.
            </Text>
            <View style={styles.tokenInlineRow}>
              <View style={styles.tokenInputFlex}>
                <FormTextInput
                  initialValue={tokenInput}
                  resetKey={formResetKey}
                  onChangeText={onTokenChange}
                  placeholder="ghp_… or github_pat_…"
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  onSubmitEditing={onConnectPat}
                  testID="github-token-input"
                />
              </View>
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                leftIcon={ClipboardPaste}
                onPress={onPasteAndConnect}
                testID="github-paste-connect-button"
              >
                Paste & connect
              </Button>
              {tokenInput.trim() ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onPress={onConnectPat}
                  testID="github-connect-button"
                >
                  Connect
                </Button>
              ) : null}
            </View>
          </View>
        ) : null}

        {formError ? <Text style={styles.errorText}>{formError}</Text> : null}

        <PressHighlight onPress={onToggleAdvanced} style={styles.advancedToggle}>
          {showAdvanced ? (
            <ThemedChevronDown size={13} uniProps={mutedIconColor} />
          ) : (
            <ThemedChevronRight size={13} uniProps={mutedIconColor} />
          )}
          <ThemedKeyRound size={12} uniProps={mutedIconColor} />
          <Text style={styles.advancedToggleText}>
            Enterprise host, OAuth Client ID, or manual token
          </Text>
        </PressHighlight>

        {showAdvanced ? (
          <View style={styles.advancedFields}>
            <Field
              label="GitHub host"
              hint="Default is github.com. Enter your GitHub Enterprise hostname if self-hosted."
            >
              <FormTextInput
                initialValue={hostInput}
                onChangeText={onHostChange}
                placeholder="github.com"
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-host-input"
              />
            </Field>
            <Field
              label="OAuth App Client ID (optional)"
              hint="Enables zero-paste Device Code browser login (or set PIMI_GITHUB_OAUTH_CLIENT_ID on this host)."
            >
              <FormTextInput
                initialValue={oauthClientIdInput}
                onChangeText={onOAuthClientIdChange}
                placeholder="Ov23li…"
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-oauth-client-id-input"
              />
            </Field>
            {!browserStepActive ? (
              <Field
                label="Personal access token"
                hint="Classic token (repo, read:org) or Fine-grained token."
              >
                <FormTextInput
                  initialValue={tokenInput}
                  resetKey={formResetKey}
                  onChangeText={onTokenChange}
                  placeholder="ghp_… or github_pat_…"
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  onSubmitEditing={onConnectPat}
                  testID="github-token-input"
                />
              </Field>
            ) : null}
            <Field
              label="Auto-route orgs / owners (optional)"
              hint="Comma-separated orgs or usernames that should always use this account."
            >
              <FormTextInput
                initialValue={ownersInput}
                resetKey={formResetKey}
                onChangeText={onOwnersChange}
                placeholder="my-org, my-team"
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-owners-input"
              />
            </Field>
            {!browserStepActive && tokenInput.trim() ? (
              <View style={styles.advancedActions}>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  onPress={onConnectPat}
                  testID="github-connect-button"
                >
                  Connect token
                </Button>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </SettingsCard>
  );
}

export function HostGitHubPage({ serverId }: { serverId: string }) {
  const connected = useHostRuntimeIsConnected(serverId);
  const client = useHostRuntimeClient(serverId);
  const queryClient = useQueryClient();
  const toast = useToast();

  const [showConnectPanel, setShowConnectPanel] = useState(false);
  const [browserStepActive, setBrowserStepActive] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [hostInput, setHostInput] = useState("github.com");
  const [oauthClientIdInput, setOauthClientIdInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [ownersInput, setOwnersInput] = useState("");
  const [formResetKey, setFormResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [testingAccountId, setTestingAccountId] = useState<string | null>(null);
  const [healthByAccount, setHealthByAccount] = useState<Record<string, AccountHealthState>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deviceFlow, setDeviceFlow] = useState<ActiveDeviceFlow | null>(null);

  const deviceFlowRef = useRef<ActiveDeviceFlow | null>(null);
  deviceFlowRef.current = deviceFlow;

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

  const accounts = data?.accounts ?? [];
  const envFallbackHosts = data?.envFallbackHosts ?? [];
  const cloneProtocol = data?.cloneProtocol ?? "https";
  const oauthDeviceAvailable = Boolean(data?.oauthDeviceAvailable || oauthClientIdInput.trim());

  const cancelActiveDeviceFlow = useCallback(async () => {
    const active = deviceFlowRef.current;
    setDeviceFlow(null);
    if (active && client) {
      await client.cancelScmGitHubOAuthDevice({ flowId: active.flowId }).catch(() => {});
    }
  }, [client]);

  useEffect(() => {
    return () => {
      const active = deviceFlowRef.current;
      if (active && client) {
        void client.cancelScmGitHubOAuthDevice({ flowId: active.flowId }).catch(() => {});
      }
    };
  }, [client]);

  useEffect(() => {
    if (!deviceFlow || !client) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      timer = setTimeout(() => {
        void tick();
      }, delayMs);
    };

    const tick = async () => {
      if (cancelled) return;
      try {
        const result = await client.pollScmGitHubOAuthDevice({
          flowId: deviceFlow.flowId,
          owners: parseOwnersCsv(ownersInput),
        });
        if (cancelled) return;
        if (result.state === "authorized" && result.account) {
          setDeviceFlow(null);
          setShowConnectPanel(false);
          setBrowserStepActive(false);
          setOwnersInput("");
          setFormResetKey((n) => n + 1);
          toast.show(`Connected GitHub as @${result.account.login}`, { variant: "success" });
          invalidateGitHubQueries(queryClient);
          void refetch();
          return;
        }
        if (result.state === "pending" || result.state === "slow_down") {
          const nextSec = Math.max(5, result.interval ?? deviceFlow.intervalSec);
          schedule(nextSec * 1000);
          return;
        }
        setDeviceFlow(null);
        setFormError(result.error ?? "GitHub sign-in did not complete.");
      } catch (error) {
        if (cancelled) return;
        setDeviceFlow(null);
        setFormError(getErrorMessage(error));
      }
    };

    schedule(Math.max(5, deviceFlow.intervalSec) * 1000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [client, deviceFlow, ownersInput, queryClient, refetch, toast]);

  const submitToken = useCallback(
    async (rawToken: string) => {
      if (!client) return;
      const token = rawToken.trim();
      if (!token) {
        setFormError("Paste a GitHub token to finish signing in.");
        return;
      }
      setBusy(true);
      setFormError(null);
      try {
        const response = await client.connectScmGitHubPat({
          host: normalizeHostInput(hostInput),
          token,
          owners: parseOwnersCsv(ownersInput),
        });
        if (response.error || !response.account) {
          setFormError(response.error ?? "Could not verify GitHub token.");
          return;
        }
        setTokenInput("");
        setOwnersInput("");
        setBrowserStepActive(false);
        setShowConnectPanel(false);
        setFormResetKey((n) => n + 1);
        toast.show(`Connected GitHub as @${response.account.login}`, { variant: "success" });
        invalidateGitHubQueries(queryClient);
        void refetch();
      } catch (error) {
        setFormError(getErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [client, hostInput, ownersInput, queryClient, refetch, toast],
  );

  const handleConnectPat = useCallback(() => {
    void submitToken(tokenInput);
  }, [submitToken, tokenInput]);

  const handlePasteAndConnect = useCallback(async () => {
    setFormError(null);
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (!text) {
        setFormError("Clipboard is empty. Copy the token from GitHub first.");
        return;
      }
      setTokenInput(text);
      await submitToken(text);
    } catch (error) {
      setFormError(getErrorMessage(error));
    }
  }, [submitToken]);

  const handleSignInWithBrowser = useCallback(async () => {
    setFormError(null);
    const effectiveHost = normalizeHostInput(hostInput);

    if (client && oauthDeviceAvailable) {
      setBusy(true);
      try {
        const started = await client.startScmGitHubOAuthDevice({
          host: effectiveHost,
          clientId: oauthClientIdInput.trim() || undefined,
        });
        if (started.error || !started.flowId || !started.userCode || !started.verificationUri) {
          setFormError(started.error ?? "Could not start GitHub browser sign-in.");
          return;
        }
        const nextFlow: ActiveDeviceFlow = {
          flowId: started.flowId,
          host: started.host ?? effectiveHost,
          userCode: started.userCode,
          verificationUri: started.verificationUri,
          intervalSec: started.interval ?? 5,
        };
        setDeviceFlow(nextFlow);
        await copyToClipboard(nextFlow.userCode).catch(() => {});
        toast.show(`Code ${nextFlow.userCode} copied — finish sign-in in your browser`, {
          variant: "success",
        });
        void openExternalUrl(nextFlow.verificationUri);
      } catch (error) {
        setFormError(getErrorMessage(error));
      } finally {
        setBusy(false);
      }
      return;
    }

    setBrowserStepActive(true);
    void openExternalUrl(buildBrowserAuthTokenUrl(effectiveHost));
  }, [client, hostInput, oauthClientIdInput, oauthDeviceAvailable, toast]);

  const handleCopyDeviceCode = useCallback(() => {
    if (!deviceFlow) return;
    void copyToClipboard(deviceFlow.userCode);
    toast.show("Copied verification code", { variant: "success" });
  }, [deviceFlow, toast]);

  const handleReopenDeviceUrl = useCallback(() => {
    if (!deviceFlow) return;
    void openExternalUrl(deviceFlow.verificationUri);
  }, [deviceFlow]);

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
      setShowConnectPanel(false);
      setBrowserStepActive(false);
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
      setTestingAccountId(accountId);
      try {
        const result = await client.testScmGitHubAccount({ accountId });
        if (!result.ok) {
          const message = result.error ?? "Token verification failed.";
          setHealthByAccount((prev) => ({
            ...prev,
            [accountId]: { status: "error", detail: message },
          }));
          toast.error(message);
          return;
        }
        const quota =
          result.rateLimitRemaining !== null && result.rateLimitLimit !== null
            ? `${result.rateLimitRemaining.toLocaleString()}/${result.rateLimitLimit.toLocaleString()} API quota`
            : "Healthy";
        setHealthByAccount((prev) => ({
          ...prev,
          [accountId]: { status: "ok", detail: `Verified · ${quota}` },
        }));
      } catch (error) {
        const message = getErrorMessage(error);
        setHealthByAccount((prev) => ({
          ...prev,
          [accountId]: { status: "error", detail: message },
        }));
        toast.error(message);
      } finally {
        setBusy(false);
        setTestingAccountId(null);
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
        toast.show("Saved routing rules", { variant: "success" });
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
        setHealthByAccount((prev) => {
          const next = { ...prev };
          delete next[accountId];
          return next;
        });
        toast.show("Removed GitHub account", { variant: "success" });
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
    async (nextProtocol: "https" | "ssh") => {
      if (!client) return;
      try {
        const result = await client.updateScmGitHubAccount({ cloneProtocol: nextProtocol });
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

  const handleToggleAddPanel = useCallback(() => {
    setFormError(null);
    setShowConnectPanel((prev) => !prev);
  }, []);

  const handleToggleAdvanced = useCallback(() => {
    setShowAdvanced((prev) => !prev);
  }, []);

  const handleCancelDevice = useCallback(() => {
    void cancelActiveDeviceFlow();
  }, [cancelActiveDeviceFlow]);

  const addAccountTrailing = useMemo(
    () =>
      accounts.length > 0 ? (
        <Button
          size="xs"
          variant="secondary"
          leftIcon={Plus}
          onPress={handleToggleAddPanel}
          testID="github-toggle-add-button"
        >
          {showConnectPanel ? "Close" : "Add account"}
        </Button>
      ) : undefined,
    [accounts.length, handleToggleAddPanel, showConnectPanel],
  );

  if (!connected) {
    return (
      <Alert
        size="md"
        variant="warning"
        title="Host offline"
        description="Connect this host to manage GitHub accounts."
      />
    );
  }

  const connectCard = (
    <GitHubConnectCard
      hasAccounts={accounts.length > 0}
      envFallbackHosts={envFallbackHosts}
      deviceFlow={deviceFlow}
      browserStepActive={browserStepActive}
      showAdvanced={showAdvanced}
      hostInput={hostInput}
      oauthClientIdInput={oauthClientIdInput}
      tokenInput={tokenInput}
      ownersInput={ownersInput}
      formResetKey={formResetKey}
      formError={formError}
      busy={busy}
      onHostChange={setHostInput}
      onOAuthClientIdChange={setOauthClientIdInput}
      onTokenChange={setTokenInput}
      onOwnersChange={setOwnersInput}
      onSignInWithBrowser={handleSignInWithBrowser}
      onImportLocal={handleImportLocal}
      onPasteAndConnect={handlePasteAndConnect}
      onConnectPat={handleConnectPat}
      onToggleAdvanced={handleToggleAdvanced}
      onCopyDeviceCode={handleCopyDeviceCode}
      onReopenDeviceUrl={handleReopenDeviceUrl}
      onCancelDevice={handleCancelDevice}
    />
  );

  let accountsSectionContent: React.ReactNode = connectCard;
  if (isLoading && accounts.length === 0) {
    accountsSectionContent = (
      <SettingsCard>
        <View style={styles.loadingState}>
          <ThemedLoadingSpinner size="small" uniProps={mutedIconColor} />
          <Text style={styles.muted}>Checking GitHub accounts…</Text>
        </View>
      </SettingsCard>
    );
  } else if (accounts.length > 0) {
    accountsSectionContent = (
      <SettingsCard>
        {accounts.map((account, index) => (
          <View key={account.id} style={index > 0 ? styles.divider : undefined}>
            <GitHubAccountRow
              account={account}
              busy={busy}
              testing={testingAccountId === account.id}
              health={healthByAccount[account.id]}
              onTest={handleTestAccount}
              onSetDefault={handleSetDefault}
              onSaveOwners={handleSaveOwners}
              onRemove={handleRemoveAccount}
            />
          </View>
        ))}
      </SettingsCard>
    );
  }

  const showSecondaryConnectCard = accounts.length > 0 && (showConnectPanel || Boolean(deviceFlow));

  return (
    <View style={styles.page} testID="settings-github-page">
      <SettingAnchor id="accounts">
        <SettingsSection
          title="GitHub accounts"
          info="Pimi talks directly to GitHub over HTTPS without relying on the gh CLI. Credentials are stored privately (0600) on this host."
          trailing={addAccountTrailing}
        >
          {accountsSectionContent}
        </SettingsSection>
      </SettingAnchor>

      {showSecondaryConnectCard ? (
        <SettingsSection title="Connect another account">{connectCard}</SettingsSection>
      ) : null}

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
  loadingState: {
    flexDirection: "row",
    alignItems: "center",
    padding: theme.spacing[4],
    gap: theme.spacing[2],
  },
  connectBox: {
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  connectHeader: {
    gap: 4,
  },
  connectTitle: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  muted: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
    lineHeight: 18,
  },
  strong: {
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  primaryActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexWrap: "wrap",
  },
  browserStepCard: {
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    gap: theme.spacing[2],
  },
  browserStepHint: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
    lineHeight: 19,
  },
  tokenInlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexWrap: "wrap",
  },
  tokenInputFlex: {
    flex: 1,
    minWidth: 200,
  },
  deviceCard: {
    gap: theme.spacing[2],
  },
  deviceHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  deviceTitle: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  deviceCodeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexWrap: "wrap",
  },
  deviceCode: {
    fontSize: 18,
    fontFamily: theme.fontFamily.mono,
    fontWeight: theme.fontWeight.semibold,
    letterSpacing: 2,
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1.5],
  },
  deviceFooter: {
    flexDirection: "row",
    alignItems: "center",
  },
  errorText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.statusDanger,
  },
  advancedToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    paddingVertical: 4,
    paddingHorizontal: 6,
    marginLeft: -6,
    borderRadius: theme.borderRadius.md,
  },
  advancedToggleText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  advancedFields: {
    gap: theme.spacing[3],
    paddingTop: theme.spacing[2],
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  advancedActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  divider: {
    borderTopWidth: theme.borderWidth[1],
    borderTopColor: theme.colors.border,
  },
  accountRow: {
    padding: theme.spacing[3.5],
    gap: theme.spacing[3],
  },
  accountTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
    flexWrap: "wrap",
  },
  accountLeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    flex: 1,
    minWidth: 220,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.surface2,
  },
  avatarFallback: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foregroundMuted,
  },
  accountIdentity: {
    flex: 1,
    minWidth: 160,
    gap: 2,
  },
  accountNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    flexWrap: "wrap",
  },
  accountLogin: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
  },
  accountHandle: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  sourcePill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface2,
  },
  sourcePillText: {
    fontSize: 11,
    color: theme.colors.foregroundMuted,
    fontWeight: theme.fontWeight.medium,
  },
  accountMeta: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  accountOwners: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foreground,
  },
  healthRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  healthOkText: {
    fontSize: 12,
    color: theme.colors.statusSuccess,
  },
  healthErrorText: {
    fontSize: 12,
    color: theme.colors.statusDanger,
  },
  scopeWarnText: {
    fontSize: 12,
    color: theme.colors.statusWarning,
    marginTop: 2,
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
}));
