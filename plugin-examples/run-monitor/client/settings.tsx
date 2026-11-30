import { useSettings, type PluginSurfaceProps, type SettingsState } from "@pimi/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
} from "@pimi/plugin/client/ui";
import { useCallback, useRef, useState } from "react";
import { Text } from "react-native";
import { monitorSettings } from "../shared/contracts";

type Ready = Extract<SettingsState<typeof monitorSettings.schema>, { status: "ready" }>;

function Form({ settings }: { settings: Ready }) {
  // Keep the revision the form started from, so another client's save shows as a conflict.
  const [base] = useState(() => ({ values: settings.values, revision: settings.revision }));
  const draft = useRef(base.values);
  const save = useCallback(
    () => void settings.save(draft.current, base.revision),
    [settings, base.revision],
  );
  const edit =
    (field: "label" | "url" | "secretName" | "stateField" | "metricField") => (text: string) => {
      draft.current = { ...draft.current, [field]: text };
    };
  return (
    <SettingsSection title="Run monitor">
      <SettingsCard>
        <SettingsInput label="Name" initialValue={base.values.label} onChangeText={edit("label")} />
        <SettingsInput
          label="JSON URL"
          initialValue={base.values.url}
          placeholder="https://example.com/runs/42"
          onChangeText={edit("url")}
        />
        <SettingsInput
          label="Secret name (optional)"
          initialValue={base.values.secretName}
          placeholder="RUNS_API_KEY"
          onChangeText={edit("secretName")}
        />
        <SettingsInput
          label="State field"
          initialValue={base.values.stateField}
          onChangeText={edit("stateField")}
        />
        <SettingsInput
          label="Metric field"
          initialValue={base.values.metricField}
          onChangeText={edit("metricField")}
        />
        <SettingsAction label="Save" actionLabel="Save" disabled={settings.saving} onPress={save} />
      </SettingsCard>
      {settings.saveError ? <Text accessibilityRole="alert">{settings.saveError}</Text> : null}
    </SettingsSection>
  );
}

export function MonitorSettings(_props: PluginSurfaceProps) {
  const settings = useSettings(monitorSettings);
  if (settings.status === "loading") return <Text>Loading settings…</Text>;
  if (settings.status !== "ready") return <Text>{settings.error}</Text>;
  return <Form settings={settings} />;
}
