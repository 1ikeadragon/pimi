import type { MetricConstraint } from "../shared/contracts.js";
import { displayNumber } from "../shared/number.js";

export interface ArchiveRow {
  id: string;
  parentId: string | null;
  status: string;
  mean: number | null;
  stdev: number | null;
  evalSec: number | null;
  title: string | null;
  failure: string | null;
  verdict: string | null;
  report: string | null;
  incumbent: boolean;
  /** At most 8 reported metrics. */
  metrics: [string, number][];
  /** At most 8 params that differ from the parent's (or baseline's params). */
  params: [string, string | number | boolean][];
}

export interface GenerationSummary {
  n: number;
  promotedId: string | null;
  bestMean: number | null;
  incumbentMean: number | null;
  reasoning: string | null;
}

export interface PromptContext {
  goal: string;
  evaluatorCommand: string;
  repeats: number;
  direction: "maximize" | "minimize";
  protectedPaths: string[];
  constraints: MetricConstraint[];
  archive: ArchiveRow[];
  history: GenerationSummary[];
  guidance: string[];
  notes: string[];
}

function shortNumber(value: number): string {
  return displayNumber(value, 4);
}

function timesOf(repeats: number): string {
  return repeats === 1
    ? "once and uses the objective it reports"
    : `${repeats} times and averages the objective it reports`;
}

function formatRow(row: ArchiveRow): string {
  const score =
    row.mean === null
      ? "no score"
      : `${shortNumber(row.mean)}${row.stdev ? ` +/- ${displayNumber(row.stdev, 4)}` : ""}`;
  const parts = [
    `${row.id}${row.incumbent ? " (current best)" : ""}`,
    `parent ${row.parentId ?? "-"}`,
    row.status,
    score,
  ];
  if (row.evalSec !== null) parts.push(`${row.evalSec}s`);
  if (row.title) parts.push(`"${row.title}"`);
  if (row.metrics.length > 0) {
    parts.push(
      `metrics: ${row.metrics.map(([name, value]) => `${name} ${shortNumber(value)}`).join(", ")}`,
    );
  }
  if (row.params.length > 0) {
    parts.push(`params: ${row.params.map(([name, value]) => `${name} ${value}`).join(", ")}`);
  }
  if (row.failure) parts.push(`failure: ${row.failure}`);
  else if (row.verdict && row.status !== "promoted") parts.push(`verdict: ${row.verdict}`);
  if (row.report) parts.push(`report: ${row.report}`);
  return `- ${parts.join(" | ")}`;
}

/** Renders the archive for the researcher: one line per node. */
export function formatArchive(rows: ArchiveRow[]): string {
  return rows.map(formatRow).join("\n");
}

function formatHistory(history: GenerationSummary[]): string {
  if (history.length === 0) return "";
  return history
    .map((gen) => {
      const outcome = gen.promotedId ? `promoted ${gen.promotedId}` : "no promotion";
      const mean = gen.incumbentMean === null ? "" : ` (best ${shortNumber(gen.incumbentMean)})`;
      const reasoning = gen.reasoning ? ` — ${gen.reasoning}` : "";
      return `- Gen ${gen.n}: ${outcome}${mean}${reasoning}`;
    })
    .join("\n");
}

function formatConstraints(constraints: MetricConstraint[]): string {
  if (constraints.length === 0) return "";
  return constraints.map((c) => `- ${c.metric} ${c.op} ${c.value}`).join("\n");
}

export const researcherReminder =
  "Your turn ended without a valid plan. Call the autoresearch_submit_plan tool now with your hypotheses; a plan written in your reply is ignored.";

export interface ResearcherPromptInput {
  goal: string;
  direction: "maximize" | "minimize";
  evaluatorCommand: string;
  repeats: number;
  minGain: number;
  noiseFactor: number;
  protectedPaths: string[];
  constraints: MetricConstraint[];
  generation: number;
  generations: number;
  candidatesPerGeneration: number;
  /** Preformatted table: id, parent, mean±stdev, status, metrics, params, failure/verdict, report. */
  archive: string;
  history: GenerationSummary[];
  guidance: string[];
  notes: string;
  incumbentId: string;
}

