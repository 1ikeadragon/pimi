import { NETWORK_PURPOSE } from "@pimi/protocol/network-activity";
import { withNetworkInitiator } from "../network/activity.js";
import type {
  ProviderHarnessUpdate,
  ProviderHarnessUpdateChannel,
  ProviderHarnessUpdateCommand,
} from "@pimi/protocol/provider-harness-updates";
import compareVersions from "semver/functions/compare.js";
import validVersion from "semver/functions/valid.js";
import { basename } from "node:path";
import { realpath } from "node:fs/promises";
import { execCommand, spawnProcess } from "../../utils/spawn.js";
import {
  checkProviderLaunchAvailable,
  createProviderEnvSpec,
  resolveProviderLaunch,
  type ProviderLaunchDefault,
  type ProviderRuntimeSettings,
} from "./provider-launch-config.js";

/** What the Update button runs. The daemon works this out itself; a client never supplies it. */
export interface HarnessUpdatePlan {
  method: ProviderHarnessUpdateCommand["method"];
  file: string;
  args: string[];
}

export interface HarnessInstallation {
  channel: ProviderHarnessUpdateChannel;
  version: string;
  update: HarnessUpdatePlan | null;
}

type ProbedHarness = "antigravity" | "claude" | "codex" | "copilot" | "omp" | "opencode" | "pi";

const npm = "https://registry.npmjs.org";
const releases = {
  "claude-stable": `${npm}/@anthropic-ai%2fclaude-code/stable`,
  "codex-cli": `${npm}/@openai%2fcodex/latest`,
  copilot: `${npm}/@github%2fcopilot/latest`,
  omp: `${npm}/@oh-my-pi%2fpi-coding-agent/latest`,
  "opencode-v1": `${npm}/opencode-ai/latest`,
  "opencode-v2": "https://opencode.ai/update/api/latest/cli/npm",
  pi: `${npm}/@earendil-works%2fpi-coding-agent/latest`,
} satisfies Record<Exclude<ProviderHarnessUpdateChannel, "codex-app" | "antigravity">, string>;

const PROBE_TIMEOUT_MS = 5_000;
const RELEASE_TIMEOUT_MS = 5_000;
const RELEASE_CACHE_MS = 30 * 60_000;
const RELEASE_RETRY_MS = 60_000;
const MAX_RELEASE_BYTES = 64 * 1024;

const outputPatterns: Record<ProbedHarness, RegExp> = {
  antigravity: /^(?:(?:agy|antigravity)\s+)?(\d+\.\d+\.\d+(?:[-+][^\s]+)?)$/im,
  claude: /^([^\s]+)\s+\(Claude Code\)$/im,
  codex: /^codex(?:-cli)?\s+([^\s]+)$/im,
  copilot: /^(?:(?:GitHub )?Copilot(?: CLI)?\s+)?([^\s]+)$/im,
  omp: /^omp[\s/]([^\s]+)$/im,
  opencode: /^(?:opencode\s+)?([^\s]+)$/im,
  pi: /^([^\s]+)$/m,
};

const probeEnv = {
  antigravity: {},
  claude: { DISABLE_AUTOUPDATER: "1", DISABLE_UPDATES: "1", FORCE_AUTOUPDATE_PLUGINS: undefined },
  codex: {},
  copilot: { COPILOT_AUTO_UPDATE: "false" },
  omp: {},
  opencode: { OPENCODE_DISABLE_AUTOUPDATE: "1" },
  pi: {},
} satisfies Record<ProbedHarness, Record<string, string | undefined>>;

export async function probeHarnessInstallation(
  harness: ProbedHarness,
  settings?: ProviderRuntimeSettings,
  defaultBinary: string | ProviderLaunchDefault = harness,
): Promise<HarnessInstallation | null> {
  const launch = await resolveProviderLaunch({ commandConfig: settings?.command, defaultBinary });
  // Automatic checks call only a known CLI's version flag, never a wrapper or its arguments.
  const commandName = basename(launch.command)
    .replace(/\.(?:exe|cmd|bat)$/i, "")
    .toLowerCase();
  const expectedBinary = typeof defaultBinary === "string" ? defaultBinary : harness;
  if (commandName !== expectedBinary || (launch.source === "override" && launch.args.length > 0)) {
    return null;
  }
  const fallback = typeof defaultBinary === "string" ? undefined : defaultBinary;
  const { resolvedPath } = await checkProviderLaunchAvailable(launch, fallback);
  if (!resolvedPath) return null;

  try {
    const { stdout, stderr } = await execCommand(resolvedPath, ["--version"], {
      ...createProviderEnvSpec({ runtimeSettings: settings, overlays: [probeEnv[harness]] }),
      timeout: PROBE_TIMEOUT_MS,
      maxBuffer: 4_096,
    });
    const raw = `${stdout}\n${stderr}`.trim();
    const candidate = raw
      .split(/\r?\n/)
      .map((line) => outputPatterns[harness].exec(line)?.[1])
      .find((value) => value && validVersion(value));
    const version = candidate ? validVersion(candidate) : null;
    if (!version) return null;
    const channel = await installationChannel(harness, version, resolvedPath);
    if (!channel) return null;
    const real = await realpath(resolvedPath).catch(() => resolvedPath);
    return { channel, version, update: planHarnessUpdate(channel, resolvedPath, real) };
  } catch {
    return null;
  }
}

