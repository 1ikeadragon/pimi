import type { Skin } from "@/styles/skin";

// Native: the skin reaches views through the theme alone. The web build adds root-level CSS.
export function applyRootSkin(
  _skin: Skin,
  _fonts: { ui: string; content: string; heading: string },
): void {}
