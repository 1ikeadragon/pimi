import { defineRpc, defineTopic } from "@pimi/plugin";
import { z } from "zod";

/** Largest number of runs the list topic carries. Older runs stay in storage and stay reachable by id. */
export const MAX_LISTED_RUNS = 100;

const AgentSelectionSchema = z.object({
  /** `provider/model`, for example `claude/sonnet`. */
  provider: z.string().trim().min(3),
  /** Defaults to the provider's unattended mode. */
  modeId: z.string().trim().min(1).optional(),
});

/** A path inside the repository: relative, `/`-separated, no `..`. */
const RepoPathSchema = z
  .string()
  .trim()
  .min(1)
  .regex(
    /^(?![\\/])(?![a-zA-Z]:)(?!.*(^|[\\/])\.\.([\\/]|$)).+$/,
    "Use a path inside the repository",
  );

export const RunConfigSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Git repository root, or any path inside it. */
  directory: z.string().trim().min(1),
  /** Resolved to a commit sha when the run starts. That commit is the baseline. */
  baseRef: z.string().trim().min(1).default("HEAD"),
  goal: z.string().trim().min(1),
  evaluator: z.object({
    command: z.string().trim().min(1),
    /** Repo-relative files or folders the evaluator needs. Copied out of the baseline commit. */
    files: z.array(RepoPathSchema).default([]),
    direction: z.enum(["maximize", "minimize"]),
    repeats: z.number().int().min(1).max(20).default(3),
    timeoutSec: z.number().int().min(1).default(600),
  }),
  /** Repo-relative path prefixes a candidate must not change. Evaluator files are added. */
  protectedPaths: z.array(RepoPathSchema).default([]),
  /** Untracked or ignored repo-relative paths copied into every worktree and never committed. */
  inputs: z.array(RepoPathSchema).default([]),
  checks: z
    .array(z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }))
    .default([]),
  researcher: AgentSelectionSchema,
  executor: AgentSelectionSchema,
  generations: z.number().int().min(1).default(5),
  candidatesPerGeneration: z.number().int().min(1).default(3),
  parallelism: z.number().int().min(1).default(2),
  attemptsPerCandidate: z.number().int().min(1).default(3),
  minGain: z.number().min(0).default(0),
  noiseFactor: z.number().min(0).default(2),
  budget: z
    .object({
      maxAgentTurns: z.number().int().min(1).optional(),
      maxCostUsd: z.number().positive().optional(),
      maxMinutes: z.number().int().min(1).optional(),
    })
    .default({}),
});
export type RunConfig = z.output<typeof RunConfigSchema>;
export type RunConfigInput = z.input<typeof RunConfigSchema>;

export const ScoreSchema = z.object({
  values: z.array(z.number()),
  mean: z.number(),
  /** Sample standard deviation; 0 for a single repeat. */
  stdev: z.number(),
});
export type Score = z.infer<typeof ScoreSchema>;

export const EvidenceSchema = z.object({
  kind: z.enum(["path", "candidate", "note"]),
  ref: z.string(),
  why: z.string(),
});

export const HypothesisSchema = z.object({
  title: z.string(),
  rationale: z.string(),
  /** `baseline`, `incumbent`, or a candidate id. */
  parent: z.string(),
  instructions: z.string(),
  evidence: z.array(EvidenceSchema),
});
export type Hypothesis = z.infer<typeof HypothesisSchema>;

export const CandidateStatusSchema = z.enum([
  "pending",
  "running",
  "invalid",
  "evaluated",
  "promoted",
  "failed",
]);
export type CandidateStatus = z.infer<typeof CandidateStatusSchema>;

export const AttemptSchema = z.object({
  n: z.number().int(),
  /** The commit made after this attempt; null when the attempt ended before a commit. */
  sha: z.string().nullable(),
  outcome: z.enum(["evaluated", "invalid", "failed"]),
  /** Why the attempt did not produce a score. */
  reason: z.string().nullable(),
  score: ScoreSchema.nullable(),
  /** Evaluator summary of the last repeat. */
  summary: z.string().nullable(),
  report: z.string().nullable(),
});
export type Attempt = z.infer<typeof AttemptSchema>;

