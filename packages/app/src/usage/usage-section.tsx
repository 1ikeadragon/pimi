import { useTranslation } from "@/i18n/use-translation";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { settingsStyles } from "@/styles/settings";
import type { UsageDisplay } from "./display";
import { useUsageSetting } from "./setting";
import { UsageList } from "./list";
import type { UsageView } from "./types";

/** What a host's usage view shows: its reports, or why there are none. */
export function UsageBody({
  serverId,
  view,
  display,
  refreshError,
  onRefresh,
}: {
  serverId: string;
  view: UsageView;
  display: UsageDisplay;
  refreshError: string | null;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const setting = useUsageSetting(serverId);
  if (view.kind === "off")
    return (
      <View>
        <UsageMessage text={view.message} />
        {setting.error ? <Alert variant="error" description={setting.error.message} /> : null}
        <Button onPress={setting.turnOn}>{t("providerUsage.turnOn")}</Button>
      </View>
    );
  if (view.kind === "unavailable") {
    return <UsageMessage text={view.message} />;
  }

  if (view.kind === "loading") {
    return <UsageMessage text={t("providerUsage.loading")} />;
  }

  if (view.kind === "error") {
    return (
      <Alert
        size="sm"
        variant="error"
        title={t("providerUsage.errorTitle")}
        description={view.message}
      >
        <Button variant="secondary" onPress={onRefresh}>
          {t("providerUsage.retry")}
        </Button>
      </Alert>
    );
  }

  // The failed refresh keeps the reports already on screen, so the failure sits above them.
  const failure = refreshError ? (
    <Alert
      size="sm"
      variant="error"
      title={t("providerUsage.refreshFailed")}
      description={refreshError}
    />
  ) : null;
  if (view.reports.length === 0) {
    return (
      <View>
        {failure}
        <UsageMessage text={t("providerUsage.empty")} />
      </View>
    );
  }

  return (
    <View>
      {failure}
      <UsageList serverId={serverId} reports={view.reports} display={display} />
    </View>
  );
}

export function UsageMessage({ text }: { text: string }) {
  return (
    <View style={[settingsStyles.card, styles.emptyCard]}>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  emptyCard: {
    padding: theme.spacing[4],
    alignItems: "center",
  },
  emptyText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
}));
