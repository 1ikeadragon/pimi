import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import { GrowIn } from "./grow-in";
import { isWeb } from "@/constants/platform";
import { PEEK_MS, peekExiting } from "./motion";
import type { ToolCallDetail } from "@pimi/protocol/agent-types";
import { buildLineDiff, parseUnifiedDiff } from "@/utils/tool-call-parsers";

/** Id of the newest step in the live run; only that row shows a peek. Null outside the panel. */
export const LiveNewestStepContext = createContext<string | null>(null);

/** Id of the live step that is blocked on the approval card below it, or null. */
export const LiveWaitingStepContext = createContext<string | null>(null);

const DIFF_MARK: Record<string, string> = { add: "+", remove: "-", context: " " };
const PEEK_LINES = 3;
const DIFF_PEEK_LINES = 5;
const THOUGHT_PEEK_CHARS = 160;
const SHELL_THROTTLE_MS = 100;
const THOUGHT_THROTTLE_MS = 250;
// Only the tail of the output is read, so a command that prints megabytes costs the same.
const SHELL_TAIL_CHARS = 1200;
// The line diff is quadratic; past this the peek shows the new text's first lines as additions.
const DIFF_PEEK_MAX_COMPARISONS = 40_000;
// oxlint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

/** The latest value, at most once per `ms`; the trailing value always lands. */
function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const lastAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const wait = lastAt.current + ms - Date.now();
    const apply = () => {
      lastAt.current = Date.now();
      timer.current = null;
      setShown(value);
    };
    if (timer.current) clearTimeout(timer.current);
    if (wait <= 0) apply();
    else timer.current = setTimeout(apply, wait);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value, ms]);
  return shown;
}

function tailLines(output: string, count: number): string[] {
  const text = output.length > SHELL_TAIL_CHARS ? output.slice(-SHELL_TAIL_CHARS) : output;
  const lines = text.replace(ANSI, "").replace(/\r/g, "").split("\n");
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.slice(-count);
}

function PeekBox({ children, fade }: { children: React.ReactNode; fade?: "top" | "bottom" }) {
  const reduceMotion = useReducedMotion();
  return (
    <GrowIn duration={PEEK_MS} opacityDelay={60} opacityDuration={140}>
      <Animated.View style={styles.box} exiting={reduceMotion ? undefined : peekExiting}>
        {children}
        {fade ? (
          <View pointerEvents="none" style={fade === "top" ? styles.fadeTop : styles.fadeBottom} />
        ) : null}
      </Animated.View>
    </GrowIn>
  );
}