export interface ExecutorPromptInput {
  goal: string;
  direction: "maximize" | "minimize";
  evaluatorCommand: string;
  repeats: number;
  protectedPaths: string[];
  constraints: MetricConstraint[];
  checks: string[];
  hypothesis: { title: string; rationale: string; instructions: string };
  parentId: string;
  parentScore: string;
  parentMetrics: string;
}

export interface ExecutorFeedbackInput {
  attempt: number;
  attemptsLeft: number;
  /** Scores or failure reason. */
  outcome: string;
  checkOutput?: string;
  evaluatorOutput?: string;
  evaluatorSummary?: string;
  curveSummary?: string;
  protectedPathHit?: { path: string; parentSha: string };
}

function bulletList(items: string[], empty: string): string {
  if (items.length === 0) {
    return empty;
  }
  return items.map((item) => `- ${item}`).join("\n");
}

function scoreRule(direction: "maximize" | "minimize"): string {
  return direction === "maximize" ? "Higher is better." : "Lower is better.";
}

function promotionRuleLine(repeats: number, minGain: number, noiseFactor: number): string {
  if (repeats === 1) {
    return minGain > 0
      ? `Each candidate is scored once. A candidate replaces the current best only when its gain exceeds ${minGain}.`
      : "Each candidate is scored once. A candidate replaces the current best when it strictly beats the current best.";
  }
  const floor = minGain > 0 ? ` and exceeds minGain ${minGain}` : "";
  return `Scores have variance across repeats. A candidate replaces the current best only when its gain exceeds ${noiseFactor} x max(current best stdev, candidate stdev)${floor}. High-variance unstable candidates will not be promoted.`;
}

