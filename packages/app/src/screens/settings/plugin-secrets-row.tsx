import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { PluginListItem } from "@pimi/protocol/messages";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { SettingsRow } from "@/components/settings";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "@/i18n/use-translation";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { pluginDisplayName } from "@/plugins/plugin-list";
import {
  useVaultEnabled,
  useVaultSecrets,
  vaultErrorMessage,
} from "@/screens/settings/vault/use-vault";

const NO_SECRETS: readonly string[] = [];

function SecretToggle({
  name,
  granted,
  disabled,
  onToggle,
}: {
  name: string;
  granted: boolean;
  disabled: boolean;
  onToggle(name: string, granted: boolean): void;
}) {
  const toggle = useCallback((value: boolean) => onToggle(name, value), [name, onToggle]);
  return (
    <View style={styles.secretRow}>
      <Text style={styles.secretName}>{name}</Text>
      <Switch
        value={granted}
        onValueChange={toggle}
        disabled={disabled}
        accessibilityLabel={name}
        testID={`plugin-secret-${name}`}
      />
    </View>
  );
}

function PluginSecretsSheet({
  serverId,
  plugin,
  onChanged,
  onClose,
}: {
  serverId: string;
  plugin: PluginListItem;
  onChanged(): void;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const client = useHostRuntimeClient(serverId);
  const secrets = useVaultSecrets(serverId, true);
  const granted = plugin.secrets ?? NO_SECRETS;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggle = useCallback(
    (name: string, on: boolean) => {
      if (!client) return;
      const next = on ? [...granted, name] : granted.filter((existing) => existing !== name);
      setSaving(true);
      setError(null);
      client
        .setPluginSecrets(plugin.id, next)
        .then(onChanged)
        .catch((cause: unknown) => setError(vaultErrorMessage(cause)))
        .finally(() => setSaving(false));
    },
    [client, granted, onChanged, plugin.id],
  );
  const header = useMemo<SheetHeader>(
    () => ({ title: t("settings.plugins.secrets.title", { name: pluginDisplayName(plugin) }) }),
    [plugin, t],
  );
  const names = secrets.data?.map((secret) => secret.name) ?? NO_SECRETS;
  return (
    <AdaptiveModalSheet header={header} visible onClose={onClose} testID="plugin-secrets-sheet">
      <View style={styles.list}>
        <Text style={styles.hint}>{t("settings.plugins.secrets.sheetHint")}</Text>
        {error ? <Alert size="sm" variant="error" title={error} /> : null}
        {secrets.isError ? (
          <Alert size="sm" variant="error" title={vaultErrorMessage(secrets.error)} />
        ) : null}
        {names.length === 0 && !secrets.isLoading && !secrets.isError ? (
          <Text style={styles.hint}>{t("settings.plugins.secrets.empty")}</Text>
        ) : null}
        {names.map((name) => (
          <SecretToggle
            key={name}
            name={name}
            granted={granted.includes(name)}
            disabled={saving}
            onToggle={toggle}
          />
        ))}
      </View>
    </AdaptiveModalSheet>
  );
}

/** The vault secrets a plugin may read. Hidden when the host's vault is off. */
export function PluginSecretsRow({
  serverId,
  plugin,
  onChanged,
}: {
  serverId: string;
  plugin: PluginListItem;
  onChanged(): void;
}) {
  const { t } = useTranslation();
  const vaultEnabled = useVaultEnabled(serverId);
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);
  if (vaultEnabled !== true) return null;
  const granted = plugin.secrets ?? NO_SECRETS;
  return (
    <>
      <SettingsRow
        label={t("settings.plugins.secrets.label")}
        hint={granted.length ? granted.join(", ") : t("settings.plugins.secrets.none")}
        testID={`plugin-secrets-row-${plugin.id}`}
      >
        <Button variant="secondary" size="sm" onPress={show}>
          {t("settings.plugins.secrets.choose")}
        </Button>
      </SettingsRow>
      {open ? (
        <PluginSecretsSheet
          serverId={serverId}
          plugin={plugin}
          onChanged={onChanged}
          onClose={close}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: { gap: theme.spacing[3] },
  hint: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.base },
  secretRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
  },
  secretName: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.base,
  },
}));
