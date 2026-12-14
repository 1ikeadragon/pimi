import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Text, View, type PressableStateCallbackType } from "react-native";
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
  MoreHorizontal,
  Plus,
} from "lucide-react-native";
import { getErrorMessage } from "@pimi/protocol/error-utils";
import type { ScmGitHubAccount } from "@pimi/protocol/messages";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
const ThemedMoreHorizontal = withUnistyles(MoreHorizontal);

const successIconColor = (theme: Theme) => ({ color: theme.colors.statusSuccess });
const mutedIconColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const CLONE_PROTOCOL_OPTIONS: SegmentedControlOption<"https" | "ssh">[] = [
  { value: "https", label: "HTTPS" },
  { value: "ssh", label: "SSH" },
];

export const hostGitHubSettings = defineSettingsPage({ kind: "host", section: "scm" }, () => [
  {
    id: "accounts",
    title: "GitHub",
    keywords: [
      "scm",
      "source control",
      "github",
      "account",
      "sign in",
      "pull request",
      "pr",
      "token",
      "enterprise",
    ],
  },
  {
    id: "cloneProtocol",
    title: "Git",
    keywords: ["git", "clone", "https", "ssh", "scm"],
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

function AccountAvatar({
  avatarUrl,
  label,
  size,
}: {
  avatarUrl: string | null;
  label: string;
  size: "sm" | "md";
}) {
  const source = useMemo(() => (avatarUrl ? { uri: avatarUrl } : null), [avatarUrl]);
  const initial = label.trim().slice(0, 1).toUpperCase() || "G";
  if (source) {
    return <Image source={source} style={size === "sm" ? styles.avatarSm : styles.avatarMd} />;
  }
  return (
    <View style={size === "sm" ? styles.avatarFallbackSm : styles.avatarFallbackMd}>
      <Text style={size === "sm" ? styles.avatarInitialSm : styles.avatarInitialMd}>{initial}</Text>
    </View>
  );
}

function switcherTriggerStyle({
  hovered,
  pressed,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.switcherTrigger, (hovered || pressed) && styles.switcherTriggerHover];
}

function overflowButtonStyle({
  hovered,
  pressed,
}: PressableStateCallbackType & { hovered?: boolean }) {
  return [styles.overflowButton, (hovered || pressed) && styles.overflowButtonHover];
}

function ActiveAccountSwitcher({
  accounts,
  busy,
  onSelectAccount,
  onImportLocal,
  onAddAccount,
}: {
  accounts: readonly ScmGitHubAccount[];
  busy: boolean;
  onSelectAccount: (accountId: string) => void;
  onImportLocal: () => void;
  onAddAccount: () => void;
}) {
  const activeAccount = accounts.find((a) => a.isDefault) ?? accounts[0];
  if (!activeAccount) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={busy}
        style={switcherTriggerStyle}
        testID="scm-github-account-switcher"
      >
        <AccountAvatar
          avatarUrl={activeAccount.avatarUrl}
          label={activeAccount.name || activeAccount.login}
          size="sm"
        />
        <Text style={styles.switcherLabel} numberOfLines={1}>
          @{activeAccount.login}
        </Text>
        <ThemedChevronDown size={13} uniProps={mutedIconColor} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" width={240} testID="scm-github-account-menu">
        {accounts.map((account) => (
          <AccountSwitcherItem key={account.id} account={account} onSelect={onSelectAccount} />
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onImportLocal} disabled={busy}>
          Import accounts from this device
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onAddAccount} disabled={busy}>
          Add another account…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountSwitcherItem({
  account,
  onSelect,
}: {
  account: ScmGitHubAccount;
  onSelect: (accountId: string) => void;
}) {
  const handleSelect = useCallback(() => onSelect(account.id), [account.id, onSelect]);
  const description = account.host !== "github.com" ? account.host : (account.name ?? undefined);
  return (
    <DropdownMenuItem
      selected={account.isDefault}
      showSelectedCheck
      description={description}
      onSelect={handleSelect}
      testID={`scm-github-switch-${account.login}`}
    >
      @{account.login}
    </DropdownMenuItem>
  );
}

interface AccountRowProps {
  account: ScmGitHubAccount;
  showActiveBadge: boolean;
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
  showActiveBadge,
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

  const handleTest = useCallback(() => onTest(account.id), [account.id, onTest]);
  const handleSetDefault = useCallback(() => onSetDefault(account.id), [account.id, onSetDefault]);
  const handleRemove = useCallback(() => onRemove(account.id), [account.id, onRemove]);
  const handleOpenOwners = useCallback(() => {
    setOwnersDraft(account.owners.join(", "));
    setEditingOwners(true);
  }, [account.owners]);
  const handleCancelOwners = useCallback(() => setEditingOwners(false), []);
  const handleConfirmOwners = useCallback(() => {
    onSaveOwners(account.id, parseOwnersCsv(ownersDraft));
    setEditingOwners(false);
  }, [account.id, onSaveOwners, ownersDraft]);

  const subtitleParts: string[] = [];
  if (account.name) subtitleParts.push(`@${account.login}`);
  if (account.host !== "github.com") subtitleParts.push(account.host);
  if (account.owners.length > 0) subtitleParts.push(`Orgs: ${account.owners.join(", ")}`);

  return (
    <View style={styles.accountRow} testID={`github-account-${account.login}`}>
      <View style={styles.accountTop}>
        <View style={styles.accountLeading}>
          <AccountAvatar
            avatarUrl={account.avatarUrl}
            label={account.name || account.login}
            size="md"
          />
          <View style={styles.accountIdentity}>
            <View style={styles.accountNameRow}>
              <Text style={styles.accountLogin} numberOfLines={1}>
                {account.name || `@${account.login}`}
              </Text>
              {showActiveBadge && account.isDefault ? <StatusBadge label="Active" /> : null}
            </View>
            {subtitleParts.length > 0 ? (
              <Text style={styles.accountMeta} numberOfLines={1}>
                {subtitleParts.join(" · ")}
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
          </View>
        </View>
        <View style={styles.accountMenuSlot}>
          {testing ? <ThemedLoadingSpinner size="small" uniProps={mutedIconColor} /> : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={busy}
              style={overflowButtonStyle}
              accessibilityLabel={`Options for @${account.login}`}
              testID={`github-account-menu-${account.login}`}
            >
              <ThemedMoreHorizontal size={15} uniProps={mutedIconColor} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" width={200}>
              {!account.isDefault ? (
                <DropdownMenuItem onSelect={handleSetDefault} disabled={busy}>
                  Set as active
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onSelect={handleTest} disabled={busy}>
                Check connection
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={handleOpenOwners} disabled={busy}>
                Route specific orgs…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={handleRemove} disabled={busy}>
                Disconnect
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </View>
      </View>
      {editingOwners ? (
        <View style={styles.ownersEditor}>
          <Field
            label="Organizations for this account"
            hint="Optional comma-separated orgs (e.g. my-company) that should always use this account."
          >
            <FormTextInput
              initialValue={ownersDraft}
              resetKey={account.id}
              onChangeText={setOwnersDraft}
              placeholder="my-company, another-org"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </Field>
          <View style={styles.ownersActions}>
            <Button size="xs" variant="primary" disabled={busy} onPress={handleConfirmOwners}>
              Save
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
        <Text style={styles.deviceTitle}>Finish signing in on GitHub…</Text>
      </View>
      <Text style={styles.muted}>Enter this one-time code in your browser:</Text>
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
            View pull requests, review changes, and browse repositories in Pimi.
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
            Continue with GitHub
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            leftIcon={Download}
            onPress={onImportLocal}
            testID="github-import-button"
          >
            Import from this device
          </Button>
        </View>

        {browserStepActive ? (
          <View style={styles.browserStepCard} testID="github-browser-step">
            <Text style={styles.browserStepHint}>
              Approve access in the GitHub tab that opened, copy the generated token, then click{" "}
              <Text style={styles.strong}>Paste & connect</Text>.
            </Text>
            <View style={styles.tokenInlineRow}>
              <View style={styles.tokenInputFlex}>
                <FormTextInput
                  initialValue={tokenInput}
                  resetKey={formResetKey}
                  onChangeText={onTokenChange}
                  placeholder="Paste token here…"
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
          <Text style={styles.advancedToggleText}>Advanced (Enterprise or manual token)</Text>
        </PressHighlight>

        {showAdvanced ? (
          <View style={styles.advancedFields}>
            <Field
              label="Server hostname"
              hint="Leave as github.com unless using GitHub Enterprise."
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
            {!browserStepActive ? (
              <Field label="Access token">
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
              label="Organizations (optional)"
              hint="Comma-separated org names that should always use this account."
            >
              <FormTextInput
                initialValue={ownersInput}
                resetKey={formResetKey}
                onChangeText={onOwnersChange}
                placeholder="my-company"
                autoCapitalize="none"
                autoCorrect={false}
                testID="github-owners-input"
              />
            </Field>
            <Field
              label="OAuth App Client ID (optional)"
              hint="Enables one-time device code browser sign-in."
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
            {!browserStepActive && tokenInput.trim() ? (
              <View style={styles.advancedActions}>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  onPress={onConnectPat}
                  testID="github-connect-button"
                >
                  Connect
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
          toast.show(`Connected @${result.account.login}`, { variant: "success" });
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
          setFormError(response.error ?? "Could not verify that GitHub token.");
          return;
        }
        setTokenInput("");
        setOwnersInput("");
        setBrowserStepActive(false);
        setShowConnectPanel(false);
        setFormResetKey((n) => n + 1);
        toast.show(`Connected @${response.account.login}`, { variant: "success" });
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
    toast.show("Copied code", { variant: "success" });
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
        toast.error(response.error ?? "No GitHub accounts found on this device.");
        return;
      }
      setShowConnectPanel(false);
      setBrowserStepActive(false);
      const count = response.importedCount;
      toast.show(`Connected ${count} GitHub ${count === 1 ? "account" : "accounts"}`, {
        variant: "success",
      });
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
          const message = result.error ?? "Connection check failed.";
          setHealthByAccount((prev) => ({
            ...prev,
            [accountId]: { status: "error", detail: message },
          }));
          toast.error(message);
          return;
        }
        setHealthByAccount((prev) => ({
          ...prev,
          [accountId]: { status: "ok", detail: "Connected" },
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
        toast.show("Saved organization routing", { variant: "success" });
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
        toast.show("Disconnected account", { variant: "success" });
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

  const handleOpenAddPanel = useCallback(() => {
    setFormError(null);
    setShowConnectPanel(true);
  }, []);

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
          variant="ghost"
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
        description="Connect this host to manage source control accounts."
      />
    );
  }

  const connectCard = (
    <GitHubConnectCard
      hasAccounts={accounts.length > 0}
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

  let githubSectionContent: React.ReactNode = connectCard;
  if (isLoading && accounts.length === 0) {
    githubSectionContent = (
      <SettingsCard>
        <View style={styles.loadingState}>
          <ThemedLoadingSpinner size="small" uniProps={mutedIconColor} />
          <Text style={styles.muted}>Loading accounts…</Text>
        </View>
      </SettingsCard>
    );
  } else if (accounts.length > 0) {
    githubSectionContent = (
      <SettingsCard>
        <SettingsRow
          label="Active account"
          hint="Used for pull requests, reviews, and repositories."
        >
          <ActiveAccountSwitcher
            accounts={accounts}
            busy={busy}
            onSelectAccount={handleSetDefault}
            onImportLocal={handleImportLocal}
            onAddAccount={handleOpenAddPanel}
          />
        </SettingsRow>
        {accounts.map((account) => (
          <View key={account.id} style={styles.divider}>
            <GitHubAccountRow
              account={account}
              showActiveBadge={accounts.length > 1}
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
        <SettingsSection title="GitHub" trailing={addAccountTrailing}>
          {githubSectionContent}
        </SettingsSection>
      </SettingAnchor>

      {showSecondaryConnectCard ? (
        <SettingsSection title="Add GitHub account">{connectCard}</SettingsSection>
      ) : null}

      <SettingAnchor id="cloneProtocol">
        <SettingsSection title="Git">
          <SettingsCard>
            <SettingsRow label="Clone method" hint="How Pimi clones Git repositories.">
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
  switcherTrigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    height: 30,
    paddingLeft: theme.spacing[1.5],
    paddingRight: theme.spacing[2],
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    maxWidth: 200,
  },
  switcherTriggerHover: {
    backgroundColor: theme.colors.surface3,
  },
  switcherLabel: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
    flexShrink: 1,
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
    gap: 4,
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
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[3],
    gap: theme.spacing[2],
  },
  accountTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
  },
  accountLeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    flex: 1,
    minWidth: 0,
  },
  avatarSm: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.colors.surface3,
  },
  avatarFallbackSm: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.colors.surface3,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitialSm: {
    fontSize: 10,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foregroundMuted,
  },
  avatarMd: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.surface2,
  },
  avatarFallbackMd: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.surface2,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitialMd: {
    fontSize: 12,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foregroundMuted,
  },
  accountIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  accountNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
  },
  accountLogin: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foreground,
    flexShrink: 1,
  },
  accountMeta: {
    fontSize: 12,
    color: theme.colors.foregroundMuted,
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
  accountMenuSlot: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    flexShrink: 0,
  },
  overflowButton: {
    width: 28,
    height: 28,
    borderRadius: theme.borderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  overflowButtonHover: {
    backgroundColor: theme.colors.surface2,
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
