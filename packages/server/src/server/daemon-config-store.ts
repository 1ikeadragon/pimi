import {
  loadPersistedConfig,
  savePersistedConfigAsync,
  loadPersistedConfigAsync,
  type PersistedConfig,
} from "./persisted-config.js";
import { ProviderOverrideSchema } from "./agent/provider-launch-config.js";
import { MutableDaemonConfigSchema, MutableDaemonConfigPatchSchema } from "@pimi/protocol/messages";
import type { AgentSkillSelection } from "@pimi/protocol/messages";
import type { SpeechSettingsPatch } from "@pimi/protocol/speech/rpc-schemas";
import { mergeSpeechSettingsPatch, type SpeechSettingsOwner } from "./speech/speech-settings.js";

export type { MutableDaemonConfig, MutableDaemonConfigPatch } from "@pimi/protocol/messages";

type MutableDaemonConfig = import("@pimi/protocol/messages").MutableDaemonConfig;
type MutableDaemonConfigPatch = import("@pimi/protocol/messages").MutableDaemonConfigPatch;
type ProviderOverride = import("./agent/provider-launch-config.js").ProviderOverride;

interface SupportedMutableConfigPatch {
  relay?: { enabled?: boolean };
  mcp?: { injectIntoAgents?: boolean };
  usage?: { enabled: boolean };
  browserTools?: { enabled?: boolean };
  vault?: { enabled?: boolean; idleLockMinutes?: number };
  providers?: MutableDaemonConfig["providers"];
  replaceProviders?: MutableDaemonConfigPatch["replaceProviders"];
  removeProviders?: string[];
  metadataGeneration?: MutableDaemonConfigPatch["metadataGeneration"];
  autoArchiveAfterMerge?: boolean;
  supplyChain?: MutableDaemonConfig["supplyChain"];
  enableTerminalAgentHooks?: boolean;
  limitFallback?: MutableDaemonConfig["limitFallback"];
  log?: MutableDaemonConfigPatch["log"];
  idleRuntimeCleanup?: boolean;
  resumeOnStartup?: boolean;
  resumePrompt?: string;
  appendSystemPrompt?: string;
  terminalProfiles?: MutableDaemonConfig["terminalProfiles"];
  editorLanguageServers?: MutableDaemonConfig["editorLanguageServers"];
  agentProfiles?: MutableDaemonConfig["agentProfiles"];
  agentProfilesRemovedBuiltins?: MutableDaemonConfig["agentProfilesRemovedBuiltins"];
  skills?: MutableDaemonConfig["skills"];
  pluginsEnabled?: boolean;
  plugins?: MutableDaemonConfig["plugins"];
  features?: SpeechSettingsPatch;
}

const SPEECH_PERSISTED_PATHS = ["features.dictation", "features.voiceMode"];

interface LoggerLike {
  child(bindings: Record<string, unknown>): LoggerLike;
  info(...args: unknown[]): void;
}

export interface DaemonConfigChangeDetails {
  removedProviders: readonly string[];
}

export interface DaemonConfigReloadResult {
  appliedPaths: string[];
  restartRequiredPaths: string[];
  overrideControlledPaths: string[];
}

export interface DaemonConfigReloadSource {
  resolve(persisted: PersistedConfig): {
    mutable: MutableDaemonConfig;
    overrideControlledPaths: readonly string[];
  };
}

type ConfigListener = (config: MutableDaemonConfig, details: DaemonConfigChangeDetails) => void;
type ConfigApplyRollback = () => void;
type ConfigApplyListener = (
  config: MutableDaemonConfig,
  previous: MutableDaemonConfig,
  details: DaemonConfigChangeDetails,
) => ConfigApplyRollback;
type FieldChangeHandler = (value: unknown) => void;

interface AppliedFieldChange {
  handler: FieldChangeHandler;
  previousValue: unknown;
}

