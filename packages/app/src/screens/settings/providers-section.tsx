import { useCallback, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "@/i18n/use-translation";
import equal from "fast-deep-equal";
import { ProviderOverrideSchema, type ProviderOverride } from "@pimi/protocol/provider-config";
import { BUILTIN_PROVIDER_IDS } from "@pimi/protocol/provider-manifest";
import {
  Alert,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
  type PressableStateCallbackType,
} from "react-native";
import { StyleSheet, useUnistyles } from "react-native-unistyles";
import { useIsCompactFormFactor } from "@/constants/layout";
import { useToast } from "@/contexts/toast-api-context";
import { settingsStyles } from "@/styles/settings";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useHostFeature } from "@/runtime/host-features";
import { useProvidersSnapshot } from "@/hooks/use-providers-snapshot";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { buildProviderDefinitions } from "@/utils/provider-definitions";
import {
  buildAcpProviderConfigPatch,
  getAcpProviderCatalog,
  type AcpProviderCatalogItem,
} from "@/hooks/use-acp-provider-catalog";
import { ProviderCatalogSheet } from "@/components/provider-catalog-list";
import { Button } from "@/components/ui/button";
import { useProviderIcon } from "@/components/provider-icons";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { SkeletonPulse, useSkeletonPulse } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HarnessUpdatesSection } from "./harness-updates-section";
import { LimitFallbackSection } from "./limit-fallback-section";
import { CustomProviderSheet } from "./custom-provider-sheet";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { SettingsSection } from "@/components/settings/headings/settings-section";
import { useProviderSettingsStore } from "@/stores/provider-settings-store";
import { confirmDialog } from "@/utils/confirm-dialog";
import { filterSelectableModels } from "@/provider-selection/model-catalog";
import { ChevronRight, MoreHorizontal, Trash2 } from "lucide-react-native";
import { SettingAnchor } from "@/settings-index/anchor";

type ProviderDefinition = ReturnType<typeof buildProviderDefinitions>[number];
type ProviderEntry = NonNullable<ReturnType<typeof useProvidersSnapshot>["entries"]>[number];
const DEFAULT_PROVIDER_ROWS = new Set(["claude", "codex", "opencode"]);

type StatusTone = "success" | "warning" | "danger" | "muted" | "loading";

interface ProviderStatus {
  tone: StatusTone;
  label: string;
  modelCount: number | null;
}

function getProviderStatus(
  status: string,
  enabled: boolean,
  modelCount: number,
  t: TFunction,
): ProviderStatus {
  if (!enabled)
    return { tone: "muted", label: t("settings.providers.statuses.disabled"), modelCount: null };
  if (status === "loading") {
    return { tone: "loading", label: t("settings.providers.statuses.loading"), modelCount: null };
  }
  if (status === "error") {
    return { tone: "danger", label: t("settings.providers.statuses.error"), modelCount: null };
  }
  if (status === "ready") {
    return {
      tone: "success",
      label: t("settings.providers.statuses.available"),
      modelCount: modelCount > 0 ? modelCount : null,
    };
  }
  return {
    tone: "warning",
    label: t("settings.providers.statuses.notInstalled"),
    modelCount: null,
  };
}

interface ProviderRowProps {
  serverId: string;
  def: ProviderDefinition;
  entry: ProviderEntry;
  enabled: boolean;
  isToggling: boolean;
  isRemoving: boolean;
  canRemove: boolean;
  isFirst: boolean;
  onPress: (providerId: string) => void;
  onToggleEnabled: (providerId: string, enabled: boolean) => void;
  onRemove: (providerId: string, providerLabel: string) => void;
}

function stopPressInPropagation(event: GestureResponderEvent) {
  event.stopPropagation();
}

interface ProviderActionsMenuProps {
  providerId: string;
  providerLabel: string;
  isRemoving: boolean;
  iconSize: number;
  foregroundColor: string;
  foregroundMutedColor: string;
  dangerColor: string;
  onRemove: (providerId: string, providerLabel: string) => void;
}

