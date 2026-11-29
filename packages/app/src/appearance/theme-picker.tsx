import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "@/i18n/use-translation";
import {
  Image,
  Text,
  View,
  type ImageSourcePropType,
  type PressableStateCallbackType,
} from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { PressHighlight } from "@/components/ui/press-highlight";
import { getDesktopHost, type DesktopHostBridge, type PimiAppearance } from "@/desktop/host";
import { DEFAULT_THEME_PREFERENCE, useAppSettings, type AppSettings } from "@/hooks/use-settings";
import type { PluginThemeOption } from "@/plugins/themes";
import {
  ASCII_THEME_OPTIONS,
  COMMUNITY_THEME_OPTIONS,
  THEME_OPTIONS,
  PLUGIN_THEME_PREFERENCE,
  PIMI_APPEARANCE_THEMES,
  REGISTERED_THEMES,
  RETRO_THEME_OPTIONS,
  SKY_THEME_OPTIONS,
  darkTheme,
  lightTheme,
  type Theme,
} from "@/styles/theme";
import { useContributedThemes } from "./provider";
import { isPimiAndroid } from "@/utils/pimi-mobile";
import { openExternalUrl } from "@/utils/open-external-url";
import { ASCII_THUMBNAILS } from "./ascii-thumbnails";

import { skinRadius } from "@/styles/skin";
import { labelCase } from "@/styles/label";
type BuiltInThemePreference = Exclude<AppSettings["theme"], typeof PLUGIN_THEME_PREFERENCE>;

// System leads the grid because it is the default.
const PICKER_THEME_OPTIONS = [
  ...THEME_OPTIONS.filter((option) => option.name === "auto"),
  ...THEME_OPTIONS.filter((option) => option.name !== "auto" && option.group !== "ascii"),
];
const ASCII_THEME_NAMES = ASCII_THEME_OPTIONS.map((option) => option.name);
const ASCII_ARTIST_URL = "https://x.com/alimdesigner_";

const PREVIEW_ASPECT_RATIO = 16 / 9;

/**
 * Every theme as a tile with a small preview drawn from its own tokens. Picking a tile applies
 * the theme to the whole app at once. Settings → Appearance and first-run setup share it.
 */
export function ThemePicker() {
  const bridge = getDesktopHost()?.pimiAppearance;
  return bridge ? <PimiThemePicker bridge={bridge} /> : <BuiltInThemePicker />;
}

const pimiOptions = [
  { mode: "system", label: "System", preview: "pimi-system" },
  {
    mode: "light",
    label: "Light",
    preview: REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.light],
  },
  {
    mode: "dark",
    label: "Dark",
    preview: REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.dark],
  },
  {
    mode: "blush",
    label: "Blush",
    preview: REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.blush],
  },
  {
    mode: "plum",
    label: "Plum",
    preview: REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.plum],
  },
  {
    mode: "paper",
    label: "Paper",
    preview: REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.paper],
  },
  {
    mode: "sakura",
    label: "Sakura Glass",
    preview: REGISTERED_THEMES.pimiSakura,
  },
  {
    mode: "cel-night",
    label: "Cel Night",
    preview: REGISTERED_THEMES.pimiCelNight,
  },
  ...COMMUNITY_THEME_OPTIONS.map(({ name, label, theme }) => ({
    mode: name,
    label,
    preview: theme,
  })),
  // Labels come from en.ts (settings.appearance.theme.options.<mode>).
  ...SKY_THEME_OPTIONS.map(({ name, theme }) => ({
    mode: name,
    preview: theme,
  })),
  ...RETRO_THEME_OPTIONS.map(({ name, theme }) => ({
    mode: name,
    preview: theme,
  })),
] as const;

/** Steps one tile left or right in picker order (built-ins, then plugin themes), wrapping. */
export function useThemeStep(): (delta: 1 | -1) => void {
  const { settings, updateSettings } = useAppSettings();
  const { options: pluginThemes, selected: selectedPluginTheme, select } = useContributedThemes();
  return useCallback(
    (delta: 1 | -1) => {
      const bridge = getDesktopHost()?.pimiAppearance;
      const builtIns: string[] = bridge
        ? [...pimiOptions.map((option) => option.mode), ...ASCII_THEME_NAMES]
        : [...PICKER_THEME_OPTIONS.map((option) => option.name), ...ASCII_THEME_NAMES];
      const builtInCurrent =
        settings.theme === PLUGIN_THEME_PREFERENCE ? DEFAULT_THEME_PREFERENCE : settings.theme;
      const current = selectedPluginTheme
        ? builtIns.length + pluginThemes.findIndex((option) => option.id === selectedPluginTheme.id)
        : builtIns.indexOf(bridge ? bridge.get() : builtInCurrent);
      const next = stepIndex(current, delta, builtIns.length + pluginThemes.length);
      const plugin = pluginThemes[next - builtIns.length];
      if (plugin) {
        select(plugin);
        return;
      }
      const name = builtIns[next]!;
      void (async () => {
        if (bridge) {
          if (selectedPluginTheme) await updateSettings({ theme: DEFAULT_THEME_PREFERENCE });
          await bridge.set(name as PimiAppearance);
        } else {
          await updateSettings({ theme: name as BuiltInThemePreference });
        }
      })();
    },
    [pluginThemes, select, selectedPluginTheme, settings.theme, updateSettings],
  );
}

