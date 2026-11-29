import type { Theme } from "@/styles/theme";

/** Case and tracking of a group or section label. Workbench leaves the label as written. */
export function labelCase(theme: Theme) {
  return {
    textTransform: theme.skin.labelUpper ? ("uppercase" as const) : ("none" as const),
    letterSpacing:
      theme.skin.labelUpper || theme.skin.labelSmallCaps ? theme.skin.labelTracking : 0,
    _web: {
      fontVariantCaps: theme.skin.labelSmallCaps
        ? ("all-small-caps" as const)
        : ("normal" as const),
    },
  };
}
