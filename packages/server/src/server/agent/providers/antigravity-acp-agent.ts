import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import type { Logger } from "pino";

import type { AgentCapabilityFlags, AgentMode, AgentModelDefinition } from "../agent-sdk-types.js";
import { probeHarnessInstallation } from "../harness-updates.js";
import {
  checkProviderLaunchAvailable,
  resolveProviderLaunch,
  type ProviderRuntimeSettings,
} from "../provider-launch-config.js";
import {
  ACPAgentClient,
  deriveSelectorOptions,
  findSelectConfigOption,
  type ACPCatalogModelResolverContext,
  type ACPProviderModeWriteResult,
  type ACPProviderModeWriterContext,
  type SessionStateResponse,
} from "./acp-agent.js";
import {
  buildBinaryDiagnosticRows,
  buildCommandResolutionDiagnosticRows,
  formatProviderDiagnostic,
  formatProviderDiagnosticError,
  toDiagnosticErrorMessage,
} from "./diagnostic-utils.js";

const ANTIGRAVITY_CAPABILITIES: AgentCapabilityFlags = {
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsSessionListing: true,
  supportsDynamicModes: true,
  supportsMcpServers: true,
  supportsReasoningStream: true,
  supportsToolInvocations: true,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
};

export const ANTIGRAVITY_PLAN_MODE_ID = "plan";
export const ANTIGRAVITY_DEFAULT_MODE_ID = "default";
export const ANTIGRAVITY_ACCEPT_EDITS_MODE_ID = "accept-edits";
export const ANTIGRAVITY_AUTO_MODE_ID = "auto";
export const ANTIGRAVITY_FULL_ACCESS_MODE_ID = "full-access";

const ANTIGRAVITY_INITIAL_COMMANDS_WAIT_TIMEOUT_MS = 5_000;

type SelectConfigOption = Extract<SessionConfigOption, { type: "select" }>;

export const ANTIGRAVITY_MODES: AgentMode[] = [
  {
    id: ANTIGRAVITY_PLAN_MODE_ID,
    label: "Plan",
    description: "Plan carefully before executing a task.",
  },
  {
    id: ANTIGRAVITY_DEFAULT_MODE_ID,
    label: "Default",
    description: "Ask before edits and commands, per your permission settings.",
  },
  {
    id: ANTIGRAVITY_ACCEPT_EDITS_MODE_ID,
    label: "Accept edits",
    description: "Approve file edits in the workspace without asking.",
  },
  {
    id: ANTIGRAVITY_AUTO_MODE_ID,
    label: "Auto",
    description: "Approve edits and safe commands; ask before irreversible actions.",
  },
  {
    id: ANTIGRAVITY_FULL_ACCESS_MODE_ID,
    label: "Full access",
    description: "Automatically approves all Antigravity tool and command permission requests.",
  },
];

interface AntigravityACPAgentClientOptions {
  logger: Logger;
  runtimeSettings?: ProviderRuntimeSettings;
}

function flattenModeOptions(
  options: SelectConfigOption["options"],
): Array<{ value: string; name: string; description?: string | null }> {
  const flattened: Array<{ value: string; name: string; description?: string | null }> = [];
  for (const option of options) {
    if ("value" in option) {
      flattened.push(option);
      continue;
    }
    flattened.push(...option.options);
  }
  return flattened;
}

/**
 * Antigravity ACP emits both legacy flat suffixed `models.availableModels` (e.g.
 * `gemini-4-neon-high`) and clean base `configOptions` (`category: "model"` +
 * `category: "thought_level"`). Dropping the legacy flat `models` list when
 * `configOptions` exposes `category: "model"` lets Pimi present clean models
 * paired with each model's real thinking/effort levels.
 */
export function transformAntigravitySessionResponse(
  response: SessionStateResponse,
): SessionStateResponse {
  const hasModelConfigOption = Boolean(
    findSelectConfigOption({ configOptions: response.configOptions, category: "model" }),
  );
  const nextModes = response.modes
    ? {
        ...response.modes,
        availableModes: [
          ...(response.modes.availableModes ?? []).filter(
            (mode) => mode.id !== ANTIGRAVITY_FULL_ACCESS_MODE_ID,
          ),
          {
            id: ANTIGRAVITY_FULL_ACCESS_MODE_ID,
            name: "Full access",
            description:
              "Automatically approves all Antigravity tool and command permission requests.",
          },
        ],
      }
    : response.modes;

  return {
    ...response,
    ...(hasModelConfigOption ? { models: null } : {}),
    modes: nextModes,
  };
}

export function transformAntigravityConfigOptions(
  configOptions: SessionConfigOption[],
): SessionConfigOption[] {
  return configOptions.map((option) => {
    if (option.type !== "select" || option.category !== "mode") {
      return option;
    }
    const choices = flattenModeOptions(option.options).filter(
      (choice) => choice.value !== ANTIGRAVITY_FULL_ACCESS_MODE_ID,
    );
    choices.push({
      value: ANTIGRAVITY_FULL_ACCESS_MODE_ID,
      name: "Full access",
      description: "Automatically approves all Antigravity tool and command permission requests.",
    });
    return {
      ...option,
      options: choices,
    };
  });
}

