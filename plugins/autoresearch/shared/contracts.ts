import { defineRpc, defineTopic } from "@pimi/plugin";
import { z } from "zod";

/** Largest number of runs the list topic carries. Older runs stay in storage and stay reachable by id. */
export const MAX_LISTED_RUNS = 100;

const AgentSelectionSchema = z.object({
  /** `provider/model` (for example `claude/sonnet` or `opencode/<provider>/<model>`), or a bare provider id whose default model is resolved before starting. */
  provider: z.string().trim().min(1),
  /** Defaults to the provider's unattended mode. */
  modeId: z.string().trim().min(1).optional(),
});

function isRepoPath(value: string): boolean {
  if (!value || value.startsWith("/") || value.startsWith("\\") || /^[a-zA-Z]:/.test(value)) {
    return false;
  }
  return !value.split(/[\\/]/).includes("..");
}

/** A path inside the repository: relative, `/`-separated, no `..`. */
const RepoPathSchema = z
  .string()
  .trim()
  .min(1)
  .refine(isRepoPath, "Use a path inside the repository");

export const ConstraintSchema = z.object({
  metric: z.string().trim().min(1),
  op: z.enum(["<=", ">=", "<", ">"]),
  value: z.number().finite(),
});
export type MetricConstraint = z.infer<typeof ConstraintSchema>;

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
    repeats: z.number().int().min(1).max(20).default(1),
    timeoutSec: z.number().int().min(1).default(3600),
  }),
  /** Repo-relative path prefixes a candidate must not change. Evaluator files are added. */
  protectedPaths: z.array(RepoPathSchema).default([]),
  /** Untracked or ignored repo-relative paths copied fresh into every worktree and never committed. */
  inputs: z.array(RepoPathSchema).default([]),
  /** Untracked or ignored repo-relative paths symlinked into every worktree without copying (datasets, weights, venvs). */
  sharedPaths: z.array(RepoPathSchema).default([]),
  /** Hard metric guardrails. An attempt violating any constraint is marked invalid while keeping its metrics and curves. */
  constraints: z.array(ConstraintSchema).default([]),
  checks: z
    .array(z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }))
    .default([]),
  researcher: AgentSelectionSchema,
  executor: AgentSelectionSchema,
  generations: z.number().int().min(1).default(5),
  candidatesPerGeneration: z.number().int().min(1).default(3),
  parallelism: z.number().int().min(1).default(2),
  /** Concurrent evaluations allowed across workers. Defaults to 1 to avoid GPU OOM and benchmark contention. */
  evalParallelism: z.number().int().min(1).default(1),
  attemptsPerCandidate: z.number().int().min(1).default(3),
  /** When true, an executor retries even after a clean valid evaluation scores worse than its parent. Crashes and check failures always retry up to attemptsPerCandidate. */
  retryScored: z.boolean().default(false),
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

export const ScalarSchema = z.union([z.string(), z.number(), z.boolean()]);
export type Scalar = z.infer<typeof ScalarSchema>;

export const SampleSchema = z.object({
  text: z.string(),
  prompt: z.string().optional(),
  /** Stable key used to line the same sample up across candidates. Defaults to `prompt`, then the index. */
  name: z.string().optional(),
  step: z.number().optional(),
});
export type Sample = z.infer<typeof SampleSchema>;

export const CheckpointSchema = z.object({
  /** Shown and copyable. The plugin never reads, moves or deletes it. */
  path: z.string(),
  name: z.string().optional(),
  step: z.number().optional(),
  metrics: z.record(z.string(), z.number()).optional(),
});
export type Checkpoint = z.infer<typeof CheckpointSchema>;

export const ScoreSchema = z.object({
  values: z.array(z.number()),
  mean: z.number(),
  /** Sample standard deviation; 0 for a single repeat. */
  stdev: z.number(),
  /** Mean of each reported metric over the repeats that reported it. */
  metrics: z.record(z.string(), z.number()),
});
export type Score = z.infer<typeof ScoreSchema>;

export const SpendSchema = z.object({ turns: z.number(), usd: z.number() });
export type Spend = z.infer<typeof SpendSchema>;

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
  startedAt: z.number(),
  finishedAt: z.number(),
  /** Time in the agent turn, and time in checks plus evaluation. */
  agentMs: z.number(),
  evalMs: z.number(),
  spent: SpendSchema,
  /** From the last valid repeat. */
  params: z.record(z.string(), ScalarSchema),
});
export type Attempt = z.infer<typeof AttemptSchema>;

