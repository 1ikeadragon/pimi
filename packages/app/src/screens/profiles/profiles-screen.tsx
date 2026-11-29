import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { Plus } from "lucide-react-native";
import { useTranslation } from "@/i18n/use-translation";
import { StyleSheet } from "react-native-unistyles";
import type { AgentProfile } from "@pimi/protocol/messages";
import type { ProviderSnapshotEntry } from "@pimi/protocol/agent-types";
import { AgentProfileGlyph, buildAgentProfileTags, useAgentProfiles } from "@/agent-profiles";
import { MenuHeader } from "@/components/headers/menu-header";
import { HostFilter } from "@/components/hosts/host-filter";
import { ALL_HOSTS_OPTION_ID } from "@/components/hosts/host-picker";
import { Button } from "@/components/ui/button";
import { PressHighlight } from "@/components/ui/press-highlight";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { useHostRuntimeIsConnected, useHosts } from "@/runtime/host-runtime";
import { buildProfileEditorRoute } from "@/utils/host-routes";
import { profileUsageKey, useProfileUsage, type ProfileUsage } from "./use-profile-usage";

import { skinRadius } from "@/styles/skin";
export function ProfilesScreen(): ReactElement {
  const isFocused = useIsFocused();
  if (!isFocused) {
    return <View style={styles.container} />;
  }
  return <ProfilesScreenContent />;
}