function getLogger(logger: LoggerLike | undefined): LoggerLike | undefined {
  return logger?.child({ module: "daemon-config-store" });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge<T extends Record<string, unknown>>(
  current: T,
  patch: Record<string, unknown>,
): T {
  const next: Record<string, unknown> = { ...current };

  for (const [key, patchValue] of Object.entries(patch)) {
    if (patchValue === undefined) {
      continue;
    }
    const currentValue = next[key];
    if (isRecord(currentValue) && isRecord(patchValue)) {
      next[key] = deepMerge(currentValue, patchValue);
      continue;
    }
    next[key] = patchValue;
  }

  return next as T;
}

function mergeConfigPatch(
  current: MutableDaemonConfig,
  patch: Omit<SupportedMutableConfigPatch, "features" | "removeProviders">,
  removedProviders: readonly string[],
): MutableDaemonConfig {
  const { replaceProviders, metadataGeneration, ...mergePatch } = patch;
  for (const [id, profile] of Object.entries(replaceProviders ?? {})) {
    if (
      !profile.extends ||
      current.providers[id]?.extends !== profile.extends ||
      removedProviders.includes(id)
    ) {
      throw new Error(`Custom provider ${id} is no longer available to edit.`);
    }
  }
  const merged = deepMerge(current, mergePatch);
  if (metadataGeneration) {
    merged.metadataGeneration = applyMetadataGenerationPatch(
      merged.metadataGeneration,
      metadataGeneration,
    ) as MutableDaemonConfig["metadataGeneration"];
  }
  if (replaceProviders) merged.providers = { ...merged.providers, ...replaceProviders };
  return merged;
}

function omitProvidersFromConfig<T extends { providers?: Record<string, unknown> }>(
  config: T,
  providers: readonly string[],
): T {
  if (providers.length === 0 || !config.providers) {
    return config;
  }

  let changed = false;
  const nextProviders = { ...config.providers };
  for (const provider of providers) {
    if (provider in nextProviders) {
      delete nextProviders[provider];
      changed = true;
    }
  }

  return changed ? ({ ...config, providers: nextProviders } as T) : config;
}

function omitMetadataGenerationProvidersFromConfig<
  T extends {
    metadataGeneration?: {
      providers?: Array<{ provider?: unknown }>;
      features?: Record<string, { provider?: unknown } | undefined>;
    };
  },
>(config: T, providers: readonly string[]): T {
  const metadata = config.metadataGeneration;
  if (providers.length === 0 || !metadata) {
    return config;
  }

  const removedProviderIds = new Set(providers);
  const isKept = (entry: { provider?: unknown } | undefined) =>
    typeof entry?.provider !== "string" || !removedProviderIds.has(entry.provider);
  const nextProviders = metadata.providers?.filter(isKept);
  const nextFeatureEntries = Object.entries(metadata.features ?? {}).filter(([, entry]) =>
    isKept(entry),
  );
  const providersChanged = nextProviders?.length !== metadata.providers?.length;
  const featuresChanged = nextFeatureEntries.length !== Object.keys(metadata.features ?? {}).length;
  if (!providersChanged && !featuresChanged) {
    return config;
  }

  const { features: _features, ...rest } = metadata;
  return {
    ...config,
    metadataGeneration: {
      ...rest,
      ...(nextProviders ? { providers: nextProviders } : {}),
      ...(nextFeatureEntries.length > 0
        ? { features: Object.fromEntries(nextFeatureEntries) }
        : {}),
    },
  } as T;
}

function omitProvidersFromOverrides(
  overrides: Record<string, ProviderOverride> | undefined,
  providers: readonly string[],
): Record<string, ProviderOverride> | undefined {
  if (!overrides) {
    return undefined;
  }

  const nextOverrides = { ...overrides };
  for (const provider of providers) {
    delete nextOverrides[provider];
  }

  return Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined;
}

function getValueAtPath(config: MutableDaemonConfig, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((value, segment) => (isRecord(value) ? value[segment] : undefined), config);
}

function isEqualValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const RELOADABLE_PATHS = [
  "daemon.relay.enabled",
  "daemon.mcp.enabled",
  "daemon.mcp.injectIntoAgents",
  "daemon.usage.enabled",
  "daemon.browserTools.enabled",
  "daemon.vault.enabled",
  "daemon.vault.idleLockMinutes",
  "daemon.hostnames",
  "daemon.cors.allowedOrigins",
  "daemon.trustedProxies",
  "daemon.git.maxProcessesPerSecond",
  "daemon.git.maxProcessConcurrency",
  "daemon.autoArchiveAfterMerge",
  "daemon.supplyChain",
  "daemon.enableTerminalAgentHooks",
  "daemon.limitFallback",
  "log.network.enabled",
  "log.network.retentionDays",
  "daemon.appendSystemPrompt",
  "daemon.terminalProfiles",
  "daemon.editorLanguageServers",
  "daemon.agentProfiles",
  "daemon.agentProfilesRemovedBuiltins",
  "app.baseUrl",
  "agents.idleRuntimeCleanup",
  "agents.resumeOnStartup",
  "agents.resumePrompt",
  "agents.providers",
  "agents.catalogRefreshTimeoutMs",
  "agents.metadataGeneration",
  "agents.skills.selection",
  "pluginsEnabled",
] as const;

const PERSISTED_TO_MUTABLE_PATH = new Map<string, string>([
  ["daemon.relay.enabled", "relay.enabled"],
  ["daemon.mcp.enabled", "mcp.enabled"],
  ["daemon.mcp.injectIntoAgents", "mcp.injectIntoAgents"],
  ["daemon.usage.enabled", "usage.enabled"],
  ["daemon.browserTools.enabled", "browserTools.enabled"],
  ["daemon.vault.enabled", "vault.enabled"],
  ["daemon.vault.idleLockMinutes", "vault.idleLockMinutes"],
  ["daemon.hostnames", "hostnames"],
  ["daemon.cors.allowedOrigins", "cors.allowedOrigins"],
  ["daemon.trustedProxies", "trustedProxies"],
  ["daemon.git.maxProcessesPerSecond", "git.maxProcessesPerSecond"],
  ["daemon.git.maxProcessConcurrency", "git.maxProcessConcurrency"],
  ["daemon.autoArchiveAfterMerge", "autoArchiveAfterMerge"],
  ["daemon.supplyChain", "supplyChain"],
  ["daemon.enableTerminalAgentHooks", "enableTerminalAgentHooks"],
  ["daemon.limitFallback", "limitFallback"],
  ["log.network.enabled", "log.network.enabled"],
  ["log.network.retentionDays", "log.network.retentionDays"],
  ["daemon.appendSystemPrompt", "appendSystemPrompt"],
  ["daemon.terminalProfiles", "terminalProfiles"],
  ["daemon.editorLanguageServers", "editorLanguageServers"],
  ["daemon.agentProfiles", "agentProfiles"],
  ["daemon.agentProfilesRemovedBuiltins", "agentProfilesRemovedBuiltins"],
  ["app.baseUrl", "app.baseUrl"],
  ["agents.idleRuntimeCleanup", "idleRuntimeCleanup"],
  ["agents.resumeOnStartup", "resumeOnStartup"],
  ["agents.resumePrompt", "resumePrompt"],
  ["agents.providers", "providers"],
  ["agents.catalogRefreshTimeoutMs", "catalogRefreshTimeoutMs"],
  ["agents.metadataGeneration", "metadataGeneration"],
  ["agents.skills.selection", "skills.selection"],
  ["pluginsEnabled", "pluginsEnabled"],
]);

function pathBelongsTo(path: string, owner: string): boolean {
  return path === owner || path.startsWith(`${owner}.`);
}

function diffPaths(previous: unknown, next: unknown, prefix = ""): string[] {
  if (isEqualValue(previous, next)) return [];
  if (!isRecord(previous) || !isRecord(next)) {
    if (isRecord(previous)) return leafPaths(previous, prefix);
    if (isRecord(next)) return leafPaths(next, prefix);
    return prefix ? [prefix] : [];
  }

  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  return Array.from(keys).flatMap((key) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return diffPaths(previous[key], next[key], path);
  });
}

