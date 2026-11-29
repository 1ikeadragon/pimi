import {
  filterSelectableAgentModels,
  type AgentModelDefinition,
  type AgentProvider,
  type ProviderSnapshotEntry,
} from "./agent-sdk-types.js";
import type { StructuredGenerationProvider } from "./agent-response-loop.js";
import type { ProviderSnapshotManager } from "./provider-snapshot-manager.js";

import type { PimiModelFeature } from "@pimi/protocol/messages";

export type { PimiModelFeature };

export interface PimiModelChoice {
  provider: string;
  model?: string;
  thinkingOptionId?: string;
}

export interface StructuredGenerationDaemonConfig {
  metadataGeneration?: {
    autoNaming?: boolean;
    actionItems?: boolean;
    promptSuggestions?: boolean;
    providers?: PimiModelChoice[];
    features?: Partial<Record<PimiModelFeature, PimiModelChoice>>;
  };
}

/**
 * The user picked a specific model for a Pimi feature and it cannot run. There is no fallback
 * to another model; callers surface this to the user.
 */
export class PimiModelUnavailableError extends Error {
  readonly feature: PimiModelFeature;
  readonly provider: string;
  readonly model: string | undefined;
  readonly reason: string;

  constructor(input: {
    feature: PimiModelFeature;
    provider: string;
    model?: string | undefined;
    reason: string;
  }) {
    const label = input.model ? `${input.provider} / ${input.model}` : input.provider;
    super(
      `Pimi model for ${input.feature} is set to ${label}, which isn't available: ${input.reason}`,
    );
    this.name = "PimiModelUnavailableError";
    this.feature = input.feature;
    this.provider = input.provider;
    this.model = input.model;
    this.reason = input.reason;
  }
}

/**
 * For a provider that declares no small model (`isSmall`): names of small models it may list.
 * Claude Code and OpenCode declare theirs; Codex, Copilot, Pi and ACP agents expose no such fact.
 */
const SMALL_MODEL_NAME_FRAGMENTS: readonly string[] = ["haiku", "gpt-6-luna", "gpt-5.4-mini"];

export interface ResolveStructuredGenerationProvidersOptions {
  feature: PimiModelFeature;
  cwd: string;
  providerSnapshotManager: Pick<ProviderSnapshotManager, "listProviders">;
  daemonConfig?: StructuredGenerationDaemonConfig | null;
  currentSelection?: {
    provider?: AgentProvider | null;
    model?: string | null;
    thinkingOptionId?: string | null;
  };
}

export interface ResolvedPimiModels {
  providers: StructuredGenerationProvider[];
  /** The user chose these models (a per-feature override or Manual), so none may be swapped in. */
  pinned: boolean;
}

/**
 * Resolution order for a Pimi feature:
 * 1. A per-feature override: exactly that model, or PimiModelUnavailableError.
 * 2. A non-empty configured list (Manual): only those models, in order.
 * 3. Automatic: each provider's small model, then the current selection.
 */
export async function resolvePimiModel(
  options: ResolveStructuredGenerationProvidersOptions,
): Promise<ResolvedPimiModels> {
  const override = options.daemonConfig?.metadataGeneration?.features?.[options.feature];
  if (override) {
    return { providers: [await resolveFeatureOverride(options, override)], pinned: true };
  }
  const configuredProviders = readConfiguredProviders(options.daemonConfig);
  const providers = await resolveStructuredGenerationProviders(options);
  const pinned = configuredProviders.length > 0;
  // Titles, branch names and commit text need no reasoning, so an automatic pick runs at the
  // model's lowest effort instead of the chat's. A model the user listed keeps their setting.
  return { providers: pinned ? providers : await withLowestEffort(options, providers), pinned };
}

/**
 * COMPAT(opencode 2.2.6 SessionContext.selectTitle): OpenCode titles a session with its small model,
 * else the session's own model. Pimi follows that policy for OpenCode chats only; every other
 * provider without a small model gets none.
 */
const FALLS_BACK_TO_CHAT_MODEL: ReadonlySet<AgentProvider> = new Set(["opencode"]);

/**
 * For a feature that reads a chat's text: the text stays on the chat's own provider. A per-feature
 * override is used as is (the user chose where the text goes). Otherwise the provider's models from
 * the Manual list, else its small model at the lowest effort, else (OpenCode only) the chat's own
 * model at the lowest effort. Null otherwise.
 */
