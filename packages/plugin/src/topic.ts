import type { z } from "zod";

const TOPIC_NAME = /^[\w.-]{1,128}$/;

/** A named, typed value a plugin publishes and its client surfaces read with `useTopic`. */
export interface PluginTopic<Schema extends z.ZodType = z.ZodType> {
  name: string;
  value: Schema;
}

export function defineTopic<Schema extends z.ZodType>(definition: {
  name: string;
  value: Schema;
}): PluginTopic<Schema> {
  const name = definition.name.trim();
  if (!TOPIC_NAME.test(name)) throw new Error(`Invalid plugin topic name: ${definition.name}`);
  return { ...definition, name };
}
