import { defineRpc, defineTopic } from "@pimi/plugin";
import { z } from "zod";

/** Largest number of runs the list topic carries. Older runs stay in storage and stay reachable by id. */
export const MAX_LISTED_RUNS = 100;

const AgentSelectionSchema = z.object({
  provider: z
    .string()
    .trim()
    .min(1)
    .describe(
      'Provider and model ("claude/sonnet", "codex/gpt-5.4", "opencode/<provider>/<model>"), or a bare provider id whose default model is resolved automatically.',
    ),
  modeId: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Optional provider permission mode id; defaults to the provider's unattended mode."),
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

export const EvaluatorKindSchema = z.enum(["command", "agent", "hybrid"]);
export type EvaluatorKind = z.infer<typeof EvaluatorKindSchema>;

export const EvaluatorConfigSchema = z
  .object({
    kind: EvaluatorKindSchema.default("command").describe(
      '"command": shell command writes JSON to $PIMI_OUTPUT; "agent": a Pimi judge agent inspects the candidate and scores it against rubric/goal using autoresearch_score; "hybrid": runs command first, then the judge agent scores the candidate using the command output and rubric.',
    ),
    command: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        'Shell command run in the candidate checkout (optional when kind="agent" or when script is provided; defaults to "$PIMI_EVALUATOR/run_eval" when script is set). Receives $PIMI_OUTPUT, $PIMI_PROGRESS, $PIMI_ARTIFACTS, $PIMI_BUDGET_REMAINING_USD, etc.',
      ),
    script: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Optional inline evaluator script written directly into the run's frozen evaluator folder ($PIMI_EVALUATOR/run_eval, executable) so you do not have to commit an eval script into the user's git branch.",
      ),
    rubric: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        'Grading criteria / instructions for "agent" or "hybrid" judge evaluations (what makes a candidate score higher, secondary metrics to record, edge cases to penalize).',
      ),
    judge: AgentSelectionSchema.optional().describe(
      'Optional provider/model for the judge agent when kind is "agent" or "hybrid" (defaults to researcher).',
    ),
    files: z
      .array(RepoPathSchema)
      .default([])
      .describe(
        "Repo-relative files or folders copied into the frozen $PIMI_EVALUATOR folder. Read from baseRef commit if present, or copied from the working tree if uncommitted.",
      ),
    direction: z
      .enum(["maximize", "minimize"])
      .default("maximize")
      .describe('Whether higher ("maximize") or lower ("minimize") objective values are better.'),
    repeats: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(1)
      .describe(
        "Number of evaluation repeats per attempt (1 for deterministic/expensive runs, 3+ for noisy benchmarks).",
      ),
    timeoutSec: z
      .number()
      .int()
      .min(1)
      .default(3600)
      .describe("Max seconds per evaluation repeat before timing out."),
  })
  .refine(
    (value) => value.kind === "agent" || Boolean(value.command?.trim() || value.script?.trim()),
    'Evaluator requires "command" or "script" unless kind is "agent".',
  );