// Per provider: its npm package, and the command that updates a binary the provider installed
// itself, with the install location that command applies to.
const updateSources: Partial<
  Record<ProviderHarnessUpdateChannel, { npm?: string; self?: { args: string[]; at: RegExp } }>
> = {
  antigravity: {
    self: {
      args: ["update"],
      at: /[\\/]\.local[\\/]bin[\\/]agy|[\\/]antigravity/i,
    },
  },
  "claude-stable": {
    npm: "@anthropic-ai/claude-code",
    self: {
      args: ["update"],
      at: /[\\/]\.local[\\/]share[\\/]claude[\\/]|[\\/]\.claude[\\/]local[\\/]/,
    },
  },
  "codex-cli": { npm: "@openai/codex" },
  copilot: { npm: "@github/copilot" },
  omp: { npm: "@oh-my-pi/pi-coding-agent" },
  "opencode-v1": {
    self: { args: ["upgrade"], at: /[\\/]\.opencode[\\/]|[\\/]node_modules[\\/]/ },
  },
  "opencode-v2": {
    self: { args: ["upgrade"], at: /[\\/]\.opencode[\\/]|[\\/]node_modules[\\/]/ },
  },
  pi: { npm: "@earendil-works/pi-coding-agent" },
};

/**
 * The npm prefix a package is globally installed under: it sits in <prefix>/lib/node_modules, or
 * <prefix>/node_modules on Windows. Null for any other node_modules, such as a project's own.
 */
function npmGlobalPrefix(realExecutable: string, packageName: string): string | null {
  const path = realExecutable.replaceAll("\\", "/");
  const at = path.indexOf("/node_modules/");
  if (at < 0 || !path.startsWith(`${packageName}/`, at + "/node_modules/".length)) return null;
  const parent = realExecutable.slice(0, at);
  if (process.platform === "win32") return parent;
  return /[\\/]lib$/.test(parent) ? parent.replace(/[\\/]lib$/, "") : null;
}

/** The update for one install, read from where its binary actually lives. Null when unknown. */
export function planHarnessUpdate(
  channel: ProviderHarnessUpdateChannel,
  executable: string,
  realExecutable: string,
): HarnessUpdatePlan | null {
  const source = updateSources[channel];
  if (!source) return null;
  const brew =
    !/[\\/]node_modules[\\/]/.test(realExecutable) &&
    /[\\/](Cellar|Caskroom)[\\/]([^\\/]+)[\\/]/.exec(realExecutable);
  if (brew) {
    const cask = brew[1] === "Caskroom";
    return {
      method: "brew",
      file: "brew",
      args: ["upgrade", ...(cask ? ["--cask"] : []), brew[2]],
    };
  }
  // Before npm: a provider's own install can sit in a node_modules of its own (~/.claude/local),
  // and npm must not be pointed at it.
  if (source.self?.at.test(realExecutable) || source.self?.at.test(executable)) {
    return { method: "self", file: executable, args: source.self.args };
  }
  const prefix = source.npm ? npmGlobalPrefix(realExecutable, source.npm) : null;
  if (source.npm && prefix) {
    return {
      method: "npm",
      file: "npm",
      args: ["install", "-g", "--prefix", prefix, `${source.npm}@latest`],
    };
  }
  return null;
}

