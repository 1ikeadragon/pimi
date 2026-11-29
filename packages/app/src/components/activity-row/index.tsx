import { ChevronRight, FileSymlink } from "lucide-react-native";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type TextStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { DiffStat } from "@/components/diff-stat";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { bySizing } from "@/components/ui/control-sizing";
import { PressHighlight } from "@/components/ui/press-highlight";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isNative, isWeb } from "@/constants/platform";
import { useTranslation } from "@/i18n/use-translation";
import { ICON_SIZE, type Theme } from "@/styles/theme";
import { useInWorkPanel } from "@/agent-stream/work-panel/panel";
import { GrowIn } from "@/agent-stream/work-panel/grow-in";
import { FINISH_MS, PEEK_MS, isFreshReveal, markReveal } from "@/agent-stream/work-panel/motion";
import { ActivityText } from "./activity-text";
import { useDetailWheelBlocker } from "./use-detail-wheel-blocker";

/** Where a row's text starts, from the message text edge: glyph column, then the gap. */
export const ACTIVITY_ROW_TEXT_OFFSET = 28;

export type ActivityRowState = "idle" | "running" | "waiting" | "failed" | "canceled";

type GlyphComponent = ComponentType<{ size?: number; color?: string }>;

export interface ActivityRowProps {
  icon: GlyphComponent;
  /** What the step did, or is doing: "Read", "Running". */
  verb: string;
  /** What it did it to: a path, a query, a command. */
  target?: string;
  targetMono?: boolean;
  /** Short text after the label, such as a task count. */
  meta?: string;
  /** Live output under the row (thought tail, command output, edit diff). */
  peek?: ReactNode;
  diffStat?: { additions: number; deletions: number };
  /** Replaces the trailing text, the failed and stopped labels included. */
  status?: ReactNode;
  /** "1 failed" after the diff stat in the danger colour; a header keeps it though a later step fixed it. */
  failedText?: string;
  state?: ActivityRowState;
  isExpanded: boolean;
  /** A work-log header: a turning chevron leads in the glyph slot and the text rests muted. */
  chevronLeading?: boolean;
  /** The details are rows on their own rail, so they start at the glyph column. */
  nested?: boolean;
  onToggle?: () => void;
  onOpenFile?: () => void;
  onDetailHoverChange?: (hovered: boolean) => void;
  /** Hover or press-in on the header: warm whatever opening the row will need. */
  onPrefetch?: () => void;
  renderDetails?: () => ReactNode;
  isLastInSequence?: boolean;
  disableOuterSpacing?: boolean;
  testID?: string;
}

const mutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const dangerMapping = (theme: Theme) => ({ color: theme.colors.statusDanger });
const accentMapping = (theme: Theme) => ({ color: theme.colors.accent });
const warningMapping = (theme: Theme) => ({ color: theme.colors.statusWarning });
const foregroundMapping = (theme: Theme) => ({ color: theme.colors.foreground });

type GlyphTone = "muted" | "danger" | "accent" | "warning";

const TONE_MAPPING = {
  muted: mutedMapping,
  danger: dangerMapping,
  accent: accentMapping,
  warning: warningMapping,
};
const glyphCache: Record<GlyphTone, WeakMap<GlyphComponent, GlyphComponent>> = {
  muted: new WeakMap(),
  danger: new WeakMap(),
  accent: new WeakMap(),
  warning: new WeakMap(),
};

function themedGlyph(icon: GlyphComponent, tone: GlyphTone): GlyphComponent {
  const cache = glyphCache[tone];
  const existing = cache.get(icon);
  if (existing) return existing;
  const created = withUnistyles(icon, TONE_MAPPING[tone]);
  cache.set(icon, created);
  return created;
}

const STATE_TONE: Record<ActivityRowState, GlyphTone> = {
  idle: "muted",
  canceled: "muted",
  running: "accent",
  waiting: "warning",
  failed: "danger",
};

const ThemedChevron = withUnistyles(ChevronRight, mutedMapping);
const ThemedOpenFile = withUnistyles(FileSymlink, mutedMapping);
const ThemedOpenFileHovered = withUnistyles(FileSymlink, foregroundMapping);

