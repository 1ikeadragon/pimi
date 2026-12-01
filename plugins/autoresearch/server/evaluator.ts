import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  CheckpointSchema,
  SampleSchema,
  ScalarSchema,
  type EvalRecord,
} from "../shared/contracts.js";
import { headOf, trackedStatus } from "./git.js";
import { ProgressTailer, type LiveHub } from "./progress.js";
import { runShell } from "./shell.js";
import type { EvalPaths } from "./store.js";

const OutputSchema = z.object({
  objective: z.number().finite().nullable().optional(),
  metrics: z.record(z.string(), z.number().finite().nullable()).optional(),
  params: z.record(z.string(), ScalarSchema).optional(),
  samples: z.array(SampleSchema).optional(),
  checkpoints: z.array(CheckpointSchema).optional(),
  summary: z.string().optional(),
  valid: z.boolean().optional(),
  failure: z.string().optional(),
});

type ParsedOutput =
  | { ok: true; data: z.output<typeof OutputSchema> }
  | { ok: false; reason: string };

async function readEvaluatorOutput(outputPath: string): Promise<ParsedOutput> {
  let raw: string;
  try {
    raw = await readFile(outputPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ok: false, reason: "Evaluator wrote no output file" };
    }
    throw error;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "Evaluator output is not valid JSON" };
  }
  const parsed = OutputSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      reason: `Evaluator output is malformed: ${parsed.error.issues[0]?.message ?? "invalid"}`,
    };
  }
  return { ok: true, data: parsed.data };
}

function nonNullMetrics(
  raw: Record<string, number | null> | undefined,
): Record<string, number> | undefined {
  if (!raw) return undefined;
  const kept: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== null) kept[key] = value;
  }
  return kept;
}

/** Thrown when the frozen evaluator folder no longer matches its fingerprint. The run must stop. */
export class EvaluatorDriftError extends Error {}

async function listFiles(directory: string, base = ""): Promise<string[]> {
  const entries = await readdir(path.join(directory, base), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relative = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await listFiles(directory, relative)));
    else files.push(relative);
  }
  return files.sort();
}

