/**
 * A skin is the second axis of a theme, next to colour: corner shape, type, how controls are drawn,
 * icon stroke and motion. A theme names its skin; Settings > Appearance > Style can override it.
 * `appearance/apply.ts` writes the active skin into every registered theme, so stylesheets read it
 * as `theme.skin` and the radius, border and shadow scales follow it with no call-site changes.
 */
export type SkinId = "workbench" | "pixel" | "terminal" | "paper";
export type SkinSetting = "theme" | SkinId;

export const SKIN_IDS: readonly SkinId[] = ["workbench", "pixel", "terminal", "paper"];

export interface ShadowToken {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowRadius: number;
  elevation: number;
}

export type RadiusScale = Record<
  "none" | "sm" | "base" | "md" | "lg" | "xl" | "2xl" | "full" | "round",
  number
>;
export type BorderScale = Record<0 | 1 | 2, number>;

export type SkinFont = "default" | "mono" | "serif" | "pixel";

export interface Skin {
  id: SkinId;

  /** Values behind theme.borderRadius. `full` is the skin's pill; `round` always stays a circle. */
  radiusScale: RadiusScale;
  /** The largest radius a hand-sized corner may have in this skin (see `skinRadius`). */
  radiusMax: number;
  /** Values behind theme.borderWidth. */
  borderScale: BorderScale;
  /** Values behind theme.shadow. Null keeps the theme's own light and dark shadows. */
  shadow: { sm: ShadowToken; md: ShadowToken; lg: ShadowToken } | null;

  shape: {
    corner: "round" | "square" | "stepped";
    /** Size in px of one stair on a stepped corner. 0 unless corner is "stepped". */
    step: number;
    radius: {
      buttonXs: number;
      buttonSm: number;
      buttonMd: number;
      field: number;
      card: number;
      /** Composer, modal, sheet. */
      surface: number;
      popover: number;
      row: number;
      tab: number;
      chip: number;
      bubble: number;
      code: number;
    };
    border: {
      hairline: number;
      control: number;
      frame: number;
      focus: number;
      style: "solid" | "dashed";
    };
    /** Drop under framed surfaces (composer, popover, modal). */
    frameShadow: "soft" | "hard" | "none";
  };

  type: {
    /** "default" is the user's interface font; "mono" is their code font. */
    ui: SkinFont;
    content: SkinFont;
    heading: SkinFont;
    labelCase: "none" | "upper" | "small-caps";
    labelTracking: number;
    smoothing: "auto" | "none";
  };

  control: {
    button: "solid" | "bevel" | "bracket";
    selection: "raised" | "invert" | "invert-accent" | "underline";
    focus: "ring" | "frame";
    toggle: "round" | "square";
    spinner: "arc" | "blink";
    caret: "bar" | "block";
  };

  icon: {
    strokeWidth: number;
    strokeWidthLarge: number;
    cap: "round" | "square";
    join: "round" | "miter";
  };

  motion: {
    easing: "smooth" | "steps";
    /** Used when easing is "steps". */
    steps: number;
    durationScale: number;
    pressScale: number;
    /** Pixels a pressed control moves down-right. 0 for scale-only feedback. */
    pressOffset: number;
    enterScale: number;
  };

  overlay: "none" | "scanlines";
}

const ROUND = 9999;

function flatRadius(value: number, full: number): RadiusScale {
  return {
    none: 0,
    sm: value,
    base: value,
    md: value,
    lg: value,
    xl: value,
    "2xl": value,
    full,
    round: ROUND,
  };
}

function shapeRadius(value: number): Skin["shape"]["radius"] {
  return {
    buttonXs: value,
    buttonSm: value,
    buttonMd: value,
    field: value,
    card: value,
    surface: value,
    popover: value,
    row: value,
    tab: value,
    chip: value,
    bubble: value,
    code: value,
  };
}

function hardShadow(offset: number, elevation: number): ShadowToken {
  return {
    shadowColor: "rgba(0, 0, 0, 0.55)",
    shadowOffset: { width: offset, height: offset },
    shadowRadius: 0,
    elevation,
  };
}

const NO_SHADOW: ShadowToken = {
  shadowColor: "transparent",
  shadowOffset: { width: 0, height: 0 },
  shadowRadius: 0,
  elevation: 0,
};