function leafPaths(record: Record<string, unknown>, prefix: string): string[] {
  return Object.entries(record).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return isRecord(value) ? leafPaths(value, path) : [path];
  });
}

function compactOwnedPaths(paths: readonly string[], owners: readonly string[]): string[] {
  const compacted = new Set<string>();
  for (const path of paths) {
    const owner = owners.find((candidate) => pathBelongsTo(path, candidate));
    compacted.add(owner ?? path);
  }
  return Array.from(compacted).sort();
}

function pickRelayPatch(
  relay: MutableDaemonConfigPatch["relay"],
): Pick<SupportedMutableConfigPatch, "relay"> {
  return relay?.enabled !== undefined ? { relay: { enabled: relay.enabled } } : {};
}

function pickMetadataGenerationPatch(metadata: MutableDaemonConfigPatch["metadataGeneration"]) {
  const { providers, features, autoNaming, actionItems, promptSuggestions } = metadata ?? {};
  return providers !== undefined ||
    features !== undefined ||
    autoNaming !== undefined ||
    actionItems !== undefined ||
    promptSuggestions !== undefined
    ? { providers, features, autoNaming, actionItems, promptSuggestions }
    : undefined;
}

function pickEditorPatch(
  patch: MutableDaemonConfigPatch,
): Pick<SupportedMutableConfigPatch, "editorLanguageServers"> {
  return patch.editorLanguageServers === undefined
    ? {}
    : { editorLanguageServers: patch.editorLanguageServers };
}

function pickLogPatch(patch: MutableDaemonConfigPatch): Pick<SupportedMutableConfigPatch, "log"> {
  return patch.log?.network === undefined ? {} : { log: { network: patch.log.network } };
}

function pickPolicyPatch(
  patch: Pick<MutableDaemonConfigPatch, "limitFallback" | "supplyChain">,
): Pick<SupportedMutableConfigPatch, "limitFallback" | "supplyChain"> {
  return {
    ...(patch.limitFallback === undefined ? {} : { limitFallback: patch.limitFallback }),
    ...(patch.supplyChain === undefined ? {} : { supplyChain: patch.supplyChain }),
  };
}