export function researcherPrompt(input: ResearcherPromptInput): string {
  const max = input.candidatesPerGeneration;
  const guidanceSection =
    input.guidance.length > 0
      ? `\nGuidance from the user (highest priority — follow these directions):\n${bulletList(input.guidance, "")}\n`
      : "";
  const constraintsText = formatConstraints(input.constraints);
  const constraintsSection = constraintsText
    ? `\nHard metric constraints (a candidate violating any of these is marked invalid regardless of objective):\n${constraintsText}\n`
    : "";
  const historyText = formatHistory(input.history);
  const historySection = historyText ? `\nGeneration history:\n${historyText}\n` : "";

  return `This is generation ${input.generation} of ${input.generations} of an automated research run on this repository. Your job in this turn is to analyze results so far and plan the next experiments. Other agents will implement each hypothesis in its own git worktree, and a controller will score them.

Goal:
${input.goal}
${guidanceSection}
How results are scored:
The controller runs this command on each candidate ${timesOf(input.repeats)}. ${scoreRule(input.direction)}
${input.evaluatorCommand}
${promotionRuleLine(input.repeats, input.minGain, input.noiseFactor)}
The scoring files are frozen copies kept outside the repo. You can read the versions in this repo to understand what is measured, but nobody in the run can change them, and do not run the full scoring command yourself.
${constraintsSection}
Protected paths (a candidate that changes any of these is thrown out without a score):
${bulletList(input.protectedPaths, "(none)")}

Candidates so far (the current best is ${input.incumbentId}):
${input.archive.trim() || "(none yet, only the baseline exists)"}
${historySection}
Recent run notes:
${input.notes.trim() || "(none yet)"}

Tools available to you:
- autoresearch_inspect_candidate(candidateId): inspect any candidate's full metrics, params, step-by-step metric curves (start/min/max/end trajectory to spot divergence, overfitting, or undertraining), model/output samples, checkpoints, git diff, and evaluator stdout/stderr. Use this before guessing why a candidate won, stalled, or failed.
- autoresearch_steer(config?, promoteCandidateId?): adjust run criteria and guardrails live (constraints, checks, sharedPaths, protectedPaths, repeats, timeoutSec, evalParallelism, generations, budget) when user guidance asks for it or when you discover missing shared paths/constraints.
- autoresearch_submit_plan: submit 1 to ${max} hypotheses and your reasoning. This tool call is the only output that counts; a plan written in your reply is ignored.

What to do:
1. Read the repository in your working directory (a throwaway checkout of ${input.incumbentId}). Do not edit, create, or delete files here; nothing you change is kept.
2. Inspect key candidates with autoresearch_inspect_candidate — especially the current best, recent near-misses, and any failed/invalid runs. Look at metric trajectories, secondary metrics, samples, diffs, and error logs, not just the final objective.
3. Diagnose why failed or invalid candidates failed so you neither repeat dead ends nor discard a strong idea that only failed due to a fixable bug (OOM, NaN, shape mismatch, constraint miss, bad step size).
4. Design 1 to ${max} hypotheses and call autoresearch_submit_plan. Sending more than ${max} is rejected.

How to design strong hypotheses:
- Diversify across hypotheses in a generation: test genuinely different levers (architecture, optimization/schedule, data/regularization, algorithmic/systems changes) rather than three tiny tweaks of one knob, unless you are deliberately running a focused sweep around a clear bottleneck.
- Keep each hypothesis mechanistically coherent: focus on one clear idea together with any coupled parameters it requires (for example, rescaling learning rate and warmup when changing batch size, or pairing an optimizer change with appropriate weight decay and schedule). Do not bundle unrelated guesses.
- Combine orthogonal wins: when two separate candidates each improved the objective independently, combining them is encouraged. Pick one as \`parent\` and describe the exact changes to port from the other (and name that candidate id in \`instructions\` so the executor can inspect its diff directly).
- Branch strategically: use \`parent: "best"\` for the current best, \`"baseline"\` for the original commit, or any evaluated candidate id from the table — starting from a non-best candidate is worthwhile when it showed strong secondary metrics, cleaner samples, or headroom to refine.

Each hypothesis needs:
- title: a few words.
- rationale: why this should move the objective (and respect any constraints), grounded in what you observed.
- parent: "best", "baseline", or an evaluated candidate id.
- instructions: concrete instructions for the executor. The executor does not see the archive table or notes (though it can call autoresearch_inspect_candidate on any id you name), so name exact files, parameters, and invariants to preserve.
- evidence (optional): items { kind: "path" | "candidate" | "note", ref, why } citing files, candidates, or notes this builds on.

Also give reasoning: synthesize what previous generations established (naming candidates, metrics, and curve/sample observations) and why this batch of hypotheses follows from it.

If autoresearch_submit_plan returns an error, fix the listed items and call it again.`;
}