/** One sha256 over every file's path and bytes in the folder. */
export async function fingerprintDirectory(directory: string): Promise<string> {
  const hash = createHash("sha256");
  for (const file of await listFiles(directory)) {
    hash.update(`${file}\0`);
    hash.update(await readFile(path.join(directory, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export async function assertEvaluatorIntact(directory: string, expected: string): Promise<void> {
  if ((await fingerprintDirectory(directory)) !== expected) {
    throw new EvaluatorDriftError(
      `Evaluator files in ${directory} changed since the run started. The run cannot trust its scores.`,
    );
  }
}

export interface EvaluateOptions {
  command: string;
  timeoutSec: number;
  repoRoot: string;
  worktree: string;
  evaluatorDirectory: string;
  fingerprint: string;
  /** Where the output file goes; the file is created fresh for this evaluation. */
  scratchDirectory: string;
  runId: string;
  candidateId: string;
  parentId: string | null;
  generation: number;
  attempt: number;
  repeat: number;
  repeats: number;
  /** 0-based concurrency slot for GPU / device pinning (e.g. CUDA_VISIBLE_DEVICES=$PIMI_SLOT). */
  slot: number;
  /** Artifacts directory of the parent's kept attempt, if any, for warm-starting checkpoints. */
  parentArtifactsDir: string | null;
  /** Mean evaluation time per repeat of the parent, for the ETA before steps are known. */
  parentEvalMs: number | null;
  paths: EvalPaths;
  live: LiveHub;
  signal: AbortSignal;
}

/**
 * One evaluation of the checked-out candidate. It is invalid when the process fails, times out,
 * writes no readable output, reports `valid: false`, or leaves the candidate's HEAD or tracked
 * files different from before. Progress lines and artifacts never affect validity.
 */
export async function evaluateOnce(options: EvaluateOptions): Promise<EvalRecord> {
  await assertEvaluatorIntact(options.evaluatorDirectory, options.fingerprint);
  const headBefore = await headOf(options.worktree);
  const statusBefore = await trackedStatus(options.worktree);
  await mkdir(options.scratchDirectory, { recursive: true });
  await mkdir(options.paths.artifacts, { recursive: true });
  const outputPath = path.join(
    options.scratchDirectory,
    `output-${options.attempt}-${options.repeat}.json`,
  );
  await rm(outputPath, { force: true });
  const startedAt = Date.now();
  const tailer = new ProgressTailer(options.paths.progress, () => options.live.touch());
  await tailer.start();
  const detach = options.live.attach(
    {
      runId: options.runId,
      candidateId: options.candidateId,
      attempt: options.attempt,
      repeat: options.repeat,
      repeats: options.repeats,
      startedAt,
      parentEvalMs: options.parentEvalMs,
    },
    tailer,
  );
  let shell: Awaited<ReturnType<typeof runShell>>;
  try {
    shell = await runShell({
      command: options.command,
      cwd: options.worktree,
      env: {
        PIMI_REPO: options.repoRoot,
        PIMI_CANDIDATE: options.worktree,
        PIMI_EVALUATOR: options.evaluatorDirectory,
        PIMI_OUTPUT: outputPath,
        PIMI_PROGRESS: options.paths.progress,
        PIMI_ARTIFACTS: options.paths.artifacts,
        PIMI_PARENT_ARTIFACTS: options.parentArtifactsDir ?? "",
        PIMI_RUN_ID: options.runId,
        PIMI_CANDIDATE_ID: options.candidateId,
        PIMI_PARENT_ID: options.parentId ?? "",
        PIMI_GENERATION: String(options.generation),
        PIMI_ATTEMPT: String(options.attempt),
        PIMI_REPEAT: String(options.repeat),
        PIMI_SLOT: String(options.slot),
      },
      timeoutMs: options.timeoutSec * 1000,
      signal: options.signal,
      onOutputLine: (line) => tailer.noteLine(line),
    });
  } finally {
    try {
      await tailer.stop();
      await tailer.writeSeries(options.paths.series);
    } finally {
      detach();
    }
  }
  const { collected } = tailer;
  const fallbackMetrics = collected.cleanMetrics(tailer.metrics());
  const record = (parts: {
    valid: boolean;
    objective?: number;
    reason?: string;
    summary?: string | null;
    metrics?: Record<string, number>;
  }): EvalRecord => ({
    attempt: options.attempt,
    repeat: options.repeat,
    valid: parts.valid,
    objective: parts.objective ?? null,
    reason: parts.reason ?? null,
    summary: parts.summary ?? null,
    startedAt,
    finishedAt: Date.now(),
    metrics: parts.metrics ?? fallbackMetrics,
    params: collected.paramsRecord(),
    samples: collected.samplesList(),
    checkpoints: collected.checkpointsList(),
    artifactsDir: options.paths.artifacts,
    finalStep: tailer.step,
    totalSteps: tailer.totalSteps,
    progressSkipped: tailer.skipped,
    progressDropped: collected.dropped,
    stdoutTail: shell.stdoutTail,
    stderrTail: shell.stderrTail,
  });
  const invalid = (
    reason: string,
    extra: { objective?: number; summary?: string | null; metrics?: Record<string, number> } = {},
  ): EvalRecord => record({ valid: false, reason, ...extra });
  if (shell.aborted) return invalid("Evaluation was cancelled");
  // The evaluator ran in the candidate's checkout. It must leave the commit and tracked files alone.
  if (
    (await headOf(options.worktree)) !== headBefore ||
    (await trackedStatus(options.worktree)) !== statusBefore
  ) {
    return invalid("Evaluator modified the candidate");
  }
  await assertEvaluatorIntact(options.evaluatorDirectory, options.fingerprint);
  if (shell.timedOut) return invalid(`Evaluator timed out after ${options.timeoutSec}s`);
  if (shell.exitCode !== 0) return invalid(`Evaluator exited with code ${shell.exitCode}`);
  const parsed = await readEvaluatorOutput(outputPath);
  if (!parsed.ok) return invalid(parsed.reason);
  const output = parsed.data;
  // Merge final diagnostics even when valid: false so failed/diverged runs keep params, samples, checkpoints, and metrics.
  collected.addParams(output.params);
  collected.addSamples(output.samples, tailer.step);
  collected.addCheckpoints(output.checkpoints, tailer.step);
  const mergedMetrics = {
    ...fallbackMetrics,
    ...collected.cleanMetrics(nonNullMetrics(output.metrics)),
  };
  if (output.valid === false) {
    return invalid(output.failure ?? "Evaluator reported valid: false", {
      objective: output.objective ?? undefined,
      summary: output.summary ?? null,
      metrics: mergedMetrics,
    });
  }
  if (output.objective === undefined || output.objective === null) {
    return invalid("Evaluator output is missing a finite objective", {
      summary: output.summary ?? null,
      metrics: mergedMetrics,
    });
  }
  return record({
    valid: true,
    objective: output.objective,
    summary: output.summary ?? null,
    metrics: mergedMetrics,
  });
}
