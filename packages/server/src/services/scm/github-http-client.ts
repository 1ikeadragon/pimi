import { z } from "zod";
import {
  getDefaultGitHubCredentialStore,
  normalizeGitHubHost,
  type GitHubCredentialStore,
} from "./github-credentials.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const GITHUB_API_VERSION = "2022-11-28";
const USER_AGENT = "Pimi-SCM/1.0";

export class GitHubHttpError extends Error {
  readonly status: number;
  readonly host: string;
  readonly path: string;
  readonly rawBody: string;
  readonly isAuth: boolean;
  readonly isRateLimit: boolean;
  readonly isForbidden: boolean;
  readonly isNotFound: boolean;
  readonly isValidation: boolean;
  readonly resetAt: string | null;

  constructor(params: {
    status: number;
    host: string;
    path: string;
    message: string;
    rawBody: string;
    isRateLimit?: boolean;
    resetAt?: string | null;
  }) {
    super(params.message);
    this.name = "GitHubHttpError";
    this.status = params.status;
    this.host = params.host;
    this.path = params.path;
    this.rawBody = params.rawBody;
    this.isAuth = params.status === 401;
    this.isRateLimit = Boolean(params.isRateLimit);
    this.isForbidden = params.status === 403 && !this.isRateLimit;
    this.isNotFound = params.status === 404;
    this.isValidation = params.status === 422;
    this.resetAt = params.resetAt ?? null;
  }
}

export class GitHubMissingTokenError extends Error {
  readonly host: string;

  constructor(host: string) {
    super(
      host === "github.com"
        ? "No GitHub account connected. Connect GitHub in Settings → GitHub."
        : `No GitHub account connected for ${host}. Connect it in Settings → GitHub.`,
    );
    this.name = "GitHubMissingTokenError";
    this.host = host;
  }
}

export interface VerifiedGitHubToken {
  host: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  scopes: string[];
}

export interface TestedGitHubAccount {
  ok: boolean;
  login: string | null;
  scopes: string[];
  rateLimitRemaining: number | null;
  rateLimitLimit: number | null;
  error: string | null;
}

export function getGitHubRestBaseUrl(hostInput?: string | null): string {
  const host = normalizeGitHubHost(hostInput);
  return host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`;
}

export function getGitHubGraphqlUrl(hostInput?: string | null): string {
  const host = normalizeGitHubHost(hostInput);
  return host === "github.com" ? "https://api.github.com/graphql" : `https://${host}/api/graphql`;
}

function parseScopesHeader(header: string | null): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((scope) => scope.trim())
    .filter(Boolean);
}

function extractEntryMessage(entry: { message?: unknown } | string): string | null {
  if (typeof entry === "string") {
    const trimmed = entry.trim();
    return trimmed || null;
  }
  if (entry && typeof entry === "object" && typeof entry.message === "string") {
    const trimmed = entry.message.trim();
    return trimmed || null;
  }
  return null;
}

function extractGitHubErrorMessage(rawBody: string, fallback: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      message?: unknown;
      errors?: Array<{ message?: unknown } | string>;
    };
    const parts: string[] = [];
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      parts.push(parsed.message.trim());
    }
    for (const entry of parsed.errors ?? []) {
      const msg = extractEntryMessage(entry);
      if (msg && !parts.includes(msg)) parts.push(msg);
    }
    if (parts.length > 0) return parts.join(": ");
  } catch {
    // Non-JSON response body
  }
  return rawBody.trim().slice(0, 300) || fallback;
}