export const NodeSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  /** The commit the candidate was cut from. */
  parentSha: z.string(),
  generation: z.number().int(),
  sha: z.string().nullable(),
  branch: z.string().nullable(),
  status: CandidateStatusSchema,
  hypothesis: HypothesisSchema.nullable(),
  attempts: z.array(AttemptSchema),
  score: ScoreSchema.nullable(),
  /** Signed gain over the incumbent at the end of its generation. */
  gain: z.number().nullable(),
  confidence: z.number().nullable(),
  agentId: z.string().nullable(),
  /** Times an agent was started for this candidate; names its branch after a redo. */
  spawns: z.number().int(),
  failure: z.string().nullable(),
});
export type CandidateNode = z.infer<typeof NodeSchema>;

export const GenerationSchema = z.object({
  n: z.number().int(),
  status: z.enum(["planning", "executing", "evaluated", "committed"]),
  plan: z.array(HypothesisSchema).nullable(),
  candidateIds: z.array(z.string()),
  promotedId: z.string().nullable(),
  /** Incumbent mean after this generation committed. */
  incumbentMean: z.number().nullable(),
  /** Best evaluated candidate mean of this generation. */
  bestMean: z.number().nullable(),
  researcherAgentId: z.string().nullable(),
  spawns: z.number().int(),
});
export type Generation = z.infer<typeof GenerationSchema>;

export const RunStatusSchema = z.enum(["running", "paused", "stopped", "completed", "failed"]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunStateSchema = z.object({
  id: z.string(),
  config: RunConfigSchema,
  repoRoot: z.string(),
  baselineSha: z.string(),
  /** sha256 over the frozen evaluator folder. */
  evaluatorFingerprint: z.string(),
  status: RunStatusSchema,
  /** Why a completed, stopped or failed run ended. */
  reason: z.string().nullable(),
  incumbentId: z.string(),
  nodes: z.record(z.string(), NodeSchema),
  generations: z.array(GenerationSchema),
  spent: z.object({ turns: z.number(), usd: z.number(), activeMs: z.number() }),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type RunState = z.infer<typeof RunStateSchema>;

export const BASELINE_ID = "baseline";

export const RunSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: RunStatusSchema,
  reason: z.string().nullable(),
  generation: z.number(),
  generations: z.number(),
  direction: z.enum(["maximize", "minimize"]),
  baselineObjective: z.number().nullable(),
  incumbentObjective: z.number().nullable(),
  confidence: z.number().nullable(),
  updatedAt: z.number(),
});
export type RunSummary = z.infer<typeof RunSummarySchema>;

export const runsTopic = defineTopic({
  name: "autoresearch.runs",
  value: z.object({ runs: z.array(RunSummarySchema) }),
});

export const NoteSchema = z.object({
  at: z.number(),
  kind: z.enum(["researcher", "executor", "promotion", "system"]),
  text: z.string(),
  candidateId: z.string().nullable(),
  generation: z.number().nullable(),
});
export type Note = z.infer<typeof NoteSchema>;

export const EvalTailSchema = z.object({
  attempt: z.number(),
  repeat: z.number(),
  valid: z.boolean(),
  objective: z.number().nullable(),
  reason: z.string().nullable(),
  summary: z.string().nullable(),
  stdoutTail: z.string(),
  stderrTail: z.string(),
});
export type EvalTail = z.infer<typeof EvalTailSchema>;

const runId = z.object({ runId: z.string() });
const ok = z.object({ ok: z.literal(true) });

export const createRun = defineRpc({
  name: "autoresearch.run.create",
  input: z.object({ config: RunConfigSchema }),
  output: z.object({ runId: z.string() }),
});
export const pauseRun = defineRpc({ name: "autoresearch.run.pause", input: runId, output: ok });
export const resumeRun = defineRpc({ name: "autoresearch.run.resume", input: runId, output: ok });
export const stopRun = defineRpc({ name: "autoresearch.run.stop", input: runId, output: ok });
export const deleteRun = defineRpc({ name: "autoresearch.run.delete", input: runId, output: ok });
export const finalizeRun = defineRpc({
  name: "autoresearch.finalize.request",
  input: z.object({ runId: z.string(), branchName: z.string().trim().min(1).optional() }),
  output: z.object({ branch: z.string(), sha: z.string() }),
});
export const getRun = defineRpc({
  name: "autoresearch.run.get",
  input: z.object({ runId: z.string(), candidateId: z.string().optional() }),
  output: z.object({
    state: RunStateSchema,
    notes: z.array(NoteSchema),
    /** Evaluation tails of `candidateId`; empty when none was asked for. */
    evals: z.array(EvalTailSchema),
  }),
});
