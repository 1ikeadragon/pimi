import { queryClient } from "@/data/query-client";
import { getDesktopHost } from "@/desktop/host";
import { APP_SETTINGS_QUERY_KEY } from "@/hooks/use-settings/storage";
import {
  DEFAULT_LINK_ACTIONS,
  type AppSettings,
  type LinkAction,
  type LinkKind,
  type LinkRule,
} from "@/hooks/use-settings";
import { openPimiReview, pullRequestUrlToSource } from "@/navigation/pimi-review";
import { getLastWorkspaceSelection } from "@/stores/navigation-active-workspace-store";
import { useSessionStore } from "@/stores/session-store";
import { openExternalUrl } from "@/utils/open-external-url";

const ISSUE_PATH = /^\/[^/]+\/[^/]+(?:\/-)?\/issues\/\d+(?:\/.*)?$/;
const LOCAL_SUFFIXES = [".localhost", ".test", ".local", ".internal"];

function isLocalHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host === "::1" || host === "0.0.0.0") return true;
  if (LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = octets;
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

export function classifyLink(url: URL): LinkKind {
  if (pullRequestUrlToSource(url.href, "_")) return "pullRequest";
  if (ISSUE_PATH.test(url.pathname)) return "issue";
  if (isLocalHost(url.hostname)) return "local";
  return "web";
}

/**
 * `*` matches any run of characters. The pattern is compared with the link's host, port and
 * path, so `github.com/acme/app/issues/*`, `*.staging.acme.dev` and `localhost:3000` all work. A pattern
 * with no `/` matches the host alone.
 */
export function linkRuleMatches(pattern: string, url: URL): boolean {
  const trimmed = pattern
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "");
  if (!trimmed) return false;
  const subject = trimmed.includes("/")
    ? `${url.host}${url.pathname}`.toLowerCase()
    : url.host.toLowerCase();
  const source = trimmed
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}/?$`).test(subject);
}

export function resolveLinkAction(
  url: URL,
  settings: { linkActions: Record<LinkKind, LinkAction>; linkRules: readonly LinkRule[] },
): LinkAction {
  const kind = classifyLink(url);
  const rule = settings.linkRules.find((candidate) => linkRuleMatches(candidate.pattern, url));
  const action = rule?.action ?? settings.linkActions[kind] ?? DEFAULT_LINK_ACTIONS[kind];
  // Review opens pull requests only. A rule asking for it on another link falls back to the kind's own action.
  if (action === "review" && kind !== "pullRequest") {
    const fallback = settings.linkActions[kind];
    return fallback === "review" ? "in-app" : fallback;
  }
  return action;
}

function readLinkSettings(): Pick<AppSettings, "linkActions" | "linkRules"> {
  const settings = queryClient.getQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY);
  return {
    linkActions: settings?.linkActions ?? DEFAULT_LINK_ACTIONS,
    linkRules: settings?.linkRules ?? [],
  };
}

function reviewServerId(preferred: string | undefined): string | null {
  const sessions = useSessionStore.getState().sessions;
  if (preferred && sessions[preferred]) return preferred;
  const last = getLastWorkspaceSelection()?.serverId;
  if (last && sessions[last]) return last;
  return Object.keys(sessions)[0] ?? null;
}

/**
 * Opens a web link the way Settings → Links says. `openInApp` is the caller's in-app browser;
 * a surface without one (the sidebar, a task sheet) opens in-app links in the system browser.
 */
export async function openLink(
  rawUrl: string,
  context: { serverId?: string; openInApp?: (url: string) => void } = {},
): Promise<void> {
  const url = URL.parse(rawUrl);
  const host = getDesktopHost();
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || !host?.showPimiWorkspace) {
    await openExternalUrl(rawUrl);
    return;
  }
  const action = resolveLinkAction(url, readLinkSettings());
  if (action === "review") {
    const serverId = reviewServerId(context.serverId);
    const source = serverId ? pullRequestUrlToSource(url.href, serverId) : null;
    if (source) {
      openPimiReview(source);
      return;
    }
  }
  if (action !== "external" && context.openInApp) {
    context.openInApp(url.href);
    return;
  }
  await openExternalUrl(url.href);
}
