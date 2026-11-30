import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet as RNStyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import type { RecapStats } from "@pimi/protocol/recap";
import { isWeb } from "@/constants/platform";
import { useTranslation } from "@/i18n/use-translation";
import { motionEasing } from "@/styles/motion";
import { UsageGrid } from "../overview/grid";
import { formatPercent } from "../overview/format";
import { providerLabel } from "../overview/providers";
import { formatCount, formatDay, formatDuration, formatHour, formatHours } from "./format";

// Chosen by eye: long enough to watch the numbers settle, short enough not to make the page wait.
const GROW_MS = 700;
const COUNT_MS = 900;
// Each bar starts this much after its neighbour, so a chart sweeps in left to right.
const STAGGER_MS = 18;
const TOP_TOOLS = 5;
const HOUR_TICKS = new Set([0, 6, 12, 18]);
// One stable tone object per chart series slot, so bars are not handed a new object each render.
const SERIES_TONES: readonly BarTone[] = Array.from({ length: 8 }, (_, series) => ({ series }));

function useReducedMotionPreference(): boolean {
  const system = useReducedMotion();
  if (isWeb && typeof window !== "undefined") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return system;
}

/** Counts from zero to `target` once on mount. */
function useCountUp(target: number): number {
  const reduced = useReducedMotionPreference();
  const [value, setValue] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced) {
      setValue(target);
      return undefined;
    }
    const start = Date.now();
    let frame = 0;
    const tick = () => {
      const progress = Math.min(1, (Date.now() - start) / COUNT_MS);
      setValue(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced, target]);
  return value;
}

type BarTone = "accent" | "muted" | "added" | "removed" | { series: number };

/**
 * A bar that grows from its base to `fraction` of the track. The animated node carries only
 * plain styles; the themed fill is a child, per docs/unistyles.md on Reanimated views.
 */
function GrowBar({
  fraction,
  tone,
  index,
  direction,
}: {
  fraction: number;
  tone: BarTone;
  index: number;
  direction: "up" | "right";
}) {
  const reduced = useReducedMotionPreference();
  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    progress.value = withDelay(
      index * STAGGER_MS,
      withTiming(1, { duration: GROW_MS, easing: motionEasing.out }),
    );
  }, [index, progress, reduced]);
  const percent = Math.max(fraction > 0 ? 4 : 0, fraction * 100);
  const animated = useAnimatedStyle(() =>
    direction === "up"
      ? { height: `${percent}%`, transform: [{ scaleY: progress.value }] }
      : { width: `${percent}%`, transform: [{ scaleX: progress.value }] },
  );
  return (
    <Animated.View style={[direction === "up" ? plain.barUp : plain.barRight, animated]}>
      <View style={[styles.fill, toneStyle(tone)]} />
    </Animated.View>
  );
}

function toneStyle(tone: BarTone) {
  if (typeof tone === "object") return styles.series(tone.series);
  switch (tone) {
    case "accent":
      return styles.fillAccent;
    case "added":
      return styles.fillAdded;
    case "removed":
      return styles.fillRemoved;
    default:
      return styles.fillMuted;
  }
}