export async function resolveChatProviderPimiModel(
  options: Omit<ResolveStructuredGenerationProvidersOptions, "currentSelection"> & {
    provider: AgentProvider;
    chatModel?: string | null;
  },
): Promise<ResolvedPimiModels | null> {
  const override = options.daemonConfig?.metadataGeneration?.features?.[options.feature];
  if (override) {
    return { providers: [await resolveFeatureOverride(options, override)], pinned: true };
  }
  const entries = await options.providerSnapshotManager.listProviders({
    cwd: options.cwd,
    wait: true,
  });
  const entry = entries.find((item) => item.provider === options.provider && item.enabled);
  if (!entry) return null;
  const configured = configuredForProvider(options.daemonConfig, entry);
  if (configured.length > 0) return { providers: dedupeProviders(configured), pinned: true };
  const small = resolveSmallModel(entry)?.candidate;
  const chatModel = FALLS_BACK_TO_CHAT_MODEL.has(entry.provider) ? options.chatModel?.trim() : "";
  const candidate = small ?? (chatModel ? { provider: entry.provider, model: chatModel } : null);
  return candidate
    ? { providers: await withLowestEffort(options, [candidate]), pinned: false }
    : null;
}

function configuredForProvider(
  daemonConfig: ResolveStructuredGenerationProvidersOptions["daemonConfig"],
  entry: ProviderSnapshotEntry,
): StructuredGenerationProvider[] {
  const entriesByProvider = new Map([[entry.provider, entry]]);
  return readConfiguredProviders(daemonConfig).flatMap((candidate) => {
    if (candidate.provider.trim() !== entry.provider) return [];
    const resolved = resolveConfiguredCandidate(candidate, [entry], entriesByProvider);
    return resolved ? [resolved] : [];
  });
}

/**
 * The ready providers whose chats get no model from resolveChatProviderPimiModel when no chat model
 * is passed: no per-feature override, none of their models in the Manual list, no small model.
 */
export async function listProvidersWithoutSmallModel(
  options: Pick<
    ResolveStructuredGenerationProvidersOptions,
    "feature" | "providerSnapshotManager" | "daemonConfig"
  >,
): Promise<AgentProvider[]> {
  if (options.daemonConfig?.metadataGeneration?.features?.[options.feature]) return [];
  const entries = await options.providerSnapshotManager.listProviders({ wait: true });
  return entries
    .filter(
      (entry) =>
        entry.enabled &&
        entry.status === "ready" &&
        configuredForProvider(options.daemonConfig, entry).length === 0 &&
        !resolveSmallModel(entry),
    )
    .map((entry) => entry.provider);
}

const LOWEST_EFFORT_IDS = ["none", "off", "minimal", "low"];

async function withLowestEffort(
  options: ResolveStructuredGenerationProvidersOptions,
  providers: StructuredGenerationProvider[],
): Promise<StructuredGenerationProvider[]> {
  const entries = await options.providerSnapshotManager.listProviders({
    cwd: options.cwd,
    wait: true,
  });
  return providers.map((candidate) => {
    const entry = entries.find((item) => item.provider === candidate.provider);
    const models = entry?.models ?? [];
    const model = candidate.model
      ? models.find((item) => item.id === candidate.model)
      : selectDefaultModel(models);
    const ids = model?.thinkingOptions?.map((option) => option.id) ?? [];
    const lowest = LOWEST_EFFORT_IDS.find((id) => ids.includes(id)) ?? ids[0];
    const { thinkingOptionId: _chat, ...rest } = candidate;
    return lowest ? { ...rest, thinkingOptionId: lowest } : rest;
  });
}

async function resolveFeatureOverride(
  options: ResolveStructuredGenerationProvidersOptions,
  override: PimiModelChoice,
): Promise<StructuredGenerationProvider> {
  const unavailable = (reason: string) =>
    new PimiModelUnavailableError({
      feature: options.feature,
      provider: override.provider,
      model: override.model,
      reason,
    });
  const entries = await options.providerSnapshotManager.listProviders({
    cwd: options.cwd,
    wait: true,
  });
  const entry = entries.find((candidate) => candidate.provider === override.provider);
  if (!entry || !entry.enabled) {
    throw unavailable("the provider is disabled or not installed");
  }
  const models = entry.models ?? [];
  if (override.model && models.length > 0 && !models.some((model) => model.id === override.model)) {
    throw unavailable("the provider no longer offers that model");
  }
  const entriesByProvider = new Map([[entry.provider, entry]]);
  const resolved = resolveConfiguredCandidate(override, [entry], entriesByProvider);
  if (!resolved) {
    throw unavailable("the provider is disabled or not installed");
  }
  return resolved;
}