function FadeText({ style, text }: { style: StyleProp<TextStyle>; text: string }) {
  const opacity = useSharedValue(0.35);
  useEffect(() => {
    opacity.value = withTiming(1, { duration: FINISH_MS });
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.Text style={[style, animated]} numberOfLines={1}>
      {text}
    </Animated.Text>
  );
}

function MetaLabel({ text, failed, fade }: { text: string; failed: boolean; fade: boolean }) {
  const style = [styles.meta, styles.metaText, failed && styles.metaFailed];
  if (fade) {
    return <FadeText style={style} text={text} />;
  }
  return (
    <Text style={style} numberOfLines={1}>
      {text}
    </Text>
  );
}

const TrailingMeta = memo(function TrailingMeta({
  diffStat,
  text,
  failed,
  fade,
  failedText,
}: {
  diffStat: ActivityRowProps["diffStat"];
  text: string | undefined;
  failed: boolean;
  fade: boolean;
  failedText: string | undefined;
}) {
  return (
    <>
      {diffStat ? (
        <View style={styles.meta}>
          <DiffStat additions={diffStat.additions} deletions={diffStat.deletions} />
        </View>
      ) : null}
      {failedText ? <MetaLabel text={failedText} failed fade={false} /> : null}
      {text ? <MetaLabel text={text} failed={failed} fade={fade} /> : null}
    </>
  );
});

function RowTrailing({
  inPanel,
  diffStat,
  text,
  failed,
  status,
  fade,
  failedText,
}: {
  inPanel: boolean;
  diffStat: ActivityRowProps["diffStat"];
  text: string | undefined;
  failed: boolean;
  status: ReactNode;
  fade: boolean;
  failedText: string | undefined;
}) {
  return (
    <>
      {inPanel ? <View style={styles.spacer} /> : null}
      <TrailingMeta
        diffStat={diffStat}
        text={status ? undefined : text}
        failed={failed}
        fade={fade}
        failedText={failedText}
      />
      {status ? <View style={styles.meta}>{status}</View> : null}
    </>
  );
}

function RowGlyph({
  Glyph,
  chevronLeading,
  expanded,
  fade,
}: {
  Glyph: GlyphComponent;
  chevronLeading: boolean | undefined;
  expanded: boolean;
  fade: boolean;
}) {
  if (chevronLeading) return <RowChevron visible expanded={expanded} inGlyph />;
  if (fade) {
    return (
      <GrowIn grow={false} duration={FINISH_MS} opacityFrom={0.35}>
        <Glyph size={ICON_SIZE.sm} />
      </GrowIn>
    );
  }
  return <Glyph size={ICON_SIZE.sm} />;
}

function RowChevron({
  visible,
  expanded,
  inGlyph = false,
  hidden = false,
}: {
  visible: boolean;
  expanded: boolean;
  inGlyph?: boolean;
  /** Not drawn at all: a row with nothing to open, or one whose chevron leads. */
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <View
      style={[
        styles.chevron,
        inGlyph && styles.chevronInGlyph,
        !visible && styles.chevronHidden,
        expanded && styles.chevronOpen,
      ]}
      pointerEvents="none"
    >
      <ThemedChevron size={ICON_SIZE.sm} />
    </View>
  );
}

function OpenFileButton({ visible, onOpenFile }: { visible: boolean; onOpenFile: () => void }) {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      event.stopPropagation?.();
      onOpenFile();
    },
    [onOpenFile],
  );
  const handleHoverIn = useCallback(() => setHovered(true), []);
  const handleHoverOut = useCallback(() => setHovered(false), []);
  return (
    <PressHighlight
      style={[styles.openFile, !visible && styles.openFileHidden]}
      onPress={handlePress}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      accessibilityRole="button"
      accessibilityLabel={t("message.actions.openFile")}
      testID="tool-call-open-file"
      hitSlop={6}
    >
      {hovered ? (
        <ThemedOpenFileHovered size={ICON_SIZE.sm} />
      ) : (
        <ThemedOpenFile size={ICON_SIZE.sm} />
      )}
    </PressHighlight>
  );
}

/**
 * True once a step seen running has finished: its icon colour and meta then fade in. A row that
 * mounts already finished (history, scrolling) never fades.
 */
function useJustFinished(state: ActivityRowState, reduceMotion: boolean): boolean {
  const [previous, setPrevious] = useState(state);
  const [finished, setFinished] = useState(false);
  if (previous !== state) {
    setPrevious(state);
    if (previous === "running" && state !== "running" && !reduceMotion) setFinished(true);
  }
  return finished;
}

