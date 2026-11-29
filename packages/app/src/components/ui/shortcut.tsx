import React, { useMemo, type ReactElement } from "react";
import { Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useHardwareKeyboardPresent } from "@/keyboard";
import { normalizeDisplayChord } from "@/components/ui/normalize-display-chord";
import { formatShortcut, type ShortcutKey } from "@/utils/format-shortcut";
import { getShortcutOs } from "@/utils/shortcut-platform";
import { useShortcutKeys } from "@/hooks/use-shortcut-keys";

interface ShortcutBadgeProps {
  keys?: ShortcutKey[];
  chord?: ShortcutKey[][];
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

/**
 * A key badge. Pass `action` (a shortcut help id such as "toggle-left-sidebar")
 * and the badge shows whatever key that action has now, rebinds included.
 * `keys` and `chord` are for keys that are not in the shortcut table.
 */
export function Shortcut({
  action,
  ...badge
}: ShortcutBadgeProps & { action?: string }): ReactElement | null {
  return action ? <ActionShortcut action={action} {...badge} /> : <ShortcutBadge {...badge} />;
}

function ActionShortcut({
  action,
  chord,
  ...badge
}: ShortcutBadgeProps & { action: string }): ReactElement | null {
  const actionChord = useShortcutKeys(action);
  return <ShortcutBadge {...badge} chord={actionChord ?? chord} />;
}

function ShortcutBadge({ keys, chord, style, textStyle }: ShortcutBadgeProps): ReactElement | null {
  const shortcutsAvailable = useHardwareKeyboardPresent();
  const displayChord = normalizeDisplayChord(chord, keys);
  const shortcutOs = getShortcutOs();

  const badgeStyle = useMemo(() => [styles.badge, style], [style]);
  const textCombinedStyle = useMemo(() => [styles.text, textStyle], [textStyle]);
  const sequenceStyle = useMemo(() => [styles.sequence, style], [style]);

  if (!shortcutsAvailable) {
    return null;
  }

  const singleCombo = displayChord?.[0];
  // Render nothing, literally — an empty <View> would still consume the
  // parent's `gap` and leave a phantom slot where the badge used to be.
  if (!displayChord || !singleCombo) {
    return null;
  }

  if (displayChord.length === 1) {
    return (
      <View style={badgeStyle}>
        <View style={styles.badgeBackground} />
        <Text style={textCombinedStyle}>{formatShortcut(singleCombo, shortcutOs)}</Text>
      </View>
    );
  }

  return (
    <View style={sequenceStyle}>
      {chordSteps(displayChord).map(function ({ key, combo }) {
        return (
          <View key={key} style={styles.badge}>
            <View style={styles.badgeBackground} />
            <Text style={textCombinedStyle}>{formatShortcut(combo, shortcutOs)}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  badge: {
    position: "relative",
    paddingHorizontal: theme.spacing[1],
    paddingVertical: 2,
    borderRadius: theme.borderRadius.md,
    borderWidth: 0,
  },
  badgeBackground: {
    ...StyleSheet.absoluteFill,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface3,
    opacity: theme.opacity[50],
  },
  sequence: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: theme.spacing[1],
  },
  text: {
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.normal,
    color: theme.colors.foregroundMuted,
  },
}));

// A chord can press the same key twice (G G), so each step is keyed by its
// keys and how many times they came before.
function chordSteps<T extends readonly string[]>(chord: readonly T[]): { key: string; combo: T }[] {
  const seen = new Map<string, number>();
  return chord.map((combo) => {
    const id = combo.join("+");
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return { key: `${id}#${count}`, combo };
  });
}