function combineSignals(
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`GitHub API request timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

const VerifiedUserSchema = z.object({
  login: z.string().min(1),
  name: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
});

const RateLimitSchema = z.object({
  resources: z
    .object({
      core: z.object({ remaining: z.number(), limit: z.number() }).optional(),
      graphql: z.object({ remaining: z.number(), limit: z.number() }).optional(),
    })
    .optional(),
});

export interface GitHubRestRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  host?: string | null;
  owner?: string | null;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  accept?: string;
  tokenOverride?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface GitHubGraphqlRequestOptions {
  host?: string | null;
  owner?: string | null;
  tokenOverride?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** When true, return parsed JSON even if GraphQL `errors` array is non-empty (partial salvage). */
  allowPartialErrors?: boolean;
}

export class GitHubHttpClient {
  private readonly credentials: GitHubCredentialStore;
  private readonly resolveRestBaseUrl: (host: string) => string;
  private readonly resolveGraphqlUrl: (host: string) => string;

  constructor(
    options: {
      credentials?: GitHubCredentialStore;
      resolveRestBaseUrl?: (host: string) => string;
      resolveGraphqlUrl?: (host: string) => string;
    } = {},
  ) {
    this.credentials = options.credentials ?? getDefaultGitHubCredentialStore();
    this.resolveRestBaseUrl = options.resolveRestBaseUrl ?? getGitHubRestBaseUrl;
    this.resolveGraphqlUrl = options.resolveGraphqlUrl ?? getGitHubGraphqlUrl;
  }

  getCredentialStore(): GitHubCredentialStore {
    return this.credentials;
  }

  private async resolveBearer(
    hostInput?: string | null,
    owner?: string | null,
    override?: string,
  ): Promise<{
    host: string;
    token: string;
  }> {
    const host = normalizeGitHubHost(hostInput);
    if (override?.trim()) {
      return { host, token: override.trim() };
    }
    const resolved = await this.credentials.resolveTokenAsync(host, owner);
    if (!resolved) {
      throw new GitHubMissingTokenError(host);
    }
    return { host, token: resolved.token };
  }

  private buildHeaders(
    token: string,
    accept: string,
    hasJsonBody: boolean,
  ): Record<string, string> {
    return {
      Accept: accept,
      Authorization: `Bearer ${token}`,
      "User-Agent": USER_AGENT,
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      ...(hasJsonBody ? { "Content-Type": "application/json" } : {}),
    };
  }

  async restRaw(
    path: string,
    options: GitHubRestRequestOptions = {},
  ): Promise<{ status: number; headers: Headers; text: string }> {
    const { host, token } = await this.resolveBearer(
      options.host,
      options.owner,
      options.tokenOverride,
    );
    const cleanPath = path.replace(/^\/+/, "");
    const url = new URL(`${this.resolveRestBaseUrl(host)}/${cleanPath}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
    }
    const method = options.method ?? "GET";
    const hasBody = options.body !== undefined;
    const { signal, cleanup } = combineSignals(options.signal, options.timeoutMs);
    try {
      // Handle redirects manually so cross-origin redirects (e.g. Actions job logs -> Azure Blob)
      // never leak the GitHub Bearer token and never trigger 400 InvalidAuthenticationInfo.
      const response = await fetch(url, {
        method,
        headers: this.buildHeaders(token, options.accept ?? "application/vnd.github+json", hasBody),
        body: hasBody ? JSON.stringify(options.body) : undefined,
        redirect: "manual",
        signal,
      });

      if (
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308
      ) {
        const location = response.headers.get("location");
        if (location) {
          const targetUrl = new URL(location, url);
          const sameOrigin = targetUrl.origin === url.origin;
          const redirected = await fetch(targetUrl, {
            method: response.status === 303 ? "GET" : method,
            headers: sameOrigin
              ? this.buildHeaders(token, options.accept ?? "application/vnd.github+json", false)
              : { "User-Agent": USER_AGENT },
            signal,
          });
          const redirectedText = await redirected.text();
          if (!redirected.ok) {
            throw this.buildHttpError(redirected, host, cleanPath, redirectedText);
          }
          return {
            status: redirected.status,
            headers: redirected.headers,
            text: redirectedText,
          };
        }
      }

      const text = await response.text();
      if (!response.ok) {
        throw this.buildHttpError(response, host, cleanPath, text);
      }
      return { status: response.status, headers: response.headers, text };
    } finally {
      cleanup();
    }
  }

  async restJson<T>(path: string, options: GitHubRestRequestOptions = {}): Promise<T> {
    const { text } = await this.restRaw(path, options);
    if (!text.trim()) return undefined as T;
    return JSON.parse(text) as T;
  }

  async restText(path: string, options: GitHubRestRequestOptions = {}): Promise<string> {
    const { text } = await this.restRaw(path, options);
    return text;
  }

  async graphql<T = unknown>(
    query: string,
    variables: Record<string, unknown> = {},
    options: GitHubGraphqlRequestOptions = {},
  ): Promise<{ data?: T; errors?: Array<{ type?: string; message?: string; path?: unknown[] }> }> {
    const { host, token } = await this.resolveBearer(
      options.host,
      options.owner,
      options.tokenOverride,
    );
    const url = this.resolveGraphqlUrl(host);
    const { signal, cleanup } = combineSignals(options.signal, options.timeoutMs);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: this.buildHeaders(token, "application/vnd.github+json", true),
        body: JSON.stringify({ query, variables }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw this.buildHttpError(response, host, "graphql", text);
      }
      const parsed = JSON.parse(text) as {
        data?: T;
        errors?: Array<{ type?: string; message?: string; path?: unknown[] }>;
      };
      if (!options.allowPartialErrors && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
        const message = parsed.errors
          .map((e) => e.message?.trim())
          .filter(Boolean)
          .join("; ");
        const isForbidden = parsed.errors.some(
          (e) =>
            e.type === "FORBIDDEN" ||
            /resource not accessible|forbidden|insufficient/i.test(e.message ?? ""),
        );
        const isNotFound = parsed.errors.every((e) => e.type === "NOT_FOUND");
        const isRateLimited = parsed.errors.some(
          (e) => e.type === "RATE_LIMITED" || /rate limit/i.test(e.message ?? ""),
        );
        let syntheticStatus = 422;
        if (isRateLimited || isForbidden) syntheticStatus = 403;
        else if (isNotFound) syntheticStatus = 404;
        throw new GitHubHttpError({
          status: syntheticStatus,
          host,
          path: "graphql",
          message: message || "GitHub GraphQL request failed",
          rawBody: text,
          isRateLimit: isRateLimited,
        });
      }
      return parsed;
    } finally {
      cleanup();
    }
  }

  async verifyToken(
    hostInput: string | null | undefined,
    token: string,
  ): Promise<VerifiedGitHubToken> {
    const host = normalizeGitHubHost(hostInput);
    const { headers, text } = await this.restRaw("user", {
      host,
      tokenOverride: token,
      timeoutMs: 12_000,
    });
    const parsed = VerifiedUserSchema.parse(JSON.parse(text));
    return {
      host,
      login: parsed.login,
      name: parsed.name ?? null,
      avatarUrl: parsed.avatar_url ?? null,
      scopes: parseScopesHeader(headers.get("x-oauth-scopes")),
    };
  }

  async testAccount(accountId: string): Promise<TestedGitHubAccount> {
    await this.credentials.ensureLoaded();
    const account = this.credentials.getAccountById(accountId);
    if (!account) {
      return {
        ok: false,
        login: null,
        scopes: [],
        rateLimitRemaining: null,
        rateLimitLimit: null,
        error: "Account not found.",
      };
    }
    try {
      const verified = await this.verifyToken(account.host, account.token);
      let rateLimitRemaining: number | null = null;
      let rateLimitLimit: number | null = null;
      try {
        const rateLimitRaw = await this.restJson<unknown>("rate_limit", {
          host: account.host,
          tokenOverride: account.token,
          timeoutMs: 10_000,
        });
        const parsedRate = RateLimitSchema.safeParse(rateLimitRaw);
        const core = parsedRate.data?.resources?.core ?? parsedRate.data?.resources?.graphql;
        if (core) {
          rateLimitRemaining = core.remaining;
          rateLimitLimit = core.limit;
        }
      } catch {
        // Rate limit endpoint may be disabled on some GHES instances.
      }
      return {
        ok: true,
        login: verified.login,
        scopes: verified.scopes,
        rateLimitRemaining,
        rateLimitLimit,
        error: null,
      };
    } catch (error) {
      return {
        ok: false,
        login: account.login,
        scopes: account.scopes,
        rateLimitRemaining: null,
        rateLimitLimit: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private buildHttpError(
    response: Response,
    host: string,
    path: string,
    rawBody: string,
  ): GitHubHttpError {
    const remaining = response.headers.get("x-ratelimit-remaining");
    const resetHeader = response.headers.get("x-ratelimit-reset");
    const resetSeconds = resetHeader ? Number(resetHeader) : Number.NaN;
    const resetAt =
      Number.isFinite(resetSeconds) && resetSeconds > 0
        ? new Date(resetSeconds * 1000).toISOString()
        : null;
    const message = extractGitHubErrorMessage(
      rawBody,
      `GitHub API ${response.status} ${response.statusText}`,
    );
    const isRateLimit =
      (response.status === 403 || response.status === 429) &&
      (remaining === "0" || /rate limit|abuse detection|secondary rate/i.test(message));
    return new GitHubHttpError({
      status: response.status,
      host,
      path,
      message,
      rawBody,
      isRateLimit,
      resetAt,
    });
  }
}

let defaultClient: GitHubHttpClient | null = null;

export function getDefaultGitHubHttpClient(): GitHubHttpClient {
  defaultClient ??= new GitHubHttpClient({ credentials: getDefaultGitHubCredentialStore() });
  return defaultClient;
}
