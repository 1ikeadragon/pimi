import { randomUUID } from "node:crypto";
import { normalizeGitHubHost } from "./github-credentials.js";

const DEFAULT_OAUTH_SCOPE = "repo read:org read:user";
const MAX_ACTIVE_FLOWS = 20;

interface DeviceFlowSession {
  flowId: string;
  host: string;
  clientId: string;
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresAtMs: number;
  intervalSec: number;
  cancelled: boolean;
}

export interface StartedGitHubDeviceFlow {
  flowId: string;
  host: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export type PolledGitHubDeviceFlow =
  | { status: "pending"; interval: number }
  | { status: "slow_down"; interval: number }
  | { status: "authorized"; host: string; accessToken: string }
  | { status: "expired"; error: string }
  | { status: "denied"; error: string }
  | { status: "cancelled"; error: string }
  | { status: "error"; error: string };

interface GitHubDeviceCodeResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
  error_description?: string;
}

interface GitHubDeviceTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
  interval?: number;
}

export function getConfiguredGitHubOAuthClientId(): string | null {
  const fromEnv = process.env.PIMI_GITHUB_OAUTH_CLIENT_ID?.trim();
  return fromEnv ? fromEnv : null;
}

export class GitHubOAuthDeviceManager {
  private readonly flows = new Map<string, DeviceFlowSession>();

  private pruneExpired(): void {
    const now = Date.now();
    for (const [id, flow] of this.flows) {
      if (flow.cancelled || flow.expiresAtMs <= now) {
        this.flows.delete(id);
      }
    }
    while (this.flows.size >= MAX_ACTIVE_FLOWS) {
      const oldestKey = this.flows.keys().next().value;
      if (!oldestKey) break;
      this.flows.delete(oldestKey);
    }
  }

  async start(input: { host?: string; clientId?: string }): Promise<StartedGitHubDeviceFlow> {
    const host = normalizeGitHubHost(input.host);
    const clientId = input.clientId?.trim() || getConfiguredGitHubOAuthClientId();
    if (!clientId) {
      throw new Error(
        "No GitHub OAuth Client ID is configured. Set PIMI_GITHUB_OAUTH_CLIENT_ID or enter an OAuth App Client ID.",
      );
    }

    this.pruneExpired();

    const response = await fetch(`https://${host}/login/device/code`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "Pimi",
      },
      body: JSON.stringify({
        client_id: clientId,
        scope: DEFAULT_OAUTH_SCOPE,
      }),
    });

    const body = (await response.json().catch(() => null)) as GitHubDeviceCodeResponse | null;
    if (!response.ok || !body || body.error) {
      const detail =
        body?.error_description ||
        body?.error ||
        `GitHub rejected device sign-in (HTTP ${response.status}). Ensure Device Flow is enabled on your OAuth App.`;
      throw new Error(detail);
    }

    if (!body.device_code || !body.user_code || !body.verification_uri) {
      throw new Error("GitHub returned an incomplete device sign-in response.");
    }

    const expiresIn = Math.max(60, Number(body.expires_in) || 900);
    const intervalSec = Math.max(5, Number(body.interval) || 5);
    const flowId = randomUUID();
    const verificationUri = body.verification_uri_complete || body.verification_uri;

    this.flows.set(flowId, {
      flowId,
      host,
      clientId,
      deviceCode: body.device_code,
      userCode: body.user_code,
      verificationUri,
      expiresAtMs: Date.now() + expiresIn * 1000,
      intervalSec,
      cancelled: false,
    });

    return {
      flowId,
      host,
      userCode: body.user_code,
      verificationUri,
      expiresIn,
      interval: intervalSec,
    };
  }

  async poll(flowId: string): Promise<PolledGitHubDeviceFlow> {
    const flow = this.flows.get(flowId);
    if (!flow) {
      return { status: "expired", error: "Sign-in session expired. Start again." };
    }
    if (flow.cancelled) {
      this.flows.delete(flowId);
      return { status: "cancelled", error: "Sign-in cancelled." };
    }
    if (Date.now() >= flow.expiresAtMs) {
      this.flows.delete(flowId);
      return { status: "expired", error: "Device code expired. Start sign-in again." };
    }

    const response = await fetch(`https://${flow.host}/login/oauth/access_token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "Pimi",
      },
      body: JSON.stringify({
        client_id: flow.clientId,
        device_code: flow.deviceCode,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      }),
    });

    const body = (await response.json().catch(() => null)) as GitHubDeviceTokenResponse | null;
    if (!response.ok || !body) {
      return {
        status: "error",
        error: `GitHub token exchange failed (HTTP ${response.status}).`,
      };
    }

    if (body.access_token) {
      this.flows.delete(flowId);
      return {
        status: "authorized",
        host: flow.host,
        accessToken: body.access_token,
      };
    }

    switch (body.error) {
      case "authorization_pending":
        return { status: "pending", interval: flow.intervalSec };
      case "slow_down": {
        const nextInterval = Math.max(flow.intervalSec + 5, Number(body.interval) || 10);
        flow.intervalSec = nextInterval;
        return { status: "slow_down", interval: nextInterval };
      }
      case "expired_token":
        this.flows.delete(flowId);
        return { status: "expired", error: "Device code expired. Start sign-in again." };
      case "access_denied":
        this.flows.delete(flowId);
        return { status: "denied", error: "GitHub authorization was declined." };
      default:
        this.flows.delete(flowId);
        return {
          status: "error",
          error: body.error_description || body.error || "GitHub authorization failed.",
        };
    }
  }

  cancel(flowId: string): boolean {
    const flow = this.flows.get(flowId);
    if (!flow) return false;
    flow.cancelled = true;
    this.flows.delete(flowId);
    return true;
  }
}

let defaultDeviceManager: GitHubOAuthDeviceManager | null = null;

export function getDefaultGitHubOAuthDeviceManager(): GitHubOAuthDeviceManager {
  defaultDeviceManager ??= new GitHubOAuthDeviceManager();
  return defaultDeviceManager;
}
