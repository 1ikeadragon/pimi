import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, readlink, rm, writeFile } from "node:fs/promises";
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
  costUsd: z.number().finite().min(0).optional(),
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

export const INLINE_EVALUATOR_FILENAME = "run_eval";

/** Writes an inline evaluator script into `<evaluatorDir>/run_eval` and marks it executable. */
export async function writeInlineEvaluatorScript(
  evaluatorDirectory: string,
  script: string,
): Promise<string> {
  await mkdir(evaluatorDirectory, { recursive: true });
  const target = path.join(evaluatorDirectory, INLINE_EVALUATOR_FILENAME);
  const content = script.startsWith("#!")
    ? script
    : `#!/usr/bin/env bash\nset -euo pipefail\n${script}\n`;
  await writeFile(target, content, "utf8");
  await chmod(target, 0o755);
  return target;
}

/** One sha256 over every file's path and bytes (or symlink target) in the folder. */
export async function fingerprintDirectory(directory: string): Promise<string> {
  const hash = createHash("sha256");
  for (const file of await listFiles(directory)) {
    const full = path.join(directory, file);
    const info = await lstat(full);
    hash.update(`${file}\0`);
    if (info.isSymbolicLink()) {
      hash.update(`symlink:${await readlink(full)}`);
    } else {
      hash.update(await readFile(full));
    }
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
  /** Remaining USD budget when known, passed as $PIMI_BUDGET_REMAINING_USD so benchmarks can self-throttle. */
  budgetRemainingUsd: number | null;
  paths: EvalPaths;
  live: LiveHub;
  signal: AbortSignal;
}

function buildEvalOutcome(params: {
  shell: Awaited<ReturnType<typeof runShell>>;
  timeoutSec: number;
  parsed: ParsedOutput;
  mergedMetrics: Record<string, number>;
}): {
  valid: boolean;
  objective?: number;
  reason?: string;
  summary: string | null;
  metrics: Record<string, number>;
  costUsd: number;
} {
  const { shell, timeoutSec, parsed, mergedMetrics } = params;
  const output = parsed.ok ? parsed.data : null;
  const costUsd = output?.costUsd ?? 0;
  const summary = output?.summary ?? null;
  if (shell.timedOut) {
    return {
      valid: false,
      reason: `Evaluator timed out after ${timeoutSec}s`,
      summary,
      metrics: mergedMetrics,
      costUsd,
    };
  }
  if (shell.exitCode !== 0) {
    const reason = output?.failure
      ? `Evaluator exited with code ${shell.exitCode}: ${output.failure}`
      : `Evaluator exited with code ${shell.exitCode}`;
    return {
      valid: false,
      reason,
      objective: output?.objective ?? undefined,
      summary,
      metrics: mergedMetrics,
      costUsd,
    };
  }
  if (!parsed.ok || !output) {
    return {
      valid: false,
      reason: parsed.ok ? "Evaluator wrote no output file" : parsed.reason,
      summary: null,
      metrics: mergedMetrics,
      costUsd,
    };
  }
  if (output.valid === false) {
    return {
      valid: false,
      reason: output.failure ?? "Evaluator reported valid: false",
      objective: output.objective ?? undefined,
      summary,
      metrics: mergedMetrics,
      costUsd,
    };
  }
  if (output.objective === undefined || output.objective === null) {
    return {
      valid: false,
      reason: "Evaluator output is missing a finite objective",
      summary,
      metrics: mergedMetrics,
      costUsd,
    };
  }
  return { valid: true, objective: output.objective, summary, metrics: mergedMetrics, costUsd };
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
    `output-${options.candidateId}-${options.attempt}-${options.repeat}.json`,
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
        ...(options.budgetRemainingUsd !== null
          ? { PIMI_BUDGET_REMAINING_USD: options.budgetRemainingUsd.toFixed(4) }
          : {}),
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
    costUsd?: number;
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
    costUsd: parts.costUsd ?? 0,
  });
  if (shell.aborted) return record({ valid: false, reason: "Evaluation was cancelled" });
  const headAfter = await headOf(options.worktree);
  const statusAfter = await trackedStatus(options.worktree);
  if (headAfter !== headBefore || statusAfter !== statusBefore) {
    const detail =
      headAfter !== headBefore
        ? `HEAD moved from ${headBefore.slice(0, 10)} to ${headAfter.slice(0, 10)}`
        : statusAfter.split("\n").filter(Boolean).slice(0, 8).join(", ");
    return record({
      valid: false,
      reason: `Evaluator modified the candidate (${detail || "tracked files changed"})`,
    });
  }
  await assertEvaluatorIntact(options.evaluatorDirectory, options.fingerprint);
  // Read $PIMI_OUTPUT even on non-zero exit or timeout so structured failure reasons, metrics,
  // samples, and evaluator-reported costUsd are never lost.
  const parsed = await readEvaluatorOutput(outputPath);
  let mergedMetrics = fallbackMetrics;
  if (parsed.ok) {
    collected.addParams(parsed.data.params);
    collected.addSamples(parsed.data.samples, tailer.step);
    collected.addCheckpoints(parsed.data.checkpoints, tailer.step);
    mergedMetrics = {
      ...fallbackMetrics,
      ...collected.cleanMetrics(nonNullMetrics(parsed.data.metrics)),
    };
  }
  return record(buildEvalOutcome({ shell, timeoutSec: options.timeoutSec, parsed, mergedMetrics }));
}