function Card({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{title}</Text>
        {aside ? <Text style={styles.aside}>{aside}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function BigNumber({ label, value, note }: { label: string; value: number; note?: string }) {
  const { i18n } = useTranslation();
  const shown = useCountUp(value);
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.big}>{formatCount(shown, i18n.resolvedLanguage)}</Text>
      {note ? (
        <Text style={styles.aside} numberOfLines={1}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

function LinesTile({ added, removed, files }: { added: number; removed: number; files: number }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const shownAdded = useCountUp(added);
  const shownRemoved = useCountUp(removed);
  const total = added + removed;
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{t("usageRecap.visuals.lines")}</Text>
      <View style={styles.lines}>
        <Text style={[styles.big, styles.added]}>+{formatCount(shownAdded, locale)}</Text>
        <Text style={[styles.big, styles.removed]}>−{formatCount(shownRemoved, locale)}</Text>
      </View>
      <View style={styles.splitTrack}>
        {total > 0 ? (
          <>
            <View style={styles.share(added)}>
              <GrowBar fraction={1} tone="added" index={0} direction="right" />
            </View>
            <View style={styles.share(removed)}>
              <GrowBar fraction={1} tone="removed" index={4} direction="right" />
            </View>
          </>
        ) : null}
      </View>
      <Text style={styles.aside}>
        {t("usageRecap.visuals.linesNote", {
          files: t("usageRecap.units.files", { count: files }),
        })}
      </Text>
    </View>
  );
}

/** The period in four numbers: prompts, chats, hours with an agent working, lines changed in Pimi chats. */
export function RecapHeadline({ stats }: { stats: RecapStats }) {
  const { t, i18n } = useTranslation();
  const hours = Math.round(stats.activeMs / 3_600_000);
  return (
    <UsageGrid minColumn={200} maxColumns={4} gap={8} testID="recap-headline">
      <BigNumber
        key="prompts"
        label={t("usageRecap.visuals.prompts")}
        value={stats.prompts}
        note={
          stats.avgPromptWords !== null
            ? t("usageRecap.visuals.words", { count: Math.round(stats.avgPromptWords) })
            : undefined
        }
      />
      <BigNumber
        key="chats"
        label={t("usageRecap.visuals.chats")}
        value={stats.chats}
        note={t("usageRecap.visuals.agents", {
          agents: stats.agents,
          parallel: stats.peakParallel,
        })}
      />
      <BigNumber
        key="hours"
        label={t("usageRecap.visuals.hours")}
        value={hours}
        note={t("usageRecap.visuals.agentHours", {
          hours: formatHours(stats.agentMs, i18n.resolvedLanguage),
        })}
      />
      <LinesTile
        key="lines"
        added={stats.linesAdded}
        removed={stats.linesRemoved}
        files={stats.filesChanged}
      />
    </UsageGrid>
  );
}

interface Bar {
  key: string;
  value: number;
  label?: string;
}

function BarColumns({ bars, highlight }: { bars: readonly Bar[]; highlight: string | null }) {
  const max = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <View>
      <View style={styles.columns}>
        {bars.map((bar, index) => (
          <View key={bar.key} style={styles.column}>
            <GrowBar
              fraction={bar.value / max}
              tone={bar.key === highlight ? "accent" : "muted"}
              index={index}
              direction="up"
            />
          </View>
        ))}
      </View>
      <View style={styles.ticks}>
        {bars.map((bar, index) =>
          bar.label ? (
            <Text key={bar.key} style={styles.tick(index / bars.length)} numberOfLines={1}>
              {bar.label}
            </Text>
          ) : null,
        )}
      </View>
    </View>
  );
}

/** When the prompts came: by hour of the day and by day of the period. */
export function RecapRhythm({ stats }: { stats: RecapStats }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const hourBars = stats.hours.map((value, hour) => ({
    key: `hour-${hour}`,
    value,
    label: HOUR_TICKS.has(hour) ? formatHour(hour, locale) : undefined,
  }));
  const busiest = stats.busiestDay?.day ?? null;
  const dayBars = stats.days.map((day, index) => ({
    key: day.day,
    value: day.prompts,
    label: index === 0 || day.day === busiest ? formatDay(day.day, locale) : undefined,
  }));
  return (
    <UsageGrid minColumn={320} maxColumns={2} gap={8} testID="recap-rhythm">
      <Card
        key="hours"
        title={t("usageRecap.visuals.byHour")}
        aside={
          stats.peakHour !== null
            ? t("usageRecap.visuals.peakHour", { hour: formatHour(stats.peakHour, locale) })
            : undefined
        }
      >
        <BarColumns
          bars={hourBars}
          highlight={stats.peakHour !== null ? `hour-${stats.peakHour}` : null}
        />
      </Card>
      <Card
        key="days"
        title={t("usageRecap.visuals.byDay")}
        aside={
          stats.busiestDay
            ? t("usageRecap.visuals.busiestDay", {
                day: formatDay(stats.busiestDay.day, locale),
                prompts: t("usageRecap.units.prompts", { count: stats.busiestDay.prompts }),
              })
            : undefined
        }
      >
        <BarColumns bars={dayBars} highlight={busiest} />
      </Card>
    </UsageGrid>
  );
}

/** What did the work: model share as one stacked bar, then the most used tools. */
export function RecapMix({ stats }: { stats: RecapStats }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const modelTotal = stats.models.reduce((sum, entry) => sum + entry.prompts, 0);
  const tools = stats.tools.slice(0, TOP_TOOLS);
  const maxCalls = Math.max(1, ...tools.map((tool) => tool.calls));
  return (
    <UsageGrid minColumn={320} maxColumns={2} gap={8} testID="recap-mix">
      <Card key="models" title={t("usageRecap.visuals.models")}>
        <View style={styles.stack}>
          {stats.models.map((entry, index) => (
            <View key={`${entry.provider}/${entry.model}`} style={styles.share(entry.prompts)}>
              <GrowBar
                fraction={1}
                tone={SERIES_TONES[index % SERIES_TONES.length]!}
                index={index * 3}
                direction="right"
              />
            </View>
          ))}
        </View>
        <View style={styles.legend}>
          {stats.models.map((entry, index) => (
            <View key={`${entry.provider}/${entry.model}`} style={styles.legendRow}>
              <View style={[styles.swatch, styles.series(index)]} />
              <Text style={styles.legendName} numberOfLines={1}>
                {entry.model}
              </Text>
              <Text style={styles.aside}>{providerLabel(entry.provider)}</Text>
              <Text style={styles.legendValue}>
                {formatPercent(modelTotal > 0 ? entry.prompts / modelTotal : 0, locale)}
              </Text>
            </View>
          ))}
        </View>
      </Card>
      <Card key="tools" title={t("usageRecap.visuals.tools")}>
        <View style={styles.toolList}>
          {tools.map((tool, index) => (
            <View key={tool.name} style={styles.toolRow}>
              <Text style={styles.toolName} numberOfLines={1}>
                {tool.name}
              </Text>
              <View style={styles.toolTrack}>
                <GrowBar
                  fraction={tool.calls / maxCalls}
                  tone={SERIES_TONES[0]!}
                  index={index * 2}
                  direction="right"
                />
              </View>
              <Text style={styles.legendValue}>{formatCount(tool.calls, locale)}</Text>
            </View>
          ))}
        </View>
      </Card>
    </UsageGrid>
  );
}

function quote(text: string): string {
  return `“${text.replace(/\s+/g, " ").trim()}”`;
}

/** Small facts worth a smile: the go-to prompt, the shortest one, thank-yous, the longest run. */
export function RecapFacts({ stats }: { stats: RecapStats }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const facts: { id: string; label: string; value: string; note?: string }[] = [];
  if (stats.goToPrompt) {
    facts.push({
      id: "goTo",
      label: t("usageRecap.visuals.goTo"),
      value: quote(stats.goToPrompt.text),
      note: t("usageRecap.visuals.times", { count: stats.goToPrompt.count }),
    });
  }
  if (stats.shortestPrompt) {
    facts.push({
      id: "shortest",
      label: t("usageRecap.visuals.shortest"),
      value: quote(stats.shortestPrompt),
    });
  }
  if (stats.longestRun) {
    facts.push({
      id: "longest",
      label: t("usageRecap.visuals.longestRun"),
      value: formatDuration(stats.longestRun.ms),
      note: stats.longestRun.title ?? t("usageRecap.sections.untitled"),
    });
  }
  if (stats.pimiChats > 0) {
    facts.push({
      id: "plan",
      label: t("usageRecap.visuals.planned"),
      value: formatPercent(stats.plannedChats / stats.pimiChats, locale),
      note: t("usageRecap.visuals.plannedNote", {
        planned: stats.plannedChats,
        chats: stats.pimiChats,
      }),
    });
  }
  facts.push({
    id: "thanks",
    label: t("usageRecap.visuals.thanks"),
    value: formatCount(stats.thanks, locale),
  });
  return (
    <UsageGrid minColumn={200} maxColumns={5} gap={8} testID="recap-facts">
      {facts.map((fact) => (
        <View key={fact.id} style={styles.tile} testID={`recap-fact-${fact.id}`}>
          <Text style={styles.tileLabel}>{fact.label}</Text>
          <Text style={styles.factValue} numberOfLines={2}>
            {fact.value}
          </Text>
          {fact.note ? (
            <Text style={styles.aside} numberOfLines={1}>
              {fact.note}
            </Text>
          ) : null}
        </View>
      ))}
    </UsageGrid>
  );
}

const CHART_HEIGHT = 96;

const styles = StyleSheet.create((theme) => ({
  card: {
    flexGrow: 1,
    borderColor: theme.colors.border,
    borderWidth: theme.borderWidth[1],
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: theme.spacing[2],
  },
  cardTitle: {
    color: theme.colors.foreground,
    fontSize: 13,
    fontWeight: theme.fontWeight.medium,
  },
  aside: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  tile: {
    flexGrow: 1,
    gap: theme.spacing[1],
    paddingVertical: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    borderRadius: theme.borderRadius.lg,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
  },
  tileLabel: { color: theme.colors.foregroundMuted, fontSize: 13 },
  big: {
    color: theme.colors.foreground,
    fontSize: 28,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  factValue: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.semibold,
  },
  lines: { flexDirection: "row", gap: theme.spacing[2], flexWrap: "wrap" },
  added: { color: theme.colors.palette.green[500] },
  removed: { color: theme.colors.palette.red[500] },
  splitTrack: {
    flexDirection: "row",
    height: 6,
    gap: 2,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: theme.colors.surface3,
  },
  fill: { flex: 1, borderRadius: 2 },
  fillAccent: { backgroundColor: theme.colors.accent },
  fillMuted: { backgroundColor: theme.colors.surface4 },
  fillAdded: { backgroundColor: theme.colors.palette.green[500] },
  fillRemoved: { backgroundColor: theme.colors.palette.red[500] },
  series: (index: number) => ({
    backgroundColor: theme.colors.chartSeries[index % theme.colors.chartSeries.length],
  }),
  share: (weight: number) => ({ flex: weight }),
  columns: { flexDirection: "row", alignItems: "flex-end", height: CHART_HEIGHT, gap: 2 },
  column: { flex: 1, height: "100%", justifyContent: "flex-end" },
  ticks: { height: 14, marginTop: theme.spacing[1] },
  tick: (at: number) => ({
    position: "absolute",
    left: `${at * 100}%`,
    color: theme.colors.foregroundMuted,
    fontSize: 11,
  }),
  stack: {
    flexDirection: "row",
    height: 12,
    gap: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  legend: { gap: theme.spacing[2] },
  legendRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  legendName: {
    flexShrink: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
  },
  legendValue: {
    marginLeft: "auto",
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  toolList: { gap: theme.spacing[2] },
  toolRow: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  toolName: { width: 96, color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  toolTrack: { flex: 1, height: 8 },
}));

const plain = RNStyleSheet.create({
  barUp: { width: "100%", transformOrigin: "bottom" },
  barRight: { height: "100%", transformOrigin: "left" },
});