function stepIndex(current: number, delta: 1 | -1, length: number): number {
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

function PimiThemePicker({ bridge }: { bridge: NonNullable<DesktopHostBridge["pimiAppearance"]> }) {
  const [mode, setMode] = useState(bridge.get);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const { updateSettings } = useAppSettings();
  const { options: pluginThemes, selected: selectedPluginTheme, select } = useContributedThemes();
  useEffect(() => bridge.subscribe(setMode), [bridge]);
  const selectMode = useCallback(
    async (next: PimiAppearance) => {
      if (next === mode && selectedPluginTheme === null) return;
      setSaving(true);
      setError(false);
      try {
        // Picking a built-in ends a plugin theme, which the provider ranks above this bridge.
        if (selectedPluginTheme) await updateSettings({ theme: DEFAULT_THEME_PREFERENCE });
        await bridge.set(next);
      } catch {
        setError(true);
      } finally {
        setSaving(false);
      }
    },
    [bridge, mode, selectedPluginTheme, updateSettings],
  );
  return (
    <View style={styles.pimiSettings}>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
        {pimiOptions.map((option) => (
          <PimiThemeTile
            key={option.mode}
            option={option}
            selected={selectedPluginTheme === null && mode === option.mode}
            disabled={saving}
            selectMode={selectMode}
          />
        ))}
        {pluginThemes.map((option) => (
          <PluginThemeTile
            key={option.id}
            option={option}
            selected={selectedPluginTheme?.id === option.id}
            onSelect={select}
          />
        ))}
      </View>
      <AsciiGroup>
        {ASCII_THEME_NAMES.map((name) => (
          <AsciiThemeTile
            key={name}
            name={name}
            selected={selectedPluginTheme === null && mode === name}
            disabled={saving}
            onSelect={selectMode}
          />
        ))}
      </AsciiGroup>
      <Text style={styles.hint}>Applies to all Pimi windows.</Text>
      {error && (
        <Text style={styles.error} accessibilityRole="alert">
          Couldn’t save appearance. Try again.
        </Text>
      )}
    </View>
  );
}

function PimiThemeTile({
  option,
  selected,
  disabled,
  selectMode,
}: {
  option: (typeof pimiOptions)[number];
  selected: boolean;
  disabled: boolean;
  selectMode: (mode: PimiAppearance) => Promise<void>;
}) {
  const { t } = useTranslation();
  const press = useCallback(() => void selectMode(option.mode), [option.mode, selectMode]);
  return (
    <ThemeTile
      label={
        "label" in option ? option.label : t(`settings.appearance.theme.options.${option.mode}`)
      }
      selected={selected}
      disabled={disabled}
      onPress={press}
      previewTheme={option.preview}
    />
  );
}

function BuiltInThemePicker() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useAppSettings();
  const { options: pluginThemes, selected: selectedPluginTheme, select } = useContributedThemes();
  // A selected contribution that is no longer installed shows the fallback the app renders.
  const builtInValue =
    settings.theme === PLUGIN_THEME_PREFERENCE ? DEFAULT_THEME_PREFERENCE : settings.theme;

  const selectBuiltIn = useCallback(
    (theme: BuiltInThemePreference) => {
      void updateSettings({ theme });
    },
    [updateSettings],
  );

  return (
    <View style={styles.pimiSettings}>
      <View
        style={styles.grid}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("settings.appearance.theme.title")}
      >
        {PICKER_THEME_OPTIONS.map((option) => (
          <BuiltInThemeTile
            key={option.name}
            value={option.name}
            selected={selectedPluginTheme === null && builtInValue === option.name}
            onSelect={selectBuiltIn}
          />
        ))}
        {pluginThemes.map((option) => (
          <PluginThemeTile
            key={option.id}
            option={option}
            selected={selectedPluginTheme?.id === option.id}
            onSelect={select}
          />
        ))}
      </View>
      <AsciiGroup>
        {ASCII_THEME_NAMES.map((name) => (
          <AsciiThemeTile
            key={name}
            name={name}
            selected={selectedPluginTheme === null && builtInValue === name}
            onSelect={selectBuiltIn}
          />
        ))}
      </AsciiGroup>
    </View>
  );
}

