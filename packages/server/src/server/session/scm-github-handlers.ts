import { getErrorMessage } from "@pimi/protocol/error-utils";
import type { SessionInboundMessage, SessionOutboundMessage } from "../messages.js";
import { getDefaultGitHubCredentialStore } from "../../services/scm/github-credentials.js";
import { getDefaultGitHubHttpClient } from "../../services/scm/github-http-client.js";
import {
  getConfiguredGitHubOAuthClientId,
  getDefaultGitHubOAuthDeviceManager,
} from "../../services/scm/github-oauth-device.js";

type EmitFn = (message: SessionOutboundMessage) => void;

export type ScmGitHubInboundMessage = Extract<
  SessionInboundMessage,
  | { type: "scm.github.status.request" }
  | { type: "scm.github.connect_pat.request" }
  | { type: "scm.github.update_account.request" }
  | { type: "scm.github.remove_account.request" }
  | { type: "scm.github.import_local.request" }
  | { type: "scm.github.test_account.request" }
  | { type: "scm.github.oauth_device.start.request" }
  | { type: "scm.github.oauth_device.poll.request" }
  | { type: "scm.github.oauth_device.cancel.request" }
>;

function withOAuthFlag<T extends object>(snapshot: T): T & { oauthDeviceAvailable: boolean } {
  return {
    ...snapshot,
    oauthDeviceAvailable: Boolean(getConfiguredGitHubOAuthClientId()),
  };
}

export async function handleScmGitHubRequest(
  msg: ScmGitHubInboundMessage,
  emit: EmitFn,
): Promise<void> {
  const store = getDefaultGitHubCredentialStore();
  await store.ensureLoaded();
  const client = getDefaultGitHubHttpClient();

  switch (msg.type) {
    case "scm.github.status.request": {
      const snapshot = withOAuthFlag(store.getStatusSnapshot());
      emit({
        type: "scm.github.status.response",
        payload: { ...snapshot, error: null, requestId: msg.requestId },
      });
      return;
    }

    case "scm.github.connect_pat.request": {
      try {
        const verified = await client.verifyToken(msg.host, msg.token);
        const account = await store.upsertAccount({
          host: verified.host,
          login: verified.login,
          name: verified.name,
          avatarUrl: verified.avatarUrl,
          token: msg.token,
          source: "pat",
          scopes: verified.scopes,
          owners: msg.owners,
          setAsDefault: msg.setAsDefault,
        });
        emit({
          type: "scm.github.connect_pat.response",
          payload: {
            account,
            status: store.getStatusSnapshot(),
            error: null,
            requestId: msg.requestId,
          },
        });
      } catch (error) {
        emit({
          type: "scm.github.connect_pat.response",
          payload: {
            account: null,
            status: store.getStatusSnapshot(),
            error: getErrorMessage(error),
            requestId: msg.requestId,
          },
        });
      }
      return;
    }

    case "scm.github.update_account.request": {
      try {
        if (msg.cloneProtocol) {
          await store.setCloneProtocol(msg.cloneProtocol);
        }
        if (msg.accountId) {
          const updated = await store.updateAccount({
            accountId: msg.accountId,
            setAsDefault: msg.setAsDefault,
            owners: msg.owners,
          });
          if (!updated) {
            emit({
              type: "scm.github.update_account.response",
              payload: {
                status: store.getStatusSnapshot(),
                error: "Account not found.",
                requestId: msg.requestId,
              },
            });
            return;
          }
        }
        emit({
          type: "scm.github.update_account.response",
          payload: {
            status: store.getStatusSnapshot(),
            error: null,
            requestId: msg.requestId,
          },
        });
      } catch (error) {
        emit({
          type: "scm.github.update_account.response",
          payload: {
            status: store.getStatusSnapshot(),
            error: getErrorMessage(error),
            requestId: msg.requestId,
          },
        });
      }
      return;
    }

    case "scm.github.remove_account.request": {
      try {
        const removed = await store.removeAccount(msg.accountId);
        emit({
          type: "scm.github.remove_account.response",
          payload: {
            removed,
            status: store.getStatusSnapshot(),
            error: null,
            requestId: msg.requestId,
          },
        });
      } catch (error) {
        emit({
          type: "scm.github.remove_account.response",
          payload: {
            removed: false,
            status: store.getStatusSnapshot(),
            error: getErrorMessage(error),
            requestId: msg.requestId,
          },
        });
      }
      return;
    }

    case "scm.github.import_local.request": {
      try {
        const candidates = await store.discoverLocalImportCandidates();
        let importedCount = 0;
        for (const candidate of candidates) {
          try {
            const verified = await client.verifyToken(candidate.host, candidate.token);
            await store.upsertAccount({
              host: verified.host,
              login: verified.login,
              name: verified.name,
              avatarUrl: verified.avatarUrl,
              token: candidate.token,
              source: "imported",
              scopes: verified.scopes,
            });
            importedCount += 1;
          } catch {
            // Skip expired or invalid local tokens cleanly.
          }
        }
        emit({
          type: "scm.github.import_local.response",
          payload: {
            importedCount,
            status: store.getStatusSnapshot(),
            error:
              importedCount === 0
                ? "No valid GitHub tokens found in environment, git credentials, or local config."
                : null,
            requestId: msg.requestId,
          },
        });
      } catch (error) {
        emit({
          type: "scm.github.import_local.response",
          payload: {
            importedCount: 0,
            status: store.getStatusSnapshot(),
            error: getErrorMessage(error),
            requestId: msg.requestId,
          },
        });
      }
      return;
    }

    case "scm.github.test_account.request": {
      const result = await client.testAccount(msg.accountId);
      emit({
        type: "scm.github.test_account.response",
        payload: { ...result, requestId: msg.requestId },
      });
      return;
    }

    case "scm.github.oauth_device.start.request":
      return handleOAuthDeviceStart(msg, emit);

    case "scm.github.oauth_device.poll.request":
      return handleOAuthDevicePoll(msg, emit);

    case "scm.github.oauth_device.cancel.request": {
      const cancelled = getDefaultGitHubOAuthDeviceManager().cancel(msg.flowId);
      emit({
        type: "scm.github.oauth_device.cancel.response",
        payload: { cancelled, requestId: msg.requestId },
      });
      return;
    }
  }
}

