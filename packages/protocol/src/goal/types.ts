import { z } from "zod";

export const GoalStatusSchema = z.enum([
  "running",
  "verifying",
  "paused",
  "needs_attention",
  "achieved",
  "failed",
  "stopped",
]);
export type GoalStatus = z.infer<typeof GoalStatusSchema>;

export const GoalWorkspaceModeSchema = z.enum(["worktree", "local"]);
export type GoalWorkspaceMode = z.infer<typeof GoalWorkspaceModeSchema>;

export const GoalCriterionStatusSchema = z.enum([
  "pending",
  "in_progress",
  "claimed_done",
  "verified",
  "failed",
]);
export type GoalCriterionStatus = z.infer<typeof GoalCriterionStatusSchema>;

export const GoalCriterionSchema = z.object({
  id: z.string(),
  text: z.string(),
  status: GoalCriterionStatusSchema,
  note: z.string().optional(),
  verifiedAtIteration: z.number().int().nonnegative().optional(),
});
export type GoalCriterion = z.infer<typeof GoalCriterionSchema>;

export const GoalCommandCheckSchema = z.object({
  command: z.string(),
  passed: z.boolean(),
  exitCode: z.number().int().nullable(),
  durationMs: z.number().nonnegative(),
  outputTail: z.string(),
});
export type GoalCommandCheck = z.infer<typeof GoalCommandCheckSchema>;

export const GoalVerificationCriterionResultSchema = z.object({
  criterion: z.string(),
  passed: z.boolean(),
  evidence: z.string(),
  gap: z.string().optional(),
});
export type GoalVerificationCriterionResult = z.infer<typeof GoalVerificationCriterionResultSchema>;

export const GoalVerificationVerdictSchema = z.object({
  approved: z.boolean(),
  summary: z.string(),
  criteria: z.array(GoalVerificationCriterionResultSchema),
  blockingIssues: z.array(z.string()),
  suggestedNextStep: z.string().optional(),
});
export type GoalVerificationVerdict = z.infer<typeof GoalVerificationVerdictSchema>;

export const GoalCheckpointStatusSchema = z.enum(["continue", "ready_for_verification", "blocked"]);
export type GoalCheckpointStatus = z.infer<typeof GoalCheckpointStatusSchema>;

export const GoalCheckpointSchema = z.object({
  summary: z.string(),
  status: GoalCheckpointStatusSchema,
  completedCriteria: z.array(z.string()),
  blockers: z.array(z.string()),
  nextStep: z.string(),
  filesTouched: z.array(z.string()),
});
export type GoalCheckpoint = z.infer<typeof GoalCheckpointSchema>;

export const GoalIterationPhaseSchema = z.enum([
  "working",
  "checking",
  "verifying",
  "done",
  "failed",
  "stopped",
]);
export type GoalIterationPhase = z.infer<typeof GoalIterationPhaseSchema>;

export const GoalIterationSchema = z.object({
  index: z.number().int().positive(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  phase: GoalIterationPhaseSchema,
  workerAgentId: z.string().optional(),
  verifierAgentId: z.string().optional(),
  checkpoint: GoalCheckpointSchema.optional(),
  commitSha: z.string().optional(),
  diffStat: z.string().optional(),
  commandChecks: z.array(GoalCommandCheckSchema),
  verdict: GoalVerificationVerdictSchema.optional(),
  error: z.string().optional(),
});
export type GoalIteration = z.infer<typeof GoalIterationSchema>;

export const GoalSteeringNoteSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  text: z.string(),
  consumedAtIteration: z.number().int().positive().optional(),
});
export type GoalSteeringNote = z.infer<typeof GoalSteeringNoteSchema>;

export const GoalConfigSchema = z.object({
  title: z.string().optional(),
  objective: z.string().min(1),
  cwd: z.string().min(1),
  acceptanceCriteria: z.array(z.string()),
  verifyCommands: z.array(z.string()),
  workspaceMode: GoalWorkspaceModeSchema,
  baseBranch: z.string().optional(),
  branchName: z.string().optional(),
  workerAgent: z.string().optional(),
  verifierAgent: z.string().optional(),
  independentVerifier: z.boolean(),
  maxIterations: z.number().int().min(1).max(100),
  maxWallClockMin: z.number().int().min(1).max(1440),
  iterationTimeoutSec: z.number().int().min(30).max(7200),
  verifyCommandTimeoutSec: z.number().int().min(10).max(3600),
  maxStallIterations: z.number().int().min(1).max(20),
  contextNotes: z.string().optional(),
});
export type GoalConfig = z.infer<typeof GoalConfigSchema>;

export const GoalCreateInputSchema = z.object({
  title: z.string().optional(),
  objective: z.string().min(1),
  cwd: z.string().min(1),
  acceptanceCriteria: z.array(z.string()).optional(),
  verifyCommands: z.array(z.string()).optional(),
  workspaceMode: GoalWorkspaceModeSchema.optional(),
  baseBranch: z.string().optional(),
  branchName: z.string().optional(),
  workerAgent: z.string().optional(),
  verifierAgent: z.string().optional(),
  independentVerifier: z.boolean().optional(),
  maxIterations: z.number().int().min(1).max(100).optional(),
  maxWallClockMin: z.number().int().min(1).max(1440).optional(),
  iterationTimeoutSec: z.number().int().min(30).max(7200).optional(),
  verifyCommandTimeoutSec: z.number().int().min(10).max(3600).optional(),
  maxStallIterations: z.number().int().min(1).max(20).optional(),
  contextNotes: z.string().optional(),
});
export type GoalCreateInput = z.infer<typeof GoalCreateInputSchema>;

export const GoalSteerPatchSchema = z.object({
  note: z.string().optional(),
  addCriteria: z.array(z.string()).optional(),
  removeCriteria: z.array(z.string()).optional(),
  verifyCommands: z.array(z.string()).optional(),
  maxIterations: z.number().int().min(1).max(100).optional(),
  maxWallClockMin: z.number().int().min(1).max(1440).optional(),
  resume: z.boolean().optional(),
});
export type GoalSteerPatch = z.infer<typeof GoalSteerPatchSchema>;

export const GoalFinalizationSchema = z.object({
  branch: z.string(),
  commitSha: z.string(),
  finishedAt: z.string(),
});
export type GoalFinalization = z.infer<typeof GoalFinalizationSchema>;

export const GoalStateSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: GoalStatusSchema,
  statusReason: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  config: GoalConfigSchema,
  workDir: z.string(),
  workspaceId: z.string().optional(),
  baseSha: z.string().optional(),
  headSha: z.string().optional(),
  criteria: z.array(GoalCriterionSchema),
  iterations: z.array(GoalIterationSchema),
  steering: z.array(GoalSteeringNoteSchema),
  consecutiveStalls: z.number().int().nonnegative(),
  finalization: GoalFinalizationSchema.optional(),
});
export type GoalState = z.infer<typeof GoalStateSchema>;

export const GoalSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  objective: z.string(),
  cwd: z.string(),
  workDir: z.string(),
  status: GoalStatusSchema,
  statusReason: z.string().optional(),
  workspaceMode: GoalWorkspaceModeSchema,
  workerAgent: z.string().optional(),
  verifierAgent: z.string().optional(),
  iterationCount: z.number().int().nonnegative(),
  maxIterations: z.number().int().positive(),
  verifiedCriteria: z.number().int().nonnegative(),
  totalCriteria: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
  endedAt: z.string().optional(),
  branch: z.string().optional(),
  hasPendingSteering: z.boolean(),
});
export type GoalSummary = z.infer<typeof GoalSummarySchema>;