function displayCommand(plan: HarnessUpdatePlan): string {
  const word = (value: string) => (/[\s"']/.test(value) ? JSON.stringify(value) : value);
  return [plan.file, ...plan.args].map(word).join(" ");
}

const UPDATE_TIMEOUT_MS = 10 * 60_000;
const MAX_STREAMED_BYTES = 256 * 1024;

/** Runs the update, handing its output to `onOutput` as it arrives. Never throws. */
export function runHarnessUpdate(
  plan: HarnessUpdatePlan,
  onOutput: (chunk: string) => void,
): Promise<{ ok: boolean; error: string | null }> {
  return new Promise((resolve) => {
    let streamed = 0;
    const forward = (data: Buffer) => {
      if (streamed >= MAX_STREAMED_BYTES) return;
      const text = data.toString("utf8").slice(0, MAX_STREAMED_BYTES - streamed);
      streamed += text.length;
      onOutput(text);
    };
    let settled = false;
    const finish = (result: { ok: boolean; error: string | null }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const child = spawnProcess(plan.file, plan.args, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: UPDATE_TIMEOUT_MS,
      networkPurpose: NETWORK_PURPOSE.updates,
    });
    child.stdout?.on("data", forward);
    child.stderr?.on("data", forward);
    child.once("error", (error) => finish({ ok: false, error: error.message }));
    child.once("close", (code, signal) =>
      finish(
        code === 0
          ? { ok: true, error: null }
          : { ok: false, error: `Exited with ${signal ?? `code ${code}`}.` },
      ),
    );
  });
}

async function installationChannel(
  harness: ProbedHarness,
  version: string,
  executable: string,
): Promise<ProviderHarnessUpdateChannel | null> {
  switch (harness) {
    case "antigravity":
    case "copilot":
    case "omp":
    case "pi":
      return harness;
    case "claude":
      return "claude-stable";
    case "codex": {
      const path = await realpath(executable).catch(() => executable);
      return /\.app[\\/]Contents[\\/]/i.test(path) || /[\\/]WindowsApps[\\/]/i.test(path)
        ? "codex-app"
        : "codex-cli";
    }
    case "opencode":
      if (version.startsWith("1.")) return "opencode-v1";
      if (version.startsWith("2.")) return "opencode-v2";
      return null;
  }
}

async function fetchReleaseVersion(url: string): Promise<string | null> {
  const response = await withNetworkInitiator(NETWORK_PURPOSE.updates, () =>
    fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
      headers: { accept: "application/json" },
    }),
  );
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RELEASE_BYTES) return null;
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    const release: unknown = JSON.parse(body);
    if (typeof release !== "object" || !release || !("version" in release)) return null;
    return typeof release.version === "string" ? validVersion(release.version) : null;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

type ReleaseChannel = keyof typeof releases;

export class HarnessUpdateCatalog {
  private readonly cache = new Map<ReleaseChannel, { version: string | null; checkedAt: number }>();
  private readonly inFlight = new Map<ReleaseChannel, Promise<string | null>>();

  private release(channel: ReleaseChannel, force: boolean): Promise<string | null> {
    const cached = this.cache.get(channel);
    if (cached) {
      const ttl = force || cached.version === null ? RELEASE_RETRY_MS : RELEASE_CACHE_MS;
      if (Date.now() < cached.checkedAt + ttl) return Promise.resolve(cached.version);
    }
    const running = this.inFlight.get(channel);
    if (running) return running;
    const request = fetchReleaseVersion(releases[channel])
      .catch(() => null)
      .then((version) => {
        this.cache.set(channel, { version, checkedAt: Date.now() });
        return version;
      })
      .finally(() => this.inFlight.delete(channel));
    this.inFlight.set(channel, request);
    return request;
  }

  async check(
    provider: string,
    label: string,
    installation: HarnessInstallation,
    force: boolean,
  ): Promise<ProviderHarnessUpdate> {
    const { channel, version: installedVersion } = installation;
    const common = { provider, label, channel, installedVersion };
    const update = installation.update
      ? { method: installation.update.method, command: displayCommand(installation.update) }
      : null;
    if (channel === "codex-app" || channel === "antigravity") {
      return { ...common, update, latestVersion: null, status: "managed" };
    }
    const latestVersion = await this.release(channel, force);
    const releaseLine = channel.startsWith("opencode-") ? installedVersion.split(".")[0] : null;
    if (!latestVersion || (releaseLine && !latestVersion.startsWith(`${releaseLine}.`))) {
      return { ...common, update, latestVersion: null, status: "unavailable" };
    }
    return {
      ...common,
      update,
      latestVersion,
      status: compareVersions(installedVersion, latestVersion) < 0 ? "update_available" : "current",
    };
  }
}
