import type { PluginHostProps } from "@pimi/plugin/client";
import { StyleSheet } from "react-native";

export function makeStyles(theme: PluginHostProps["theme"], compact: boolean) {
  const button = {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
  } as const;
  return StyleSheet.create({
    stack8: { gap: 8 },
    stack12: { gap: 12 },
    stack16: { gap: 16 },
    screen: { flex: 1, backgroundColor: theme.colors.surface0 },
    content: { padding: compact ? 16 : 24, gap: 16 },
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    spread: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    title: { color: theme.colors.foreground, fontSize: 16, fontWeight: "600", flexShrink: 1 },
    body: { color: theme.colors.foreground, fontSize: 14 },
    muted: { color: theme.colors.foregroundMuted, fontSize: 13 },
    mono: { color: theme.colors.foregroundMuted, fontSize: 12, fontFamily: "monospace" },
    danger: { color: theme.colors.statusDanger, fontSize: 13 },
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
  });
}

export type Styles = ReturnType<typeof makeStyles>;
