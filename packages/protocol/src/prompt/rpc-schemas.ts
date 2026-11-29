import { z } from "zod";
import {
  PromptSuggestionPositionSchema,
  PromptSuggestionSchema,
  SavedPromptDefinitionSchema,
  SavedPromptSchema,
} from "./types.js";

const PromptIdRequestShape = { requestId: z.string(), promptId: z.string() };
const PromptPayloadSchema = z.object({ requestId: z.string(), prompt: SavedPromptSchema });

export const PromptListRequestSchema = z.object({
  type: z.literal("prompt.list.request"),
  requestId: z.string(),
});
export const PromptListResponseSchema = z.object({
  type: z.literal("prompt.list.response"),
  payload: z.object({ requestId: z.string(), prompts: z.array(SavedPromptSchema) }),
});

export const PromptCreateRequestSchema = z.object({
  type: z.literal("prompt.create.request"),
  requestId: z.string(),
  definition: SavedPromptDefinitionSchema,
});
export const PromptCreateResponseSchema = z.object({
  type: z.literal("prompt.create.response"),
  payload: PromptPayloadSchema,
});

export const PromptUpdateRequestSchema = z.object({
  type: z.literal("prompt.update.request"),
  ...PromptIdRequestShape,
  definition: SavedPromptDefinitionSchema,
});
export const PromptUpdateResponseSchema = z.object({
  type: z.literal("prompt.update.response"),
  payload: PromptPayloadSchema,
});

export const PromptDeleteRequestSchema = z.object({
  type: z.literal("prompt.delete.request"),
  ...PromptIdRequestShape,
});
export const PromptDeleteResponseSchema = z.object({
  type: z.literal("prompt.delete.response"),
  payload: z.object({ requestId: z.string(), promptId: z.string() }),
});

// Suggestions are computed on the host from its own chat history. `error` is set when the history
// could not be read; the list is then empty.
export const PromptSuggestionsListRequestSchema = z.object({
  type: z.literal("prompt.suggestions.list.request"),
  requestId: z.string(),
  projectId: z.string(),
  position: PromptSuggestionPositionSchema,
  limit: z.number().int().positive().optional(),
});
export const PromptSuggestionsListResponseSchema = z.object({
  type: z.literal("prompt.suggestions.list.response"),
  payload: z.object({
    requestId: z.string(),
    suggestions: z.array(PromptSuggestionSchema),
    error: z.string().nullable(),
  }),
});

export const PromptSuggestionsDismissRequestSchema = z.object({
  type: z.literal("prompt.suggestions.dismiss.request"),
  requestId: z.string(),
  projectId: z.string(),
  key: z.string(),
});
export const PromptSuggestionsDismissResponseSchema = z.object({
  type: z.literal("prompt.suggestions.dismiss.response"),
  payload: z.object({ requestId: z.string(), error: z.string().nullable() }),
});

// The prompt the user will most likely type next in one chat, written by a model after each
// finished turn. Null when there is none. The daemon keeps one per chat, in memory.
const NextPromptSchema = z.object({ agentId: z.string(), text: z.string().nullable() });

export const PromptNextGetRequestSchema = z.object({
  type: z.literal("prompt.next.get.request"),
  requestId: z.string(),
  agentId: z.string(),
});
export const PromptNextGetResponseSchema = z.object({
  type: z.literal("prompt.next.get.response"),
  payload: NextPromptSchema.extend({ requestId: z.string() }),
});

// Sent once when the user starts typing: drops the chat's suggestion and stops a model call that
// is still running for it.
export const PromptNextDismissRequestSchema = z.object({
  type: z.literal("prompt.next.dismiss.request"),
  requestId: z.string(),
  agentId: z.string(),
});
export const PromptNextDismissResponseSchema = z.object({
  type: z.literal("prompt.next.dismiss.response"),
  payload: z.object({ requestId: z.string() }),
});

export const PromptNextUpdateSchema = z.object({
  type: z.literal("prompt.next.update"),
  payload: NextPromptSchema,
});

// What the user usually opens a chat with in this project, from the stored habit list. No model
// call is made to answer this.
export const PromptStartersListRequestSchema = z.object({
  type: z.literal("prompt.starters.list.request"),
  requestId: z.string(),
  projectId: z.string(),
});
export const PromptStartersListResponseSchema = z.object({
  type: z.literal("prompt.starters.list.response"),
  payload: z.object({ requestId: z.string(), starters: z.array(z.string()) }),
});