/** The ASCII background themes: their own group, picture tiles, and the artist's credit. */
function AsciiGroup({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const label = t("settings.appearance.theme.asciiGroup");
  return (
    <View style={styles.group}>
      <Text style={styles.groupLabel}>{label}</Text>
      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {children}
      </View>
      <AsciiCredit />
    </View>
  );
}

function openAsciiArtist() {
  void openExternalUrl(ASCII_ARTIST_URL);
}

/** Credit for the ASCII backgrounds; opens the artist's page. Also shown in Settings > About. */
export function AsciiCredit() {
  const { t } = useTranslation();
  return (
    <Text style={styles.credit} accessibilityRole="link" onPress={openAsciiArtist}>
      {t("settings.appearance.theme.asciiCredit")}
    </Text>
  );
}

function AsciiThemeTile<Name extends (typeof ASCII_THEME_NAMES)[number]>({
  name,
  selected,
  disabled,
  onSelect,
}: {
  name: Name;
  selected: boolean;
  disabled?: boolean;
  onSelect: (name: Name) => void;
}) {
  const { t } = useTranslation();
  const press = useCallback(() => onSelect(name), [name, onSelect]);
  return (
    <ThemeTile
      label={t(`settings.appearance.theme.options.${name}`)}
      selected={selected}
      disabled={disabled}
      onPress={press}
      thumbnail={ASCII_THUMBNAILS[name]}
    />
  );
}

function BuiltInThemeTile({
  value,
  selected,
  onSelect,
}: {
  value: BuiltInThemePreference;
  selected: boolean;
  onSelect: (value: BuiltInThemePreference) => void;
}) {
  const { t } = useTranslation();
  const handlePress = useCallback(() => onSelect(value), [onSelect, value]);
  const option = THEME_OPTIONS.find((candidate) => candidate.name === value);
  const mobileOption = isPimiAndroid()
    ? pimiOptions.find(({ mode }) => mode === (value === "auto" ? "system" : value))
    : undefined;
  const label = option && "label" in option ? option.label : null;
  return (
    <ThemeTile
      label={
        (mobileOption && "label" in mobileOption ? mobileOption.label : undefined) ??
        label ??
        t(`settings.appearance.theme.options.${value}`)
      }
      selected={selected}
      onPress={handlePress}
      previewTheme={
        mobileOption?.preview ?? (option && "theme" in option ? option.theme : "system")
      }
    />
  );
}

function PluginThemeTile({
  option,
  selected,
  onSelect,
}: {
  option: PluginThemeOption;
  selected: boolean;
  onSelect: (option: PluginThemeOption) => void;
}) {
  const handlePress = useCallback(() => onSelect(option), [onSelect, option]);
  return (
    <ThemeTile
      label={option.name}
      selected={selected}
      onPress={handlePress}
      previewTheme={option.theme}
    />
  );
}

function ThemeTile({
  label,
  selected,
  disabled,
  onPress,
  previewTheme,
  thumbnail,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
  /** "system" follows the OS, so its preview shows both halves. */
  previewTheme?: Theme | "system" | "pimi-system";
  /** A picture shown instead of the token preview. */
  thumbnail?: ImageSourcePropType;
}) {
  const accessibilityState = useMemo(() => ({ checked: selected, disabled }), [disabled, selected]);
  const tileStyle = useCallback(
    ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.tile,
      hovered && !selected && styles.tileHovered,
      selected && styles.tileSelected,
    ],
    [selected],
  );
  return (
    <View style={styles.cell}>
      <PressHighlight
        style={tileStyle}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={accessibilityState}
        aria-checked={selected}
      >
        <View style={styles.previewFrame}>
          {thumbnail ? (
            <View style={styles.preview}>
              <Image source={thumbnail} style={styles.thumbnail} resizeMode="cover" />
            </View>
          ) : null}
          {previewTheme ? <ThemeTilePreview theme={previewTheme} /> : null}
        </View>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
      </PressHighlight>
    </View>
  );
}

function ThemeTilePreview({ theme }: { theme: Theme | "system" | "pimi-system" }) {
  if (theme === "system") return <SystemThemePreview />;
  if (theme === "pimi-system") {
    return (
      <SystemThemePreview
        light={REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.light]}
        dark={REGISTERED_THEMES[PIMI_APPEARANCE_THEMES.dark]}
      />
    );
  }
  return <ThemePreview theme={theme} />;
}

