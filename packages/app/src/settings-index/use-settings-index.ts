import { useMemo } from "react";
import { useTranslation } from "@/i18n/use-translation";
import { useHardwareKeyboardPresent } from "@/keyboard";
import { isElectronRuntime } from "@/desktop/host";
import { useIsLocalDaemon } from "@/hooks/use-is-local-daemon";
import { useDefaultHostServerId } from "@/hooks/use-default-host-server-id";
import { collectSettingEntries } from "./index";
import type { SettingEntry } from "./types";

/**
 * The searchable settings for this runtime. Host-level pages are left out when no host exists,
 * since there is nothing to open them for.
 */
export function useSettingsIndex(): { entries: readonly SettingEntry[]; serverId: string | null } {
  const { t } = useTranslation();
  const hardwareKeyboardPresent = useHardwareKeyboardPresent();
  const isDesktopApp = isElectronRuntime();
  const serverId = useDefaultHostServerId();
  const isLocalDaemon = useIsLocalDaemon(serverId ?? "");
  const entries = useMemo(() => {
    const all = collectSettingEntries({ t, isDesktopApp, isLocalDaemon, hardwareKeyboardPresent });
    return serverId ? all : all.filter((entry) => entry.location.kind === "section");
  }, [hardwareKeyboardPresent, isDesktopApp, isLocalDaemon, serverId, t]);
  return { entries, serverId };
}
