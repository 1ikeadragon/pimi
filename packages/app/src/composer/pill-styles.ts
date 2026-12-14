import { StyleSheet } from "react-native-unistyles";
import { SPACING } from "@/styles/theme";

import { skinRadius } from "@/styles/skin";
// The strip is attached to the composer's top edge, so nothing separates them.
export const COMPOSER_PILL_CLEARANCE = {
  compact: 0,
  wide: 0,
} as const;
export const COMPOSER_PILL_MIN_HEIGHT = 34;

export function resolveComposerPillClearance(isCompact: boolean): number {
  return isCompact ? COMPOSER_PILL_CLEARANCE.compact : COMPOSER_PILL_CLEARANCE.wide;
}

export function resolveComposerTrackTailClearance(isCompact: boolean): number {
  const composerClearance = resolveComposerPillClearance(isCompact);
  const transcriptClearance = isCompact ? SPACING[6] : 20;
  return transcriptClearance + COMPOSER_PILL_MIN_HEIGHT + composerClearance;
}

export function resolveComposerTrackControlClearance(isCompact: boolean): number {
  const clearance = resolveComposerPillClearance(isCompact);
  return clearance + COMPOSER_PILL_MIN_HEIGHT + clearance;
}

/**
 * The items of the strip attached to the composer's top edge (see `ComposerTrackBar`): text and a
 * glyph, no frame of their own. Hover is the only fill.
 */
export const composerPillStyles = StyleSheet.create((theme) => ({
  body: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    minHeight: 28,
    flexShrink: 0,
    paddingHorizontal: theme.spacing[2],
    borderRadius: skinRadius(theme, 6),
  },
  bodyActive: {
    backgroundColor: theme.colors.surface3,
  },
  label: {
    fontSize: theme.fontSize.sm,
    fontWeight: "400",
    color: theme.colors.foregroundMuted,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  labelActive: {
    fontWeight: "500",
    color: theme.colors.foreground,
  },
}));