function pickVaultPatch(
  patch: MutableDaemonConfigPatch,
): Pick<SupportedMutableConfigPatch, "vault"> {
  const { enabled, idleLockMinutes } = patch.vault ?? {};
  if (enabled === undefined && idleLockMinutes === undefined) return {};
  return {
    vault: {
      ...(enabled === undefined ? {} : { enabled }),
      ...(idleLockMinutes === undefined ? {} : { idleLockMinutes }),
    },
  };
}

function pickFeatureSwitchPatch(
  patch: MutableDaemonConfigPatch,
): Pick<SupportedMutableConfigPatch, "browserTools" | "vault"> {
  return {
    ...(patch.browserTools?.enabled !== undefined
      ? { browserTools: { enabled: patch.browserTools.enabled } }
      : {}),
    ...pickVaultPatch(patch),
  };
}

function pickSupportedPatchFields(patch: MutableDaemonConfigPatch): SupportedMutableConfigPatch {
  return {
    ...pickRelayPatch(patch.relay),
    usage: patch.usage,
    ...(patch.mcp?.injectIntoAgents !== undefined
      ? { mcp: { injectIntoAgents: patch.mcp.injectIntoAgents } }
      : {}),
    ...pickFeatureSwitchPatch(patch),
    ...(patch.providers !== undefined ? { providers: patch.providers } : {}),
    ...(patch.replaceProviders !== undefined ? { replaceProviders: patch.replaceProviders } : {}),
    ...(patch.removeProviders !== undefined ? { removeProviders: patch.removeProviders } : {}),
    metadataGeneration: pickMetadataGenerationPatch(patch.metadataGeneration),
    ...(patch.autoArchiveAfterMerge !== undefined
      ? { autoArchiveAfterMerge: patch.autoArchiveAfterMerge }
      : {}),
    ...(patch.enableTerminalAgentHooks !== undefined
      ? { enableTerminalAgentHooks: patch.enableTerminalAgentHooks }
      : {}),
    ...pickPolicyPatch(patch),
    ...pickLogPatch(patch),
    ...(patch.resumeOnStartup !== undefined ? { resumeOnStartup: patch.resumeOnStartup } : {}),
    ...(patch.resumePrompt !== undefined ? { resumePrompt: patch.resumePrompt } : {}),
    ...(patch.idleRuntimeCleanup !== undefined
      ? { idleRuntimeCleanup: patch.idleRuntimeCleanup }
      : {}),
    ...(patch.appendSystemPrompt !== undefined
      ? { appendSystemPrompt: patch.appendSystemPrompt }
      : {}),
    ...(patch.terminalProfiles !== undefined ? { terminalProfiles: patch.terminalProfiles } : {}),
    ...pickEditorPatch(patch),
    ...(patch.agentProfiles !== undefined ? { agentProfiles: patch.agentProfiles } : {}),
    ...(patch.agentProfilesRemovedBuiltins !== undefined
      ? { agentProfilesRemovedBuiltins: patch.agentProfilesRemovedBuiltins }
      : {}),
    ...(patch.pluginsEnabled !== undefined ? { pluginsEnabled: patch.pluginsEnabled } : {}),
    ...(patch.plugins !== undefined ? { plugins: patch.plugins } : {}),
    ...(patch.features !== undefined ? { features: patch.features } : {}),
  };
}

export function applyMutableProviderConfigToOverrides(
  baseOverrides: Record<string, ProviderOverride> | undefined,
  mutableProviders: MutableDaemonConfig["providers"] | undefined,
): Record<string, ProviderOverride> | undefined {
  if (!baseOverrides && (!mutableProviders || Object.keys(mutableProviders).length === 0)) {
    return undefined;
  }

  const nextOverrides: Record<string, ProviderOverride> = { ...baseOverrides };
  for (const [providerId, providerConfig] of Object.entries(mutableProviders ?? {})) {
    const previousOverride = nextOverrides[providerId];
    const parsedOverride = ProviderOverrideSchema.strip().parse(providerConfig);
    nextOverrides[providerId] = {
      ...previousOverride,
      ...parsedOverride,
      ...(parsedOverride.pimiTools
        ? {
            pimiTools: {
              ...previousOverride?.pimiTools,
              ...parsedOverride.pimiTools,
            },
          }
        : {}),
    };
  }

  return nextOverrides;
}

export class DaemonConfigStore {
  private mutations: Promise<unknown> = Promise.resolve();
  private current: MutableDaemonConfig;
  private readonly pimiHome: string;
  private readonly logger: LoggerLike | undefined;
  private readonly changeListeners = new Set<ConfigListener>();
  private readonly applyListeners = new Set<ConfigApplyListener>();
  private readonly fieldChangeHandlers = new Map<string, Set<FieldChangeHandler>>();
  private readonly relayEnabledMutable: boolean;
  private readonly relayConfigured: boolean;
  private readonly reloadSource: DaemonConfigReloadSource | undefined;
  private readonly startupPersisted: PersistedConfig;
  private readonly speechOwner: SpeechSettingsOwner | undefined;
  private lastKnownPersisted: PersistedConfig;