const workbench: Skin = {
  id: "workbench",
  radiusScale: {
    none: 0,
    sm: 2,
    base: 4,
    md: 6,
    lg: 8,
    xl: 12,
    "2xl": 16,
    full: ROUND,
    round: ROUND,
  },
  radiusMax: ROUND,
  borderScale: { 0: 0, 1: 1, 2: 2 },
  shadow: null,
  shape: {
    corner: "round",
    step: 0,
    radius: {
      buttonXs: 6,
      buttonSm: 7,
      buttonMd: 8,
      field: 8,
      card: 8,
      surface: 14,
      popover: 8,
      row: 7,
      tab: 7,
      chip: 6,
      bubble: 12,
      code: 8,
    },
    border: { hairline: 1, control: 1, frame: 1, focus: 2, style: "solid" },
    frameShadow: "soft",
  },
  type: {
    ui: "default",
    content: "default",
    heading: "default",
    labelCase: "none",
    labelTracking: 0,
    smoothing: "auto",
  },
  control: {
    button: "solid",
    selection: "raised",
    focus: "ring",
    toggle: "round",
    spinner: "arc",
    caret: "bar",
  },
  icon: { strokeWidth: 1.75, strokeWidthLarge: 1.55, cap: "round", join: "round" },
  motion: {
    easing: "smooth",
    steps: 0,
    durationScale: 1,
    pressScale: 0.97,
    pressOffset: 0,
    enterScale: 0.96,
  },
  overlay: "none",
};

const pixel: Skin = {
  id: "pixel",
  radiusScale: flatRadius(0, 0),
  radiusMax: 0,
  borderScale: { 0: 0, 1: 1, 2: 2 },
  shadow: { sm: hardShadow(2, 2), md: hardShadow(4, 4), lg: hardShadow(6, 8) },
  shape: {
    corner: "stepped",
    step: 2,
    radius: shapeRadius(0),
    border: { hairline: 1, control: 2, frame: 2, focus: 2, style: "solid" },
    frameShadow: "hard",
  },
  type: {
    ui: "pixel",
    content: "mono",
    heading: "pixel",
    labelCase: "upper",
    labelTracking: 1,
    smoothing: "none",
  },
  control: {
    button: "bevel",
    selection: "invert",
    focus: "frame",
    toggle: "square",
    spinner: "blink",
    caret: "block",
  },
  icon: { strokeWidth: 2, strokeWidthLarge: 2, cap: "square", join: "miter" },
  motion: {
    easing: "steps",
    steps: 3,
    durationScale: 0.6,
    pressScale: 1,
    pressOffset: 2,
    enterScale: 1,
  },
  overlay: "none",
};

const terminal: Skin = {
  id: "terminal",
  radiusScale: flatRadius(0, 0),
  radiusMax: 0,
  borderScale: { 0: 0, 1: 1, 2: 2 },
  shadow: { sm: NO_SHADOW, md: NO_SHADOW, lg: NO_SHADOW },
  shape: {
    corner: "square",
    step: 0,
    radius: shapeRadius(0),
    border: { hairline: 1, control: 1, frame: 1, focus: 1, style: "dashed" },
    frameShadow: "none",
  },
  type: {
    ui: "mono",
    content: "mono",
    heading: "mono",
    labelCase: "upper",
    labelTracking: 0.7,
    smoothing: "auto",
  },
  control: {
    button: "bracket",
    selection: "invert-accent",
    focus: "frame",
    toggle: "square",
    spinner: "blink",
    caret: "block",
  },
  icon: { strokeWidth: 1.5, strokeWidthLarge: 1.5, cap: "square", join: "miter" },
  motion: {
    easing: "steps",
    steps: 1,
    durationScale: 0,
    pressScale: 1,
    pressOffset: 0,
    enterScale: 1,
  },
  overlay: "scanlines",
};

