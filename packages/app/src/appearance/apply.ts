import { UnistylesRuntime } from "react-native-unistyles";
import { resolveSyntaxColors, type SyntaxThemeId } from "@pimi/highlight/themes";
import {
  DEFAULT_UI_FONT_STACK,
  DEFAULT_MONO_FONT_STACK,
  FONT_SIZE,
  REGISTERED_THEMES,
  type Theme,
} from "@/styles/theme";
import { PIXEL_FONT_STACK, SERIF_FONT_STACK } from "@/styles/font-stacks";
import {
  resolveSkin,
  setActiveSkin,
  skinTokens,
  type Skin,
  type SkinFont,
  type SkinId,
  type SkinSetting,
} from "@/styles/skin";
import { applyRootUiFont } from "./apply-root-font";
import { applyRootSkin } from "./apply-root-skin";

const ALL_THEME_KEYS = Object.keys(REGISTERED_THEMES) as (keyof typeof REGISTERED_THEMES)[];

export interface AppearanceInput {
  uiFontFamily: string; // "" -> default stack
  monoFontFamily: string; // "" -> default stack
  uiBaseFontSize: number; // already clamped
  contentFontSize: number; // already clamped
  codeFontSize: number; // already clamped
  contentMaxWidth: number; // already clamped, default resolved
  syntaxTheme: SyntaxThemeId;
  /** The Style setting. "theme" follows `themeSkin`. */
  skin: SkinSetting;
  /** The skin the active theme asks for. */
  themeSkin: SkinId;
}

function skinFont(kind: SkinFont, ui: string, mono: string): string {
  if (kind === "mono") return mono;
  if (kind === "serif") return SERIF_FONT_STACK;
  if (kind === "pixel") return PIXEL_FONT_STACK;
  return ui;
}

function skinShadow(skin: Skin, own: Theme["shadow"]): Theme["shadow"] {
  return skin.shadow ?? own;
}

// Each theme's own shadows, kept so a skin that replaces them can be undone.
const OWN_SHADOWS = new Map<string, Theme["shadow"]>();

/**
 * Build the font-size ramp from the canonical `FONT_SIZE` ramp, scaled
 * proportionally from the requested base size so the type hierarchy is preserved
 * sizes. Deriving from the authored ramp — NOT the live (possibly already-scaled)
 * theme — makes `applyAppearance` idempotent: repeated applies never compound, and a
 * code-size change (base size unchanged) leaves the UI ramp at its authored values.
 * `code` is set absolutely to `codeSize`, never scaled by the UI factor — a separate
 * control on a separate semantic axis (mono/diff text).
 */
function scaleFontSize(
  uiBaseSize: number,
  contentSize: number,
  codeSize: number,
): Theme["fontSize"] {
  const r = uiBaseSize / FONT_SIZE.base;
  return {
    sm: Math.round(FONT_SIZE.sm * r),
    base: Math.round(FONT_SIZE.base * r),
    lg: Math.round(FONT_SIZE.lg * r),
    xl: Math.round(FONT_SIZE.xl * r),
    "2xl": Math.round(FONT_SIZE["2xl"] * r),
    "3xl": Math.round(FONT_SIZE["3xl"] * r),
    "4xl": Math.round(FONT_SIZE["4xl"] * r),
    content: contentSize, // absolute, NOT scaled
    code: codeSize, // absolute, NOT scaled
  };
}

/**
 * Patch every registered Unistyles theme with the user's appearance choices.
 * All keys in `ALL_THEME_KEYS` are patched because the active theme can change
 * and adaptive mode can flip light/dark — patching all keys keeps the active key
 * always current and makes ordering vs `setTheme`/`setAdaptiveThemes` irrelevant.
 *
 * The updater preserves the active theme wholesale (surfaces, accents,
 * terminal) and only patches the font ramp, content width, syntax palette and the skin's
 * radius, border and shadow scales.
 * `updateTheme` replaces the stored theme rather than merging, so we spread
 * `...t` first.
 */
export function applyAppearance(input: AppearanceInput): void {
  const userUi = input.uiFontFamily.trim() || DEFAULT_UI_FONT_STACK;
  const mono = input.monoFontFamily.trim() || DEFAULT_MONO_FONT_STACK;
  const skin = resolveSkin(input.themeSkin, input.skin);
  const ui = skinFont(skin.type.ui, userUi, mono);
  const fontFamily = {
    ui,
    mono,
    content: skinFont(skin.type.content, userUi, mono),
    heading: skinFont(skin.type.heading, userUi, mono),
  };
  const tokens = skinTokens(skin);
  const diffLineHeight = Math.round(input.codeFontSize * 1.5); // couple to code size
  const activeTheme = UnistylesRuntime.themeName;
  // Unistyles web emits after each registry patch. Updating the mounted theme
  // first ensures subscribers receive its new numeric tokens in this render;
  // updating it last makes Pure black appear one committed value behind.
  const themeKeys = activeTheme
    ? [activeTheme, ...ALL_THEME_KEYS.filter((key) => key !== activeTheme)]
    : ALL_THEME_KEYS;

  for (const key of themeKeys) {
    UnistylesRuntime.updateTheme(key, (t) => {
      if (!OWN_SHADOWS.has(key)) OWN_SHADOWS.set(key, t.shadow);
      const shape = {
        borderRadius: skin.radiusScale,
        borderWidth: skin.borderScale,
        shadow: skinShadow(skin, OWN_SHADOWS.get(key) ?? t.shadow),
        skin: tokens,
      };
      const fontSize = scaleFontSize(
        input.uiBaseFontSize,
        input.contentFontSize,
        input.codeFontSize,
      );
      const lineHeight = { ...t.lineHeight, diff: diffLineHeight };
      // Two branches so the light and dark colour types stay narrowed.
      if (t.colorScheme === "light") {
        return {
          ...t,
          ...shape,
          fontFamily,
          fontSize,
          lineHeight,
          contentMaxWidth: input.contentMaxWidth,
          colors: { ...t.colors, syntax: resolveSyntaxColors(input.syntaxTheme, t.colorScheme) },
        };
      }
      return {
        ...t,
        ...shape,
        fontFamily,
        fontSize,
        lineHeight,
        contentMaxWidth: input.contentMaxWidth,
        colors: { ...t.colors, syntax: resolveSyntaxColors(input.syntaxTheme, t.colorScheme) },
      };
    });
  }

  // Web: apply the UI font app-wide (RN-web stamps a default font on every text
  // element, so it can't be done through the theme alone). No-op on native.
  applyRootUiFont(ui);
  applyRootSkin(skin, fontFamily);
  setActiveSkin(skin);
}