  constructor(
    pimiHome: string,
    initial: MutableDaemonConfig,
    logger?: LoggerLike,
    options: {
      relayEnabledMutable?: boolean;
      relayConfigured?: boolean;
      reloadSource?: DaemonConfigReloadSource;
      startupPersisted?: PersistedConfig;
      speech?: SpeechSettingsOwner;
    } = {},
  ) {
    this.pimiHome = pimiHome;
    this.logger = getLogger(logger);
    this.relayEnabledMutable = options.relayEnabledMutable ?? true;
    this.relayConfigured = options.relayConfigured ?? true;
    this.reloadSource = options.reloadSource;
    this.speechOwner = options.speech;
    this.startupPersisted = options.startupPersisted ?? loadPersistedConfig(pimiHome, this.logger);
    this.lastKnownPersisted = this.startupPersisted;
    this.current = MutableDaemonConfigSchema.parse({
      ...initial,
      relay: initial.relay ?? { enabled: false },
      ...this.readSpeech(this.startupPersisted),
    });
  }

  public get(): MutableDaemonConfig {
    return this.current;
  }

  public patch(
    partial:
      | MutableDaemonConfigPatch
      | ((current: MutableDaemonConfig) => MutableDaemonConfigPatch),
  ): Promise<MutableDaemonConfig> {
    return this.enqueue(() =>
      this.applySupportedPatch(
        pickSupportedPatchFields(
          MutableDaemonConfigPatchSchema.parse(
            typeof partial === "function" ? partial(this.current) : partial,
          ),
        ),
      ),
    );
  }

  public setAgentSkillSelection(selection: AgentSkillSelection): Promise<MutableDaemonConfig> {
    return this.enqueue(() => this.applySupportedPatch({ skills: { selection } }));
  }

  private async applySupportedPatch(
    parsedPatch: SupportedMutableConfigPatch,
  ): Promise<MutableDaemonConfig> {
    if (parsedPatch.relay?.enabled === true && !this.relayConfigured) {
      throw new Error(
        "Set daemon.relay.endpoint in config.json and restart Pimi before enabling relay.",
      );
    }
    if (parsedPatch.relay?.enabled !== undefined && !this.relayEnabledMutable) {
      throw new Error(
        "Relay is controlled by a daemon launch override. Remove the environment setting or relay CLI flag before changing it here.",
      );
    }
    const { removeProviders = [], ...patch } = parsedPatch;
    const { features: speechPatch, ...configPatch } = patch;
    const removedProviders = Array.from(new Set(removeProviders));
    const merged = mergeConfigPatch(this.current, configPatch, removedProviders);
    if (speechPatch !== undefined) Object.assign(merged, this.readPatchedSpeech(speechPatch));
    if (parsedPatch.skills?.selection !== undefined) {
      merged.skills = { selection: parsedPatch.skills.selection };
    }
    if (parsedPatch.plugins !== undefined) merged.plugins = parsedPatch.plugins;
    const next = MutableDaemonConfigSchema.parse(
      omitMetadataGenerationProvidersFromConfig(
        omitProvidersFromConfig(merged, removedProviders),
        removedProviders,
      ),
    );

    const configChanged = !isEqualValue(this.current, next);

    // A replaced API key leaves the speech view unchanged, so a speech patch always persists.
    if (!configChanged && removedProviders.length === 0 && speechPatch === undefined) {
      return this.current;
    }

    const { previous: persistedBeforePatch, knownNext } = await this.persistConfig(
      patch,
      removedProviders,
    );
    const speechChanged = this.speechPersistedChanged(this.lastKnownPersisted, knownNext);
    if (configChanged) {
      try {
        this.applyReplacement(next, { removedProviders });
      } catch (error) {
        await savePersistedConfigAsync(this.pimiHome, persistedBeforePatch, this.logger);
        throw error;
      }
    }
    this.lastKnownPersisted = knownNext;
    if (speechChanged) this.speechOwner?.apply(knownNext);

    return this.current;
  }

  private readSpeech(
    persisted: PersistedConfig,
  ): Pick<MutableDaemonConfig, "features" | "envOverrides"> {
    return this.speechOwner ? this.speechOwner.read(persisted) : {};
  }

  private readPatchedSpeech(
    speechPatch: SpeechSettingsPatch,
  ): Pick<MutableDaemonConfig, "features" | "envOverrides"> {
    if (!this.speechOwner) {
      throw new Error("Speech settings are unavailable for this daemon instance");
    }
    return this.speechOwner.read(mergeSpeechSettingsPatch(this.lastKnownPersisted, speechPatch));
  }