export const CandidatePhaseSchema = z.enum(["queued", "implementing", "checking", "evaluating"]);
export type CandidatePhase = z.infer<typeof CandidatePhaseSchema>;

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
  /** What a running candidate is doing. Null unless status is pending or running. */
  phase: CandidatePhaseSchema.nullable(),
  phaseAt: z.number().nullable(),
  /** The attempt in progress, 1-based. */
  attempt: z.number().int().nullable(),
  startedAt: z.number().nullable(),
  finishedAt: z.number().nullable(),
  spent: SpendSchema,
  /** Params of the kept attempt. */
  params: z.record(z.string(), ScalarSchema),
  /** The noise the candidate was compared against at commit. */
  noise: z.number().nullable(),
  /** One sentence: why it was promoted or not. Set at commit. */
  verdict: z.string().nullable(),
  /** Mean evalMs per repeat of the kept attempt. ETA source for children. */
  evalMs: z.number().nullable(),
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
  /** The researcher's reasoning for the whole plan. */
  reasoning: z.string().nullable(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
  /** Researcher spend only. Candidate spend is on the nodes. */
  spent: SpendSchema,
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
  spent: z.object({
    turns: z.number(),
    usd: z.number(),
    activeMs: z.number(),
    /** When activeMs was last computed while running; null otherwise. Client shows activeMs + (now - at). */
    at: z.number().nullable(),
  }),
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
  kind: z.enum(["human", "researcher", "executor", "evaluation", "promotion", "system", "budget"]),
  text: z.string(),
  candidateId: z.string().nullable(),
  generation: z.number().nullable(),
});
export type Note = z.infer<typeof NoteSchema>;

/** Everything one evaluation (one repeat of one attempt) produced. */
export const EvalRecordSchema = z.object({
  attempt: z.number(),
  repeat: z.number(),
  valid: z.boolean(),
  objective: z.number().nullable(),
  reason: z.string().nullable(),
  summary: z.string().nullable(),
  startedAt: z.number(),
  finishedAt: z.number(),
  metrics: z.record(z.string(), z.number()),
  params: z.record(z.string(), ScalarSchema),
  samples: z.array(SampleSchema),
  checkpoints: z.array(CheckpointSchema),
  artifactsDir: z.string(),
  finalStep: z.number().nullable(),
  totalSteps: z.number().nullable(),
  /** Progress lines that were not JSON, failed the schema, or were over 64 KB. */
  progressSkipped: z.number().int(),
  /** Items cut by a cap (metric names, params, samples, checkpoints). */
  progressDropped: z.number().int(),
  stdoutTail: z.string(),
  stderrTail: z.string(),
});
export type EvalRecord = z.infer<typeof EvalRecordSchema>;

export const SeriesFileSchema = z.object({
  metrics: z.record(z.string(), z.array(z.tuple([z.number(), z.number()]))),
});
export type SeriesFile = z.infer<typeof SeriesFileSchema>;

export const LiveEvalSchema = z.object({
  runId: z.string(),
  candidateId: z.string(),
  attempt: z.number().int(),
  repeat: z.number().int(),
  repeats: z.number().int(),
  startedAt: z.number(),
  step: z.number().nullable(),
  totalSteps: z.number().nullable(),
  /** Milliseconds left in this repeat. From step rate when totalSteps is known, else from the parent's evalMs, else null. */
  etaMs: z.number().nullable(),
  /** Which of the two sources etaMs came from, so the UI can say "based on parent". */
  etaSource: z.enum(["steps", "parent"]).nullable(),
  /** Latest value per metric. */
  metrics: z.record(z.string(), z.number()),
  /** Last 40 kept points of the first 4 metrics, in first-seen order. Feeds sparklines. */
  recent: z.record(z.string(), z.array(z.number())),
  /** Latest compute or machine stats the evaluator reported, such as GPU use. */
  resources: z.record(z.string(), z.union([z.number(), z.string()])),
  /** Last 40 values of each numeric resource. */
  resourcesRecent: z.record(z.string(), z.array(z.number())),
  message: z.string().nullable(),
  /** Last non-empty stdout line, 200 chars. Liveness for evaluators that write no progress. */
  lastLine: z.string().nullable(),
  /** Bumps when the series changed. The client refetches curves on it. */
  seq: z.number().int(),
});
export type LiveEval = z.infer<typeof LiveEvalSchema>;