/** A sketch of the app — sidebar, a few lines of text and an accent bubble — in `theme`'s colors. */
function ThemePreview({ theme }: { theme: Theme }) {
  const colors = theme.colors;
  const previewStyles = useMemo(
    () => ({
      root: [styles.preview, { backgroundColor: colors.surface0 }],
      sidebar: [styles.previewSidebar, { backgroundColor: colors.surfaceSidebar }],
      mutedLine: { backgroundColor: colors.foregroundMuted },
      strongLine: { backgroundColor: colors.foreground },
      bubble: [styles.previewBubble, { backgroundColor: colors.accent }],
    }),
    [colors],
  );
  return (
    <View style={previewStyles.root}>
      <View style={previewStyles.sidebar}>
        <View style={[styles.previewLine, styles.sidebarLineWide, previewStyles.mutedLine]} />
        <View style={[styles.previewLine, styles.sidebarLineNarrow, previewStyles.mutedLine]} />
        <View style={[styles.previewLine, styles.sidebarLineMedium, previewStyles.mutedLine]} />
      </View>
      <View style={styles.previewMain}>
        <View style={[styles.previewTitle, previewStyles.strongLine]} />
        <View style={[styles.previewLine, styles.mainLineWide, previewStyles.mutedLine]} />
        <View style={[styles.previewLine, styles.mainLineNarrow, previewStyles.mutedLine]} />
        <View style={previewStyles.bubble} />
      </View>
    </View>
  );
}

/** "System" follows the OS: light on the left half, dark on the right. */
function SystemThemePreview({
  light = lightTheme,
  dark = darkTheme,
}: {
  light?: Theme;
  dark?: Theme;
}) {
  return (
    <View style={styles.preview}>
      <ThemePreview theme={light} />
      <View style={styles.systemDarkHalf}>
        <View style={styles.systemDarkOffset}>
          <ThemePreview theme={dark} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  pimiSettings: { gap: theme.spacing[3] },
  hint: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  group: { gap: theme.spacing[3] },
  groupLabel: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
    ...labelCase(theme),
  },
  credit: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  error: { color: theme.colors.destructive, fontSize: theme.fontSize.sm },
  // Columns fill the row: each cell is a fixed fraction of it, and the half-gap padding on every
  // cell plus the negative margin here leaves exactly one gap between neighbors.
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    margin: -theme.spacing[3] / 2,
  },
  cell: {
    width: { xs: "33.333%", md: "16.666%" },
    padding: theme.spacing[3] / 2,
  },
  tile: {
    padding: theme.spacing[1],
    gap: theme.spacing[1],
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[2],
    borderColor: "transparent",
  },
  tileHovered: {
    backgroundColor: theme.colors.surface2,
  },
  tileSelected: {
    borderColor: theme.colors.accent,
    borderRadius: theme.borderRadius.lg,
  },
  previewFrame: {
    borderRadius: theme.borderRadius.md,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
    overflow: "hidden",
  },
  label: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    paddingHorizontal: theme.spacing[1],
  },
  preview: {
    width: "100%",
    aspectRatio: PREVIEW_ASPECT_RATIO,
    flexDirection: "row",
    overflow: "hidden",
  },
  thumbnail: { position: "absolute", top: 0, left: 0, width: "100%", height: "100%" },
  previewSidebar: {
    width: 36,
    paddingHorizontal: 6,
    paddingVertical: 8,
    gap: 5,
  },
  previewMain: {
    flex: 1,
    padding: 8,
    gap: 5,
  },
  previewLine: {
    height: 4,
    borderRadius: theme.borderRadius.full,
    opacity: 0.6,
  },
  previewTitle: {
    width: "55%",
    height: 5,
    borderRadius: skinRadius(theme, 2),
  },
  sidebarLineWide: { width: "100%" },
  sidebarLineNarrow: { width: "60%" },
  sidebarLineMedium: { width: "80%" },
  mainLineWide: { width: "90%" },
  mainLineNarrow: { width: "65%" },
  previewBubble: {
    marginTop: "auto",
    alignSelf: "flex-end",
    width: "45%",
    height: 10,
    borderRadius: theme.borderRadius.full,
  },
  systemDarkHalf: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: "50%",
    width: "50%",
    overflow: "hidden",
  },
  // A full-width dark preview shifted left by half, so only its right half shows.
  systemDarkOffset: {
    width: "200%",
    marginLeft: "-100%",
  },
}));