  private speechPersistedChanged(previous: PersistedConfig, next: PersistedConfig): boolean {
    return diffPaths(previous, next).some((path) =>
      SPEECH_PERSISTED_PATHS.some((owner) => pathBelongsTo(path, owner)),
    );
  }

  public reload(): Promise<DaemonConfigReloadResult> {
    return this.enqueue(() => this.reloadPersisted());
  }

  private async reloadPersisted(): Promise<DaemonConfigReloadResult> {
    if (!this.reloadSource) {
      throw new Error("Daemon config reload is unavailable for this daemon instance");
    }

    const persisted = await loadPersistedConfigAsync(this.pimiHome, this.logger);
    const resolved = this.reloadSource.resolve(persisted);
    // Plugin source changes require the plugin lifecycle operation or a daemon
    // restart. The global switch is independently reloadable.
    const desired = MutableDaemonConfigSchema.parse({
      ...resolved.mutable,
      plugins: this.current.plugins,
      ...this.readSpeech(persisted),
    });
    const changedSinceLastApply = diffPaths(this.lastKnownPersisted, persisted);
    const overrideControlledPaths = compactOwnedPaths(
      changedSinceLastApply.filter((path) =>
        resolved.overrideControlledPaths.some((owner) => pathBelongsTo(path, owner)),
      ),
      resolved.overrideControlledPaths,
    );
    const appliedPaths: string[] = RELOADABLE_PATHS.filter((persistedPath) => {
      if (resolved.overrideControlledPaths.some((owner) => pathBelongsTo(persistedPath, owner))) {
        return false;
      }
      const mutablePath = PERSISTED_TO_MUTABLE_PATH.get(persistedPath);
      return (
        mutablePath !== undefined &&
        !isEqualValue(
          getValueAtPath(this.current, mutablePath),
          getValueAtPath(desired, mutablePath),
        )
      );
    });
    const restartRequiredPaths = compactOwnedPaths(
      diffPaths(this.startupPersisted, persisted).filter((path) => {
        if (path === "$schema" || path === "version") return false;
        if (RELOADABLE_PATHS.some((owner) => pathBelongsTo(path, owner))) return false;
        if (this.speechOwner && SPEECH_PERSISTED_PATHS.some((owner) => pathBelongsTo(path, owner)))
          return false;
        return !resolved.overrideControlledPaths.some((owner) => pathBelongsTo(path, owner));
      }),
      [],
    );

    const removedProviders = Object.keys(this.current.providers).filter(
      (provider) => !(provider in desired.providers),
    );
    const speechChanged = this.speechPersistedChanged(this.lastKnownPersisted, persisted);
    this.applyReplacement(desired, { removedProviders });
    this.lastKnownPersisted = persisted;
    if (speechChanged && this.speechOwner) {
      this.speechOwner.apply(persisted);
      appliedPaths.push(
        ...SPEECH_PERSISTED_PATHS.filter((owner) =>
          changedSinceLastApply.some((path) => pathBelongsTo(path, owner)),
        ),
      );
    }

    return {
      appliedPaths: [...appliedPaths].sort(),
      restartRequiredPaths,
      overrideControlledPaths,
    };
  }

