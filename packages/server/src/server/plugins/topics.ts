import { z } from "zod";
import { defineSubscription, type PluginTopic } from "@pimi/plugin";
import type { PluginSubscriptionContext } from "@pimi/plugin/server";
import { assertPluginWireValue } from "@pimi/protocol/binary-frames/index";

/** Reserved subscription every plugin serves; plugin code cannot register a `pimi.` method. */
export const TOPIC_SUBSCRIPTION = defineSubscription({
  name: "pimi.topic",
  input: z.object({ name: z.string().min(1).max(128) }).strict(),
  event: z.unknown(),
});

type TopicSubscriber = (value: unknown) => void;

/**
 * Last-value topics inside the plugin process. `publish` stores one JSON snapshot per topic and
 * sends it to every subscriber; a new subscriber gets the stored value first. The wire carries the
 * schema's input form; the client parses it with the same schema.
 */
export class PluginTopics {
  private readonly last = new Map<string, unknown>();
  private readonly subscribers = new Map<string, Set<TopicSubscriber>>();

  publish<Schema extends z.ZodType>(topic: PluginTopic<Schema>, value: z.input<Schema>): void {
    topic.value.parse(value);
    if (value instanceof Uint8Array) throw new TypeError("Topic values must be JSON");
    assertPluginWireValue(value, `Topic ${topic.name}`);
    const encoded = JSON.stringify(value);
    if (encoded === undefined) throw new TypeError("Topic values must be JSON");
    const snapshot: unknown = JSON.parse(encoded);
    this.last.set(topic.name, snapshot);
    for (const subscriber of this.subscribers.get(topic.name) ?? []) subscriber(snapshot);
  }

  readonly handle = (input: unknown, context: PluginSubscriptionContext<unknown>): void => {
    const { name } = TOPIC_SUBSCRIPTION.input.parse(input);
    const send = (value: unknown) => void context.push(value).catch(() => undefined);
    let subscribers = this.subscribers.get(name);
    if (!subscribers) {
      subscribers = new Set();
      this.subscribers.set(name, subscribers);
    }
    subscribers.add(send);
    if (this.last.has(name)) send(this.last.get(name));
    context.signal.addEventListener(
      "abort",
      () => {
        subscribers.delete(send);
        if (subscribers.size === 0 && this.subscribers.get(name) === subscribers) {
          this.subscribers.delete(name);
        }
      },
      { once: true },
    );
  };
}
