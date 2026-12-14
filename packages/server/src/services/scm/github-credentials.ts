import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { resolvePimiHome } from "../../server/pimi-home.js";
import { writePrivateFileAtomic } from "../../server/private-files.js";

const FILE_NAME = "scm-credentials.json";
const DEFAULT_GITHUB_HOST = "github.com";

export type GitHubCloneProtocol = "https" | "ssh";
export type GitHubAccountSource = "pat" | "oauth" | "imported";

const GitHubAccountRecordSchema = z.object({
  id: z.string().min(1),
  host: z.string().min(1),
  login: z.string().min(1),
  name: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  token: z.string().min(1),
  source: z.enum(["pat", "oauth", "imported"]).default("pat"),
  scopes: z.array(z.string()).default([]),
  owners: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const ScmCredentialsFileSchema = z.object({
  version: z.literal(1).default(1),
  github: z
    .object({
      accounts: z.array(GitHubAccountRecordSchema).default([]),
      defaultAccountByHost: z.record(z.string(), z.string()).default({}),
      cloneProtocol: z.enum(["https", "ssh"]).default("https"),
    })
    .default({ accounts: [], defaultAccountByHost: {}, cloneProtocol: "https" }),
});

export type GitHubAccountRecord = z.infer<typeof GitHubAccountRecordSchema>;
type ScmCredentialsFile = z.infer<typeof ScmCredentialsFileSchema>;

export interface PublicGitHubAccount {
  id: string;
  host: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  source: GitHubAccountSource;
  scopes: string[];
  owners: string[];
  isDefault: boolean;
  tokenPreview: string;
  updatedAt: string;
}

export interface GitHubScmStatusSnapshot {
  accounts: PublicGitHubAccount[];
  defaultAccountByHost: Record<string, string>;
  cloneProtocol: GitHubCloneProtocol;
  envFallbackHosts: string[];
}

export interface ResolvedGitHubToken {
  host: string;
  token: string;
  login: string | null;
  accountId: string | null;
  source: "account" | "env" | "hosts_yml";
}

export interface LocalGitHubTokenCandidate {
  host: string;
  token: string;
  source: "env" | "hosts_yml" | "git_credential" | "gh_keyring";
}

export function normalizeGitHubHost(host?: string | null): string {
  const trimmed = (host ?? "").trim().toLowerCase();
  if (!trimmed || trimmed === "ssh.github.com" || trimmed === "api.github.com") {
    return DEFAULT_GITHUB_HOST;
  }
  return trimmed.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

export function normalizeOwners(owners?: readonly string[] | null): string[] {
  if (!owners || owners.length === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of owners) {
    const cleaned = raw.trim().replace(/^@/, "");
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function redactTokenPreview(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 10) return "••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function emptyFile(): ScmCredentialsFile {
  return {
    version: 1,
    github: {
      accounts: [],
      defaultAccountByHost: {},
      cloneProtocol: "https",
    },
  };
}

/**
 * Passively reads any plaintext `oauth_token` entries from `~/.config/gh/hosts.yml` using pure
 * async filesystem I/O (zero subprocesses). Used only as a zero-config fallback when no
 * Pimi-managed account exists yet, or during an explicit one-click import.
 */
async function readPlaintextGhHostsYmlTokens(homeDir = homedir()): Promise<Map<string, string[]>> {
  const tokensByHost = new Map<string, string[]>();
  const configDir = process.env.GH_CONFIG_DIR?.trim() || join(homeDir, ".config", "gh");
  let raw: string;
  try {
    raw = await readFile(join(configDir, "hosts.yml"), "utf8");
  } catch {
    return tokensByHost;
  }
  let currentHost: string | null = null;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    // Top-level host key (no leading whitespace, ends with colon)
    if (!/^\s/.test(line) && /^[^:\s][^:]*:\s*$/.test(trimmed)) {
      currentHost = normalizeGitHubHost(trimmed.slice(0, -1).replace(/^["']|["']$/g, ""));
      continue;
    }
    if (!currentHost) continue;
    const tokenMatch = /^\s+oauth_token:\s*["']?([^"'\s#]+)["']?/.exec(line);
    if (tokenMatch?.[1]) {
      const existing = tokensByHost.get(currentHost) ?? [];
      if (!existing.includes(tokenMatch[1])) existing.push(tokenMatch[1]);
      tokensByHost.set(currentHost, existing);
    }
  }
  return tokensByHost;
}

interface GhHostsYmlEntry {
  host: string;
  activeUser: string | null;
  users: string[];
}

function addUniqueUser(list: string[], raw: string): void {
  const user = raw.trim().replace(/^["']|["']$/g, "");
  if (user && !list.includes(user)) list.push(user);
}

function orderActiveUserFirst(entry: GhHostsYmlEntry): GhHostsYmlEntry {
  if (entry.activeUser && entry.users.includes(entry.activeUser)) {
    return {
      ...entry,
      users: [entry.activeUser, ...entry.users.filter((u) => u !== entry.activeUser)],
    };
  }
  return entry;
}

function parseGhHostsYmlEntries(raw: string): GhHostsYmlEntry[] {
  const byHost = new Map<string, GhHostsYmlEntry>([
    [DEFAULT_GITHUB_HOST, { host: DEFAULT_GITHUB_HOST, activeUser: null, users: [] }],
  ]);
  let currentEntry: GhHostsYmlEntry | null = null;
  let usersIndent: number | null = null;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;

    if (indent === 0 && /^[^:\s][^:]*:\s*$/.test(trimmed)) {
      const normalized = normalizeGitHubHost(trimmed.slice(0, -1).replace(/^["']|["']$/g, ""));
      currentEntry = byHost.get(normalized) ?? { host: normalized, activeUser: null, users: [] };
      byHost.set(normalized, currentEntry);
      usersIndent = null;
      continue;
    }
    if (!currentEntry) continue;
    if (usersIndent !== null && indent <= usersIndent) usersIndent = null;
    if (/^users:\s*$/.test(trimmed)) {
      usersIndent = indent;
      continue;
    }
    if (usersIndent !== null && indent > usersIndent) {
      const userKeyMatch = /^([^:\s][^:]*):\s*$/.exec(trimmed);
      if (userKeyMatch?.[1] && userKeyMatch[1] !== "oauth_token") {
        addUniqueUser(currentEntry.users, userKeyMatch[1]);
      }
      continue;
    }
    const activeUserMatch = /^user:\s*["']?([^"'\s#]+)["']?/.exec(trimmed);
    if (activeUserMatch?.[1]) {
      currentEntry.activeUser = activeUserMatch[1];
      addUniqueUser(currentEntry.users, activeUserMatch[1]);
    }
  }

  return [...byHost.values()].map(orderActiveUserFirst);
}

/**
 * Parses hosts and every configured username from `~/.config/gh/hosts.yml` (including multi-account
 * `users:` blocks where tokens live in the OS keyring rather than plaintext YAML).
 */
async function readGhHostsYmlEntries(homeDir = homedir()): Promise<GhHostsYmlEntry[]> {
  const configDir = process.env.GH_CONFIG_DIR?.trim() || join(homeDir, ".config", "gh");
  try {
    const raw = await readFile(join(configDir, "hosts.yml"), "utf8");
    return parseGhHostsYmlEntries(raw);
  } catch {
    return [{ host: DEFAULT_GITHUB_HOST, activeUser: null, users: [] }];
  }
}

/** Reads an existing token from the OS keyring via `gh auth token` ONLY during explicit import. */
function readGhKeyringToken(host: string, user?: string): Promise<string | null> {
  const args = ["auth", "token", "--hostname", host];
  if (user) args.push("--user", user);
  return new Promise((resolvePromise) => {
    execFile(
      "gh",
      args,
      {
        timeout: 3_000,
        maxBuffer: 64 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: "1" },
      },
      (error, stdout) => {
        if (error || !stdout) {
          resolvePromise(null);
          return;
        }
        const token = stdout.trim();
        resolvePromise(token.length >= 8 && !/\s/.test(token) ? token : null);
      },
    );
  });
}

/** Reads an HTTPS token for `host` via `git credential fill` (pure `git`, never prompts). */
function readGitCredentialToken(host: string): Promise<string | null> {
  return new Promise((resolvePromise) => {
    const child = execFile(
      "git",
      ["credential", "fill"],
      {
        timeout: 3_000,
        maxBuffer: 64 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "0" },
      },
      (error, stdout) => {
        if (error || !stdout) {
          resolvePromise(null);
          return;
        }
        const match = /^password=(.+)$/m.exec(stdout);
        const token = match?.[1]?.trim() ?? "";
        // Only accept token-like credentials (PAT / OAuth), never empty or placeholder strings.
        resolvePromise(token.length >= 12 ? token : null);
      },
    );
    child.stdin?.end(`protocol=https\nhost=${normalizeGitHubHost(host)}\n\n`);
  });
}

export class GitHubCredentialStore {
  private readonly filePath: string;
  private data: ScmCredentialsFile = emptyFile();
  private hostsYmlTokens = new Map<string, string[]>();
  private loadPromise: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(options: { pimiHome?: string } = {}) {
    const home = options.pimiHome ?? resolvePimiHome();
    this.filePath = join(home, FILE_NAME);
    void this.ensureLoaded();
  }

  ensureLoaded(): Promise<void> {
    this.loadPromise ??= this.loadFromDisk();
    return this.loadPromise;
  }

  private async loadFromDisk(): Promise<void> {
    const [rawFile, hostsYml] = await Promise.all([
      readFile(this.filePath, "utf8").catch(() => null),
      readPlaintextGhHostsYmlTokens(),
    ]);
    this.hostsYmlTokens = hostsYml;
    if (!rawFile) return;
    try {
      const parsed = ScmCredentialsFileSchema.safeParse(JSON.parse(rawFile));
      if (parsed.success) this.data = parsed.data;
    } catch {
      // Corrupt credentials file falls back to empty state without crashing daemon startup.
    }
  }

  private async persist(): Promise<void> {
    await writePrivateFileAtomic(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`);
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Listener errors must never break credential persistence.
      }
    }
  }

  onDidChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getCloneProtocol(): GitHubCloneProtocol {
    return this.data.github.cloneProtocol;
  }

  async setCloneProtocol(protocol: GitHubCloneProtocol): Promise<void> {
    await this.ensureLoaded();
    if (this.data.github.cloneProtocol === protocol) return;
    this.data = {
      ...this.data,
      github: { ...this.data.github, cloneProtocol: protocol },
    };
    await this.persist();
  }

  listConfiguredHosts(): string[] {
    const hosts = new Set<string>();
    for (const account of this.data.github.accounts) {
      hosts.add(normalizeGitHubHost(account.host));
    }
    for (const host of this.getEnvFallbackHosts()) {
      hosts.add(host);
    }
    for (const host of this.hostsYmlTokens.keys()) {
      hosts.add(host);
    }
    return [...hosts];
  }

  getEnvFallbackHosts(): string[] {
    const hosts: string[] = [];
    if (process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim()) {
      hosts.push(DEFAULT_GITHUB_HOST);
    }
    if (process.env.GH_ENTERPRISE_TOKEN?.trim()) {
      const gheHost = process.env.GH_HOST?.trim();
      if (gheHost) hosts.push(normalizeGitHubHost(gheHost));
    }
    return hosts;
  }

  getAccountById(accountId: string): GitHubAccountRecord | null {
    return this.data.github.accounts.find((account) => account.id === accountId) ?? null;
  }

  getStatusSnapshot(): GitHubScmStatusSnapshot {
    const { accounts, defaultAccountByHost, cloneProtocol } = this.data.github;
    return {
      accounts: accounts.map((account) => ({
        id: account.id,
        host: account.host,
        login: account.login,
        name: account.name ?? null,
        avatarUrl: account.avatarUrl ?? null,
        source: account.source,
        scopes: account.scopes,
        owners: account.owners,
        isDefault: defaultAccountByHost[account.host] === account.id,
        tokenPreview: redactTokenPreview(account.token),
        updatedAt: account.updatedAt,
      })),
      defaultAccountByHost: { ...defaultAccountByHost },
      cloneProtocol,
      envFallbackHosts: this.getEnvFallbackHosts(),
    };
  }

  /**
   * Resolves the best GitHub bearer token for `(host, owner?)`:
   * 1. Account on `host` with explicit `owners` rule matching `owner`
   * 2. Account on `host` whose `login` matches `owner`
   * 3. Default active account on `host`
   * 4. First Pimi account on `host`
   * 5. Environment variable (`GITHUB_TOKEN` / `GH_TOKEN` / `GH_ENTERPRISE_TOKEN`)
   * 6. Passive plaintext `oauth_token` in `~/.config/gh/hosts.yml` (pure fs read, zero CLI)
   */
  resolveToken(hostInput?: string | null, owner?: string | null): ResolvedGitHubToken | null {
    const host = normalizeGitHubHost(hostInput);
    const hostAccounts = this.data.github.accounts.filter(
      (account) => normalizeGitHubHost(account.host) === host,
    );
    const normalizedOwner = owner?.trim().toLowerCase() || null;

    if (hostAccounts.length > 0) {
      if (normalizedOwner) {
        const byPinnedOwner = hostAccounts.find((account) =>
          account.owners.some((entry) => entry.toLowerCase() === normalizedOwner),
        );
        if (byPinnedOwner) {
          return {
            host,
            token: byPinnedOwner.token,
            login: byPinnedOwner.login,
            accountId: byPinnedOwner.id,
            source: "account",
          };
        }
        const byLogin = hostAccounts.find(
          (account) => account.login.toLowerCase() === normalizedOwner,
        );
        if (byLogin) {
          return {
            host,
            token: byLogin.token,
            login: byLogin.login,
            accountId: byLogin.id,
            source: "account",
          };
        }
      }
      const defaultId = this.data.github.defaultAccountByHost[host];
      const selected =
        (defaultId ? hostAccounts.find((account) => account.id === defaultId) : undefined) ??
        hostAccounts[0];
      if (selected) {
        return {
          host,
          token: selected.token,
          login: selected.login,
          accountId: selected.id,
          source: "account",
        };
      }
    }

    if (host === DEFAULT_GITHUB_HOST) {
      const envToken = process.env.GITHUB_TOKEN?.trim() || process.env.GH_TOKEN?.trim();
      if (envToken) {
        return { host, token: envToken, login: null, accountId: null, source: "env" };
      }
    } else {
      const enterpriseToken = process.env.GH_ENTERPRISE_TOKEN?.trim();
      if (enterpriseToken) {
        return { host, token: enterpriseToken, login: null, accountId: null, source: "env" };
      }
    }

    const hostsYmlTokens = this.hostsYmlTokens.get(host);
    if (hostsYmlTokens?.[0]) {
      return {
        host,
        token: hostsYmlTokens[0],
        login: null,
        accountId: null,
        source: "hosts_yml",
      };
    }

    return null;
  }

  async resolveTokenAsync(
    hostInput?: string | null,
    owner?: string | null,
  ): Promise<ResolvedGitHubToken | null> {
    await this.ensureLoaded();
    return this.resolveToken(hostInput, owner);
  }

  async hasAnyTokenForHostAsync(hostInput?: string | null): Promise<boolean> {
    return (await this.resolveTokenAsync(hostInput)) !== null;
  }

  hasAnyTokenForHost(hostInput?: string | null): boolean {
    return this.resolveToken(hostInput) !== null;
  }

  async upsertAccount(input: {
    host: string;
    login: string;
    name?: string | null;
    avatarUrl?: string | null;
    token: string;
    source: GitHubAccountSource;
    scopes: string[];
    owners?: readonly string[];
    setAsDefault?: boolean;
  }): Promise<PublicGitHubAccount> {
    await this.ensureLoaded();
    const host = normalizeGitHubHost(input.host);
    const login = input.login.trim();
    const id = `${host}:${login.toLowerCase()}`;
    const now = new Date().toISOString();
    const existing = this.data.github.accounts.find((account) => account.id === id);
    const owners =
      input.owners !== undefined ? normalizeOwners(input.owners) : (existing?.owners ?? []);

    const record: GitHubAccountRecord = {
      id,
      host,
      login,
      name: input.name ?? existing?.name ?? null,
      avatarUrl: input.avatarUrl ?? existing?.avatarUrl ?? null,
      token: input.token.trim(),
      source: input.source,
      scopes: [...input.scopes],
      owners,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextAccounts = existing
      ? this.data.github.accounts.map((account) => (account.id === id ? record : account))
      : [...this.data.github.accounts, record];

    const nextDefaults = { ...this.data.github.defaultAccountByHost };
    if (input.setAsDefault === true || !nextDefaults[host]) {
      nextDefaults[host] = id;
    }

    this.data = {
      ...this.data,
      github: {
        ...this.data.github,
        accounts: nextAccounts,
        defaultAccountByHost: nextDefaults,
      },
    };
    await this.persist();
    return this.getStatusSnapshot().accounts.find((account) => account.id === id)!;
  }

  async updateAccount(input: {
    accountId: string;
    setAsDefault?: boolean;
    owners?: readonly string[];
  }): Promise<PublicGitHubAccount | null> {
    await this.ensureLoaded();
    const existing = this.data.github.accounts.find((account) => account.id === input.accountId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: GitHubAccountRecord = {
      ...existing,
      owners: input.owners !== undefined ? normalizeOwners(input.owners) : existing.owners,
      updatedAt: now,
    };
    const nextAccounts = this.data.github.accounts.map((account) =>
      account.id === input.accountId ? updated : account,
    );
    const nextDefaults = { ...this.data.github.defaultAccountByHost };
    if (input.setAsDefault) {
      nextDefaults[existing.host] = existing.id;
    }
    this.data = {
      ...this.data,
      github: {
        ...this.data.github,
        accounts: nextAccounts,
        defaultAccountByHost: nextDefaults,
      },
    };
    await this.persist();
    return this.getStatusSnapshot().accounts.find((account) => account.id === input.accountId)!;
  }

  async removeAccount(accountId: string): Promise<boolean> {
    await this.ensureLoaded();
    const existing = this.data.github.accounts.find((account) => account.id === accountId);
    if (!existing) return false;
    const nextAccounts = this.data.github.accounts.filter((account) => account.id !== accountId);
    const nextDefaults = { ...this.data.github.defaultAccountByHost };
    if (nextDefaults[existing.host] === accountId) {
      const replacement = nextAccounts.find((account) => account.host === existing.host);
      if (replacement) nextDefaults[existing.host] = replacement.id;
      else delete nextDefaults[existing.host];
    }
    this.data = {
      ...this.data,
      github: {
        ...this.data.github,
        accounts: nextAccounts,
        defaultAccountByHost: nextDefaults,
      },
    };
    await this.persist();
    return true;
  }

  /**
   * Discovers local GitHub tokens from environment variables, plaintext `~/.config/gh/hosts.yml`,
   * and `git credential fill` (pure `git`, zero `gh` binary). Intended for explicit user-triggered
   * one-click import in Settings.
   */
  async discoverLocalImportCandidates(): Promise<LocalGitHubTokenCandidate[]> {
    const seen = new Set<string>();
    const candidates: LocalGitHubTokenCandidate[] = [];
    const add = (host: string, token: string, source: LocalGitHubTokenCandidate["source"]) => {
      const normalizedHost = normalizeGitHubHost(host);
      const trimmed = token.trim();
      if (!trimmed) return;
      const key = `${normalizedHost}\0${trimmed}`;
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push({ host: normalizedHost, token: trimmed, source });
    };

    if (process.env.GITHUB_TOKEN) add(DEFAULT_GITHUB_HOST, process.env.GITHUB_TOKEN, "env");
    if (process.env.GH_TOKEN) add(DEFAULT_GITHUB_HOST, process.env.GH_TOKEN, "env");
    if (process.env.GH_ENTERPRISE_TOKEN && process.env.GH_HOST) {
      add(process.env.GH_HOST, process.env.GH_ENTERPRISE_TOKEN, "env");
    }

    for (const [host, tokens] of await readPlaintextGhHostsYmlTokens()) {
      for (const token of tokens) add(host, token, "hosts_yml");
    }

    // Modern `gh` CLI stores tokens per-account in the OS keyring rather than plaintext `hosts.yml`.
    // Query every configured (host, user) pair so multi-account logins all import cleanly.
    const ghEntries = await readGhHostsYmlEntries();
    const keyringLookups: Array<{ host: string; user?: string }> = [];
    for (const entry of ghEntries) {
      if (entry.users.length > 0) {
        for (const user of entry.users) {
          keyringLookups.push({ host: entry.host, user });
        }
      } else {
        keyringLookups.push({ host: entry.host });
      }
    }
    const keyringResults = await Promise.all(
      keyringLookups.map(async ({ host, user }) => ({
        host,
        token: await readGhKeyringToken(host, user),
      })),
    );
    for (const { host, token } of keyringResults) {
      if (token) add(host, token, "gh_keyring");
    }

    const gitCredToken = await readGitCredentialToken(DEFAULT_GITHUB_HOST);
    if (gitCredToken) add(DEFAULT_GITHUB_HOST, gitCredToken, "git_credential");

    return candidates;
  }
}

let defaultStore: GitHubCredentialStore | null = null;

export function getDefaultGitHubCredentialStore(): GitHubCredentialStore {
  defaultStore ??= new GitHubCredentialStore();
  return defaultStore;
}
