import type { PimiApi } from "@pimi/client";
import type { JsonValue } from "@pimi/protocol/agent-types";
import type { ZodType, input as ZodInput, output as ZodOutput } from "zod";
import type { PluginTopic } from "../topic.js";
import type { PluginRpcContract, PluginSubscriptionContract, PluginWireInput } from "../rpc.js";
import type { PluginCleanup } from "../contracts.js";
import type { AgentToolDefinition } from "./agent-tools.js";
import type { ProviderRegistration } from "./provider.js";
import type { UsageSourceRegistration } from "./usage.js";
import type { PluginLifecycleRegistration } from "./lifecycle.js";

export interface PluginHandlerContext {
  pimi: PimiApi;
}

/** What a subscription handler receives beside its input. */
export interface PluginSubscriptionContext<Event = unknown> extends PluginHandlerContext {
  /**
   * Sends one event to this subscriber. A `Uint8Array` event travels as a binary frame; any other
   * event is JSON and must not contain a `Uint8Array`. Resolves once the event left the plugin
   * process. Events pushed after `signal` aborts are dropped.
   */
  push(event: Event): Promise<void>;
  /** Aborts when the subscriber releases, disconnects, or the plugin stops. */
  signal: AbortSignal;
}

export type PluginSettingsState<Schema extends ZodType> =
  | {
      status: "ready";
      revision: string;
      values: ZodOutput<Schema>;
    }
  | {
      status: "invalid";
      revision: string;
      error: string;
    };

export interface PluginSettings<Schema extends ZodType> {
  read(): Promise<PluginSettingsState<Schema>>;
  subscribe(listener: (state: PluginSettingsState<Schema>) => void | Promise<void>): PluginCleanup;
}

/** JSON key-value storage private to the plugin, kept under `dataDirectory` and removed with the plugin. */
export interface PluginServerStorage {
  get<Value extends JsonValue = JsonValue>(key: string): Promise<Value | undefined>;
  set(key: string, value: JsonValue): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys, optionally limited to those starting with `prefix`, sorted. */
  keys(prefix?: string): Promise<readonly string[]>;
}

/** One notification to the user. Reuse an `id` to replace the earlier one for the same event. */
export interface PluginNotification {
  /** Stable per event; dedupes and replaces. Matches /^[\w-]{1,128}$/. */
  id: string;
  /** At most 80 characters. */
  title: string;
  /** At most 240 characters. */
  body: string;
  /**
   * Screen to open when the user taps the notification. The serialized object is at most 512
   * characters, and it reaches the push service in clear: put ids in `params`, never secrets.
   */
  open?: { screenId: string; params?: Record<string, string> };
}

export type PluginTimeSeriesPoint = Record<string, number | string | boolean | null>;

export interface PluginTimeSeriesSample<Point> {
  /** Epoch milliseconds. */
  t: number;
  v: Point;
}

/**
 * Append-only points kept in files under `dataDirectory`, one file per UTC day. It suits about one
 * point per second or slower. It is not a database.
 */
export interface PluginTimeSeries<Point extends PluginTimeSeriesPoint = PluginTimeSeriesPoint> {
  /** `at` is epoch milliseconds and defaults to now. */
  append(point: Point, at?: number): Promise<void>;
  /** Oldest first. `limit` keeps the newest N inside the range. */
  range(query?: {
    from?: number;
    to?: number;
    limit?: number;
  }): Promise<Array<PluginTimeSeriesSample<Point>>>;
  clear(): Promise<void>;
}

export interface PluginServerContext extends PluginLifecycleRegistration {
  /** The plugin's own directory for files. Created on first use, deleted when the plugin is removed. */
  readonly dataDirectory: string;
  readonly storage: PluginServerStorage;
  registerSettings<Schema extends ZodType>(
    definition: import("../settings.js").SettingsDefinition<Schema>,
  ): PluginSettings<Schema>;
  /**
   * Serves a subscription. The handler starts the work and returns; the subscription stays open
   * until `signal` aborts. A handler that throws refuses the subscription. When it returns a
   * promise, settling the promise closes the subscription, with the rejection as its error.
   */
  handle<InputSchema extends ZodType, EventSchema extends ZodType>(
    contract: PluginSubscriptionContract<InputSchema, EventSchema>,
    handler: (
      input: ZodOutput<InputSchema>,
      context: PluginSubscriptionContext<PluginWireInput<ZodInput<EventSchema>>>,
    ) => void | Promise<void>,
  ): void;
  handle<InputSchema extends ZodType, OutputSchema extends ZodType>(
    contract: PluginRpcContract<InputSchema, OutputSchema>,
    handler: (
      input: ZodOutput<InputSchema>,
      context: PluginHandlerContext,
    ) => PluginWireInput<ZodInput<OutputSchema>> | Promise<PluginWireInput<ZodInput<OutputSchema>>>,
  ): void;
  /** Shows an OS and phone notification. Rate limited by the daemon; rejects when refused. */
  readonly notifications: { send(notification: PluginNotification): Promise<void> };
  /**
   * Vault secrets the user granted this plugin on the Plugins page. Resolves `undefined` when the
   * name is not granted or does not exist; rejects when the vault is locked or disabled.
   */
  readonly secrets: { get(name: string): Promise<string | undefined> };
  /** Sets the topic's value, keeps it for late subscribers, and sends it to every `useTopic`. */
  publish<Schema extends ZodType>(topic: PluginTopic<Schema>, value: ZodInput<Schema>): void;
  /** Time series named `name`; `retentionDays` defaults to 30. */
  timeSeries<Point extends PluginTimeSeriesPoint = PluginTimeSeriesPoint>(
    name: string,
    options?: { retentionDays?: number },
  ): PluginTimeSeries<Point>;
  /** Attaches the tool to every agent opened while the plugin runs; no hook needed. */
  registerAgentTool(tool: AgentToolDefinition): void;
  registerProvider(provider: ProviderRegistration): void;
  registerUsageSource(source: UsageSourceRegistration): void;
}

export type PluginServerContribution = (server: PluginServerContext) => PluginCleanup;
