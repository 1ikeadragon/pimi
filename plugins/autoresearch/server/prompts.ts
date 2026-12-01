import { displayNumber } from "../shared/number.js";
export interface ArchiveRow {
  id: string;
  parentId: string | null;
  status: string;
  mean: number | null;
  stdev: number | null;
  title: string | null;
  report: string | null;
  incumbent: boolean;
  /** At most 8 reported metrics. */
  metrics: [string, number][];
  /** At most 8 params that differ from the parent's. */
  params: [string, string | number | boolean][];
}

export interface PromptContext {
  goal: string;
  evaluatorCommand: string;
  repeats: number;
  direction: "maximize" | "minimize";
  protectedPaths: string[];
  archive: ArchiveRow[];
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
      : `${row.mean}${row.stdev ? ` +/- ${displayNumber(row.stdev, 4)}` : ""}`;
  const parts = [
    `${row.id}${row.incumbent ? " (current best)" : ""}`,
    `parent ${row.parentId ?? "-"}`,
  ];
  parts.push(`${row.status}`, score);
  if (row.title) parts.push(`"${row.title}"`);
  if (row.metrics.length > 0) {
    parts.push(
      `metrics: ${row.metrics.map(([name, value]) => `${name} ${shortNumber(value)}`).join(", ")}`,
    );
  }
  if (row.params.length > 0) {
    parts.push(`params: ${row.params.map(([name, value]) => `${name} ${value}`).join(", ")}`);
  }
  if (row.report) parts.push(`report: ${row.report}`);
  return `- ${parts.join(" | ")}`;
}
/** Renders the archive for the researcher: one line per node. */
export function formatArchive(rows: ArchiveRow[]): string {
  return rows.map(formatRow).join("\n");
}

export const researcherReminder =
  "Your turn ended without a valid plan. Call the autoresearch_submit_plan tool now with your hypotheses; a plan written in your reply is ignored.";

export interface ResearcherPromptInput {
  goal: string;
  direction: "maximize" | "minimize";
  evaluatorCommand: string;
  repeats: number;
  protectedPaths: string[];
  generation: number;
  generations: number;
  candidatesPerGeneration: number;
  /** Preformatted table: id, parent, mean±stdev, status, hypothesis, report. */
  archive: string;
  notes: string;
  incumbentId: string;
}

export interface ExecutorPromptInput {
  goal: string;
  direction: "maximize" | "minimize";
  evaluatorCommand: string;
  repeats: number;
  protectedPaths: string[];
  checks: string[];
  hypothesis: { title: string; rationale: string; instructions: string };
  parentScore: string;
}