  private applyReplacement(
    next: MutableDaemonConfig,
    changeDetails: DaemonConfigChangeDetails,
  ): void {
    const changedFieldPaths = Array.from(this.fieldChangeHandlers.keys()).filter((path) => {
      return !isEqualValue(getValueAtPath(this.current, path), getValueAtPath(next, path));
    });
    if (isEqualValue(this.current, next) && changeDetails.removedProviders.length === 0) return;

    const previous = this.current;
    const appliedFieldChanges: AppliedFieldChange[] = [];
    const applyRollbacks: ConfigApplyRollback[] = [];
    this.current = next;
    try {
      for (const path of changedFieldPaths) {
        const handlers = this.fieldChangeHandlers.get(path);
        if (!handlers) {
          continue;
        }
        const value = getValueAtPath(next, path);
        const previousValue = getValueAtPath(previous, path);
        for (const handler of handlers) {
          appliedFieldChanges.push({ handler, previousValue });
          handler(value);
        }
      }
      for (const listener of this.applyListeners) {
        applyRollbacks.push(listener(next, previous, changeDetails));
      }
    } catch (error) {
      this.current = previous;
      const rollbackErrors: unknown[] = [];
      for (const rollback of applyRollbacks.toReversed()) {
        try {
          rollback();
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      for (const change of appliedFieldChanges.toReversed()) {
        try {
          change.handler(change.previousValue);
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      if (rollbackErrors.length > 0) {
        const rollbackFailure = new Error(
          "Daemon config apply failed and one or more live owners could not roll back",
          { cause: error },
        );
        Object.assign(rollbackFailure, { rollbackErrors });
        throw rollbackFailure;
      }
      throw error;
    }

    for (const listener of this.changeListeners) {
      try {
        listener(next, changeDetails);
      } catch (error) {
        this.logger?.info({ error }, "Daemon config change notification failed");
      }
    }
  }

  public onFieldChange(path: string, handler: FieldChangeHandler): () => void {
    const handlers = this.fieldChangeHandlers.get(path) ?? new Set<FieldChangeHandler>();
    handlers.add(handler);
    this.fieldChangeHandlers.set(path, handlers);

    return () => {
      const currentHandlers = this.fieldChangeHandlers.get(path);
      if (!currentHandlers) {
        return;
      }
      currentHandlers.delete(handler);
      if (currentHandlers.size === 0) {
        this.fieldChangeHandlers.delete(path);
      }
    };
  }

  public onChange(listener: ConfigListener): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  public onApply(listener: ConfigApplyListener): () => void {
    // A live owner must either throw before changing its state or return a
    // rollback that restores the previous config. Notifications belong in
    // onChange so they run only after every live owner commits.
    this.applyListeners.add(listener);
    return () => {
      this.applyListeners.delete(listener);
    };
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutations.then(operation);
    this.mutations = result.catch(() => {});
    return result;
  }

  public readServicePorts(): Promise<NonNullable<PersistedConfig["worktrees"]>["servicePorts"]> {
    return this.enqueue(
      async () =>
        (await loadPersistedConfigAsync(this.pimiHome, this.logger)).worktrees?.servicePorts,
    );
  }

  private async persistConfig(
    patch: Omit<SupportedMutableConfigPatch, "removeProviders">,
    removeProviders: readonly string[],
  ): Promise<{ previous: PersistedConfig; knownNext: PersistedConfig }> {
    const persisted = await loadPersistedConfigAsync(this.pimiHome, this.logger);
    const merge = (source: PersistedConfig) =>
      mergeMutablePatchIntoPersistedConfig({
        persisted: source,
        patch,
        removeProviders,
        persistRelayEnabled: this.relayEnabledMutable,
      });
    const nextPersisted = merge(persisted);
    const knownNext = merge(this.lastKnownPersisted);
    await savePersistedConfigAsync(this.pimiHome, nextPersisted, this.logger);
    return { previous: persisted, knownNext };
  }
}

function mergeMutablePatchIntoPersistedConfig(params: {
  persisted: PersistedConfig;
  patch: Omit<SupportedMutableConfigPatch, "removeProviders">;
  removeProviders: readonly string[];
  persistRelayEnabled: boolean;
}): PersistedConfig {
  const { persisted, patch, removeProviders, persistRelayEnabled } = params;
  const daemon = mergeMutableDaemonPatch(persisted.daemon, patch, persistRelayEnabled);
  const agents = mergeMutableAgentPatch(persisted.agents, patch, removeProviders);
  const withSpeech = patch.features
    ? mergeSpeechSettingsPatch(persisted, patch.features)
    : persisted;
  return {
    ...withSpeech,
    ...(patch.pluginsEnabled !== undefined ? { pluginsEnabled: patch.pluginsEnabled } : {}),
    ...(patch.plugins !== undefined ? { plugins: patch.plugins } : {}),
    ...(patch.log?.network !== undefined
      ? { log: { ...persisted.log, network: { ...persisted.log?.network, ...patch.log.network } } }
      : {}),
    ...(daemon ? { daemon } : { daemon: undefined }),
    ...(agents ? { agents } : { agents: undefined }),
  } as PersistedConfig;
}

function mergeMutableAgentPatch(
  persistedAgents: PersistedConfig["agents"],
  patch: Omit<SupportedMutableConfigPatch, "removeProviders">,
  removeProviders: readonly string[],
): PersistedConfig["agents"] {
  if (
    patch.providers === undefined &&
    patch.replaceProviders === undefined &&
    patch.metadataGeneration === undefined &&
    patch.skills === undefined &&
    !hasRestartRecoveryPatch(patch) &&
    patch.idleRuntimeCleanup === undefined &&
    removeProviders.length === 0
  ) {
    return persistedAgents;
  }

  const next = { ...persistedAgents } as Record<string, unknown>;
  const persistedProviderOverrides = omitProvidersFromOverrides(
    persistedAgents?.providers as Record<string, ProviderOverride> | undefined,
    removeProviders,
  );
  const providerOverrides = applyMutableProviderConfigToOverrides(
    persistedProviderOverrides,
    patch.providers,
  );
  if (patch.replaceProviders) {
    next["providers"] = { ...providerOverrides, ...patch.replaceProviders };
  } else if (providerOverrides) next["providers"] = providerOverrides;
  else delete next["providers"];

  const metadata = mergeMetadataGenerationPatch(
    persistedAgents,
    patch.metadataGeneration,
    removeProviders,
  );
  if (metadata) next["metadataGeneration"] = metadata;

  if (patch.skills?.selection !== undefined) {
    next["skills"] = { selection: patch.skills.selection };
  }

  Object.assign(next, restartRecoveryPatch(patch));
  if (patch.idleRuntimeCleanup !== undefined) {
    next["idleRuntimeCleanup"] = patch.idleRuntimeCleanup;
  }

  return Object.keys(next).length > 0 ? (next as PersistedConfig["agents"]) : undefined;
}

function mergeMetadataGenerationPatch(
  agents: PersistedConfig["agents"],
  patch: SupportedMutableConfigPatch["metadataGeneration"],
  removeProviders: readonly string[],
) {
  const metadata = agents?.metadataGeneration;
  if (!patch && ((!metadata?.providers && !metadata?.features) || removeProviders.length === 0)) {
    return undefined;
  }
  const next = applyMetadataGenerationPatch(metadata, patch ?? {});
  return omitMetadataGenerationProvidersFromConfig({ metadataGeneration: next }, removeProviders)
    .metadataGeneration;
}

function applyMetadataGenerationPatch(
  current: object | undefined,
  patch: NonNullable<SupportedMutableConfigPatch["metadataGeneration"]>,
): Record<string, unknown> {
  const { features: featuresPatch, ...restPatch } = patch;
  const currentRecord: Record<string, unknown> = { ...current };
  const next: Record<string, unknown> = deepMerge(currentRecord, restPatch);
  if (featuresPatch) {
    // Each override is replaced whole, so a model without a thinking level drops the old one.
    const features: Record<string, unknown> = isRecord(currentRecord["features"])
      ? { ...currentRecord["features"] }
      : {};
    for (const [feature, entry] of Object.entries(featuresPatch)) {
      if (entry === undefined) continue;
      if (entry === null) delete features[feature];
      else features[feature] = entry;
    }
    if (Object.keys(features).length > 0) next["features"] = features;
    else delete next["features"];
  }
  return next;
}

function mergeMutableDaemonPatch(
  persistedDaemon: PersistedConfig["daemon"],
  patch: Omit<SupportedMutableConfigPatch, "removeProviders">,
  persistRelayEnabled: boolean,
): PersistedConfig["daemon"] {
  const next = { ...persistedDaemon } as NonNullable<PersistedConfig["daemon"]>;
  if (persistRelayEnabled && patch.relay?.enabled !== undefined) {
    next.relay = { ...next.relay, enabled: patch.relay.enabled };
  }
  if (patch.mcp?.injectIntoAgents !== undefined) {
    next.mcp = { ...next.mcp, injectIntoAgents: patch.mcp.injectIntoAgents };
  }
  if (patch.usage) next.usage = patch.usage;
  if (patch.browserTools?.enabled !== undefined) {
    next.browserTools = { ...next.browserTools, enabled: patch.browserTools.enabled };
  }
  if (patch.vault) next.vault = { ...next.vault, ...patch.vault };
  if (patch.autoArchiveAfterMerge !== undefined) {
    next.autoArchiveAfterMerge = patch.autoArchiveAfterMerge;
  }
  if (patch.enableTerminalAgentHooks !== undefined) {
    next.enableTerminalAgentHooks = patch.enableTerminalAgentHooks;
  }
  Object.assign(next, pickPolicyPatch(patch));
  if (patch.appendSystemPrompt !== undefined) next.appendSystemPrompt = patch.appendSystemPrompt;
  if (patch.terminalProfiles !== undefined) next.terminalProfiles = patch.terminalProfiles;
  if (patch.editorLanguageServers !== undefined) {
    next.editorLanguageServers = patch.editorLanguageServers;
  }
  if (patch.agentProfiles !== undefined) next.agentProfiles = patch.agentProfiles;
  if (patch.agentProfilesRemovedBuiltins !== undefined) {
    next.agentProfilesRemovedBuiltins = patch.agentProfilesRemovedBuiltins;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function hasRestartRecoveryPatch(patch: SupportedMutableConfigPatch) {
  return patch.resumeOnStartup !== undefined || patch.resumePrompt !== undefined;
}
function restartRecoveryPatch(patch: SupportedMutableConfigPatch) {
  return {
    ...(patch.resumeOnStartup !== undefined ? { resumeOnStartup: patch.resumeOnStartup } : {}),
    ...(patch.resumePrompt !== undefined ? { resumePrompt: patch.resumePrompt } : {}),
  };
}