function useTrailingText(state: ActivityRowState, meta: string | undefined): string | undefined {
  const { t } = useTranslation();
  if (state === "failed") return t("activity.failed");
  if (state === "canceled") return t("activity.stopped");
  return meta;
}

function useRowAccessibility(input: {
  verb: string;
  target: string | undefined;
  trailing: string | undefined;
  state: ActivityRowState;
  isInteractive: boolean;
  isExpanded: boolean;
}) {
  const { verb, target, trailing, state, isInteractive, isExpanded } = input;
  const label = target ? `${verb} ${target}` : verb;
  const showsStatus = state === "failed" || state === "canceled";
  return {
    accessibilityRole: isInteractive ? ("button" as const) : undefined,
    accessibilityLabel: showsStatus && trailing ? `${label}, ${trailing}` : label,
    accessibilityState: useMemo(
      () => (isInteractive ? { expanded: isExpanded } : undefined),
      [isExpanded, isInteractive],
    ),
  };
}

function useRowHover(onPrefetch: (() => void) | undefined) {
  const [isHovered, setIsHovered] = useState(false);
  const handlePointerEnter = useCallback(() => {
    setIsHovered(true);
    onPrefetch?.();
  }, [onPrefetch]);
  const handlePointerLeave = useCallback(() => setIsHovered(false), []);
  return { isHovered, handlePointerEnter, handlePointerLeave };
}

function hasOuterSpacing(
  disabled: boolean | undefined,
  inPanel: boolean,
  isLastInSequence: boolean | undefined,
): boolean {
  return !disabled && !inPanel && Boolean(isLastInSequence);
}

function usePressableStyle(inPanel: boolean, hovered: boolean) {
  return useMemo(() => {
    const hover = inPanel ? styles.pressableHoveredInPanel : styles.pressableHovered;
    return [styles.pressable, inPanel && styles.pressableInPanel, hovered && hover];
  }, [inPanel, hovered]);
}

function RowDetails({
  children,
  nested,
  inPanel,
  onHoverChange,
}: {
  children: ReactNode;
  nested: boolean | undefined;
  inPanel: boolean;
  onHoverChange: ((hovered: boolean) => void) | undefined;
}) {
  const detailRef = useRef<View | null>(null);
  useDetailWheelBlocker({ detailRef, enabled: isWeb });
  const handlePointerEnter = useCallback(() => onHoverChange?.(true), [onHoverChange]);
  const handlePointerLeave = useCallback(() => onHoverChange?.(false), [onHoverChange]);
  const [opened] = useState(() => isFreshReveal());
  const body = (
    <View
      ref={detailRef}
      style={[styles.detail, inPanel ? styles.detailInPanel : !nested && styles.detailIndented]}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      {children}
    </View>
  );
  return (
    <GrowIn
      enabled={opened}
      grow={isWeb}
      duration={PEEK_MS}
      opacityDuration={isWeb ? 140 : 160}
      style={styles.detailReveal}
    >
      {body}
    </GrowIn>
  );
}

