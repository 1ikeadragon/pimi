import { useContext } from "react";
import { withUnistyles } from "react-native-unistyles";
import { HighlightedCodeBlock } from "@/components/highlighted-code-block";
import type { Theme } from "@/styles/theme";
import { MermaidStreamingContext } from "./mermaid";

const ThemedCodeBlock = withUnistyles(HighlightedCodeBlock);
const codeStyle = (theme: Theme) => ({
  inheritedStyles: {
    color: theme.colors.foreground,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
  },
  textStyle: {
    backgroundColor: theme.colors.surface1,
    borderColor: theme.colors.border,
    borderWidth: 1,
    borderRadius: theme.skin.radius.code,
    padding: 12,
  },
});

/** A fenced code block with a header: the language and a copy button. */
export function CodeFence({
  code,
  language,
}: {
  code: string;
  language: string | null | undefined;
}) {
  const streaming = useContext(MermaidStreamingContext);
  return (
    <ThemedCodeBlock
      code={code}
      language={language}
      streaming={streaming}
      header
      uniProps={codeStyle}
    />
  );
}
