import { useCallback, useState, type ComponentType, type ReactNode, type Ref } from "react";
import { Pressable, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { HEADER_INNER_HEIGHT, HEADER_INNER_HEIGHT_MOBILE } from "@/constants/layout";
import { DensityIcon } from "@/components/ui/density-icon";
import { Shortcut } from "@/components/ui/shortcut";
import { density, densityIconBox } from "@/styles/density";
import type { ShortcutKey } from "@/utils/format-shortcut";

type SidebarHeaderRowVariant = "header" | "compact" | "inline";

export type SidebarRowStatusTone = "neutral" | "positive" | "negative" | "warning";

export type SidebarRowIcon = ComponentType<{ size: number; color: string }>;

interface SidebarHeaderRowProps {
  icon: SidebarRowIcon | null;
  label: string;
  onPress: () => void;
  isActive?: boolean;
  testID?: string;
  nativeID?: string;
  accessibilityLabel?: string;
  /**
   * "header" (default): a sidebar-height row with its own bottom separator —
   * the lone header at the top of a sidebar (settings "Back to workspace").
   * "compact": a row with no separator, for entries that
   * sit in a header group whose wrapper owns the single divider.
   * "inline": a full-width row with no inset, for a row inside a padded container such as the
   * sidebar footer.
   */
  variant?: SidebarHeaderRowVariant;
  /** Shown in the right slot while the row is hovered, when `trailing` is not set. */
  shortcutKeys?: ShortcutKey[][] | null;
  /**
   * The right slot. A sibling of the row's button, never inside it (web cannot nest buttons). A
   * press on the slot presses the row; a button inside it presses on its own.
   */
  trailing?: ReactNode;
  rowRef?: Ref<View>;
  /** Replaces the icon slot, for a disclosure chevron. */
  leading?: ReactNode;
  /** Indents the row under a disclosure row. */
  indent?: boolean;
  /** A colored dot on the icon's corner. */
  statusTone?: SidebarRowStatusTone;
}

function getHeaderRowStyle(isActive: boolean, isHovered: boolean, isPressed: boolean) {
  return [
    styles.row,
    isActive && styles.rowSelected,
    isHovered && !isActive && styles.rowHighlighted,
    isPressed && styles.rowPressed,
  ];
}

function getHeaderLabelStyle(isActive: boolean, isHovered: boolean) {
  return [
    styles.label,
    isActive && styles.labelSelected,
    isHovered && !isActive && styles.labelHovered,
  ];
}

export function SidebarHeaderRow({
  icon,
  label,
  onPress,
  isActive = false,
  testID,
  nativeID,
  accessibilityLabel,
  variant = "header",
  shortcutKeys = null,
  trailing,
  rowRef,
  leading,
  indent = false,
  statusTone,
}: SidebarHeaderRowProps) {
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => setIsHovered(true), []);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);
  // The button and its trailing slot are siblings, so the row owns the pressed fill for both.
  const [isPressed, setIsPressed] = useState(false);
  const handlePressIn = useCallback(() => setIsPressed(true), []);
  const handlePressOut = useCallback(() => setIsPressed(false), []);
  const isHighlighted = isHovered || isActive;
  const iconSize = variant === "header" ? "md" : "sm";

  let right = trailing ?? null;
  if (right === null && shortcutKeys && isHovered) {
    right = <Shortcut chord={shortcutKeys} />;
  }

  return (
    <View
      ref={rowRef}
      collapsable={false}
      style={indent ? [getContainerStyle(variant), styles.indent] : getContainerStyle(variant)}
    >
      <View
        style={getHeaderRowStyle(isActive, isHovered, isPressed)}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        <Pressable
          onPress={onPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          testID={testID}
          nativeID={nativeID}
          accessible
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityState={isActive ? SELECTED_STATE : undefined}
          aria-selected={isActive}
          style={styles.button}
        >
          {leading ??
            (statusTone ? (
              <View>
                <RowIcon
                  icon={icon}
                  variant={variant}
                  iconSize={iconSize}
                  highlighted={isHighlighted}
                />
                <StatusDot tone={statusTone} />
              </View>
            ) : (
              <RowIcon
                icon={icon}
                variant={variant}
                iconSize={iconSize}
                highlighted={isHighlighted}
              />
            ))}
          <Text style={getHeaderLabelStyle(isActive, isHovered)}>{label}</Text>
        </Pressable>
        {right === null ? null : (
          <Pressable
            onPress={onPress}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            accessible={false}
            focusable={false}
            style={styles.trailing}
          >
            {right}
          </Pressable>
        )}
      </View>
    </View>
  );
}

