import { ArrowUpRight } from "lucide-react-native";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { RecapNarrative } from "@pimi/protocol/recap";
import { Button } from "@/components/ui/button";
import { Enter } from "@/action-items/enter";
import type { Theme } from "@/styles/theme";
import { useTranslation } from "@/i18n/use-translation";
import { UsageGrid } from "../overview/grid";

const ThemedArrow = withUnistyles(ArrowUpRight);
function accentColor(theme: Theme) {
  return { color: theme.colors.accent };
}

interface WriteState {
  pending: boolean;
  error: string | null;
  onWrite: () => void;
}

/**
 * The top of Recap: the archetype once a narrative exists, otherwise what writing one does. The
 * card keeps its place in both states so writing does not move the questions below it.
 */
export function RecapProfile({
  narrative,
  write,
}: {
  narrative: RecapNarrative | null;
  write: WriteState;
}) {
  const { t, i18n } = useTranslation();
  const written = narrative
    ? new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(narrative.generatedAt))
    : null;
  const byline = narrative?.model
    ? t("usageRecap.profile.writtenBy", { model: narrative.model, time: written })
    : t("usageRecap.profile.writtenAt", { time: written });
  return (
    <View style={[styles.card, styles.hero]} testID="recap-profile">
      <Text style={styles.cardTitle}>{t("usageRecap.profile.title")}</Text>
      {narrative ? (
        <>
          <Enter kind="card" animate>
            <Text style={styles.archetype} testID="recap-archetype">
              {narrative.archetype.name}
            </Text>
          </Enter>
          <Text style={styles.body}>{narrative.archetype.description}</Text>
          <View style={styles.heroMeta}>
            <View style={styles.relationship}>
              <Text style={styles.relationshipText}>{narrative.relationship}</Text>
            </View>
          </View>
          <Text style={styles.muted}>{narrative.story}</Text>
        </>
      ) : (
        <Text style={styles.muted}>{t("usageRecap.profile.hint")}</Text>
      )}
      <View style={styles.actions}>
        <Button
          variant={narrative ? "secondary" : "accent"}
          size="sm"
          loading={write.pending}
          disabled={write.pending}
          onPress={write.onWrite}
          testID="recap-write"
        >
          {write.pending
            ? t("usageRecap.profile.writing")
            : t(narrative ? "usageRecap.profile.rewrite" : "usageRecap.profile.write")}
        </Button>
        {narrative ? <Text style={styles.muted}>{byline}</Text> : null}
      </View>
      {write.error ? (
        <Text style={styles.error} testID="recap-write-error">
          {t("usageRecap.profile.writeError", { message: write.error })}
        </Text>
      ) : null}
    </View>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Chips({ items, tone }: { items: readonly string[]; tone: "plain" | "good" }) {
  return (
    <View style={styles.chips}>
      {items.map((item) => (
        <View key={item} style={[styles.chip, tone === "good" && styles.chipGood]}>
          <Text style={[styles.chipText, tone === "good" && styles.chipTextGood]}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

/** The written half of Recap, kept short: what was built, how they decide, strengths, what to try. */
export function RecapNarrativeSections({ narrative }: { narrative: RecapNarrative }) {
  const { t } = useTranslation();
  return (
    <UsageGrid minColumn={320} maxColumns={2} gap={8} testID="recap-narrative">
      {narrative.built.length > 0 ? (
        <Card key="built" title={t("usageRecap.sections.built")}>
          <Chips items={narrative.built} tone="plain" />
        </Card>
      ) : null}
      {narrative.patterns.length > 0 ? (
        <Card key="patterns" title={t("usageRecap.sections.patterns")}>
          <View style={styles.list}>
            {narrative.patterns.map((pattern) => (
              <View key={pattern.name} style={styles.row}>
                <Text style={styles.patternName}>{pattern.name}</Text>
                <Text style={styles.muted}>{pattern.description}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
      {narrative.strengths.length > 0 ? (
        <Card key="strengths" title={t("usageRecap.sections.strengths")}>
          <Chips items={narrative.strengths} tone="good" />
        </Card>
      ) : null}
      {narrative.growth.length > 0 ? (
        <Card key="growth" title={t("usageRecap.sections.growth")}>
          <View style={styles.list}>
            {narrative.growth.map((item) => (
              <View key={item} style={styles.growth}>
                <ThemedArrow size={14} uniProps={accentColor} />
                <Text style={styles.growthText}>{item}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </UsageGrid>
  );
}

const styles = StyleSheet.create((theme) => ({
  card: {
    flexGrow: 1,
    borderColor: theme.colors.border,
    borderWidth: theme.borderWidth[1],
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  hero: { borderColor: theme.colors.borderAccent, backgroundColor: theme.colors.surface1 },
  cardTitle: {
    color: theme.colors.foregroundMuted,
    fontSize: 13,
    fontWeight: theme.fontWeight.medium,
  },
  archetype: {
    color: theme.colors.accent,
    fontSize: 32,
    fontWeight: theme.fontWeight.semibold,
  },
  body: { color: theme.colors.foreground, fontSize: theme.fontSize.content },
  muted: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  error: { color: theme.colors.palette.red[300], fontSize: theme.fontSize.sm },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  heroMeta: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  relationship: {
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface3,
  },
  relationshipText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  chip: {
    maxWidth: "100%",
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
    borderRadius: theme.borderRadius.md,
    borderWidth: theme.borderWidth[1],
    borderColor: theme.colors.border,
  },
  chipGood: { borderColor: theme.colors.palette.green[600] },
  chipText: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  chipTextGood: { color: theme.colors.palette.green[400] },
  list: { gap: theme.spacing[2] },
  row: { gap: 2 },
  patternName: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  growth: { flexDirection: "row", gap: theme.spacing[2], alignItems: "flex-start" },
  growthText: { flex: 1, color: theme.colors.foreground, fontSize: theme.fontSize.sm },
}));