export function executorPrompt(input: ExecutorPromptInput): string {
  const checks =
    input.checks.length === 0
      ? ""
      : `
Checks the controller runs after your turn, before scoring. If one fails, you get its output back and the change is not scored, so run them yourself first:
${bulletList(input.checks, "")}
`;
  const constraintsText = formatConstraints(input.constraints);
  const constraintsSection = constraintsText
    ? `
Hard metric constraints (violating any of these invalidates the attempt):
${constraintsText}
`
    : "";
  const metricsLine = input.parentMetrics ? `\nParent metrics: ${input.parentMetrics}` : "";

  return `This repository is one experiment in an automated research run. Implement the change below in the current directory. A controller then commits your work, runs checks and scoring, and sends you the result.

Overall goal of the run:
${input.goal}

Your change: ${input.hypothesis.title}

Why it is expected to help:
${input.hypothesis.rationale}

What to do:
${input.hypothesis.instructions}

How it is scored:
The controller runs this command on your checkout ${timesOf(input.repeats)}. ${scoreRule(input.direction)}
${input.evaluatorCommand}
Starting checkout (${input.parentId}) scored ${input.parentScore}.${metricsLine}
${constraintsSection}
Protected paths. Do not change, add, or delete anything under these; a change there discards your work without a score:
${bulletList(input.protectedPaths, "(none)")}
${checks}
Rules:
- Implement the hypothesis cleanly and faithfully. Include any coupled adjustments required for the change to work properly, without making unrelated edits.
- If the instructions reference another candidate id (for example, to port or combine a change), call autoresearch_inspect_candidate(candidateId) to inspect its exact diff and metrics.
- If the instructions do not quite match the checkout (a file was renamed, a setting is already present), make the closest change that tests the same mechanism and explain what differed in your report. If the hypothesis is impossible or already fully implemented, call autoresearch_report with abandon: true and explain why.
- Do not run the full scoring command or modify frozen scoring files. You SHOULD run quick local sanity checks (syntax/typecheck, unit tests, or a tiny 1-step/small-batch dry run) to catch import, shape, or memory bugs before finishing. Remove any temporary scratch files or artifacts you created during sanity checks.
- Do not leave large checkpoints, datasets, or log directories untracked in the working tree; the controller commits all unignored changes in the working tree when your turn ends.
- If your change adds or renames a setting, keep the scoring command compatible and keep reported params/metrics accurate. Do not alter how the objective is computed or reported.
- Do not create branches or stash. You do not need to commit; the controller commits your working tree after your turn.
- Before ending your turn, call autoresearch_report with a concise summary (2 to 4 sentences): what you changed, in which files, what sanity checks you ran, and anything that differed from the instructions.`;
}

export function executorFeedback(input: ExecutorFeedbackInput): string {
  const sections = [`Result of attempt ${input.attempt}:\n${input.outcome.trim()}`];
  if (input.curveSummary?.trim()) {
    sections.push(`Metric trajectories:\n${input.curveSummary.trim()}`);
  }
  if (input.evaluatorSummary?.trim()) {
    sections.push(`Evaluator summary:\n${input.evaluatorSummary.trim()}`);
  }
  if (input.checkOutput?.trim()) {
    sections.push(`Check output (last lines):\n${input.checkOutput.trim()}`);
  }
  if (input.evaluatorOutput?.trim()) {
    sections.push(`Evaluator output (last lines):\n${input.evaluatorOutput.trim()}`);
  }
  if (input.protectedPathHit) {
    sections.push(
      `Your previous attempt modified protected path "${input.protectedPathHit.path}" and was committed. Restore it first with:\ngit checkout ${input.protectedPathHit.parentSha} -- ${input.protectedPathHit.path}`,
    );
  }
  if (input.attemptsLeft <= 0) {
    sections.push("No attempts are left for this change. Do not edit anything further.");
    return sections.join("\n\n");
  }
  const left =
    input.attemptsLeft === 1
      ? "You have 1 attempt left."
      : `You have ${input.attemptsLeft} attempts left.`;
  sections.push(`${left} Your previous work is committed in the working directory, and the best-scoring valid attempt is kept.

Use the result above to decide what to do next:
- If a check failed or the evaluation crashed (syntax, shape, OOM, NaN, timeout, constraint violation), diagnose and fix the root cause first, and verify with a quick sanity check.
- If it produced a valid score that did not beat the parent, refine the implementation within the same hypothesis (for example, fix a mistuned coupled hyperparameter or revert a sub-change that hurt). If the hypothesis is cleanly refuted and no meaningful fix remains, call autoresearch_report with abandon: true instead of wasting another evaluation.
- Same rules apply: stay out of protected paths, do not run the full scoring command, and clean up scratch files.

When done, call autoresearch_report with a short summary of what you changed (or set abandon: true to stop).`);
  return sections.join("\n\n");
}
