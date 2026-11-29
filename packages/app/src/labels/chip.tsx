import type { ReactElement } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { LABEL_COLORS, type Label, type LabelColor } from "@pimi/protocol/labels";
import { identityColor } from "@/styles/identity-colors";
import { SPACING } from "@/styles/theme";
import { skinRadius } from "@/styles/skin";

/**
 * How far the ground extends past the name on each side.
 *
 * Exported because it is the chip's optical offset as much as its padding: a caller that puts a
 * chip at the head of a line has to hang the ground by this much to land the name on the rail.
 * A static number from the spacing scale, not a theme read — see docs/unistyles.md.
 */
export const LABEL_CHIP_INSET = SPACING[1.5];

/**
 * A label where it is read rather than managed: its name in its own color, on a 10% ground of
 * the same hue — the tint formula the status pills already use.
 *
 * It is the one tinted thing on the workspace meta row, and that is the point. Every other item
 * on that line reports state, so they share the state colors; a label is something a person
 * attached to a workspace, and the ground is what separates that from a passing check sitting
 * next to it. The color comes from the identity table, held to the same contrast band as the
 * host badge beside it, so a chip identifies without shouting.
 *
 * The chip is exactly as tall as the line it sits on: text at the row's `lineHeight`, no vertical
 * padding. A ground that grew the line would push every other row in the sidebar down for it.
 */
export function LabelChip({ label }: { label: Label }): ReactElement {
  return (
    <View style={styles.chip} testID={`label-chip-${label.name}`}>
      <View style={[styles.dot, DOTS[label.color]]} />
      <Text style={styles.name} numberOfLines={1}>
        {label.name}
      </Text>
    </View>
  );
}

// A chip is a read-only chip: a colour dot and the name on the neutral fill, never a tinted pill.
const DOTS: Record<LabelColor, ViewStyle> = Object.fromEntries(
  LABEL_COLORS.map((color) => [color, { backgroundColor: identityColor(color) }]),
) as Record<LabelColor, ViewStyle>;

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    flexShrink: 1,
    minWidth: 0,
  },
  rowWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  chip: {
    // Yields space the way the host badge does, so a long label truncates instead of pushing
    // the change request and its checks off the line.
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 1,
    minWidth: 0,
    paddingHorizontal: LABEL_CHIP_INSET,
    borderRadius: skinRadius(theme, 5),
    backgroundColor: theme.colors.surface3,
  },
  dot: { width: 6, height: 6, borderRadius: theme.borderRadius.full, flexShrink: 0 },
  // No optical nudge: the ground is the text's own line box, so the chip's ink sits on the same
  // baseline as the bare text beside it and centring is whatever the line already does.
  name: {
    fontSize: theme.fontSize.sm - 1,
    lineHeight: 16,
    flexShrink: 1,
    minWidth: 0,
    color: theme.colors.foregroundMuted,
  },
}));

/**
 * A row of label chips for labels already in hand. Renders nothing for an empty list, so a caller can place
 * it unconditionally. Chips shrink and truncate instead of wrapping, keeping the row one line
 * tall; pass `wrap` where a taller row is fine (a header, a detail view).
 */
export function LabelChipList({
  labels,
  wrap = false,
}: {
  labels: readonly Label[];
  wrap?: boolean;
}): ReactElement | null {
  if (labels.length === 0) return null;
  return (
    <View style={wrap ? styles.rowWrap : styles.row} testID="label-chips">
      {labels.map((label) => (
        <LabelChip key={label.id} label={label} />
      ))}
    </View>
  );
}