function ProviderActionsMenu({
  providerId,
  providerLabel,
  isRemoving,
  iconSize,
  foregroundColor,
  foregroundMutedColor,
  dangerColor,
  onRemove,
}: ProviderActionsMenuProps) {
  const { t } = useTranslation();
  const handleRemove = useCallback(() => {
    onRemove(providerId, providerLabel);
  }, [onRemove, providerId, providerLabel]);
  const triggerStyle = useCallback(
    ({
      pressed,
      hovered,
      open,
    }: PressableStateCallbackType & { hovered?: boolean; open?: boolean }) => [
      styles.menuButton,
      (hovered || open) && styles.menuButtonHovered,
      pressed && styles.menuButtonPressed,
    ],
    [],
  );
  const trashLeading = useMemo(() => <Trash2 size={16} color={dangerColor} />, [dangerColor]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={isRemoving}
        hitSlop={8}
        onPressIn={stopPressInPropagation}
        style={triggerStyle}
        accessibilityRole="button"
        accessibilityLabel={t("settings.providers.actions.menu", { name: providerLabel })}
        testID={`provider-actions-${providerId}`}
      >
        {({ hovered, open }) => (
          <MoreHorizontal
            size={iconSize}
            color={hovered || open ? foregroundColor : foregroundMutedColor}
          />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" width={220}>
        <DropdownMenuItem
          destructive
          leading={trashLeading}
          onSelect={handleRemove}
          status={isRemoving ? "pending" : "idle"}
          pendingLabel={t("settings.providers.actions.removing")}
          testID={`provider-remove-${providerId}`}
        >
          {t("settings.providers.actions.remove")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SKELETON_ROW_KEYS = [0, 1, 2, 3].map((index) => `provider-skeleton-row-${index}`);

function ProviderRowsSkeleton() {
  const { t } = useTranslation();
  const pulse = useSkeletonPulse();
  return (
    <View
      style={settingsStyles.card}
      accessibilityLabel={t("settings.providers.loading")}
      testID="providers-skeleton"
    >
      {SKELETON_ROW_KEYS.map((key, index) => (
        <View
          key={key}
          style={[settingsStyles.row, index > 0 && settingsStyles.rowBorder, styles.row]}
        >
          <View style={styles.rowContent}>
            <SkeletonPulse pulse={pulse} style={styles.skeletonIcon} />
            <SkeletonPulse pulse={pulse} style={styles.skeletonTitle} />
          </View>
          <SkeletonPulse pulse={pulse} style={styles.skeletonSwitch} />
        </View>
      ))}
    </View>
  );
}

function ProviderRow({
  serverId,
  def,
  entry,
  enabled,
  isToggling,
  isRemoving,
  canRemove,
  isFirst,
  onPress,
  onToggleEnabled,
  onRemove,
}: ProviderRowProps) {
  const { t } = useTranslation();
  const { theme } = useUnistyles();
  const isCompact = useIsCompactFormFactor();
  const ProviderIcon = useProviderIcon(def.id, serverId);
  const providerError =
    enabled &&
    entry.status === "error" &&
    typeof entry.error === "string" &&
    entry.error.trim().length > 0
      ? entry.error.trim()
      : null;
  const modelCount = filterSelectableModels(entry.models ?? null)?.length ?? 0;
  const providerStatus = getProviderStatus(entry.status, enabled, modelCount, t);

  const handlePress = useCallback(() => {
    onPress(def.id);
  }, [def.id, onPress]);
  const handleToggleValueChange = useCallback(
    (value: boolean) => {
      onToggleEnabled(def.id, value);
    },
    [def.id, onToggleEnabled],
  );
  const rowStyle = useMemo(
    () => [settingsStyles.row, !isFirst && settingsStyles.rowBorder, styles.row, styles.rowOuter],
    [isFirst],
  );
  const pressableStyle = useCallback(
    ({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.rowPressable,
      hovered && styles.rowHovered,
      pressed && styles.rowPressed,
    ],
    [],
  );

  // The menu and the switch are controls of their own, so they sit beside the pressable
  // detail area, not inside it: a button cannot contain a button.
  return (
    <View style={rowStyle}>
      <Pressable
        style={pressableStyle}
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={t("settings.providers.providerDetails", { name: def.label })}
      >
        {({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => (
          <View style={styles.rowContent}>
            <ChevronRight
              size={theme.iconSize.sm}
              color={hovered ? theme.colors.foreground : theme.colors.foregroundMuted}
            />
            <ProviderIcon size={theme.iconSize.md} color={theme.colors.foreground} />
            <View style={styles.textColumn}>
              <View style={styles.titleRow}>
                <Text style={settingsStyles.rowTitle} numberOfLines={1}>
                  {def.label}
                </Text>
                {!isCompact ? <Text style={styles.separator}>·</Text> : null}
                <StatusIndicator status={providerStatus} compact={isCompact} />
              </View>
              {providerError && !isCompact ? (
                <Text style={styles.errorText} numberOfLines={3}>
                  {providerError}
                </Text>
              ) : null}
            </View>
          </View>
        )}
      </Pressable>
      {/* The menu leads the switch, so every switch sits on the row's right edge without
          rows that have no menu reserving room for one. */}
      <View style={styles.trailingControls}>
        {canRemove ? (
          <ProviderActionsMenu
            providerId={def.id}
            providerLabel={def.label}
            isRemoving={isRemoving}
            iconSize={theme.iconSize.sm}
            foregroundColor={theme.colors.foreground}
            foregroundMutedColor={theme.colors.foregroundMuted}
            dangerColor={theme.colors.statusDanger}
            onRemove={onRemove}
          />
        ) : null}
        <Switch
          value={enabled}
          onValueChange={handleToggleValueChange}
          disabled={isToggling || isRemoving}
          accessibilityLabel={t("settings.providers.enableProvider", { name: def.label })}
        />
      </View>
    </View>
  );
}

function getDotColor(tone: StatusTone, theme: ReturnType<typeof useUnistyles>["theme"]): string {
  switch (tone) {
    case "success":
      return theme.colors.statusSuccess;
    case "warning":
      return theme.colors.statusWarning;
    case "danger":
      return theme.colors.statusDanger;
    default:
      return theme.colors.foregroundMuted;
  }
}

function StatusIndicator({ status, compact }: { status: ProviderStatus; compact: boolean }) {
  const { t } = useTranslation();
  const { theme } = useUnistyles();
  const dotStyle = useMemo(
    () => [styles.statusDot, { backgroundColor: getDotColor(status.tone, theme) }],
    [status.tone, theme],
  );

  return (
    <View style={styles.statusRow}>
      {status.tone === "loading" ? (
        <LoadingSpinner size={10} color={theme.colors.foregroundMuted} />
      ) : (
        <View style={dotStyle} />
      )}
      {!compact ? (
        <>
          <Text style={styles.statusLabel}>{status.label}</Text>
          {status.modelCount !== null ? (
            <>
              <Text style={styles.separator}>·</Text>
              <Text style={styles.statusLabel}>
                {status.modelCount === 1
                  ? t("settings.providers.models.one")
                  : t("settings.providers.models.many", { count: status.modelCount })}
              </Text>
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

export interface ProvidersSectionProps {
  serverId: string;
}

export function ProvidersSection({ serverId }: ProvidersSectionProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const isConnected = useHostRuntimeIsConnected(serverId);
  const supportsHopliteProvider = useHostFeature(serverId, "hopliteProvider");
  const { entries, isLoading, refresh } = useProvidersSnapshot(serverId);
  const { config, patchConfig } = useDaemonConfig(serverId);
  const openProviderSettings = useProviderSettingsStore((state) => state.open);
  const [pendingProviderId, setPendingProviderId] = useState<string | null>(null);
  const [removingProviderId, setRemovingProviderId] = useState<string | null>(null);
  const removingProviderIdRef = useRef<string | null>(null);
  const [installingProviderId, setInstallingProviderId] = useState<string | null>(null);
  const [showAllProviders, setShowAllProviders] = useState(false);
  const [addingCustomProvider, setAddingCustomProvider] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [editingCustomProvider, setEditingCustomProvider] = useState<string | null>(null);

  const providerDefinitions = useMemo(() => buildProviderDefinitions(entries), [entries]);
  const visibleProviders = providerDefinitions.filter((def) => {
    const entry = entries?.find((candidate) => candidate.provider === def.id);
    return (
      showAllProviders ||
      DEFAULT_PROVIDER_ROWS.has(def.id) ||
      entry?.status === "ready" ||
      entry?.source === "custom" ||
      Boolean(config?.providers && Object.hasOwn(config.providers, def.id))
    );
  });
  const hasServer = serverId.length > 0;

  /** Config owns derived providers and opt-in bundled catalog providers. */
  const isConfigOwnedProvider = useCallback(
    (providerId: string) =>
      Boolean(
        config?.providers?.[providerId] &&
        (config.providers[providerId].extends ||
          getAcpProviderCatalog().some(
            (entry) => entry.id === providerId && entry.bundledProvider,
          )),
      ),
    [config],
  );

  const handleOpenProviderSettings = useCallback(
    (providerId: string) => {
      if (config?.providers[providerId]?.extends) {
        setEditingCustomProvider(providerId);
        return;
      }
      openProviderSettings({ serverId, provider: providerId });
    },
    [config, openProviderSettings, serverId],
  );

  const handleToggleEnabled = useCallback(
    async (providerId: string, enabled: boolean) => {
      setPendingProviderId(providerId);
      try {
        await patchConfig({ providers: { [providerId]: { enabled } } });
      } catch (error) {
        Alert.alert(
          t("settings.providers.updateErrorTitle"),
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        setPendingProviderId((current) => (current === providerId ? null : current));
      }
    },
    [patchConfig, t],
  );

  const handleRemoveProvider = useCallback(
    async (providerId: string, providerLabel: string) => {
      if (removingProviderIdRef.current) return;
      removingProviderIdRef.current = providerId;
      setRemovingProviderId(providerId);
      try {
        const confirmed = await confirmDialog({
          title: t("settings.providers.remove.confirmTitle", { name: providerLabel }),
          message: t("settings.providers.remove.confirmMessage"),
          confirmLabel: t("settings.providers.remove.confirm"),
          destructive: true,
        });
        if (!confirmed) {
          return;
        }

        await patchConfig({ removeProviders: [providerId] });
      } catch (error) {
        Alert.alert(
          t("settings.providers.remove.errorTitle"),
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        if (removingProviderIdRef.current === providerId) {
          removingProviderIdRef.current = null;
        }
        setRemovingProviderId((current) => (current === providerId ? null : current));
      }
    },
    [patchConfig, t],
  );

  const handleInstall = useCallback(
    async (entry: AcpProviderCatalogItem) => {
      if (installingProviderId) return;
      setInstallingProviderId(entry.id);
      try {
        await patchConfig(buildAcpProviderConfigPatch(entry, supportsHopliteProvider));
        await refresh([entry.id]);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error));
      } finally {
        setInstallingProviderId((current) => (current === entry.id ? null : current));
      }
    },
    [installingProviderId, patchConfig, refresh, supportsHopliteProvider, toast],
  );

  const saveCustomProvider = useCallback(
    async (id: string, provider: ProviderOverride) => {
      if (!config) throw new Error(t("settings.providers.unavailable"));
      if (
        editingCustomProvider !== id &&
        (BUILTIN_PROVIDER_IDS.includes(id) ||
          Object.hasOwn(config.providers, id) ||
          entries?.some((entry) => entry.provider === id) ||
          getAcpProviderCatalog().some((entry) => entry.id === id))
      ) {
        throw new Error(t("settings.providers.custom.duplicateId"));
      }
      const editing = editingCustomProvider === id;
      const saved = await patchConfig(
        editing ? { replaceProviders: { [id]: provider } } : { providers: { [id]: provider } },
      );
      if (!saved) throw new Error(t("settings.providers.unavailable"));
      const expected = Object.fromEntries(
        Object.entries(provider).filter(([, value]) => value !== undefined),
      );
      if (editing && !equal(ProviderOverrideSchema.safeParse(saved.providers[id]).data, expected)) {
        throw new Error("This host did not apply the provider changes. Check the host version.");
      }
      void refresh([id]).catch(() => toast.error(t("settings.providers.custom.refreshFailed")));
    },
    [config, editingCustomProvider, entries, patchConfig, refresh, t, toast],
  );

  const toggleShowAllProviders = useCallback(() => setShowAllProviders((current) => !current), []);
  const openCustomProvider = useCallback(() => setAddingCustomProvider(true), []);
  const closeCustomProvider = useCallback(() => {
    setAddingCustomProvider(false);
    setEditingCustomProvider(null);
  }, []);
  const showDiagnostics = useCallback(() => {
    if (!editingCustomProvider) return;
    closeCustomProvider();
    openProviderSettings({ serverId, provider: editingCustomProvider });
  }, [closeCustomProvider, editingCustomProvider, openProviderSettings, serverId]);
  const editProfile = useMemo(() => {
    const provider = editingCustomProvider ? config?.providers[editingCustomProvider] : undefined;
    return editingCustomProvider && provider ? { id: editingCustomProvider, provider } : undefined;
  }, [config, editingCustomProvider]);
  const canExpandProviders =
    hasServer &&
    isConnected &&
    !isLoading &&
    (showAllProviders || visibleProviders.length < providerDefinitions.length);
  const showProvidersAction = useMemo(
    () =>
      canExpandProviders ? (
        <Button
          size="sm"
          variant="ghost"
          onPress={toggleShowAllProviders}
          testID="providers-show-all"
        >
          {t(showAllProviders ? "settings.providers.showFewer" : "settings.providers.showAll")}
        </Button>
      ) : undefined,
    [canExpandProviders, showAllProviders, t, toggleShowAllProviders],
  );
  const openCatalog = useCallback(() => setCatalogOpen(true), []);
  const closeCatalog = useCallback(() => setCatalogOpen(false), []);
  const addCustomProviderAction = useMemo(
    () => (
      <Button
        size="sm"
        variant="secondary"
        disabled={!config}
        onPress={openCustomProvider}
        testID="provider-add-custom"
      >
        {t("settings.providers.custom.title")}
      </Button>
    ),
    [config, openCustomProvider, t],
  );

  const customSheet = useMemo(
    () =>
      addingCustomProvider || editProfile ? (
        <CustomProviderSheet
          key={editProfile?.id ?? "new"}
          initial={editProfile}
          onSave={saveCustomProvider}
          onClose={closeCustomProvider}
          onDiagnostics={editProfile ? showDiagnostics : undefined}
        />
      ) : null,
    [addingCustomProvider, closeCustomProvider, editProfile, saveCustomProvider, showDiagnostics],
  );

  return (
    <>
      <SettingsSection
        title={t("settings.providers.title")}
        testID="host-page-providers-card"
        style={styles.sectionSpacing}
        trailing={showProvidersAction}
      >
        {!hasServer || !isConnected ? (
          <View style={[settingsStyles.card, styles.emptyCard]}>
            <Text style={styles.emptyText}>{t("settings.providers.unavailable")}</Text>
          </View>
        ) : null}
        {hasServer && isConnected && isLoading ? <ProviderRowsSkeleton /> : null}
        {hasServer && isConnected && !isLoading && visibleProviders.length > 0 ? (
          <View style={settingsStyles.card}>
            {visibleProviders.map((def, index) => {
              const entry = entries?.find((candidate) => candidate.provider === def.id);
              if (!entry) return null;
              return (
                <ProviderRow
                  key={def.id}
                  serverId={serverId}
                  def={def}
                  entry={entry}
                  enabled={entry.enabled ?? true}
                  isToggling={pendingProviderId === def.id}
                  isRemoving={removingProviderId === def.id}
                  canRemove={entry.source === "custom" && isConfigOwnedProvider(def.id)}
                  isFirst={index === 0}
                  onPress={handleOpenProviderSettings}
                  onToggleEnabled={handleToggleEnabled}
                  onRemove={handleRemoveProvider}
                />
              );
            })}
          </View>
        ) : null}
      </SettingsSection>

      <LimitFallbackSection serverId={serverId} />
      <HarnessUpdatesSection serverId={serverId} />

      {hasServer && isConnected ? (
        <SettingAnchor id="providers.addProvider">
          <SettingsSection
            title={t("settings.providers.addProvider")}
            testID="host-page-add-provider-card"
            style={styles.addProviderSection}
            trailing={addCustomProviderAction}
          >
            <SettingsCard>
              <SettingsRow
                label={t("settings.providers.catalog.title")}
                hint={t("settings.providers.catalog.hint")}
              >
                <Button variant="secondary" onPress={openCatalog} testID="provider-catalog-open">
                  {t("settings.providers.catalog.action")}
                </Button>
              </SettingsRow>
            </SettingsCard>
            <ProviderCatalogSheet
              visible={catalogOpen}
              onClose={closeCatalog}
              serverId={serverId}
              installingProviderId={installingProviderId}
              onInstall={handleInstall}
            />
          </SettingsSection>
        </SettingAnchor>
      ) : null}
      {customSheet}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  sectionSpacing: {
    marginBottom: theme.spacing[4],
  },
  addProviderSection: {
    marginTop: theme.spacing[4],
  },
  emptyCard: {
    padding: theme.spacing[4],
    alignItems: "center",
  },
  emptyText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  row: {
    gap: theme.spacing[3],
    minHeight: 56,
  },
  // The row's padding moves into the pressable so its hover fill reaches the row's edges.
  rowOuter: {
    paddingVertical: 0,
    paddingLeft: 0,
    gap: 0,
  },
  rowPressable: {
    flex: 1,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: theme.spacing[4],
    paddingLeft: theme.spacing[4],
  },
  rowHovered: {
    backgroundColor: theme.colors.surface2,
  },
  skeletonIcon: {
    width: 20,
    height: 20,
    marginLeft: theme.spacing[6],
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface2,
  },
  skeletonTitle: {
    width: 160,
    height: 12,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface2,
  },
  skeletonSwitch: {
    width: 36,
    height: 20,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface2,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface3,
  },
  rowContent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  textColumn: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: theme.borderRadius.full,
  },
  statusLabel: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  separator: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  errorText: {
    color: theme.colors.palette.red[300],
    fontSize: theme.fontSize.sm,
    marginTop: theme.spacing[1],
  },
  trailingControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  menuButton: {
    width: 32,
    height: 32,
    borderRadius: theme.borderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  menuButtonHovered: {
    backgroundColor: theme.colors.surface2,
  },
  menuButtonPressed: {
    backgroundColor: theme.colors.surface3,
  },
}));