/**
 * Probes each base model's `thought_level` options via `setSessionConfigOption`
 * (Gemini 4 models expose low/medium/high/xhigh, Claude 5.5 exposes low/medium/high,
 * orchestrators expose none) and restores the original default model afterwards.
 */
export async function resolveAntigravityCatalogModels({
  connection,
  sessionId,
  models,
  configOptions,
  runRequest,
  transformConfigOptions,
  logger,
  provider,
}: ACPCatalogModelResolverContext): Promise<AgentModelDefinition[]> {
  if (models.length <= 1) {
    return models;
  }
  const modelOption = findSelectConfigOption({ configOptions, category: "model" });
  if (!modelOption) {
    return models;
  }

  const defaultModelId = models.find((model) => model.isDefault)?.id ?? modelOption.currentValue;
  const resolved: AgentModelDefinition[] = [];

  for (const model of models) {
    if (connection.signal?.aborted) {
      throw new Error(`${provider} ACP connection closed during catalog probe`);
    }
    if (model.id === defaultModelId) {
      resolved.push(model);
      continue;
    }
    try {
      const response = await runRequest(() =>
        connection.setSessionConfigOption({
          sessionId,
          configId: modelOption.id,
          value: model.id,
        }),
      );
      const modelConfigOptions = transformConfigOptions(response.configOptions ?? []);
      const thinkingOptions = deriveSelectorOptions(modelConfigOptions, "thought_level");
      resolved.push({
        ...model,
        thinkingOptions: thinkingOptions.length > 0 ? thinkingOptions : undefined,
        defaultThinkingOptionId:
          thinkingOptions.find((option) => option.isDefault)?.id ?? undefined,
      });
    } catch (error) {
      if (connection.signal?.aborted) {
        throw error;
      }
      logger.warn(
        { modelId: model.id, error: toDiagnosticErrorMessage(error) },
        `${provider} catalog probe could not resolve thinking options for model "${model.id}"; omitting thinking options`,
      );
      resolved.push({
        ...model,
        thinkingOptions: undefined,
        defaultThinkingOptionId: undefined,
      });
    }
  }

  if (defaultModelId && !connection.signal?.aborted) {
    await runRequest(() =>
      connection.setSessionConfigOption({
        sessionId,
        configId: modelOption.id,
        value: defaultModelId,
      }),
    ).catch(() => undefined);
  }

  return resolved;
}

export async function writeAntigravityProviderMode(
  context: ACPProviderModeWriterContext,
): Promise<ACPProviderModeWriteResult> {
  if (context.requestedModeId !== ANTIGRAVITY_FULL_ACCESS_MODE_ID) {
    return { handled: false };
  }
  await context.connection.setSessionMode({
    sessionId: context.sessionId,
    modeId: ANTIGRAVITY_AUTO_MODE_ID,
  });
  return {
    handled: true,
    currentModeId: ANTIGRAVITY_FULL_ACCESS_MODE_ID,
  };
}

export class AntigravityACPAgentClient extends ACPAgentClient {
  constructor(options: AntigravityACPAgentClientOptions) {
    super({
      provider: "antigravity",
      logger: options.logger,
      runtimeSettings: options.runtimeSettings,
      defaultCommand: ["agy", "acp", "--stdio"],
      defaultModes: ANTIGRAVITY_MODES,
      sessionResponseTransformer: transformAntigravitySessionResponse,
      configOptionsTransformer: transformAntigravityConfigOptions,
      catalogModelResolver: resolveAntigravityCatalogModels,
      providerModeWriter: writeAntigravityProviderMode,
      autoAcceptModeId: ANTIGRAVITY_FULL_ACCESS_MODE_ID,
      autoAcceptBackingModeId: ANTIGRAVITY_AUTO_MODE_ID,
      waitForInitialCommands: true,
      initialCommandsWaitTimeoutMs: ANTIGRAVITY_INITIAL_COMMANDS_WAIT_TIMEOUT_MS,
      capabilities: ANTIGRAVITY_CAPABILITIES,
    });
  }

  async getHarnessInstallation() {
    return probeHarnessInstallation("antigravity", this.runtimeSettings, "agy");
  }

  async getDiagnostic(): Promise<{ diagnostic: string }> {
    try {
      const launch = await resolveProviderLaunch({
        commandConfig: this.runtimeSettings?.command,
        defaultBinary: "agy",
      });
      const availability = await checkProviderLaunchAvailable(launch);

      return {
        diagnostic: formatProviderDiagnostic("Antigravity", [
          ...(await buildCommandResolutionDiagnosticRows(launch, {
            knownBinaryNames: ["agy"],
          })),
          ...(await buildBinaryDiagnosticRows(launch, availability)),
        ]),
      };
    } catch (error) {
      return {
        diagnostic: formatProviderDiagnosticError("Antigravity", error),
      };
    }
  }
}