export const RunConfigSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe("Short human-readable run name (auto-derived from goal when omitted)."),
  directory: z
    .string()
    .trim()
    .min(1)
    .describe("Repository directory to optimize (defaults to caller workspace cwd)."),
  baseRef: z
    .string()
    .trim()
    .min(1)
    .default("HEAD")
    .describe(
      'Baseline git ref/commit (default "HEAD"). Pass "WORKTREE" to snapshot uncommitted working-tree changes as the baseline without touching the user\'s branch.',
    ),
  goal: z
    .string()
    .trim()
    .min(1)
    .describe("Plain-English research objective, domain context, and what success looks like."),
  evaluator: EvaluatorConfigSchema,
  protectedPaths: z
    .array(RepoPathSchema)
    .default([])
    .describe(
      "Repo-relative paths candidates must never modify (evaluator.files are added automatically).",
    ),
  inputs: z
    .array(RepoPathSchema)
    .default([])
    .describe(
      "Untracked/ignored repo-relative files copied fresh into worktrees before every eval repeat and never committed.",
    ),
  sharedPaths: z
    .array(RepoPathSchema)
    .default([])
    .describe(
      "Large untracked/ignored repo-relative paths symlinked into worktrees without copying (datasets, weights, venvs, caches).",
    ),
  constraints: z
    .array(ConstraintSchema)
    .default([])
    .describe(
      'Hard secondary metric guardrails, e.g. [{ metric: "cost_per_task", op: "<=", value: 0.5 }].',
    ),
  checks: z
    .array(z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }))
    .default([])
    .describe(
      "Fast sanity checks (typecheck, unit tests) run before scoring; failures return feedback to the executor.",
    ),
  researcher: AgentSelectionSchema.describe(
    "Agent that analyzes results and designs hypotheses each generation.",
  ),
  executor: AgentSelectionSchema.describe(
    "Agent that implements each hypothesis in an isolated worktree.",
  ),
  generations: z
    .number()
    .int()
    .min(1)
    .default(5)
    .describe(
      "Max generations to run. When a budget is set in autoresearch_start and generations is omitted, defaults to 100 so the budget drives stopping.",
    ),
  candidatesPerGeneration: z
    .number()
    .int()
    .min(1)
    .default(3)
    .describe("Max hypotheses planned and tested per generation."),
  parallelism: z
    .number()
    .int()
    .min(1)
    .default(2)
    .describe("Max candidate executors running concurrently."),
  evalParallelism: z
    .number()
    .int()
    .min(1)
    .default(1)
    .describe(
      "Max evaluations running concurrently (1 avoids GPU OOM / CPU benchmark contention; pinned via $PIMI_SLOT).",
    ),
  attemptsPerCandidate: z
    .number()
    .int()
    .min(1)
    .default(3)
    .describe("Max implementation/fix attempts per candidate before giving up."),
  retryScored: z
    .boolean()
    .default(false)
    .describe("When true, retry even after a valid score that did not beat its parent."),
  minGain: z
    .number()
    .min(0)
    .default(0)
    .describe("Minimum objective improvement required to promote a candidate."),
  noiseFactor: z
    .number()
    .min(0)
    .default(2)
    .describe("Required gain multiple over repeat stdev for promotion when repeats > 1."),
  budget: z
    .object({
      maxAgentTurns: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Stop after this many agent turns."),
      maxCostUsd: z
        .number()
        .positive()
        .optional()
        .describe(
          "Total USD budget across researcher, executor, judge, and evaluator-reported costUsd.",
        ),
      maxMinutes: z.number().int().min(1).optional().describe("Active wall-clock minute cap."),
      maxCandidateCostUsd: z
        .number()
        .positive()
        .optional()
        .describe(
          "Optional soft cap on USD spent on a single candidate before stopping further retries.",
        ),
    })
    .default({})
    .describe("Optional stopping budgets (USD, active minutes, agent turns)."),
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
  stdev: z.number().default(0),
  /** Mean of each reported metric over the repeats that reported it. */
  metrics: z.record(z.string(), z.number()).default({}),
});
export type Score = z.infer<typeof ScoreSchema>;