export interface ExecutorFeedbackInput {
  attempt: number;
  attemptsLeft: number;
  /** Scores or failure reason. */
  outcome: string;
  checkOutput?: string;
  evaluatorSummary?: string;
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

export function researcherPrompt(input: ResearcherPromptInput): string {
  const max = input.candidatesPerGeneration;
  return `This is generation ${input.generation} of ${input.generations} of an automated improvement run on this repository. Your job in this turn is to plan the next experiments. Other agents will implement them, each in its own checkout, and a controller will score the results.

Goal:
${input.goal}

How results are scored:
The controller runs this command on each candidate ${timesOf(input.repeats)}. ${scoreRule(input.direction)}
${input.evaluatorCommand}
The scoring files are frozen copies kept outside the repo. You can read the versions in this repo to learn what is measured, but nobody in the run can change them, and you should not try to run the scoring yourself.

Protected paths (a candidate that changes any of these is thrown out without a score):
${bulletList(input.protectedPaths, "(none)")}

Candidates so far (the current best is ${input.incumbentId}):
${input.archive.trim() || "(none yet, only the baseline exists)"}

Scores are noisy. A candidate replaces the current best only when it wins by clearly more than the ± spread, so two means that differ by less than their spread tell you nothing about which is better.

Run notes:
${input.notes.trim() || "(none yet)"}

What to do:
1. Read the repository. Your working directory is a throwaway checkout of ${input.incumbentId}. Do not edit, create, or delete files here; nothing you change is kept.
2. Read the candidate table and the notes. Work out why the failed and invalid candidates failed, so you neither repeat them nor drop an idea that only failed because of a fixable mistake.
3. Call the autoresearch_submit_plan tool with 1 to ${max} hypotheses and your reasoning. Sending more than ${max} is rejected. This tool call is the only output that counts; a plan written in your reply is ignored.

Each hypothesis needs:
- title: a few words.
- rationale: why this should move the objective, in one or two sentences.
- parent: the commit the executor starts from. Use "best" for the current best, "baseline" for the original, or a candidate id from the table that has a score. Starting from a candidate that is not the current best is worth it when it tried something promising that scored a little short or was not followed up.
- instructions: what the executor should change. The executor sees only this hypothesis, not the table or the notes, so name the files and say exactly what to change and what to leave alone.
- evidence: at least one item showing what the hypothesis is based on. Each item is { kind, ref, why }:
  - kind "path": ref is a repo-relative file path that exists in the parent commit you chose.
  - kind "candidate": ref is a candidate id from the table.
  - kind "note": ref is a short quote from the run notes.

Also give reasoning: what you learned from the candidates so far and why this plan follows from it. Name the candidates and numbers you relied on. Example: "c2-1 cut val_loss from 2.21 to 2.05 by lowering the rate, but c2-3 shows the gain disappears below 1e-4. Throughput did not change in either. So this generation keeps the c2-1 rate and tests three changes it has not been combined with."

Make the hypotheses different from each other. Three variants of one idea teach less than three separate ideas, and if all of them share one flaw the whole generation is wasted. Keep each hypothesis to one change, so its score says whether that change helped.

Example of one hypothesis (the shape only; yours must come from this repository):
{
  "title": "Cache parsed config between requests",
  "rationale": "c1-2 showed config parsing is about 30% of request time, and it is repeated on every request.",
  "parent": "best",
  "instructions": "In src/config/load.ts, keep the parsed config in a module-level variable keyed by the file's mtime and return it when the mtime has not changed. Do not change the config file format or anything under bench/.",
  "evidence": [
    { "kind": "path", "ref": "src/config/load.ts", "why": "parses the file on every call" },
    { "kind": "candidate", "ref": "c1-2", "why": "its report measured parsing at 30% of request time" }
  ]
}

If the tool returns an error, it lists what is wrong. Fix those items and call it again.`;
}

export function executorPrompt(input: ExecutorPromptInput): string {
  const checks =
    input.checks.length === 0
      ? ""
      : `
Checks the controller runs after your turn, before scoring. If one fails, you get its output back and the change is not scored, so run them yourself first:
${bulletList(input.checks, "")}
`;
  return `This repository is one experiment in an automated improvement run. Implement the change below in the current directory. A controller then commits your work, scores it, and sends you the result.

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
The checkout you started from scored ${input.parentScore}. Your change needs to beat that.

The scoring files are frozen copies kept outside this repository, so do not run or edit the scoring command; running it here would not give you the real score. The score comes back to you after your turn, and if it has not improved you get another try.

Protected paths. Do not change, add, or delete anything under these; a change there discards your work without a score:
${bulletList(input.protectedPaths, "(none)")}
${checks}
Rules:
- Make only the change described above. Unrelated edits make the score impossible to interpret.
- If the instructions do not fit what you find in the repository (a file is missing, the code already does this), make the closest change that serves the same idea and say so in your report.
- If your change adds or renames a setting, make sure the scoring command can still read it. Do not edit how results are reported.
- Do not commit, create branches, or stash. The controller commits everything in the working tree when your turn ends, so remove any scratch files you created.
- When you are finished, call the autoresearch_report tool with a summary of two to four sentences: what you changed, in which files, and anything that turned out different from the instructions.

Example summary: "Cached the parsed config in src/config/load.ts, keyed by file mtime. The instructions also named src/config/watch.ts, but it does not exist in this checkout, so nothing was changed there."`;
}

export function executorFeedback(input: ExecutorFeedbackInput): string {
  const sections = [`Result of attempt ${input.attempt}:\n${input.outcome.trim()}`];
  if (input.checkOutput?.trim()) {
    sections.push(`Check output (last lines):\n${input.checkOutput.trim()}`);
  }
  if (input.evaluatorSummary?.trim()) {
    sections.push(`Scoring output:\n${input.evaluatorSummary.trim()}`);
  }
  if (input.attemptsLeft <= 0) {
    sections.push("No attempts are left for this change. Do not edit anything further.");
    return sections.join("\n\n");
  }
  const left =
    input.attemptsLeft === 1
      ? "You have 1 attempt left."
      : `You have ${input.attemptsLeft} attempts left.`;
  sections.push(`${left} Your previous work is committed and is still in the working directory, and the best-scoring attempt is the one that is kept, so a worse attempt costs nothing.

Use the result above to decide what to do next:
- If a check or the scoring failed, fix the cause of that failure first.
- If it was scored but did not beat the starting score, change the approach within the same idea, or undo the part that hurt. Repeating the same edit will give the same score.
- The same rules apply: stay out of the protected paths, do not run or edit the scoring command, and do not commit.

When you are done, call autoresearch_report again with a short summary of what you changed in this attempt.`);
  return sections.join("\n\n");
}
