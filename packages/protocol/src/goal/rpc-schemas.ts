import { z } from "zod";
import {
  GoalCreateInputSchema,
  GoalStateSchema,
  GoalSteerPatchSchema,
  GoalSummarySchema,
} from "./types.js";

const GoalIdRequestShape = { requestId: z.string(), goalId: z.string() };
const GoalPayloadSchema = z.object({ requestId: z.string(), goal: GoalStateSchema });

export const GoalListRequestSchema = z.object({
  type: z.literal("goal.list.request"),
  requestId: z.string(),
});
export const GoalListResponseSchema = z.object({
  type: z.literal("goal.list.response"),
  payload: z.object({ requestId: z.string(), goals: z.array(GoalSummarySchema) }),
});

export const GoalGetRequestSchema = z.object({
  type: z.literal("goal.get.request"),
  ...GoalIdRequestShape,
});
export const GoalGetResponseSchema = z.object({
  type: z.literal("goal.get.response"),
  payload: GoalPayloadSchema,
});

export const GoalCreateRequestSchema = z.object({
  type: z.literal("goal.create.request"),
  requestId: z.string(),
  input: GoalCreateInputSchema,
});
export const GoalCreateResponseSchema = z.object({
  type: z.literal("goal.create.response"),
  payload: GoalPayloadSchema,
});

export const GoalPauseRequestSchema = z.object({
  type: z.literal("goal.pause.request"),
  ...GoalIdRequestShape,
});
export const GoalPauseResponseSchema = z.object({
  type: z.literal("goal.pause.response"),
  payload: GoalPayloadSchema,
});

export const GoalResumeRequestSchema = z.object({
  type: z.literal("goal.resume.request"),
  ...GoalIdRequestShape,
});
export const GoalResumeResponseSchema = z.object({
  type: z.literal("goal.resume.response"),
  payload: GoalPayloadSchema,
});

export const GoalStopRequestSchema = z.object({
  type: z.literal("goal.stop.request"),
  ...GoalIdRequestShape,
});
export const GoalStopResponseSchema = z.object({
  type: z.literal("goal.stop.response"),
  payload: GoalPayloadSchema,
});

export const GoalSteerRequestSchema = z.object({
  type: z.literal("goal.steer.request"),
  ...GoalIdRequestShape,
  patch: GoalSteerPatchSchema,
});
export const GoalSteerResponseSchema = z.object({
  type: z.literal("goal.steer.response"),
  payload: GoalPayloadSchema,
});

export const GoalFinalizeRequestSchema = z.object({
  type: z.literal("goal.finalize.request"),
  ...GoalIdRequestShape,
  branchName: z.string().optional(),
});
export const GoalFinalizeResponseSchema = z.object({
  type: z.literal("goal.finalize.response"),
  payload: GoalPayloadSchema,
});

export const GoalDeleteRequestSchema = z.object({
  type: z.literal("goal.delete.request"),
  ...GoalIdRequestShape,
});
export const GoalDeleteResponseSchema = z.object({
  type: z.literal("goal.delete.response"),
  payload: z.object({ requestId: z.string(), goalId: z.string() }),
});

export const GoalChangedSchema = z.object({
  type: z.literal("goal.changed"),
  payload: z.object({
    goalId: z.string(),
    deleted: z.boolean().optional(),
    summary: GoalSummarySchema.optional(),
  }),
});