export const SpendSchema = z.object({ turns: z.number().default(0), usd: z.number().default(0) });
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
  phase: CandidatePhaseSchema.nullable().default(null),
  phaseAt: z.number().nullable().default(null),
  /** The attempt in progress, 1-based. */
  attempt: z.number().int().nullable().default(null),
  startedAt: z.number().nullable().default(null),
  finishedAt: z.number().nullable().default(null),
  spent: SpendSchema.default({ turns: 0, usd: 0 }),
  /** Params of the kept attempt. */
  params: z.record(z.string(), ScalarSchema).default({}),
  /** The noise the candidate was compared against at commit. */
  noise: z.number().nullable().default(null),
  /** One sentence: why it was promoted or not. Set at commit. */
  verdict: z.string().nullable().default(null),
  /** Mean evalMs per repeat of the kept attempt. ETA source for children. */
  evalMs: z.number().nullable().default(null),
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
  reasoning: z.string().nullable().default(null),
  startedAt: z.number().default(0),
  finishedAt: z.number().nullable().default(null),
  /** Researcher spend only. Candidate spend is on the nodes. */
  spent: SpendSchema.default({ turns: 0, usd: 0 }),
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
  /** Incremented whenever the evaluator command/script/rubric is steered mid-run. */
  evaluatorVersion: z.number().int().min(1).default(1),
  /** Set when evaluator changes mid-run so the incumbent is re-scored on the new evaluator before comparing new candidates. */
  incumbentNeedsRescore: z.boolean().default(false),
  /** Concrete hypotheses injected by user/chat via autoresearch_enqueue for upcoming generations. */
  queuedHypotheses: z.array(HypothesisSchema).default([]),
  status: RunStatusSchema,
  /** Why a completed, stopped or failed run ended. */
  reason: z.string().nullable(),
  incumbentId: z.string(),
  nodes: z.record(z.string(), NodeSchema),
  generations: z.array(GenerationSchema),
  spent: z.object({
    turns: z.number(),
    usd: z.number(),
    evalUsd: z.number().default(0),
    activeMs: z.number(),
    /** When activeMs was last computed while running; null otherwise. Client shows activeMs + (now - at). */
    at: z.number().nullable().default(null),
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
  /** Optional USD cost reported by the evaluator ($PIMI_OUTPUT.costUsd) or spent by an agentic judge. */
  costUsd: z.number().default(0),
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
  goal: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Updated research goal for upcoming generations."),
  generations: z.number().int().min(1).optional().describe("Updated max generation limit."),
  candidatesPerGeneration: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Updated hypotheses per generation."),
  parallelism: z.number().int().min(1).optional().describe("Updated concurrent executor limit."),
  evalParallelism: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Updated concurrent evaluator limit."),
  attemptsPerCandidate: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Updated retry attempts per candidate."),
  retryScored: z
    .boolean()
    .optional()
    .describe("Whether to retry valid candidates that did not beat their parent."),
  minGain: z.number().min(0).optional().describe("Minimum improvement required for promotion."),
  noiseFactor: z
    .number()
    .min(0)
    .optional()
    .describe("Stdev multiplier for multi-repeat promotion."),
  repeats: z
    .number()
    .int()
    .min(1)
    .max(20)
    .optional()
    .describe("Updated evaluation repeats per attempt."),
  timeoutSec: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Updated per-repeat evaluation timeout in seconds."),
  researcher: AgentSelectionSchema.optional().describe(
    "Switch researcher provider/model for future generations.",
  ),
  executor: AgentSelectionSchema.optional().describe(
    "Switch executor provider/model for future candidates.",
  ),
  evaluator: z
    .object({
      kind: EvaluatorKindSchema.optional(),
      command: z.string().trim().min(1).optional(),
      script: z.string().min(1).optional(),
      rubric: z.string().trim().min(1).optional(),
      judge: AgentSelectionSchema.optional(),
    })
    .optional()
    .describe(
      "Update the evaluator mid-run (bumps evaluatorVersion and automatically re-scores the current best so comparisons stay apples-to-apples).",
    ),
  constraints: z.array(ConstraintSchema).optional().describe("Replace hard metric guardrails."),
  checks: z
    .array(z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }))
    .optional()
    .describe("Replace pre-scoring checks."),
  sharedPaths: z.array(RepoPathSchema).optional().describe("Replace symlinked sharedPaths."),
  protectedPaths: z.array(RepoPathSchema).optional().describe("Replace protectedPaths."),
  budget: z
    .object({
      maxAgentTurns: z
        .number()
        .int()
        .min(1)
        .nullable()
        .optional()
        .describe("Agent turn cap (null to clear)."),
      maxCostUsd: z
        .number()
        .positive()
        .nullable()
        .optional()
        .describe("Total USD cap (null to clear)."),
      maxMinutes: z
        .number()
        .int()
        .min(1)
        .nullable()
        .optional()
        .describe("Active minutes cap (null to clear)."),
      maxCandidateCostUsd: z
        .number()
        .positive()
        .nullable()
        .optional()
        .describe("Per-candidate USD cap (null to clear)."),
    })
    .optional()
    .describe("Update or clear stopping budgets."),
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
