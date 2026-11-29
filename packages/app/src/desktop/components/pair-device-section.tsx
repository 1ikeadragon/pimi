import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as QRCode from "qrcode";
import { SvgXml } from "react-native-svg";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, Network, RotateCw, ShieldCheck } from "lucide-react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { useTranslation } from "@/i18n/use-translation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "@/components/ui/external-link";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useAddHost } from "@/hosts/add-host";
import { confirmDialog } from "@/utils/confirm-dialog";
import { useFetchQuery } from "@/data/query";
import { daemonPairingOfferQueryKey } from "@/data/daemon-pairing";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import {
  getHostRuntimeStore,
  useHostRuntimeClient,
  useHostRuntimeConnectionStatus,
} from "@/runtime/host-runtime";
import type { Theme } from "@/styles/theme";
import {
  EditingTextInput as TextInput,
  type EditingTextInputHandle,
} from "@/components/ui/text-input";

const RELAY_DOCS_URL =
  "https://github.com/1ikeadragon/pimi/blob/main/docs/self-hosted-relay.md#pair-a-device";
export const CONNECTIVITY_DOCS_URL =
  "https://github.com/1ikeadragon/pimi/blob/main/public-docs/connectivity.md";
export const TAILSCALE_DOCS_URL = `${CONNECTIVITY_DOCS_URL}#tailscale`;
const OFFER_REQUEST_TIMEOUT_MS = 15_000;
const FLEX_ONE_STYLE = { flex: 1 } as const;
const ThemedLoadingSpinner = withUnistyles(LoadingSpinner);
const ThemedShieldCheck = withUnistyles(ShieldCheck);
const ThemedNetwork = withUnistyles(Network);
const foregroundMutedColorMapping = (theme: Theme) => ({
  color: theme.colors.foregroundMuted,
});
const accentBrightColorMapping = (theme: Theme) => ({ color: theme.colors.accentBright });

export interface PairDeviceSectionProps {
  serverId: string;
  onClose: () => void;
}

