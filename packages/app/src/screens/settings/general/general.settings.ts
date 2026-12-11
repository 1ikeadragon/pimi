import { isNative } from "@/constants/platform";
import { getDesktopHost } from "@/desktop/host";
import { defineSettingsPage } from "@/settings-index/define";

export const generalSettings = defineSettingsPage(
  { kind: "section", section: "general" },
  ({ t }) => [
    {
      id: "general.workspaceMode",
      title: "Workspace Mode",
      keywords: [
        "research",
        "development",
        "mode",
        "workspace",
        "chat",
        "papers",
        "library",
        "minimal",
        "focus",
      ],
    },
    {
      id: "general.streamer",
      title: t("settings.general.streamer.label"),
      keywords: ["streaming", "screen share", "privacy", "email", "account", "hide", "recording"],
    },
    getDesktopHost()?.pimiVoice
      ? {
          id: "general.askPimiIcon",
          title: t("settings.chat.voiceButton.title"),
          keywords: [
            "ask pimi",
            "icon",
            "button",
            "bubble",
            "mascot",
            "floating",
            "voice",
            "commands",
            "hide",
            "disable",
            "enable",
          ],
        }
      : null,
    isNative
      ? null
      : {
          id: "general.setup",
          title: t("settings.general.setup.label"),
          keywords: ["onboarding", "welcome", "tour", "first run", "again", "restart setup"],
        },
  ],
);