const paper: Skin = {
  id: "paper",
  radiusScale: flatRadius(2, ROUND),
  radiusMax: 2,
  borderScale: { 0: 0, 1: 1, 2: 2 },
  shadow: { sm: NO_SHADOW, md: NO_SHADOW, lg: NO_SHADOW },
  shape: {
    corner: "round",
    step: 0,
    radius: shapeRadius(2),
    border: { hairline: 1, control: 1, frame: 1, focus: 2, style: "solid" },
    frameShadow: "none",
  },
  type: {
    ui: "serif",
    content: "serif",
    heading: "serif",
    labelCase: "small-caps",
    labelTracking: 0.8,
    smoothing: "auto",
  },
  control: {
    button: "solid",
    selection: "underline",
    focus: "ring",
    toggle: "round",
    spinner: "arc",
    caret: "bar",
  },
  icon: { strokeWidth: 1.4, strokeWidthLarge: 1.3, cap: "round", join: "round" },
  motion: {
    easing: "smooth",
    steps: 0,
    durationScale: 1.2,
    pressScale: 0.98,
    pressOffset: 0,
    enterScale: 0.98,
  },
  overlay: "none",
};

/**
 * The part of a skin that stylesheets read as `theme.skin`. Numbers only: on web Unistyles turns
 * every string in a theme into a CSS variable, so a stylesheet cannot compare one. Flags are 0 or 1.
 */
export interface SkinTokens {
  radiusMax: number;
  radius: Skin["shape"]["radius"];
  border: { hairline: number; control: number; frame: number; focus: number };
  /** Stair size of a stepped frame, 0 for none. */
  step: number;
  dashed: number;
  hardShadow: number;
  bevel: number;
  bracket: number;
  /** Selected rows fill with ink (1) or accent (2). 0 keeps the raised fill. */
  invert: number;
  underline: number;
  squareToggle: number;
  labelUpper: number;
  labelSmallCaps: number;
  labelTracking: number;
  pressScale: number;
  pressOffset: number;
}

export function skinTokens(skin: Skin): SkinTokens {
  const { border } = skin.shape;
  const invert: Record<Skin["control"]["selection"], number> = {
    raised: 0,
    underline: 0,
    invert: 1,
    "invert-accent": 2,
  };
  return {
    radiusMax: skin.radiusMax,
    radius: skin.shape.radius,
    border: {
      hairline: border.hairline,
      control: border.control,
      frame: border.frame,
      focus: border.focus,
    },
    step: skin.shape.step,
    dashed: border.style === "dashed" ? 1 : 0,
    hardShadow: skin.shape.frameShadow === "hard" ? 1 : 0,
    bevel: skin.control.button === "bevel" ? 1 : 0,
    bracket: skin.control.button === "bracket" ? 1 : 0,
    invert: invert[skin.control.selection],
    underline: skin.control.selection === "underline" ? 1 : 0,
    squareToggle: skin.control.toggle === "square" ? 1 : 0,
    labelUpper: skin.type.labelCase === "upper" ? 1 : 0,
    labelSmallCaps: skin.type.labelCase === "small-caps" ? 1 : 0,
    labelTracking: skin.type.labelTracking,
    pressScale: skin.motion.pressScale,
    pressOffset: skin.motion.pressOffset,
  };
}

export const SKINS: Record<SkinId, Skin> = { workbench, pixel, terminal, paper };
export const WORKBENCH_SKIN = workbench;

export function isSkinSetting(value: unknown): value is SkinSetting {
  return value === "theme" || SKIN_IDS.includes(value as SkinId);
}

export function resolveSkin(themeDefault: SkinId, setting: SkinSetting): Skin {
  return SKINS[setting === "theme" ? themeDefault : setting];
}

/**
 * A corner radius that has no step on the scale (5, 7, 10...). Workbench keeps it as written;
 * a skin with tighter corners caps it. Use the scale (`theme.borderRadius.*`) when a step fits.
 */
export function skinRadius(theme: { skin: { radiusMax: number } }, radius: number): number {
  return Math.min(radius, theme.skin.radiusMax);
}

// The active skin, for code that runs outside a stylesheet (motion timings, components that draw
// differently per skin). Set by appearance/apply.ts; changes only when the user switches skin.
let activeSkin: Skin = workbench;
const listeners = new Set<() => void>();

export function getActiveSkin(): Skin {
  return activeSkin;
}

export function setActiveSkin(skin: Skin): void {
  if (activeSkin === skin) return;
  activeSkin = skin;
  for (const listener of listeners) listener();
}

export function subscribeActiveSkin(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