/**
 * A non-empty configured list means Manual: only those models are tried, in order.
 * An empty list means Automatic: each provider's small model, then the current selection.
 */
async function resolveStructuredGenerationProviders(
  options: ResolveStructuredGenerationProvidersOptions,
): Promise<StructuredGenerationProvider[]> {
  const configuredProviders = readConfiguredProviders(options.daemonConfig);
  const providerEntries = await options.providerSnapshotManager.listProviders({
    cwd: options.cwd,
    wait: true,
  });
  const enabledEntries = providerEntries.filter((entry) => entry.enabled);
  const modelEntries = enabledEntries.filter((entry) => (entry.models?.length ?? 0) > 0);
  const entriesByProvider = new Map(enabledEntries.map((entry) => [entry.provider, entry]));
  const providers: StructuredGenerationProvider[] = [];

  if (configuredProviders.length > 0) {
    for (const configured of configuredProviders) {
      const resolvedConfigured = resolveConfiguredCandidate(
        configured,
        modelEntries,
        entriesByProvider,
      );
      if (resolvedConfigured) {
        providers.push(resolvedConfigured);
      }
    }
    return dedupeProviders(providers);
  }

  // Haiku first, as before providers declared their small model; then by name family, then by
  // provider id, so the order never depends on the provider registry.
  const smalls = modelEntries.flatMap((entry) => resolveSmallModel(entry) ?? []);
  smalls.sort(
    (a, b) => a.rank - b.rank || a.candidate.provider.localeCompare(b.candidate.provider),
  );
  providers.push(...smalls.map((small) => small.candidate));

  const currentSelection = resolveCurrentSelection(
    options.currentSelection,
    modelEntries,
    entriesByProvider,
  );
  if (currentSelection) {
    providers.push(currentSelection);
  }

  return dedupeProviders(providers);
}

function resolveCurrentSelection(
  selection: ResolveStructuredGenerationProvidersOptions["currentSelection"],
  readyEntries: readonly ProviderSnapshotEntry[],
  entriesByProvider: ReadonlyMap<AgentProvider, ProviderSnapshotEntry>,
): StructuredGenerationProvider | null {
  if (!selection) {
    return null;
  }

  const provider = selection.provider?.trim();
  if (!provider) {
    return null;
  }

  const normalized = resolveConfiguredCandidate(
    {
      provider,
      ...(selection.model ? { model: selection.model } : {}),
      ...(selection.thinkingOptionId ? { thinkingOptionId: selection.thinkingOptionId } : {}),
    },
    readyEntries,
    entriesByProvider,
  );
  if (normalized) {
    return normalized;
  }

  const explicitModel = selection.model?.trim();
  if (explicitModel) {
    return {
      provider,
      model: explicitModel,
      ...(selection.thinkingOptionId ? { thinkingOptionId: selection.thinkingOptionId } : {}),
    };
  }

  const model = selectDefaultModel(entriesByProvider.get(provider)?.models ?? []);
  if (!model) {
    return { provider };
  }

  const thinkingOptionId = resolveThinkingOptionId(model, selection.thinkingOptionId);
  return {
    provider,
    model: model.id,
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
  };
}

function resolveConfiguredCandidate(
  candidate: { provider: string; model?: string; thinkingOptionId?: string },
  readyEntries: readonly ProviderSnapshotEntry[],
  entriesByProvider: ReadonlyMap<AgentProvider, ProviderSnapshotEntry>,
): StructuredGenerationProvider | null {
  const provider = candidate.provider.trim();
  if (!provider) {
    return null;
  }

  const topLevelEntry = entriesByProvider.get(provider);
  const configuredModel = candidate.model?.trim();
  if (topLevelEntry) {
    if (configuredModel) {
      return {
        provider,
        model: configuredModel,
        ...(candidate.thinkingOptionId ? { thinkingOptionId: candidate.thinkingOptionId } : {}),
      };
    }

    const model = selectDefaultModel(topLevelEntry.models ?? []);
    const thinkingOptionId = resolveThinkingOptionId(model, candidate.thinkingOptionId);
    return {
      provider,
      ...(model ? { model: model.id } : {}),
      ...(thinkingOptionId ? { thinkingOptionId } : {}),
    };
  }

  if (!configuredModel) {
    return {
      provider,
      ...(candidate.thinkingOptionId ? { thinkingOptionId: candidate.thinkingOptionId } : {}),
    };
  }

  const nestedMatch = resolveNestedProviderModel(provider, configuredModel, readyEntries);
  if (!nestedMatch) {
    return {
      provider,
      model: configuredModel,
      ...(candidate.thinkingOptionId ? { thinkingOptionId: candidate.thinkingOptionId } : {}),
    };
  }

  const thinkingOptionId = resolveThinkingOptionId(nestedMatch.model, candidate.thinkingOptionId);
  return {
    provider: nestedMatch.provider,
    model: nestedMatch.model.id,
    ...(thinkingOptionId ? { thinkingOptionId } : {}),
  };
}

