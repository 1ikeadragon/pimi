import { OpenCode } from "@opencode/client";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Logger } from "pino";
import type { ProviderRuntimeSettings } from "../../../provider-launch-config.js";
import type { OpenCodeBridge } from "../bridge.js";
import { resolveOpenCodeHomeDir } from "../paths.js";
import { openCodeConfigDirectory, provisionLocalBridge } from "./bridge-provisioning.js";
import { createGuardedFetch } from "./guarded-fetch.js";
import { awaitPimiPlugin, OpenCodeLocationReadyTimeoutError } from "./readiness.js";
import {
  compatibleVersion,
  isLocalOpenCodeHost,
  type OpenCodeServiceSelection,
} from "./service-selection.js";
import type { V2Api } from "./api.js";

interface SharedServiceOptions {
  logger: Logger;
  settings?: ProviderRuntimeSettings;
  bridge?: OpenCodeBridge;
}

export interface SharedService {
  client: V2Api;
  exited: Promise<Error>;
  stop(): Promise<void>;
  /** The server stopped answering: end every lease so sessions select a server again. */
  unreachable(error: Error): void;
  bindSession(sessionId: string, cwd: string): Promise<void>;
  unbindSession(sessionId: string, cwd: string): Promise<void>;
  refreshLocation(cwd: string, signal?: AbortSignal): Promise<void>;
}

