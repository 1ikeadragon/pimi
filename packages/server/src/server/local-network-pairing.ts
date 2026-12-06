import { randomBytes } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { writePrivateFileAtomic } from "./private-files.js";
import { createServer } from "node:http";
import { BlockList } from "node:net";
import { networkInterfaces } from "node:os";
import type { Logger } from "pino";
import { WebSocketServer } from "ws";
import type {
  PimiLocalPairingRequest,
  PimiLocalPairingStatus,
} from "@pimi/protocol/connection-offer";
import { serializeRelayConnectionUri } from "@pimi/protocol/daemon-endpoints";
import { MAX_RELAY_WEBSOCKET_MESSAGE_BYTES } from "@pimi/protocol/websocket-message-limit";
import type { KeyPair } from "@pimi/relay/e2ee";
import { DEFAULT_PAIRING_APP_BASE_URL } from "./connection-offer.js";
import { admitSecuredRelaySocket } from "./websocket/secure-relay-ingress.js";
import type { VoiceAssistantWebSocketServer } from "./websocket-server.js";

interface PersistedLocalPairingState {
  address: string;
  port: number;
  accessCode?: string;
}

function localAddresses() {
  return Object.entries(networkInterfaces()).flatMap(([name, interfaces]) =>
    (interfaces ?? []).flatMap((entry) => {
      if (entry.family !== "IPv4" || entry.internal || !entry.cidr) return [];
      const [first, second] = entry.address.split(".").map(Number);
      const isPrivate =
        first === 10 ||
        (first === 172 && second >= 16 && second <= 31) ||
        (first === 192 && second === 168);
      return isPrivate ? [{ name, address: entry.address, cidr: entry.cidr }] : [];
    }),
  );
}

