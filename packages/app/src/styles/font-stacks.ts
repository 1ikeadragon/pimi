import { Platform } from "react-native";

// Platform default font stacks. These seed the dynamic `fontFamily` theme token and are the
// fallback an empty user-supplied family resolves to at apply time.
export const DEFAULT_UI_FONT_STACK: string = Platform.select({
  ios: "system-ui",
  default: "normal",
  web: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
});

export const DEFAULT_MONO_FONT_STACK: string = Platform.select({
  ios: "ui-monospace",
  default: "monospace",
  web: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
});

export const SERIF_FONT_STACK: string = Platform.select({
  ios: "Georgia",
  default: "serif",
  web: "ui-serif, 'New York', 'Iowan Old Style', Georgia, serif",
});

/**
 * The 8-bit skin's chrome font. Desktop loads Pixelify Sans (SIL OFL 1.1) from
 * public/pimi-textures/appearance.css. The phone apps do
 * not bundle it, so they use the system mono font.
 */
export const PIXEL_FONT_STACK: string = Platform.select({
  ios: "ui-monospace",
  default: "monospace",
  web: "'Pixelify Sans', ui-monospace, Menlo, Consolas, monospace",
});
