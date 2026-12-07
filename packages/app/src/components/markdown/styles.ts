import type { MarkdownStyle } from "react-native-enriched-markdown";
import { CONTENT_LINE_HEIGHT_RATIO, type Theme } from "@/styles/theme";
import { isWeb } from "@/constants/platform";

// iOS Safari needs the prefix to override the gesture host's selection suppression.
const WEB_CONTAINER = { userSelect: "text", WebkitUserSelect: "text" } as const;

export function createMarkdownStyles(
  theme: Theme,
  {
    compact = false,
    muted = false,
    blockGap,
  }: { compact?: boolean; muted?: boolean; blockGap: number },
): { markdownStyle: MarkdownStyle; selectionColor: string; containerStyle?: typeof WEB_CONTAINER } {
  const fontSize = compact ? theme.fontSize.base : theme.fontSize.content;
  // Every block is followed by the same gap; the library drops it after the last block.
  const block = { marginTop: 0, marginBottom: blockGap };
  const paragraph = {
    fontSize,
    fontFamily: theme.fontFamily.ui,
    lineHeight: Math.round(fontSize * CONTENT_LINE_HEIGHT_RATIO),
    color: muted ? theme.colors.foregroundMuted : theme.colors.foreground,
    ...block,
  };
  const heading = (scale: number, letterSpacing = 0) => ({
    ...paragraph,
    fontSize: Math.round(fontSize * scale),
    lineHeight: Math.round(fontSize * scale * 1.3),
    fontWeight: "600",
    letterSpacing,
  });
  return {
    containerStyle: isWeb ? WEB_CONTAINER : undefined,
    selectionColor: theme.colors.terminal.selectionBackground,
    markdownStyle: {
      paragraph,
      h1: heading(1.4, -0.3),
      h2: heading(1.2, -0.2),
      h3: heading(1.07),
      h4: heading(1),
      h5: heading(1),
      h6: { ...heading(1), color: theme.colors.foregroundMuted },
      list: {
        ...paragraph,
        bulletColor: theme.colors.foregroundMuted,
        markerColor: theme.colors.foregroundMuted,
        gapWidth: 7,
        itemSpacing: 4,
        marginLeft: 20,
      },
      blockquote: {
        ...paragraph,
        color: `${theme.colors.foreground}cc`,
        backgroundColor: "transparent",
        borderColor: theme.colors.borderAccent,
        borderWidth: 2,
        padding: 12,
        gapWidth: 8,
        admonitions: {
          note: { color: theme.colors.accentBright, backgroundColor: theme.colors.surface2 },
          tip: { color: theme.colors.statusSuccess, backgroundColor: theme.colors.surface2 },
          important: { color: theme.colors.statusMerged, backgroundColor: theme.colors.surface2 },
          warning: { color: theme.colors.statusWarning, backgroundColor: theme.colors.surface2 },
          caution: { color: theme.colors.statusDanger, backgroundColor: theme.colors.surface2 },
        },
      },
      link: { color: theme.colors.accentBright, underline: false },
      linkVariants: {
        "^(?!https?://).+": {
          color: theme.colors.accentBright,
        },
      },
      code: {
        fontFamily: theme.fontFamily.mono === "ui-monospace" && !isWeb ? "" : theme.fontFamily.mono,
        fontScale: theme.fontSize.code / fontSize,
        color: theme.colors.foreground,
        backgroundColor: theme.colors.surface2,
        borderColor: "transparent",
      },
      codeBlock: {
        ...paragraph,
        fontFamily: theme.fontFamily.mono === "ui-monospace" && !isWeb ? "" : theme.fontFamily.mono,
        fontSize: theme.fontSize.code,
        backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.border,
        borderRadius: theme.skin.radius.code,
        padding: 12,
      },
      table: {
        ...paragraph,
        fontSize: theme.fontSize.base - 1,
        lineHeight: Math.round((theme.fontSize.base - 1) * 1.5),
        borderWidth: 1,
        borderRadius: 0,
        cellPaddingHorizontal: 10,
        cellPaddingVertical: 6,
        borderColor: theme.colors.border,
        headerBackgroundColor: "transparent",
        headerTextColor: theme.colors.foregroundExtraMuted,
        rowEvenBackgroundColor: theme.colors.surfaceWorkspace,
        rowOddBackgroundColor: theme.colors.surfaceWorkspace,
      },
      taskList: {
        checkedTextColor: theme.colors.foregroundMuted,
        checkedColor: theme.colors.accent,
        checkmarkColor: theme.colors.accentForeground,
        borderColor: theme.colors.foregroundMuted,
      },
      inlineImage: { size: paragraph.lineHeight },
      image: { ...block, height: 320, resizeMode: "contain", borderRadius: theme.skin.radius.code },
      thematicBreak: { ...block, color: theme.colors.border, height: 1 },
      math: {
        fontSize: Math.round(fontSize * 1.08),
        color: paragraph.color,
        backgroundColor: "transparent",
        padding: 10,
        marginTop: 2,
        marginBottom: blockGap,
        textAlign: "center",
      },
      inlineMath: {
        color: paragraph.color,
      },
    },
  };
}
