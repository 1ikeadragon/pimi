import { createContext, useContext } from "react";
import { withUnistyles } from "react-native-unistyles";
import type { Theme } from "@/styles/theme";
import { MermaidFenceHost } from "./host";
export const MermaidStreamingContext = createContext(false);
const ThemedHost = withUnistyles(MermaidFenceHost);
const styles = (theme: Theme) => ({
  inheritedStyles: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
  },
  textStyle: {
    backgroundColor: theme.colors.surface2,
    padding: 12,
    borderRadius: theme.skin.radius.code,
  },
});
export function MermaidFence({ code }: { code: string }) {
  const streaming = useContext(MermaidStreamingContext);
  return <ThemedHost code={code} phase={streaming ? "streaming" : "complete"} uniProps={styles} />;
}