function ProfilesScreenContent(): ReactElement {
  const { t } = useTranslation();
  const hosts = useHosts();
  const usage = useProfileUsage();
  const [selectedHost, setSelectedHost] = useState(ALL_HOSTS_OPTION_ID);

  useEffect(() => {
    if (
      selectedHost !== ALL_HOSTS_OPTION_ID &&
      !hosts.some((host) => host.serverId === selectedHost)
    ) {
      setSelectedHost(ALL_HOSTS_OPTION_ID);
    }
  }, [hosts, selectedHost]);

  const visibleHosts = useMemo(
    () =>
      selectedHost === ALL_HOSTS_OPTION_ID
        ? hosts
        : hosts.filter((host) => host.serverId === selectedHost),
    [hosts, selectedHost],
  );
  const multipleHosts = hosts.length > 1;

  return (
    <View style={styles.container}>
      <MenuHeader title={t("profiles.title")} inPimiTitlebar />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        testID="profiles-list"
      >
        <View style={styles.intro}>
          <Text style={styles.description}>{t("profiles.description")}</Text>
          {multipleHosts ? (
            <HostFilter
              hosts={hosts}
              selectedHost={selectedHost}
              onSelectHost={setSelectedHost}
              triggerTestID="profiles-host-filter-trigger"
            />
          ) : null}
        </View>
        {visibleHosts.map((host) => (
          <HostProfilesSection
            key={host.serverId}
            serverId={host.serverId}
            serverName={host.label}
            showHostName={multipleHosts}
            usage={usage}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function HostProfilesSection({
  serverId,
  serverName,
  showHostName,
  usage,
}: {
  serverId: string;
  serverName: string;
  showHostName: boolean;
  usage: ProfileUsage;
}): ReactElement {
  const { t } = useTranslation();
  const router = useRouter();
  const isConnected = useHostRuntimeIsConnected(serverId);
  const { profiles } = useAgentProfiles(isConnected ? serverId : null);
  const { entries } = useProvidersSnapshot(isConnected ? serverId : null, { cwd: null });

  const openNew = useCallback(() => {
    router.push(buildProfileEditorRoute(serverId, "new"));
  }, [router, serverId]);

  let body: ReactElement;
  if (!isConnected) {
    body = <Text style={styles.muted}>{t("profiles.unavailable")}</Text>;
  } else if (profiles === null) {
    body = (
      <View style={styles.loadingRow}>
        <LoadingSpinner size="small" color={styles.spinner.color} />
        <Text style={styles.muted}>{t("profiles.loading")}</Text>
      </View>
    );
  } else if (profiles.length === 0) {
    body = <Text style={styles.muted}>{t("profiles.empty")}</Text>;
  } else {
    body = (
      <View style={styles.grid}>
        {profiles.map((profile) => (
          <ProfileCard
            key={profile.id}
            serverId={serverId}
            profile={profile}
            entries={entries}
            usedBy={usage.byProfile.get(profileUsageKey(serverId, profile.id))?.length ?? 0}
          />
        ))}
      </View>
    );
  }

  return (
    <View style={styles.section} testID={`profiles-host-${serverId}`}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{showHostName ? serverName : ""}</Text>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={Plus}
          onPress={openNew}
          disabled={!isConnected || profiles === null}
          testID="profiles-new"
        >
          {t("profiles.newProfile")}
        </Button>
      </View>
      {body}
    </View>
  );
}

function ProfileCard({
  serverId,
  profile,
  entries,
  usedBy,
}: {
  serverId: string;
  profile: AgentProfile;
  entries: readonly ProviderSnapshotEntry[] | undefined;
  usedBy: number;
}): ReactElement {
  const { t } = useTranslation();
  const router = useRouter();
  const open = useCallback(() => {
    router.push(buildProfileEditorRoute(serverId, profile.id));
  }, [profile.id, router, serverId]);
  const [hovered, setHovered] = useState(false);
  const handleHoverIn = useCallback(() => setHovered(true), []);
  const handleHoverOut = useCallback(() => setHovered(false), []);
  const cardStyle = useMemo(() => [styles.card, hovered ? styles.cardHovered : null], [hovered]);
  const summary = useMemo(
    () =>
      buildAgentProfileTags({
        profile,
        entries,
        formatFeatureCount: (count) =>
          count === 1
            ? t("settings.host.agentProfiles.featureCountOne", { count })
            : t("settings.host.agentProfiles.featureCount", { count }),
        anyProviderLabel: t("profiles.anyProvider"),
      })
        .map((tag) => tag.label)
        .join(" · "),
    [entries, profile, t],
  );

  return (
    <PressHighlight
      onPress={open}
      onHoverIn={handleHoverIn}
      onHoverOut={handleHoverOut}
      style={cardStyle}
      highlightStyle={styles.cardHovered}
      accessibilityRole="button"
      accessibilityLabel={profile.name}
      testID={`profile-card-${profile.id}`}
    >
      <AgentProfileGlyph icon={profile.icon} color={profile.color} />
      <Text style={styles.cardTitle} numberOfLines={1}>
        {profile.name}
      </Text>
      {profile.notes ? (
        <Text style={styles.cardNotes} numberOfLines={1}>
          {profile.notes}
        </Text>
      ) : (
        <View style={styles.cardFill} />
      )}
      <Text style={styles.cardSummary} numberOfLines={1}>
        {summary}
      </Text>
      {usedBy > 0 ? (
        <Text style={styles.cardUsage}>
          {usedBy === 1
            ? t("profiles.usedByOne", { count: usedBy })
            : t("profiles.usedBy", { count: usedBy })}
        </Text>
      ) : null}
      {profile.builtin ? (
        <View style={styles.tag}>
          <Text style={styles.tagText}>{t("profiles.builtIn")}</Text>
        </View>
      ) : null}
    </PressHighlight>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: {
    flex: 1,
    backgroundColor: theme.colors.surfaceWindow,
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    gap: theme.spacing[6],
    paddingHorizontal: { xs: theme.spacing[3], md: theme.spacing[6] },
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[8],
  },
  intro: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing[3],
  },
  description: {
    flex: 1,
    minWidth: 240,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  section: {
    gap: theme.spacing[3],
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
  },
  sectionTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  grid: {
    gap: 0,
  },
  // A list row, not a card: 44px, icon, name, one line of what it is for, provider and chip.
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    height: 44,
    paddingHorizontal: theme.spacing[3],
    borderRadius: skinRadius(theme, 7),
  },
  cardHovered: {
    backgroundColor: theme.colors.surface2,
  },
  cardTitle: {
    width: { xs: "auto", md: 200 },
    flex: { xs: 1, md: 0 },
    flexShrink: { xs: 1, md: 0 },
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base - 1,
    fontWeight: theme.fontWeight.medium,
  },
  cardFill: { flex: 1 },
  tag: {
    paddingHorizontal: 6,
    height: 20,
    justifyContent: "center",
    borderRadius: skinRadius(theme, 5),
    backgroundColor: theme.colors.surface3,
  },
  tagText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm - 1,
  },
  cardSummary: {
    flexShrink: 0,
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
  },
  cardNotes: {
    display: { xs: "none", md: "flex" },
    flex: 1,
    minWidth: 0,
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  cardUsage: {
    flexShrink: 0,
    color: theme.colors.foregroundExtraMuted,
    fontSize: theme.fontSize.sm,
  },
  muted: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  spinner: {
    color: theme.colors.foregroundMuted,
  },
}));