export const liveTopic = defineTopic({
  name: "autoresearch.live",
  value: z.object({ evals: z.array(LiveEvalSchema) }),
});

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
export const SteerConfigSchema = z.object({
  goal: z.string().trim().min(1).optional(),
  generations: z.number().int().min(1).optional(),
  candidatesPerGeneration: z.number().int().min(1).optional(),
  parallelism: z.number().int().min(1).optional(),
  evalParallelism: z.number().int().min(1).optional(),
  attemptsPerCandidate: z.number().int().min(1).optional(),
  retryScored: z.boolean().optional(),
  minGain: z.number().min(0).optional(),
  noiseFactor: z.number().min(0).optional(),
  repeats: z.number().int().min(1).max(20).optional(),
  timeoutSec: z.number().int().min(1).optional(),
  constraints: z.array(ConstraintSchema).optional(),
  checks: z
    .array(z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }))
    .optional(),
  sharedPaths: z.array(RepoPathSchema).optional(),
  protectedPaths: z.array(RepoPathSchema).optional(),
  budget: z
    .object({
      maxAgentTurns: z.number().int().min(1).nullable().optional(),
      maxCostUsd: z.number().positive().nullable().optional(),
      maxMinutes: z.number().int().min(1).nullable().optional(),
    })
    .optional(),
});
export type SteerConfig = z.infer<typeof SteerConfigSchema>;

export const steerRun = defineRpc({
  name: "autoresearch.run.steer",
  input: z.object({
    runId: z.string(),
    guidance: z.string().trim().min(1).optional(),
    promoteCandidateId: z.string().trim().min(1).optional(),
    config: SteerConfigSchema.optional(),
  }),
  output: ok,
});
export const finalizeRun = defineRpc({
  name: "autoresearch.finalize.request",
  input: z.object({
    runId: z.string(),
    branchName: z.string().trim().min(1).optional(),
    candidateId: z.string().trim().min(1).optional(),
  }),
  output: z.object({ branch: z.string(), sha: z.string() }),
});
const SeriesPointsSchema = z.array(z.tuple([z.number(), z.number()]));

export const getRun = defineRpc({
  name: "autoresearch.run.get",
  input: runId,
  output: z.object({ state: RunStateSchema }),
});
export const getCandidate = defineRpc({
  name: "autoresearch.candidate.request",
  input: z.object({ runId: z.string(), candidateId: z.string() }),
  output: z.object({
    evals: z.array(EvalRecordSchema),
    /** Null until the candidate has a commit. The patch is cut at 64 KB. */
    diff: z
      .object({
        files: z.array(z.object({ path: z.string(), added: z.number(), removed: z.number() })),
        patch: z.string(),
        truncated: z.boolean(),
      })
      .nullable(),
  }),
});
export const getSeries = defineRpc({
  name: "autoresearch.series.request",
  input: z.object({
    runId: z.string(),
    candidateIds: z.array(z.string()).min(1).max(4),
    metrics: z.array(z.string()).max(8).optional(),
  }),
  output: z.object({
    series: z.array(
      z.object({
        candidateId: z.string(),
        attempt: z.number().int(),
        repeat: z.number().int(),
        /** True while the candidate is being evaluated; the points are still growing. */
        live: z.boolean(),
        metrics: z.record(z.string(), SeriesPointsSchema),
      }),
    ),
  }),
});
export const getSamples = defineRpc({
  name: "autoresearch.samples.request",
  input: z.object({ runId: z.string(), candidateIds: z.array(z.string()).min(1).max(4) }),
  output: z.object({
    columns: z.array(
      z.object({
        candidateId: z.string(),
        step: z.number().nullable(),
        samples: z.array(SampleSchema),
      }),
    ),
  }),
});
export const getNotes = defineRpc({
  name: "autoresearch.notes.request",
  input: z.object({
    runId: z.string(),
    /** Only notes older than this `at`. Omit for the newest page. */
    before: z.number().optional(),
    limit: z.number().int().min(1).max(200),
  }),
  output: z.object({
    /** Newest first. */
    notes: z.array(NoteSchema),
    more: z.boolean(),
  }),
});
