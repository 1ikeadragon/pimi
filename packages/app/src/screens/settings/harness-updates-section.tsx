import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "@/i18n/use-translation";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type {
  ProviderHarnessUpdate,
  ProviderHarnessUpdateChannel,
} from "@pimi/protocol/provider-harness-updates";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "@/components/ui/external-link";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { useHarnessUpdates } from "@/hooks/use-harness-updates";
import { useSessionStore } from "@/stores/session-store";
import { settingsStyles } from "@/styles/settings";
import { SettingAnchor } from "@/settings-index/anchor";

const updateGuides: Record<ProviderHarnessUpdateChannel, string> = {
  antigravity: "https://antigravity.google/docs/getting-started",
  "claude-stable": "https://code.claude.com/docs/en/setup#update-claude-code",
  "codex-cli": "https://developers.openai.com/codex/cli",
  "codex-app": "https://developers.openai.com/codex/app",
  copilot:
    "https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli",
  omp: "https://github.com/can1357/oh-my-pi#install",
  "opencode-v1": "https://docs.opencode.ai/docs/cli/#upgrade",
  "opencode-v2": "https://opencode.ai/docs/cli#upgrade",
  pi: "https://pi.dev/",
};

export function HarnessUpdatesSection({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const { data, enabled, isFetching, isError, checkNow, runUpdate } = useHarnessUpdates(serverId);
  const handleCheck = useCallback(() => void checkNow().catch(() => undefined), [checkNow]);
  const checkButton = useMemo(
    () => (
      <Button
        size="sm"
        variant="ghost"
        loading={isFetching}
        onPress={handleCheck}
        testID="provider-harness-check-now"
      >
        {t("harnessUpdates.check")}
      </Button>
    ),
    [handleCheck, isFetching, t],
  );
  if (!enabled) return null;
  const updates = data?.updates ?? [];
  let emptyLabel = "harnessUpdates.empty";
  if (isError) emptyLabel = "harnessUpdates.failed";
  if (isFetching) emptyLabel = "harnessUpdates.checking";
  return (
    <SettingAnchor id="providers.harnessUpdates">
      <SettingsSection
        title={t("harnessUpdates.title")}
        testID="provider-harness-updates"
        trailing={checkButton}
      >
        <View style={settingsStyles.card}>
          {isError || updates.length === 0 ? (
            <View style={settingsStyles.row}>
              <Text style={settingsStyles.rowHint} accessibilityLiveRegion="polite">
                {t(emptyLabel)}
              </Text>
            </View>
          ) : null}
          {updates.map((update, index) => (
            <HarnessUpdateRow
              key={update.provider}
              update={update}
              first={index === 0}
              serverId={serverId}
              runUpdate={runUpdate}
            />
          ))}
        </View>
      </SettingsSection>
    </SettingAnchor>
  );
}

const MAX_OUTPUT_CHARS = 8_000;
const OUTPUT_LINES = 12;

type RunUpdate = ReturnType<typeof useHarnessUpdates>["runUpdate"];

function HarnessUpdateRow({
  update: { provider, label, channel, installedVersion, latestVersion, status, update },
  first,
  serverId,
  runUpdate,
}: {
  update: ProviderHarnessUpdate;
  first: boolean;
  serverId: string;
  runUpdate: RunUpdate;
}) {
  const { t } = useTranslation();
  // An update swaps the binary a running agent is executing; the host refuses it too.
  const busy = useSessionStore((state) => {
    const agents = state.sessions[serverId]?.agents;
    if (!agents) return false;
    for (const agent of agents.values()) {
      if (agent.provider === provider && agent.status === "running") return true;
    }
    return false;
  });
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const run = useCallback(async () => {
    setRunning(true);
    setOutput("");
    setResult(null);
    try {
      const done = await runUpdate(provider, (chunk) =>
        setOutput((previous) => (previous + chunk).slice(-MAX_OUTPUT_CHARS)),
      );
      const now = done.updates.find((item) => item.provider === provider);
      if (!done.ok) setResult(t("harnessUpdates.updateFailed", { error: done.error ?? "" }));
      else if (now && now.status === "update_available") {
        setResult(t("harnessUpdates.updateStillOld", { version: now.installedVersion }));
      } else setResult(t("harnessUpdates.updateDone", { version: now?.installedVersion ?? "" }));
    } catch (error) {
      setResult(
        t("harnessUpdates.updateFailed", {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setRunning(false);
    }
  }, [provider, runUpdate, t]);
  const canUpdate = update !== null && status === "update_available";
  const showGuide = update === null && status !== "current";
  return (
    <View style={[settingsStyles.row, !first && settingsStyles.rowBorder, styles.rowColumn]}>
      <View style={styles.rowTop}>
        <View style={settingsStyles.rowContent}>
          <Text style={settingsStyles.rowTitle}>
            {channel === "claude-stable" ? t("harnessUpdates.stableChannel", { label }) : label}
          </Text>
          <Text style={settingsStyles.rowHint}>
            {t("harnessUpdates.installed", { version: installedVersion })}
          </Text>
          <Text style={[settingsStyles.rowHint, status === "update_available" && styles.update]}>
            {t(`harnessUpdates.status.${status}`, { version: latestVersion })}
          </Text>
        </View>
        {canUpdate ? (
          <Button
            size="sm"
            variant="secondary"
            loading={running}
            disabled={busy}
            onPress={run}
            testID={`provider-harness-update-${provider}`}
          >
            {running ? t("harnessUpdates.updating") : t("harnessUpdates.update")}
          </Button>
        ) : null}
        {showGuide ? (
          <ExternalLink href={updateGuides[channel]} label={t("harnessUpdates.guide")} />
        ) : null}
      </View>
      {canUpdate ? (
        <Text style={styles.command} selectable testID={`provider-harness-command-${provider}`}>
          {update.command}
        </Text>
      ) : null}
      {canUpdate && busy && !running ? (
        <Text style={settingsStyles.rowHint} testID={`provider-harness-busy-${provider}`}>
          {t("harnessUpdates.agentsRunning")}
        </Text>
      ) : null}
      {output ? (
        <Text style={styles.output} selectable testID={`provider-harness-output-${provider}`}>
          {output.trimEnd().split("\n").slice(-OUTPUT_LINES).join("\n")}
        </Text>
      ) : null}
      {result ? (
        <Text style={settingsStyles.rowHint} accessibilityLiveRegion="polite">
          {result}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  rowColumn: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: theme.spacing[2],
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  command: {
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
    color: theme.colors.foregroundMuted,
  },
  output: {
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
    color: theme.colors.foregroundMuted,
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing[2],
  },
  update: {
    color: theme.colors.statusWarning,
    fontWeight: theme.fontWeight.semibold,
  },
}));
