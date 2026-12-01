import type { SidebarRowProps } from "@pimi/plugin/client/ui";
import { Puzzle } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { HeaderToggleButton } from "@/components/headers/header-toggle-button";
import { DensityIcon } from "@/components/ui/density-icon";
import { StatusBadge } from "@/components/ui/status-badge";
import { SidebarHeaderRow } from "@/components/sidebar/sidebar-header-row";
import { SidebarSeparator as AppSidebarSeparator } from "@/components/sidebar/sidebar-separator";
import { SELECTED_CLASS_NAME } from "@/styles/motion";
import { skinRadius } from "@/styles/skin";
import { parsePluginIcon, pluginIconComponent } from "../icons";
import { useSidebarItemFrame } from "./frame";

const NO_SHORTCUT: [] = [];
const SELECTED = { selected: true } as const;

function dotStyleForStatus(status: SidebarRowProps["status"]) {
  if (status === "positive") return styles.dotSuccess;
  if (status === "warning") return styles.dotWarning;
  if (status === "negative") return styles.dotDanger;
  return styles.dotNeutral;
}

/**
 * An item may render several rows. Any press inside a row, on the row or on its trailing content,
 * makes that row the popover anchor: the capture-phase responder check runs before the pressed
 * child claims the touch (native and web), and returns false so the child still handles it.
 */
export function SidebarRow({
  id,
  icon,
  label,
  onPress,
  active,
  trailing,
  badge,
  status,
}: SidebarRowProps) {
  const frame = useSidebarItemFrame("SidebarRow");
  const { anchorTo, offerAnchor, releaseAnchor } = frame;
  const rowRef = useRef<View | null>(null);
  useEffect(() => {
    const node = rowRef.current;
    offerAnchor(node);
    return () => releaseAnchor(node);
  }, [offerAnchor, releaseAnchor]);
  const anchorHere = useCallback(() => {
    anchorTo(rowRef.current);
    return false;
  }, [anchorTo]);
  // Rows get their icon at render, not registration, so an invalid icon throws to the item's boundary.
  const iconComponent = useMemo(
    () => (icon ? pluginIconComponent(parsePluginIcon("Sidebar row", icon)) : null),
    [icon],
  );
  // Keyboard activation skips the responder system, so the row's own press anchors as well.
  const handlePress = useCallback(() => {
    anchorTo(rowRef.current);
    onPress();
  }, [anchorTo, onPress]);
  const trailingContent = useMemo(
    () => trailing ?? (badge === undefined ? undefined : <RowBadge badge={badge} />),
    [trailing, badge],
  );
  const resolvedLabel = label ?? frame.title;
  const testID = id ? `${frame.testID}-${id}` : frame.testID;

  if (frame.rail) {
    const showDot =
      status !== undefined || (badge !== undefined && String(badge).trim().length > 0);
    const dotStyle = dotStyleForStatus(status);
    const tooltipLabel =
      badge !== undefined && String(badge).trim().length > 0
        ? `${resolvedLabel} (${String(badge)})`
        : resolvedLabel;
    return (
      <View ref={rowRef} collapsable={false} onStartShouldSetResponderCapture={anchorHere}>
        <HeaderToggleButton
          onPress={handlePress}
          tooltipLabel={tooltipLabel}
          tooltipKeys={NO_SHORTCUT}
          tooltipSide="right"
          accessibilityRole="button"
          accessibilityLabel={tooltipLabel}
          accessibilityState={active ? SELECTED : undefined}
          style={[styles.railButton, active && styles.railButtonSelected]}
          testID={testID}
        >
          <DensityIcon
            icon={iconComponent ?? Puzzle}
            size="sm"
            color={active ? "foreground" : "foregroundMuted"}
          />
          {showDot ? <View style={[styles.railDot, dotStyle]} /> : null}
        </HeaderToggleButton>
      </View>
    );
  }

  return (
    <View ref={rowRef} collapsable={false} onStartShouldSetResponderCapture={anchorHere}>
      <SidebarHeaderRow
        icon={iconComponent}
        label={resolvedLabel}
        onPress={handlePress}
        isActive={active}
        trailing={trailingContent}
        statusTone={status}
        testID={testID}
        variant={frame.section === "footer" ? "inline" : "compact"}
      />
    </View>
  );
}

function RowBadge({ badge }: { badge: string | number }) {
  return <StatusBadge label={String(badge)} variant="muted" size="xs" />;
}

/** The sidebar's separator line, run edge to edge across the section like the app's own. */
export function SidebarSeparator() {
  const frame = useSidebarItemFrame("SidebarSeparator");
  if (frame.rail) return <View style={styles.railSeparator} />;
  return (
    <View style={frame.section === "footer" ? styles.footer : styles.header}>
      <AppSidebarSeparator />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // Header rows fill the sidebar width; the gap between them is 2px.
  header: {
    marginVertical: theme.spacing[1],
  },
  // The footer pads its rows by `spacing[2]` and spaces them `spacing[1]` apart.
  footer: {
    marginHorizontal: -theme.spacing[2],
    marginVertical: theme.spacing[0.5],
  },
  railButton: {
    borderRadius: skinRadius(theme, 8),
  },
  railButtonSelected: {
    backgroundColor: theme.colors.surfaceSidebarSelected,
    _web: { _classNames: SELECTED_CLASS_NAME },
  },
  railDot: {
    position: "absolute",
    top: 3,
    right: 3,
    width: 6,
    height: 6,
    borderRadius: theme.borderRadius.full,
  },
  dotNeutral: { backgroundColor: theme.colors.foreground },
  dotSuccess: { backgroundColor: theme.colors.statusSuccess },
  dotWarning: { backgroundColor: theme.colors.statusWarning },
  dotDanger: { backgroundColor: theme.colors.statusDanger },
  railSeparator: {
    width: 22,
    height: 1,
    marginVertical: 2,
    backgroundColor: theme.colors.border,
  },
}));
