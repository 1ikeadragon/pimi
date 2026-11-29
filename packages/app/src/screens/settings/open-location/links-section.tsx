import { useCallback, useMemo, useRef } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "@/i18n/use-translation";
import {
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
} from "@/components/settings";
import { useSettingsRowLayout } from "@/components/settings/row-density";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-field";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DropdownTrigger } from "@/components/ui/dropdown-trigger";
import {
  useAppSettings,
  type LinkAction,
  type LinkKind,
  type LinkRule,
} from "@/hooks/use-settings";
import { LINK_KINDS } from "./open-location.settings";

const ACTION_LABEL_KEYS: Record<LinkAction, string> = {
  review: "settings.links.actions.review",
  "in-app": "settings.links.actions.inApp",
  external: "settings.links.actions.external",
};

function useActionOptions(includeReview: boolean) {
  const { t } = useTranslation();
  return useMemo(
    () =>
      (includeReview
        ? (["review", "in-app", "external"] as const)
        : (["in-app", "external"] as const)
      ).map((value) => ({ value, label: t(ACTION_LABEL_KEYS[value]) })),
    [includeReview, t],
  );
}

function LinkKindRow({
  kind,
  action,
  onChange,
}: {
  kind: LinkKind;
  action: LinkAction;
  onChange(kind: LinkKind, action: LinkAction): void;
}) {
  const { t } = useTranslation();
  const options = useActionOptions(kind === "pullRequest");
  const change = useCallback((value: LinkAction) => onChange(kind, value), [kind, onChange]);
  return (
    <SettingsSelect
      settingId={`general.links.${kind}`}
      label={t(`settings.links.kinds.${kind}.label`)}
      hint={t(`settings.links.kinds.${kind}.hint`)}
      value={action}
      options={options}
      onValueChange={change}
    />
  );
}

function LinkActionOption({
  value,
  label,
  selected,
  onSelect,
}: {
  value: LinkAction;
  label: string;
  selected: boolean;
  onSelect(value: LinkAction): void;
}) {
  const select = useCallback(() => onSelect(value), [onSelect, value]);
  return (
    <DropdownMenuItem selected={selected} onSelect={select}>
      {label}
    </DropdownMenuItem>
  );
}

function LinkRuleRow({
  index,
  rule,
  onChange,
  onRemove,
}: {
  index: number;
  rule: LinkRule;
  onChange(index: number, rule: LinkRule): void;
  onRemove(index: number): void;
}) {
  const { t } = useTranslation();
  const layout = useSettingsRowLayout();
  const options = useActionOptions(true);
  const selectedLabel = options.find((option) => option.value === rule.action)?.label ?? "";
  const changePattern = useCallback(
    (pattern: string) => onChange(index, { ...rule, pattern }),
    [index, rule, onChange],
  );
  const changeAction = useCallback(
    (action: LinkAction) => onChange(index, { ...rule, action }),
    [index, rule, onChange],
  );
  const remove = useCallback(() => onRemove(index), [index, onRemove]);
  const rowStyle = useMemo(() => [layout.row, styles.ruleRow], [layout.row]);
  return (
    <View style={rowStyle} testID={`settings-link-rule-${index}`}>
      <View style={styles.pattern}>
        <FormTextInput
          initialValue={rule.pattern}
          onChangeText={changePattern}
          placeholder={t("settings.links.rules.placeholder")}
          accessibilityLabel={t("settings.links.rules.patternLabel")}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      <DropdownMenu>
        <DropdownTrigger
          accessibilityRole="button"
          accessibilityLabel={`${t("settings.links.rules.actionLabel")}: ${selectedLabel}`}
        >
          {selectedLabel}
        </DropdownTrigger>
        <DropdownMenuContent side="bottom" align="end" width={220}>
          {options.map((option) => (
            <LinkActionOption
              key={option.value}
              value={option.value}
              label={option.label}
              selected={option.value === rule.action}
              onSelect={changeAction}
            />
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" onPress={remove}>
        {t("settings.links.rules.remove")}
      </Button>
    </View>
  );
}

/** What a click on a web link does, by kind and by user pattern. Desktop only. */
export function LinksSection() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  // Pattern inputs are uncontrolled, so each rule keeps a stable key across removals.
  const nextKey = useRef(0);
  const keys = useRef<number[]>([]);
  while (keys.current.length < settings.linkRules.length) keys.current.push(nextKey.current++);
  keys.current.length = settings.linkRules.length;

  const changeKind = useCallback(
    (kind: LinkKind, action: LinkAction) =>
      void updateSettings({ linkActions: { ...settings.linkActions, [kind]: action } }),
    [settings.linkActions, updateSettings],
  );
  const changeRule = useCallback(
    (index: number, rule: LinkRule) =>
      void updateSettings((current) => ({
        linkRules: current.linkRules.map((existing, at) => (at === index ? rule : existing)),
      })),
    [updateSettings],
  );
  const removeRule = useCallback(
    (index: number) => {
      keys.current.splice(index, 1);
      void updateSettings((current) => ({
        linkRules: current.linkRules.filter((_, at) => at !== index),
      }));
    },
    [updateSettings],
  );
  const addRule = useCallback(
    () =>
      void updateSettings((current) => ({
        linkRules: [...current.linkRules, { pattern: "", action: "external" }],
      })),
    [updateSettings],
  );

  return (
    <SettingsSection title={t("settings.links.title")}>
      <SettingsCard>
        {LINK_KINDS.map((kind) => (
          <LinkKindRow
            key={kind}
            kind={kind}
            action={settings.linkActions[kind]}
            onChange={changeKind}
          />
        ))}
      </SettingsCard>
      <SettingsCard testID="settings-link-rules">
        <SettingsAction
          settingId="general.links.rules"
          label={t("settings.links.rules.label")}
          hint={t("settings.links.rules.hint")}
          actionLabel={t("settings.links.rules.add")}
          onPress={addRule}
        />
        {settings.linkRules.map((rule, index) => (
          <LinkRuleRow
            key={keys.current[index]}
            index={index}
            rule={rule}
            onChange={changeRule}
            onRemove={removeRule}
          />
        ))}
      </SettingsCard>
    </SettingsSection>
  );
}

const styles = StyleSheet.create((theme) => ({
  ruleRow: { alignItems: "center", gap: theme.spacing[2] },
  pattern: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0 },
}));
