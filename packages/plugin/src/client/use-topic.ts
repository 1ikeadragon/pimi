import { useCallback, useSyncExternalStore } from "react";
import type { output as ZodOutput, ZodType } from "zod";
import type { PluginSubscriptionHandle } from "../rpc.js";
import type { PluginTopic } from "../topic.js";
import { usePluginRpcContextValue, type PluginSubscribe } from "./rpc-context.js";

const TOPIC_METHOD = "pimi.topic";
const RESUBSCRIBE_DELAY_MS = 2000;

interface TopicStore {
  value: unknown;
  listeners: Set<() => void>;
  handle: PluginSubscriptionHandle | null;
  retry: ReturnType<typeof setTimeout> | null;
}

// One daemon subscription per topic per installation, shared by every mounted component.
const stores = new WeakMap<PluginSubscribe, Map<string, TopicStore>>();

function storeFor(subscribe: PluginSubscribe, topic: PluginTopic<ZodType>): TopicStore {
  let byName = stores.get(subscribe);
  if (!byName) {
    byName = new Map();
    stores.set(subscribe, byName);
  }
  let store = byName.get(topic.name);
  if (!store) {
    store = { value: undefined, listeners: new Set(), handle: null, retry: null };
    byName.set(topic.name, store);
  }
  return store;
}

function connect(subscribe: PluginSubscribe, topic: PluginTopic<ZodType>, store: TopicStore) {
  store.retry = null;
  let handle: PluginSubscriptionHandle | null = null;
  const closed = () => {
    if (store.handle !== handle) return;
    store.handle = null;
    // A crashed plugin may not replace this installation, so ask again while anyone listens.
    if (store.listeners.size > 0) {
      store.retry = setTimeout(() => connect(subscribe, topic, store), RESUBSCRIBE_DELAY_MS);
    }
  };
  handle = subscribe(
    TOPIC_METHOD,
    { name: topic.name },
    {
      event(event) {
        const parsed = topic.value.safeParse(event);
        if (!parsed.success) return;
        store.value = parsed.data;
        for (const listener of store.listeners) listener();
      },
      closed,
    },
  );
  store.handle = handle;
  handle.ready.catch(closed);
}

/**
 * The latest value a plugin published to `topic`, or `undefined` until the first one arrives.
 * A late subscriber gets the last value at once. Share one `defineTopic` object between the
 * server and the client.
 */
export function useTopic<Schema extends ZodType>(
  topic: PluginTopic<Schema>,
): ZodOutput<Schema> | undefined {
  const context = usePluginRpcContextValue();
  if (!context) throw new Error("useTopic must run inside a contributed plugin surface");
  const subscribe = context.subscribe;
  const store = storeFor(subscribe, topic);

  const subscribeStore = useCallback(
    (listener: () => void) => {
      store.listeners.add(listener);
      if (!store.handle && !store.retry) connect(subscribe, topic, store);
      return () => {
        store.listeners.delete(listener);
        if (store.listeners.size > 0) return;
        if (store.retry) clearTimeout(store.retry);
        store.retry = null;
        const handle = store.handle;
        store.handle = null;
        handle?.();
      };
    },
    [subscribe, topic, store],
  );
  const getSnapshot = useCallback(() => store.value as ZodOutput<Schema> | undefined, [store]);
  return useSyncExternalStore(subscribeStore, getSnapshot, getSnapshot);
}