async function handleOAuthDeviceStart(
  msg: Extract<ScmGitHubInboundMessage, { type: "scm.github.oauth_device.start.request" }>,
  emit: EmitFn,
): Promise<void> {
  const deviceManager = getDefaultGitHubOAuthDeviceManager();
  try {
    const started = await deviceManager.start({
      host: msg.host,
      clientId: msg.clientId,
    });
    emit({
      type: "scm.github.oauth_device.start.response",
      payload: {
        flowId: started.flowId,
        host: started.host,
        userCode: started.userCode,
        verificationUri: started.verificationUri,
        expiresIn: started.expiresIn,
        interval: started.interval,
        error: null,
        requestId: msg.requestId,
      },
    });
  } catch (error) {
    emit({
      type: "scm.github.oauth_device.start.response",
      payload: {
        flowId: null,
        host: null,
        userCode: null,
        verificationUri: null,
        expiresIn: null,
        interval: null,
        error: getErrorMessage(error),
        requestId: msg.requestId,
      },
    });
  }
}

async function handleOAuthDevicePoll(
  msg: Extract<ScmGitHubInboundMessage, { type: "scm.github.oauth_device.poll.request" }>,
  emit: EmitFn,
): Promise<void> {
  const store = getDefaultGitHubCredentialStore();
  const client = getDefaultGitHubHttpClient();
  const deviceManager = getDefaultGitHubOAuthDeviceManager();
  try {
    const polled = await deviceManager.poll(msg.flowId);
    if (polled.status === "authorized") {
      const verified = await client.verifyToken(polled.host, polled.accessToken);
      const account = await store.upsertAccount({
        host: verified.host,
        login: verified.login,
        name: verified.name,
        avatarUrl: verified.avatarUrl,
        token: polled.accessToken,
        source: "oauth",
        scopes: verified.scopes,
        owners: msg.owners,
        setAsDefault: msg.setAsDefault,
      });
      emit({
        type: "scm.github.oauth_device.poll.response",
        payload: {
          state: "authorized",
          interval: null,
          account,
          status: withOAuthFlag(store.getStatusSnapshot()),
          error: null,
          requestId: msg.requestId,
        },
      });
      return;
    }
    if (polled.status === "pending" || polled.status === "slow_down") {
      emit({
        type: "scm.github.oauth_device.poll.response",
        payload: {
          state: polled.status,
          interval: polled.interval,
          account: null,
          status: null,
          error: null,
          requestId: msg.requestId,
        },
      });
      return;
    }
    emit({
      type: "scm.github.oauth_device.poll.response",
      payload: {
        state: polled.status,
        interval: null,
        account: null,
        status: null,
        error: polled.error,
        requestId: msg.requestId,
      },
    });
  } catch (error) {
    emit({
      type: "scm.github.oauth_device.poll.response",
      payload: {
        state: "error",
        interval: null,
        account: null,
        status: null,
        error: getErrorMessage(error),
        requestId: msg.requestId,
      },
    });
  }
}