export async function connectSharedService(
  selection: Extract<OpenCodeServiceSelection, { kind: "explicit" | "discovered" }>,
  options: SharedServiceOptions,
): Promise<SharedService> {
  const server = selection.server;
  const { logger } = options;
  const lifetime = new AbortController();
  const closed = new Error(`OpenCode external server connection closed (${server.url})`);
  let resolveExited!: (error: Error) => void;
  const exited = new Promise<Error>((resolve) => {
    resolveExited = resolve;
  });
  const authorization = server.password
    ? `Basic ${Buffer.from(`opencode:${server.password}`).toString("base64")}`
    : undefined;
  const client = OpenCode.make({
    baseUrl: server.url,
    ...(authorization ? { headers: { Authorization: authorization } } : {}),
    fetch: createGuardedFetch(lifetime.signal, logger),
  });
  let info: Awaited<ReturnType<typeof client.server.info>>;
  try {
    info = await client.server.info({
      signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(30_000)]),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot reach OpenCode v2 server at ${server.url}: ${message}`, {
      cause: error,
    });
  }
  if (!compatibleVersion(info.version))
    throw new Error(
      `Unsupported OpenCode version ${info.version}; version 2.0.10 or newer is required`,
    );
  const bridge = options.bridge;
  const pluginDirectory = bridge ? fileURLToPath(await bridge.materializeV2Plugin()) : undefined;
  if (selection.kind === "discovered" && pluginDirectory) {
    const env = { ...globalThis.process.env, ...options.settings?.env };
    const configDirectory = openCodeConfigDirectory(env);
    const home = resolveOpenCodeHomeDir();
    await mkdir(home, { recursive: true });
    const entries = await client.config.get({ location: { directory: home } });
    if (
      !entries.some(
        (entry) =>
          entry.type === "directory" && path.resolve(entry.path) === path.resolve(configDirectory),
      )
    )
      throw new Error(
        `OpenCode service does not use the expected configuration directory ${configDirectory}; configure the bridge on that service explicitly`,
      );
    await provisionLocalBridge({
      configDirectory,
      artifact: path.join(pluginDirectory, "server.js"),
    });
  }
  const advertised =
    options.settings?.env?.PIMI_OPENCODE_BRIDGE_URL ??
    globalThis.process.env.PIMI_OPENCODE_BRIDGE_URL;
  validateBridgeAddress(selection, bridge, advertised);
  const generation: SharedService = {
    client,
    stop: async () => {
      if (lifetime.signal.aborted) return;
      lifetime.abort(closed);
      resolveExited(closed);
    },
    unreachable: (error) => {
      if (lifetime.signal.aborted) return;
      lifetime.abort(error);
      resolveExited(error);
    },
    exited,
    ...bridgeBindings(client, bridge, advertised, pluginDirectory),
  };
  logger.info({ url: server.url }, "Using existing OpenCode v2 server");
  return generation;
}

function validateBridgeAddress(
  selection: Extract<OpenCodeServiceSelection, { kind: "explicit" | "discovered" }>,
  bridge: OpenCodeBridge | undefined,
  advertised: string | undefined,
): void {
  if (advertised) {
    let bridgeUrl: URL;
    try {
      bridgeUrl = new URL(advertised);
    } catch {
      throw new Error("PIMI_OPENCODE_BRIDGE_URL must be an absolute HTTP or HTTPS URL");
    }
    if (bridgeUrl.protocol !== "http:" && bridgeUrl.protocol !== "https:")
      throw new Error("PIMI_OPENCODE_BRIDGE_URL must be an absolute HTTP or HTTPS URL");
  }
  const hostname = new URL(selection.server.url).hostname;
  if (bridge && selection.kind === "explicit" && !advertised && !isLocalOpenCodeHost(hostname))
    throw new Error(
      "Remote OpenCode requires PIMI_OPENCODE_BRIDGE_URL pointing to a reachable Pimi bridge tunnel and the Pimi plugin installed on the server",
    );
}

function formatBindError(error: unknown, pluginDirectory: string | undefined): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof OpenCodeLocationReadyTimeoutError) {
    if (error.bridgeStatus === "missing") {
      return new Error(
        `Cannot connect the Pimi tool bridge to OpenCode: ${message}. Install the plugin from ${pluginDirectory ?? "Pimi's runtime directory"} (or restart OpenCode if it was just provisioned) and verify the bridge URL.`,
        { cause: error },
      );
    }
    return new Error(
      `Timed out waiting for OpenCode to activate the Pimi tool bridge: ${message}. Reload the agent to retry.`,
      { cause: error },
    );
  }
  if (/ECONNREFUSED|ConnectionRefused|already bound|stale/i.test(message)) {
    return new Error(
      `OpenCode still holds a stale Pimi tool bridge binding (${message}). Reload the agent or restart the OpenCode service to clear it.`,
      { cause: error },
    );
  }
  return new Error(
    `Cannot connect the Pimi tool bridge to OpenCode. Install the plugin from ${pluginDirectory ?? "Pimi's runtime directory"} and configure a reachable bridge URL: ${message}`,
    { cause: error },
  );
}

export function bridgeBindings(
  client: ReturnType<typeof OpenCode.make>,
  bridge: OpenCodeBridge | undefined,
  advertised?: string,
  pluginDirectory?: string,
): Pick<SharedService, "bindSession" | "unbindSession" | "refreshLocation"> {
  return {
    bindSession: async (sessionId, cwd) => {
      if (!bridge) return;
      const location = { directory: cwd };
      const bindInput = { sessionID: sessionId, ...bridge.sharedV2Connection(advertised) };
      let result: Awaited<ReturnType<typeof client.rpc.call>>;
      try {
        let ready = false;
        try {
          await awaitPimiPlugin({ client, location });
          ready = true;
        } catch (readinessError) {
          // If plugin inventory polling lagged behind actual RPC registration, attempt one direct
          // bind call before failing so an already-loaded bridge recovers transparently.
          if (
            readinessError instanceof OpenCodeLocationReadyTimeoutError &&
            readinessError.bridgeStatus !== "missing"
          ) {
            result = await client.rpc.call(
              { location, rpcID: "pimi.bridge", method: "bind", input: bindInput },
              { signal: AbortSignal.timeout(5_000) },
            );
          } else {
            throw readinessError;
          }
        }
        if (ready) {
          result = await client.rpc.call({
            location,
            rpcID: "pimi.bridge",
            method: "bind",
            input: bindInput,
          });
        }
      } catch (error) {
        throw formatBindError(error, pluginDirectory);
      }
      if (result!.output && typeof result!.output === "object" && "error" in result!.output)
        throw new Error(String(result!.output.error));
    },
    unbindSession: async (sessionId, cwd) => {
      if (bridge)
        await client.rpc.call(
          {
            location: { directory: cwd },
            rpcID: "pimi.bridge",
            method: "unbind",
            input: { sessionID: sessionId, ...bridge.sharedV2Connection(advertised) },
          },
          { signal: AbortSignal.timeout(2_000) },
        );
    },
    refreshLocation: async (cwd, signal) => {
      if (!bridge) return;
      const location = { directory: cwd };
      await awaitPimiPlugin({ client, location, signal });
      await client.rpc.call(
        { location, rpcID: "pimi.bridge", method: "refresh", input: {} },
        { signal },
      );
    },
  };
}
