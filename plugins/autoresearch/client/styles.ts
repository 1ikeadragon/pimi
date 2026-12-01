import type { PluginHostProps } from "@pimi/plugin/client";
import { StyleSheet } from "react-native";

export const DETAIL_PANE_WIDTH = 420;
/** Content width from which candidate detail sits beside the tab content. */
export const WIDE_MIN_WIDTH = 900;

export function makeStyles(theme: PluginHostProps["theme"], compact: boolean) {
  const gutter = compact ? 16 : 24;
  const button = {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  } as const;
  const chip = {
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
  } as const;
  return StyleSheet.create({
    stack4: { gap: 4 },
    stack8: { gap: 8 },
    stack12: { gap: 12 },
    stack16: { gap: 16 },
    screen: { flex: 1, backgroundColor: theme.colors.surface0 },
    content: { padding: gutter, gap: 16 },
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    spread: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    title: { color: theme.colors.foreground, fontSize: 16, fontWeight: "600", flexShrink: 1 },
    sectionTitle: { color: theme.colors.foreground, fontSize: 13, fontWeight: "600" },
    body: { color: theme.colors.foreground, fontSize: 14 },
    bodyShrink: { color: theme.colors.foreground, fontSize: 14, flexShrink: 1 },
    muted: { color: theme.colors.foregroundMuted, fontSize: 13 },
    mutedShrink: { color: theme.colors.foregroundMuted, fontSize: 13, flexShrink: 1 },
    mono: { color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" },
    monoLine: {
      color: theme.colors.foregroundMuted,
      fontSize: 12,
      fontFamily: "monospace",
      flexShrink: 1,
    },
    monoBody: { color: theme.colors.foreground, fontSize: 12, fontFamily: "monospace" },
    status: { flexDirection: "row", alignItems: "center", gap: 6 },
    dotRunning: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: theme.colors.statusDotRunning ?? theme.colors.accent,
    },
    dotSuccess: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: theme.colors.statusDotSuccess ?? theme.colors.statusSuccess,
    },
    dotDanger: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: theme.colors.statusDotDanger ?? theme.colors.statusDanger,
    },
    danger: { color: theme.colors.statusDanger, fontSize: 13 },
    success: { color: theme.colors.statusSuccess, fontSize: 13 },
    warning: { color: theme.colors.statusWarning, fontSize: 13 },
    link: { color: theme.colors.accent, fontSize: 13 },
    item: {
      backgroundColor: theme.colors.surface1,
      borderColor: theme.colors.border,
      borderWidth: 1,
      borderRadius: 8,
      padding: 12,
      gap: 6,
    },
    detail: { gap: 8, paddingTop: 8 },
    button,
    buttonDisabled: { ...button, opacity: 0.5 },
    buttonText: { color: theme.colors.foreground, fontSize: 13 },
    dangerText: { color: theme.colors.statusDanger, fontSize: 13 },
    // Run view
    runRoot: { flex: 1, backgroundColor: theme.colors.surface0 },
    runHeader: { paddingHorizontal: gutter, paddingTop: gutter, paddingBottom: 8, gap: 8 },
    tabsScroll: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
    tabsContent: { paddingHorizontal: gutter, gap: 4 },
    tab: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderBottomWidth: 2,
      borderColor: "transparent",
    },
    tabActive: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderBottomWidth: 2,
      borderColor: theme.colors.accent,
    },
    tabText: { color: theme.colors.foregroundMuted, fontSize: 14 },
    tabTextActive: { color: theme.colors.foreground, fontSize: 14, fontWeight: "600" },
    body2: { flex: 1, flexDirection: "row" },
    pane: { flex: 1, minWidth: 0 },
    paneContent: { padding: gutter, gap: 16 },
    detailPane: {
      width: DETAIL_PANE_WIDTH,
      borderLeftWidth: 1,
      borderLeftColor: theme.colors.border,
    },
    pushed: { padding: gutter, gap: 16 },
    columns: { flexDirection: "row", gap: 16, alignItems: "flex-start" },
    column: { flex: 1, minWidth: 0, gap: 16 },
    // Chips and links
    chip: { ...chip },
    chipActive: {
      ...chip,
      backgroundColor: theme.colors.surface2,
      borderColor: theme.colors.accent,
    },
    chipText: { color: theme.colors.foregroundMuted, fontSize: 13 },
    chipTextActive: { color: theme.colors.foreground, fontSize: 13 },
    // Now strip
    nowRow: {
      backgroundColor: theme.colors.surface1,
      borderColor: theme.colors.border,
      borderWidth: 1,
      borderRadius: 8,
      padding: 12,
      gap: 8,
    },
    nowSelected: {
      backgroundColor: theme.colors.surface1,
      borderColor: theme.colors.accent,
      borderWidth: 1,
      borderRadius: 8,
      padding: 12,
      gap: 8,
    },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    metricPair: { flexDirection: "row", alignItems: "center", gap: 6 },
    metricPairHalf: { flexDirection: "row", alignItems: "center", gap: 6, width: 150 },
    metricCards: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    metricCardBox: { minWidth: 150, flexGrow: 1, flexBasis: 150 },
    // Content blocks
    monoBlock: { backgroundColor: theme.colors.surface2, borderRadius: 6, padding: 8, gap: 2 },
    cell: {
      flex: 1,
      minWidth: 0,
      backgroundColor: theme.colors.surface1,
      borderColor: theme.colors.border,
      borderWidth: 1,
      borderRadius: 8,
      padding: 10,
      gap: 6,
    },
    sampleRow: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
    logRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 8,
      paddingVertical: 6,
    },
    logText: { color: theme.colors.foreground, fontSize: 13, flexShrink: 1 },
  });
}

export type Styles = ReturnType<typeof makeStyles>;