export function createLocalNetworkPairing(options: {
  serverId: string;
  /** Read per use so a pairing reset applies to the next offer and handshake. */
  daemonKeys: () => { keyPair: KeyPair; publicKeyB64: string };
  hasPassword: boolean | (() => boolean);
  statePath?: string;
  logger: Logger;
  attach: VoiceAssistantWebSocketServer["attachExternalSocket"];
}) {
  let active:
    | {
        offer: NonNullable<PimiLocalPairingStatus["active"]>;
        port: number;
        accessCode?: string;
        close: () => Promise<void>;
      }
    | undefined;
  let pending = Promise.resolve();
  let closed = false;

  const isPasswordRequired = () =>
    typeof options.hasPassword === "function" ? options.hasPassword() : options.hasPassword;

  async function readPersistedState(): Promise<PersistedLocalPairingState | null> {
    if (!options.statePath) return null;
    try {
      const raw = JSON.parse(await readFile(options.statePath, "utf8")) as Record<string, unknown>;
      if (typeof raw?.address !== "string" || typeof raw?.port !== "number") return null;
      return {
        address: raw.address,
        port: raw.port,
        ...(typeof raw.accessCode === "string" && raw.accessCode.length > 0
          ? { accessCode: raw.accessCode }
          : {}),
      };
    } catch {
      return null;
    }
  }

  async function writePersistedState(state: PersistedLocalPairingState | null): Promise<void> {
    if (!options.statePath) return;
    try {
      if (!state) {
        await rm(options.statePath, { force: true });
        return;
      }
      await writePrivateFileAtomic(options.statePath, JSON.stringify(state, null, 2));
    } catch (error) {
      options.logger.warn({ err: error }, "Failed to persist local pairing state");
    }
  }

  async function listenOnAddress(
    server: ReturnType<typeof createServer>,
    address: string,
    preferredPort: number,
  ): Promise<void> {
    const attempt = (port: number) =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, address, () => {
          server.off("error", reject);
          resolve();
        });
      });
    try {
      await attempt(preferredPort);
    } catch (error) {
      if (
        preferredPort > 0 &&
        error instanceof Error &&
        "code" in error &&
        (error as NodeJS.ErrnoException).code === "EADDRINUSE"
      ) {
        await attempt(0);
        return;
      }
      throw error;
    }
  }

  async function disable(clearPersisted = false) {
    const previous = active;
    active = undefined;
    await previous?.close();
    if (clearPersisted) {
      await writePersistedState(null);
    }
  }

  async function enable(
    network: ReturnType<typeof localAddresses>[number],
    reuse?: { port?: number; accessCode?: string },
  ) {
    const { address, cidr } = network;
    const subnet = new BlockList();
    subnet.addSubnet(address, Number(cidr.split("/")[1]));
    const needsPassword = isPasswordRequired();
    const accessCode = needsPassword
      ? undefined
      : (reuse?.accessCode ?? randomBytes(16).toString("base64url"));
    const server = createServer({ headersTimeout: 5000, requestTimeout: 5000 }, (_req, res) => {
      res.writeHead(404, { connection: "close" }).end();
    });
    server.maxConnections = 32;
    const sockets = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_RELAY_WEBSOCKET_MESSAGE_BYTES,
    });
    await listenOnAddress(server, address, reuse?.port ?? 0);
    server.on("error", (error) =>
      options.logger.warn({ err: error }, "Local pairing listener error"),
    );
    const boundPort = (server.address() as { port: number }).port;
    const endpoint = `${address}:${boundPort}`;
    server.on("upgrade", (req, socket, head) => {
      const origin = `http://${endpoint}`;
      const remote = req.socket.remoteAddress;
      if (
        !remote ||
        !subnet.check(remote) ||
        req.headers.host !== endpoint ||
        (req.headers.origin && req.headers.origin !== origin) ||
        !req.url?.startsWith("/ws?")
      ) {
        socket.destroy();
        return;
      }
      const query = new URLSearchParams(req.url.slice(4));
      if (query.get("serverId") !== options.serverId || query.get("role") !== "client") {
        socket.destroy();
        return;
      }
      if ("setKeepAlive" in socket && typeof socket.setKeepAlive === "function") {
        socket.setKeepAlive(true, 10_000);
      }
      sockets.handleUpgrade(req, socket, head, (ws) => {
        void admitSecuredRelaySocket(
          ws,
          {
            daemonKeyPair: () => options.daemonKeys().keyPair,
            logger: options.logger,
          },
          ({ socket: secured }) =>
            options.attach(secured, { transport: "lan", lanAccessCode: accessCode }),
        );
      });
    });
    const uri = serializeRelayConnectionUri({
      offer: {
        v: 2,
        serverId: options.serverId,
        daemonPublicKeyB64: options.daemonKeys().publicKeyB64,
        relay: { endpoint, useTls: false },
      },
      password: accessCode,
    });
    active = {
      port: boundPort,
      accessCode,
      offer: {
        address,
        url: `${DEFAULT_PAIRING_APP_BASE_URL}/#connect=${encodeURIComponent(uri)}`,
        needsPassword,
      },
      async close() {
        for (const ws of sockets.clients) ws.terminate();
        sockets.close();
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      },
    };
    await writePersistedState({ address, port: boundPort, accessCode });
    return boundPort;
  }

  return {
    restore(): Promise<void> {
      const next = pending.then(async () => {
        if (closed || active) return;
        const saved = await readPersistedState();
        if (!saved) return;
        const addresses = localAddresses();
        const network = addresses.find(({ address }) => address === saved.address) ?? addresses[0];
        if (!network) return;
        try {
          const restoredPort = await enable(network, {
            port: saved.port,
            accessCode: saved.accessCode,
          });
          options.logger.info(
            { address: network.address, port: restoredPort },
            "Restored persisted local Wi-Fi pairing listener",
          );
        } catch (error) {
          options.logger.warn({ err: error }, "Failed to restore local Wi-Fi pairing listener");
        }
        return undefined;
      });
      pending = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    request(input: PimiLocalPairingRequest): Promise<PimiLocalPairingStatus> {
      const next = pending.then(async () => {
        if (closed) throw new Error("The host is shutting down.");
        const addresses = localAddresses();
        if (input.action === "disable") {
          await disable(true);
        } else if (active && !addresses.some(({ address }) => address === active?.offer.address)) {
          // Interface temporarily disappeared (e.g. Wi-Fi sleep/switch); release stale listener
          // without wiping persisted credentials so it can restore when Wi-Fi returns.
          await disable(false);
        } else if (!active && input.action === "status") {
          const saved = await readPersistedState();
          const network = saved
            ? addresses.find(({ address }) => address === saved.address)
            : undefined;
          if (saved && network) {
            await enable(network, { port: saved.port, accessCode: saved.accessCode }).catch(
              () => undefined,
            );
          }
        }
        if (input.action === "enable" && active?.offer.address !== input.address) {
          const network = addresses.find(({ address }) => address === input.address);
          if (!network) throw new Error("That local network address is no longer available.");
          const saved = await readPersistedState();
          await disable(false);
          await enable(
            network,
            saved?.address === network.address
              ? { port: saved.port, accessCode: saved.accessCode }
              : undefined,
          );
        }
        return {
          addresses: addresses.map(({ address, name }) => ({ address, name })),
          active: active?.offer ?? null,
        };
      });
      pending = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    async close() {
      closed = true;
      await pending;
      await disable(false);
    },
  };
}