export const ActivityRow = memo(function ActivityRow({
  icon,
  verb,
  target,
  targetMono,
  meta,
  peek,
  diffStat,
  status,
  failedText,
  state = "idle",
  isExpanded,
  nested,
  chevronLeading,
  onToggle,
  onOpenFile,
  onDetailHoverChange,
  onPrefetch,
  renderDetails,
  isLastInSequence,
  disableOuterSpacing,
  testID,
}: ActivityRowProps) {
  const isCompact = useIsCompactFormFactor();
  const inPanel = useInWorkPanel();
  const panelActive = useRetainedPanelActive();
  const reduceMotion = useReducedMotion();
  const { isHovered, handlePointerEnter, handlePointerLeave } = useRowHover(onPrefetch);

  const justFinished = useJustFinished(state, reduceMotion);
  const toggle = useMemo(
    () =>
      onToggle
        ? () => {
            markReveal();
            onToggle();
          }
        : undefined,
    [onToggle],
  );

  const isInteractive = Boolean(onToggle);
  const running = state === "running";
  const failed = state === "failed";
  const detailContent = renderDetails && isExpanded ? renderDetails() : null;
  const trailing = useTrailingText(state, meta);
  const accessibility = useRowAccessibility({
    verb,
    target,
    trailing,
    state,
    isInteractive,
    isExpanded,
  });

  const Glyph = themedGlyph(icon, STATE_TONE[state]);
  const showChevron = isInteractive && (isHovered || isNative || isCompact || isExpanded);
  const pressableStyle = usePressableStyle(inPanel, isHovered && isInteractive);

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        hasOuterSpacing(disableOuterSpacing, inPanel, isLastInSequence) &&
          styles.containerLastInSequence,
      ]}
    >
      <View
        style={[styles.hoverTarget, inPanel && styles.hoverTargetInPanel]}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        <PressHighlight
          style={pressableStyle}
          highlightStyle={isInteractive ? styles.highlight : undefined}
          disabled={!isInteractive}
          onPress={toggle}
          onPressIn={onPrefetch}
          {...accessibility}
        >
          <View style={styles.glyph}>
            <RowGlyph
              Glyph={Glyph}
              chevronLeading={chevronLeading}
              expanded={isExpanded}
              fade={justFinished}
            />
          </View>
          <ActivityText
            verb={verb}
            target={target}
            targetMono={targetMono}
            emphasized={isHovered || isExpanded || state === "waiting"}
            running={running}
            quiet={chevronLeading}
            shimmer={running && panelActive && !reduceMotion}
          />
          <RowTrailing
            inPanel={inPanel}
            diffStat={diffStat}
            text={trailing}
            failed={failed}
            status={status}
            fade={justFinished}
            failedText={failedText}
          />
          <RowChevron
            visible={showChevron}
            expanded={isExpanded}
            hidden={!isInteractive || Boolean(chevronLeading)}
          />
        </PressHighlight>
        {onOpenFile ? <OpenFileButton visible={isHovered} onOpenFile={onOpenFile} /> : null}
      </View>
      {peek}
      {detailContent ? (
        <RowDetails nested={nested} inPanel={inPanel} onHoverChange={onDetailHoverChange}>
          {detailContent}
        </RowDetails>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create((theme) => ({
  container: {},
  containerLastInSequence: {
    marginBottom: theme.spacing[4],
  },
  // Hugs the row's content, with the pill's padding pulled back out so the glyph sits on the rail.
  hoverTarget: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    marginLeft: -theme.spacing[2],
  },
  pressable: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    height: bySizing({ touch: 36, pointer: 26 }),
    paddingHorizontal: theme.spacing[2],
    borderRadius: theme.borderRadius.md + 1,
  },
  pressableInPanel: {
    flexGrow: 1,
    height: bySizing({ touch: 34, pointer: 28 }),
    borderRadius: 6,
  },
  pressableHoveredInPanel: {
    backgroundColor: theme.colors.surface2,
  },
  hoverTargetInPanel: {
    alignSelf: "stretch",
    marginLeft: 0,
  },
  spacer: {
    flexGrow: 1,
    minWidth: 0,
  },
  detailInPanel: {
    marginLeft: 32,
    marginRight: 8,
  },
  pressableHovered: {
    backgroundColor: theme.colors.interactionHighlight,
  },
  highlight: {
    backgroundColor: theme.colors.interactionHighlight,
  },
  glyph: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    marginRight: theme.spacing[2],
    flexShrink: 0,
  },
  meta: {
    marginLeft: theme.spacing[2],
    flexShrink: 0,
  },
  metaText: {
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
    fontVariant: ["tabular-nums"],
  },
  metaFailed: {
    color: theme.colors.statusDanger,
  },
  chevron: {
    width: 14,
    height: 14,
    marginLeft: theme.spacing[2],
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    ...(isWeb
      ? ({
          transitionProperty: "transform",
          transitionDuration: "140ms",
          transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
        } as object)
      : {}),
  },
  chevronInGlyph: {
    marginLeft: 0,
  },
  chevronHidden: {
    opacity: 0,
  },
  chevronOpen: {
    transform: [{ rotate: "90deg" }],
    ...(isWeb ? ({ transitionDuration: "180ms" } as object) : {}),
  },
  openFile: {
    marginLeft: theme.spacing[1],
    flexShrink: 0,
    borderRadius: theme.borderRadius.md,
  },
  openFileHidden: {
    opacity: 0,
  },
  detail: {
    marginTop: theme.spacing[1],
    marginBottom: theme.spacing[2],
    minWidth: 0,
    ...(isWeb ? { cursor: "auto" as const, userSelect: "text" as const } : {}),
  },
  detailReveal: {
    overflow: "hidden",
  },
  detailIndented: {
    marginLeft: ACTIVITY_ROW_TEXT_OFFSET,
  },
}));