export function PairDeviceSection({ serverId, onClose }: PairDeviceSectionProps) {
  const { t } = useTranslation();
  const client = useHostRuntimeClient(serverId);
  const connectionStatus = useHostRuntimeConnectionStatus(serverId);
  const isConnected = connectionStatus === "online";
  const hostState: HostState = connectionStatus === "online" ? "online" : connectionStatus;
  const { patchConfig } = useDaemonConfig(serverId);
  const [copied, setCopied] = useState(false);

  const pairingQuery = useFetchQuery({
    queryKey: daemonPairingOfferQueryKey(serverId),
    queryFn: async () => {
      if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
      return client.getDaemonPairingOffer({ timeout: OFFER_REQUEST_TIMEOUT_MS });
    },
    enabled: Boolean(client && isConnected),
    dataShape: "value",
    staleTimeMs: 5 * 60 * 1000,
    retry: 0,
  });

  // A request that failed while the host was dropping must not pin its error once the host is back.
  const refetchOffer = pairingQuery.refetch;
  const offerFailed = pairingQuery.isError;
  useEffect(() => {
    if (isConnected && offerFailed) void refetchOffer();
  }, [isConnected, offerFailed, refetchOffer]);

  const enableRelay = useMutation({
    mutationFn: async () => {
      const config = await patchConfig({ relay: { enabled: true } });
      if (!config) throw new Error(t("workspace.terminal.hostDisconnected"));
      return pairingQuery.refetch();
    },
  });

  const disableRelay = useMutation({
    mutationFn: async () => {
      const config = await patchConfig({ relay: { enabled: false } });
      if (!config) throw new Error(t("workspace.terminal.hostDisconnected"));
      return pairingQuery.refetch();
    },
  });

  const resetPairing = useMutation({
    mutationFn: async () => {
      const confirmed = await confirmDialog({
        title: t("pairing.device.resetPairingTitle"),
        message: t("pairing.device.resetPairingMessage"),
        confirmLabel: t("pairing.device.resetPairingConfirm"),
        destructive: true,
      });
      if (!confirmed) return null;
      if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
      await client.resetDaemonPairing({ timeout: OFFER_REQUEST_TIMEOUT_MS });
      return pairingQuery.refetch();
    },
  });
  const handleResetPairing = useCallback(() => {
    resetPairing.mutate();
  }, [resetPairing]);

  const qrQuery = useFetchQuery({
    queryKey: ["daemon-pairing-offer-qr", pairingQuery.data?.url],
    queryFn: () =>
      QRCode.toString(pairingQuery.data?.url ?? "", {
        type: "svg",
        errorCorrectionLevel: "M",
        margin: 1,
      }),
    enabled: Boolean(pairingQuery.data?.url),
    dataShape: "value",
    staleTimeMs: 5 * 60 * 1000,
  });

  const handleCopyLink = useCallback(async () => {
    if (!pairingQuery.data?.url) return;
    await Clipboard.setStringAsync(pairingQuery.data.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [pairingQuery.data?.url]);
  const handleCopyPress = useCallback(() => {
    void handleCopyLink();
  }, [handleCopyLink]);
  const handleRetry = useCallback(() => {
    if (isConnected) {
      void pairingQuery.refetch();
      return;
    }
    void getHostRuntimeStore().runProbeCycleNow(serverId);
  }, [isConnected, pairingQuery, serverId]);
  const openAddHost = useAddHost();
  const handleAddHost = useCallback(() => {
    onClose();
    openAddHost();
  }, [onClose, openAddHost]);
  const handleEnableRelay = useCallback(() => {
    enableRelay.mutate();
  }, [enableRelay]);

  const handleDisableRelay = useCallback(() => {
    disableRelay.mutate();
  }, [disableRelay]);

  const qrSvg = useMemo(() => qrQuery.data ?? null, [qrQuery.data]);

  return (
    <View testID="pair-device-content">
      <PairDeviceBody
        isPending={pairingQuery.isPending}
        hostState={hostState}
        error={pairingQuery.error}
        offer={pairingQuery.data}
        enablePending={enableRelay.isPending}
        enableError={enableRelay.error}
        disablePending={disableRelay.isPending}
        disableError={disableRelay.error}
        onDisableRelay={handleDisableRelay}
        resetPending={resetPairing.isPending}
        resetError={resetPairing.error}
        onResetPairing={handleResetPairing}
        qrSvg={qrSvg}
        qrError={qrQuery.isError}
        copied={copied}
        onRetry={handleRetry}
        onAddHost={handleAddHost}
        onEnableRelay={handleEnableRelay}
        onClose={onClose}
        onCopy={handleCopyPress}
      />
    </View>
  );
}

type HostState = "online" | "idle" | "connecting" | "offline" | "error";

interface PairDeviceBodyProps {
  isPending: boolean;
  hostState: HostState;
  error: Error | null;
  offer: { relayEnabled: boolean; relayConfigured?: boolean; url: string } | undefined;
  enablePending: boolean;
  enableError: Error | null;
  disablePending: boolean;
  disableError: Error | null;
  onDisableRelay: () => void;
  resetPending: boolean;
  resetError: Error | null;
  onResetPairing: () => void;
  qrSvg: string | null;
  qrError: boolean;
  copied: boolean;
  onRetry: () => void;
  onAddHost: () => void;
  onEnableRelay: () => void;
  onClose: () => void;
  onCopy: () => void;
}

function PairDeviceBody(props: PairDeviceBodyProps) {
  const { t } = useTranslation();
  if (props.hostState !== "online") {
    const reconnecting = props.hostState === "connecting" || props.hostState === "idle";
    return (
      <View style={styles.offer}>
        <Alert
          size="sm"
          variant="error"
          title={t("pairing.device.hostUnreachableTitle")}
          description={t(
            reconnecting ? "pairing.device.hostConnecting" : "pairing.device.hostOffline",
          )}
        />
        <View style={styles.actions}>
          <Button
            variant="secondary"
            leftIcon={RotateCw}
            style={FLEX_ONE_STYLE}
            onPress={props.onRetry}
          >
            {t("pairing.device.retry")}
          </Button>
          <Button variant="primary" style={FLEX_ONE_STYLE} onPress={props.onAddHost}>
            {t("pairing.device.addAnotherHost")}
          </Button>
        </View>
      </View>
    );
  }
  if (props.isPending) {
    return <Text style={styles.stateLine}>{t("pairing.device.loadingOffer")}</Text>;
  }
  if (props.error) {
    return <OfferLoadError message={props.error.message} onRetry={props.onRetry} />;
  }
  if (!props.offer?.relayEnabled) {
    return <RelayConsent {...props} />;
  }
  if (!props.offer.url) {
    return <Text style={styles.stateLine}>{t("pairing.device.unavailable")}</Text>;
  }
  return (
    <View style={styles.offer}>
      <View style={styles.statusRow}>
        <View style={styles.statusDot} />
        <Text style={styles.statusText}>{t("pairing.device.relayOn")}</Text>
        <Button
          variant="secondary"
          size="sm"
          loading={props.disablePending}
          onPress={props.onDisableRelay}
        >
          {props.disablePending
            ? t("pairing.device.disablingRelay")
            : t("pairing.device.disableRelay")}
        </Button>
      </View>
      {props.disableError ? (
        <Alert size="sm" variant="error" description={props.disableError.message} />
      ) : null}
      <PairingOffer {...props} url={props.offer.url} />
      {props.resetError ? (
        <Alert size="sm" variant="error" description={props.resetError.message} />
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        leftIcon={RotateCw}
        loading={props.resetPending}
        onPress={props.onResetPairing}
      >
        {props.resetPending
          ? t("pairing.device.resettingPairing")
          : t("pairing.device.resetPairing")}
      </Button>
    </View>
  );
}

function OfferLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <Alert size="sm" variant="error" description={message}>
      <Button variant="secondary" leftIcon={RotateCw} onPress={onRetry}>
        {t("pairing.device.retry")}
      </Button>
    </Alert>
  );
}

function RelayConsent(props: PairDeviceBodyProps) {
  const { t } = useTranslation();
  const needsRelay = props.offer?.relayConfigured === false;
  let enableButtonLabel = t("pairing.device.enableRelay");
  if (props.enablePending) {
    enableButtonLabel = t("pairing.device.enablingRelay");
  } else if (props.enableError) {
    enableButtonLabel = t("pairing.device.retry");
  }
  return (
    <View style={styles.consent}>
      <View style={styles.hero}>
        <RelayHeroBadge />
        <Text style={styles.statusText}>{t("pairing.device.relayOff")}</Text>
        <Text style={styles.consentTitle}>
          {t(needsRelay ? "pairing.device.setupTitle" : "pairing.device.enableTitle")}
        </Text>
        <Text style={styles.consentDescription}>
          {t(needsRelay ? "pairing.device.setupDescription" : "pairing.device.enableDescription")}
        </Text>
        <ExternalLink
          href={RELAY_DOCS_URL}
          label={t("pairing.device.relayDocs")}
          accessibilityLabel={t("pairing.device.relayDocsAccessibility")}
        />
      </View>
      {props.enableError ? (
        <Alert size="sm" variant="error" description={props.enableError.message} />
      ) : null}
      <View style={styles.actions}>
        <Button variant="secondary" style={FLEX_ONE_STYLE} onPress={props.onClose}>
          {t("pairing.device.notNow")}
        </Button>
        {!needsRelay ? (
          <Button
            variant="primary"
            style={FLEX_ONE_STYLE}
            loading={props.enablePending}
            onPress={props.onEnableRelay}
          >
            {enableButtonLabel}
          </Button>
        ) : null}
      </View>
      <View style={styles.directRow}>
        <ThemedNetwork size={14} style={styles.directIcon} />
        <View style={styles.directContent}>
          <Text style={styles.directHint}>{t("pairing.device.directConnectionHint")}</Text>
          <ExternalLink
            href={TAILSCALE_DOCS_URL}
            label={t("pairing.device.tailscaleDocs")}
            accessibilityLabel={t("pairing.device.tailscaleDocsAccessibility")}
          />
        </View>
      </View>
    </View>
  );
}

function RelayHeroBadge() {
  return (
    <View style={styles.heroBadge}>
      <ThemedShieldCheck size={20} uniProps={accentBrightColorMapping} />
    </View>
  );
}

export function PairingOffer(
  props: Pick<PairDeviceBodyProps, "qrSvg" | "qrError" | "copied" | "onCopy"> & {
    url: string;
  },
) {
  const { t } = useTranslation();
  const inputRef = useRef<EditingTextInputHandle>(null);
  useEffect(() => inputRef.current?.replaceText(props.url), [props.url]);
  return (
    <View style={styles.offer}>
      <Text style={styles.offerHint}>{t("pairing.device.hint")}</Text>
      <View style={styles.qrTile}>
        <PairingQr svg={props.qrSvg} isError={props.qrError} />
      </View>
      <View style={styles.linkRow}>
        <View style={styles.inputWrapper}>
          <TextInput
            ref={inputRef}
            style={styles.linkInput}
            initialValue={props.url}
            readOnly
            selectTextOnFocus
            accessibilityLabel={t("pairing.link.label")}
          />
        </View>
        <Button variant="secondary" leftIcon={props.copied ? Check : Copy} onPress={props.onCopy}>
          {props.copied ? t("pairing.device.copied") : t("pairing.device.copy")}
        </Button>
      </View>
      <Alert size="sm" variant="warning" description={t("pairing.device.securityWarning")} />
    </View>
  );
}

function PairingQr({ svg, isError }: { svg: string | null; isError: boolean }) {
  const { t } = useTranslation();
  if (svg) {
    return (
      <SvgXml
        xml={svg}
        width="100%"
        height="100%"
        accessibilityRole="image"
        accessibilityLabel={t("pairing.device.qrAccessibility")}
      />
    );
  }
  if (isError) {
    return <Text style={styles.hint}>{t("pairing.device.qrUnavailable")}</Text>;
  }
  return <ThemedLoadingSpinner size="small" uniProps={foregroundMutedColorMapping} />;
}

const styles = StyleSheet.create((theme) => ({
  stateLine: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
    paddingVertical: theme.spacing[6],
  },
  consent: {
    gap: theme.spacing[4],
  },
  hero: {
    alignItems: "flex-start",
    gap: theme.spacing[2],
  },
  heroBadge: {
    width: 48,
    height: 48,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: theme.spacing[1],
  },
  consentTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  consentDescription: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    lineHeight: theme.fontSize.base * 1.5,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.accentBright,
  },
  statusText: {
    flex: 1,
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  actions: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  directRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: theme.spacing[4],
  },
  directIcon: {
    color: theme.colors.foregroundMuted,
    marginTop: 1, // optical: seats the glyph on the hint's first text line
  },
  directContent: {
    flex: 1,
    alignItems: "flex-start",
    gap: theme.spacing[2],
  },
  directHint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: theme.fontSize.sm * 1.5,
  },
  offer: {
    gap: theme.spacing[4],
  },
  offerHint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
  qrTile: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    width: 304,
    maxWidth: "100%",
    aspectRatio: 1,
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.palette.white,
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  inputWrapper: {
    flex: 1,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface2,
    overflow: "hidden",
  },
  linkInput: {
    color: theme.colors.foregroundMuted,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    outlineStyle: "none",
  } as object,
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
}));