function resolveNestedProviderModel(
  providerId: string,
  modelId: string,
  entries: readonly ProviderSnapshotEntry[],
): { provider: AgentProvider; model: AgentModelDefinition } | null {
  const normalizedProviderId = providerId.trim().toLowerCase();
  const normalizedModelId = modelId.trim().toLowerCase();

  for (const entry of entries) {
    for (const model of entry.models ?? []) {
      const modelProviderId = readModelMetadataString(model, "providerId")?.toLowerCase();
      const nestedModelId = readModelMetadataString(model, "modelId")?.toLowerCase();
      if (modelProviderId !== normalizedProviderId) {
        continue;
      }
      if (
        normalizedModelId === model.id.toLowerCase() ||
        normalizedModelId === nestedModelId ||
        model.id.toLowerCase() === `${normalizedProviderId}/${normalizedModelId}`
      ) {
        return { provider: entry.provider, model };
      }
    }
  }

  return null;
}

/**
 * The model the provider declares small, else, for a provider that declares none, a name match.
 * `rank` is the index of the name fragment the model matches (fragment count when none).
 */
function resolveSmallModel(
  entry: ProviderSnapshotEntry,
): { candidate: StructuredGenerationProvider; rank: number } | null {
  const models = filterSelectableAgentModels(entry.models);
  const rankOf = (model: AgentModelDefinition) => {
    const names = [model.id, model.label].map((value) => value.toLowerCase());
    const index = SMALL_MODEL_NAME_FRAGMENTS.findIndex((fragment) =>
      names.some((name) => name.includes(fragment)),
    );
    return index === -1 ? SMALL_MODEL_NAME_FRAGMENTS.length : index;
  };
  const model =
    models.find((candidate) => candidate.isSmall) ??
    models
      .filter((candidate) => rankOf(candidate) < SMALL_MODEL_NAME_FRAGMENTS.length)
      .sort((a, b) => rankOf(a) - rankOf(b))[0];
  if (!model) return null;
  return { candidate: { provider: entry.provider, model: model.id }, rank: rankOf(model) };
}

function readConfiguredProviders(
  daemonConfig: ResolveStructuredGenerationProvidersOptions["daemonConfig"],
): Array<{ provider: string; model?: string; thinkingOptionId?: string }> {
  const metadataGeneration = daemonConfig?.metadataGeneration;
  if (!metadataGeneration || typeof metadataGeneration !== "object") {
    return [];
  }
  const providers = "providers" in metadataGeneration ? metadataGeneration.providers : undefined;
  return Array.isArray(providers) ? providers : [];
}

function selectDefaultModel(models: readonly AgentModelDefinition[]): AgentModelDefinition | null {
  return models.find((model) => model.isDefault) ?? models[0] ?? null;
}

function resolveThinkingOptionId(
  model: AgentModelDefinition | null | undefined,
  preferredThinkingOptionId: string | null | undefined,
): string | undefined {
  if (!model) {
    return undefined;
  }
  if (
    preferredThinkingOptionId &&
    model.thinkingOptions?.some((option) => option.id === preferredThinkingOptionId)
  ) {
    return preferredThinkingOptionId;
  }
  return model.defaultThinkingOptionId;
}

function dedupeProviders(
  providers: readonly StructuredGenerationProvider[],
): StructuredGenerationProvider[] {
  const seen = new Set<string>();
  const deduped: StructuredGenerationProvider[] = [];

  for (const provider of providers) {
    const key = [provider.provider, provider.model ?? "", provider.thinkingOptionId ?? ""].join(
      "\0",
    );
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(provider);
  }

  return deduped;
}

function readModelMetadataString(model: AgentModelDefinition, key: string): string | undefined {
  const value = model.metadata?.[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