/** One line of the thought, right-aligned so the newest words stay in view. */
const ThoughtPeek = memo(function ThoughtPeek({ text }: { text: string }) {
  const shown = useThrottled(text, THOUGHT_THROTTLE_MS);
  const tail = useMemo(() => {
    const flat = shown
      .replace(/[*_`#>]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (flat.length <= THOUGHT_PEEK_CHARS) return flat;
    // Start on a whole word, so the line never opens with half of one.
    const cut = flat.slice(-THOUGHT_PEEK_CHARS);
    const space = cut.indexOf(" ");
    return space > 0 ? cut.slice(space + 1) : cut;
  }, [shown]);
  if (!tail) return null;
  // Web ignores ellipsizeMode="head": the line overflows to the left of a right-aligned clip.
  return (
    <PeekBox>
      <View style={styles.thoughtLine}>
        <Text
          style={[styles.thought, isWeb && styles.thoughtWeb]}
          numberOfLines={1}
          ellipsizeMode="head"
        >
          {tail}
        </Text>
      </View>
    </PeekBox>
  );
});

/** The last three output lines. One Text leaf, so a chunk re-renders nothing else. */
const ShellPeek = memo(function ShellPeek({
  output,
  minLines,
}: {
  output: string;
  minLines: number;
}) {
  const shown = useThrottled(output, SHELL_THROTTLE_MS);
  const lines = useMemo(() => tailLines(shown, PEEK_LINES), [shown]);
  if (lines.length < minLines) return null;
  return (
    <PeekBox fade="top">
      <Text style={styles.mono} numberOfLines={PEEK_LINES}>
        {lines.join("\n")}
      </Text>
    </PeekBox>
  );
});

function countLines(text: string | undefined): number {
  return text ? text.split("\n").length : 0;
}

function peekDiffLines(detail: Extract<ToolCallDetail, { type: "edit" }>) {
  if (detail.unifiedDiff) {
    return parseUnifiedDiff(detail.unifiedDiff).filter((line) => line.type !== "header");
  }
  const oldText = detail.oldString ?? "";
  const newText = detail.newString ?? "";
  if (countLines(oldText) * countLines(newText) > DIFF_PEEK_MAX_COMPARISONS) {
    return newText
      .split("\n")
      .slice(0, DIFF_PEEK_LINES + 1)
      .map((content) => ({ type: "add" as const, content }));
  }
  return buildLineDiff(oldText, newText).filter((line) => line.type !== "header");
}

const DiffPeek = memo(function DiffPeek({
  detail,
}: {
  detail: Extract<ToolCallDetail, { type: "edit" }>;
}) {
  const lines = useMemo(() => peekDiffLines(detail).slice(0, DIFF_PEEK_LINES + 1), [detail]);
  if (lines.length === 0) return null;
  const more = lines.length > DIFF_PEEK_LINES;
  return (
    <PeekBox fade={more ? "bottom" : undefined}>
      {lines.slice(0, DIFF_PEEK_LINES).map((line, index) => (
        <Text
          // Lines of one diff have no identity beyond position.
          // oxlint-disable-next-line react/no-array-index-key
          key={index}
          style={[
            styles.mono,
            line.type === "add" && styles.add,
            line.type === "remove" && styles.remove,
          ]}
          numberOfLines={1}
        >
          {`${DIFF_MARK[line.type] ?? " "} ${line.content}`}
        </Text>
      ))}
    </PeekBox>
  );
});

export interface RowPeekProps {
  itemId: string;
  detail: ToolCallDetail | undefined;
  running: boolean;
  failed: boolean;
  /** The thought's text, for a thinking row. */
  thoughtText: string | undefined;
}

/**
 * What sits under the newest step of the live run: the thought's last words, a command's last
 * output lines, a finished edit's diff. It is gone once the next step starts, because only the
 * newest row matches the context. Rows outside the live panel read null and render nothing.
 */
export function RowPeek({ itemId, detail, running, failed, thoughtText }: RowPeekProps) {
  const newest = useContext(LiveNewestStepContext);
  if (newest !== itemId) return null;
  if (thoughtText !== undefined) return running ? <ThoughtPeek text={thoughtText} /> : null;
  if (detail?.type === "shell" && (running || failed)) {
    return <ShellPeek output={detail.output ?? ""} minLines={running ? 2 : 1} />;
  }
  if (detail?.type === "edit" && !running && !failed) return <DiffPeek detail={detail} />;
  return null;
}

const styles = StyleSheet.create((theme) => ({
  box: {
    marginLeft: 32,
    marginRight: 4,
    marginBottom: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface0,
    overflow: "hidden",
  },
  thoughtLine: {
    flexDirection: "row",
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  thought: {
    flexShrink: 1,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  // Web-only CSS: no ellipsis, the clip on the left edge shows the line goes on.
  thoughtWeb: {
    flexShrink: 0,
    ...({ textOverflow: "clip" } as object),
  },
  mono: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.code,
    lineHeight: 17,
  },
  add: { color: theme.colors.statusSuccess },
  remove: { color: theme.colors.statusDanger },
  fadeTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 10,
    backgroundColor: theme.colors.surface0,
    opacity: 0.7,
  },
  fadeBottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 10,
    backgroundColor: theme.colors.surface0,
    opacity: 0.7,
  },
}));