const SELECTED_STATE = { selected: true } as const;

function RowIcon({
  icon,
  variant,
  iconSize,
  highlighted,
}: {
  icon: SidebarRowIcon | null;
  variant: SidebarHeaderRowVariant;
  iconSize: "sm" | "md";
  highlighted: boolean;
}) {
  if (!icon) {
    return <View style={variant === "header" ? styles.iconSpacer : styles.iconSpacerCompact} />;
  }
  return (
    <DensityIcon
      icon={icon}
      size={iconSize}
      color={highlighted ? "foreground" : "foregroundMuted"}
    />
  );
}

function StatusDot({ tone }: { tone: SidebarRowStatusTone }) {
  // Read at render: Unistyles styles must not be collected at module scope.
  const byTone = {
    neutral: styles.dotNeutral,
    positive: styles.dotPositive,
    negative: styles.dotNegative,
    warning: styles.dotWarning,
  };
  return <View style={[styles.dot, byTone[tone]]} />;
}

const styles = StyleSheet.create((theme) => ({
  dot: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 7,
    height: 7,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    borderColor: theme.colors.surfaceSidebar,
  },
  dotNeutral: { backgroundColor: theme.colors.foregroundMuted },
  dotPositive: { backgroundColor: theme.colors.statusSuccess },
  dotNegative: { backgroundColor: theme.colors.statusDanger },
  dotWarning: { backgroundColor: theme.colors.statusWarning },
  container: {
    height: {
      xs: HEADER_INNER_HEIGHT_MOBILE,
      md: HEADER_INNER_HEIGHT,
    },
    paddingHorizontal: theme.spacing[2],
    justifyContent: "center",
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    userSelect: "none",
  },
  containerCompact: {
    paddingHorizontal: theme.spacing[2],
    justifyContent: "center",
    userSelect: "none",
  },
  containerInline: {
    width: "100%",
    justifyContent: "center",
    userSelect: "none",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    // Same row geometry as the settings sidebar items. Shorter than the header
    // strip so the hover highlight clears the strip's bottom separator.
    minHeight: density.tightRowHeight,
    borderRadius: theme.borderRadius.lg,
  },
  rowHighlighted: {
    backgroundColor: theme.colors.surfaceSidebarHover,
  },
  rowSelected: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
  },
  // The workspace rows' pressed fill.
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  button: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    minHeight: density.tightRowHeight,
    paddingVertical: theme.spacing[1],
    // Match the project rows' inner padding so the icons align on one vertical
    // edge with the list below.
    paddingHorizontal: theme.spacing[2],
  },
  indent: { paddingLeft: theme.spacing[2] + 10 },
  iconSpacer: { width: densityIconBox("md"), height: densityIconBox("md") },
  iconSpacerCompact: { width: densityIconBox("sm"), height: densityIconBox("sm") },
  label: {
    flexShrink: 1,
    fontSize: theme.fontSize.base - 1,
    fontWeight: theme.fontWeight.normal,
    color: theme.colors.foregroundMuted,
  },
  labelHovered: {
    color: theme.colors.foreground,
  },
  labelSelected: {
    color: theme.colors.foreground,
    fontWeight: theme.fontWeight.medium,
  },
  trailing: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    paddingRight: theme.spacing[2],
  },
}));

function getContainerStyle(variant: SidebarHeaderRowVariant) {
  switch (variant) {
    case "header":
      return styles.container;
    case "compact":
      return styles.containerCompact;
    case "inline":
      return styles.containerInline;
  }
}
