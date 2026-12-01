import { mkdir, open, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { displayNumber } from "../shared/number.js";
import {
  CheckpointSchema,
  SampleSchema,
  ScalarSchema,
  type Checkpoint,
  type LiveEval,
  type Sample,
  type Scalar,
  type SeriesFile,
} from "../shared/contracts.js";

const POLL_MS = 1000;
const MAX_READ_BYTES = 512 * 1024;
const MAX_LINE_BYTES = 256 * 1024;
const MAX_POINTS = 400;
const MAX_NAMES = 64;
const MAX_KEY_LENGTH = 64;
const MAX_PARAM_TEXT = 300;
const MAX_SAMPLE_TEXT = 16000;
const MAX_SAMPLE_PROMPT = 4000;
const MAX_SAMPLE_NAME = 200;
const MAX_SAMPLE_STEPS = 12;
const MAX_SAMPLES_PER_STEP = 20;
const MAX_CHECKPOINTS = 50;
const MAX_MESSAGE = 200;
const RECENT_METRICS = 4;
const RECENT_POINTS = 40;
const MAX_RESOURCES = 24;
const MAX_RESOURCE_TEXT = 80;
const PUBLISH_MS = 1000;

const ProgressLineSchema = z.object({
  step: z.number().finite().optional(),
  totalSteps: z.number().finite().positive().optional(),
  metrics: z.record(z.string(), z.number().finite().nullable()).optional(),
  params: z.record(z.string(), ScalarSchema).optional(),
  samples: z.array(SampleSchema).optional(),
  checkpoints: z.array(CheckpointSchema).optional(),
  /** Live compute or machine stats, such as GPU use or a remote runtime's quota. Not kept after the evaluation. */
  resources: z.record(z.string(), z.union([z.number().finite(), z.string()])).optional(),
  message: z.string().optional(),
});

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Compact one-line trajectory per metric: start -> min/max -> end, so agents spot divergence or overfitting. */
export function summarizeCurves(metrics: SeriesFile["metrics"], maxMetrics = 12): string {
  const lines: string[] = [];
  for (const [name, points] of Object.entries(metrics).slice(0, maxMetrics)) {
    if (points.length === 0) continue;
    const first = points[0]!;
    const last = points.at(-1)!;
    if (points.length === 1) {
      lines.push(`- ${name}: ${displayNumber(first[1], 4)}@step ${first[0]}`);
      continue;
    }
    let min = first;
    let max = first;
    for (const point of points) {
      if (point[1] < min[1]) min = point;
      if (point[1] > max[1]) max = point;
    }
    const fmt = (pt: readonly [number, number]) => `${displayNumber(pt[1], 4)}@${pt[0]}`;
    const extrema: string[] = [];
    if (min !== first && min !== last) extrema.push(`min ${fmt(min)}`);
    if (max !== first && max !== last) extrema.push(`max ${fmt(max)}`);
    const middle = extrema.length > 0 ? ` -> ${extrema.join(", ")}` : "";
    lines.push(`- ${name}: ${fmt(first)}${middle} -> ${fmt(last)} (${points.length} pts)`);
  }
  return lines.join("\n");
}

/**
 * What an evaluation reported besides its objective, with every cap applied. Each cap counts what
 * it cut in `dropped` instead of cutting silently. Later writes win, so the final output merged
 * over the progress lines replaces params by key, samples by name and step, checkpoints by path.
 */
export class Collected {
  dropped = 0;
  private readonly params = new Map<string, Scalar>();
  /** Insertion-ordered by step; each step holds its samples by name. */
  private readonly sampleSteps = new Map<number | null, Map<string, Sample>>();
  private readonly checkpoints = new Map<string, Checkpoint>();

  /** Keeps at most 64 names of at most 64 characters. */
  cleanMetrics(metrics: Record<string, number> | undefined): Record<string, number> {
    const kept: Record<string, number> = {};
    let count = 0;
    for (const [name, value] of Object.entries(metrics ?? {})) {
      if (name.length > MAX_KEY_LENGTH || count >= MAX_NAMES) this.dropped += 1;
      else {
        kept[name] = value;
        count += 1;
      }
    }
    return kept;
  }

  addParams(params: Record<string, Scalar> | undefined): void {
    for (const [key, value] of Object.entries(params ?? {})) {
      const known = this.params.has(key);
      if (key.length > MAX_KEY_LENGTH || (!known && this.params.size >= MAX_NAMES)) {
        this.dropped += 1;
        continue;
      }
      this.params.set(key, typeof value === "string" ? clip(value, MAX_PARAM_TEXT) : value);
    }
  }

  /** A sample without its own step takes `step`. A sample without a name takes its prompt, then `#index`. */
  addSamples(samples: Sample[] | undefined, step: number | null): void {
    for (const [index, sample] of (samples ?? []).entries()) {
      const at = sample.step ?? step;
      const name = clip(sample.name ?? sample.prompt ?? `#${index}`, MAX_SAMPLE_NAME);
      let bucket = this.sampleSteps.get(at);
      if (!bucket) {
        bucket = new Map();
        this.sampleSteps.set(at, bucket);
        if (this.sampleSteps.size > MAX_SAMPLE_STEPS) {
          const oldest = this.sampleSteps.keys().next().value as number | null;
          this.dropped += this.sampleSteps.get(oldest)!.size;
          this.sampleSteps.delete(oldest);
        }
      }
      if (!bucket.has(name) && bucket.size >= MAX_SAMPLES_PER_STEP) {
        this.dropped += 1;
        continue;
      }
      bucket.set(name, {
        name,
        text: clip(sample.text, MAX_SAMPLE_TEXT),
        ...(sample.prompt === undefined ? {} : { prompt: clip(sample.prompt, MAX_SAMPLE_PROMPT) }),
        ...(at === null ? {} : { step: at }),
      });
    }
  }

  addCheckpoints(checkpoints: Checkpoint[] | undefined, step: number | null): void {
    for (const checkpoint of checkpoints ?? []) {
      this.checkpoints.delete(checkpoint.path);
      const at = checkpoint.step ?? step;
      this.checkpoints.set(checkpoint.path, {
        ...checkpoint,
        ...(at === null ? {} : { step: at }),
        ...(checkpoint.metrics ? { metrics: this.cleanMetrics(checkpoint.metrics) } : {}),
      });
      if (this.checkpoints.size > MAX_CHECKPOINTS) {
        this.checkpoints.delete(this.checkpoints.keys().next().value as string);
        this.dropped += 1;
      }
    }
  }

  paramsRecord(): Record<string, Scalar> {
    return Object.fromEntries(this.params);
  }

  samplesList(): Sample[] {
    const all: Sample[] = [];
    for (const bucket of this.sampleSteps.values()) all.push(...bucket.values());
    return all;
  }

  checkpointsList(): Checkpoint[] {
    return [...this.checkpoints.values()];
  }
}

/** One metric's curve. Past 400 points, every other point goes and the keep-stride doubles. */
class Curve {
  private points: [number, number][] = [];
  /** The newest point when it falls between strides; it is always kept. */
  private newest: [number, number] | null = null;
  private stride = 1;
  private count = 0;

  add(step: number, value: number): void {
    if (this.count % this.stride === 0) {
      this.points.push([step, value]);
      this.newest = null;
      if (this.points.length >= MAX_POINTS) {
        this.points = this.points.filter((_, index) => index % 2 === 0);
        this.stride *= 2;
      }
    } else {
      this.newest = [step, value];
    }
    this.count += 1;
  }

  all(): [number, number][] {
    return this.newest ? [...this.points, this.newest] : [...this.points];
  }

  recent(count: number): number[] {
    const all = this.newest ? [...this.points.slice(-count), this.newest] : this.points;
    return all.slice(-count).map(([, value]) => value);
  }
}

/** Polls one progress file once a second and folds its lines into curves and collected data. */
export class ProgressTailer {
  readonly collected = new Collected();
  step: number | null = null;
  totalSteps: number | null = null;
  message: string | null = null;
  lastLine: string | null = null;
  seq = 0;
  skipped = 0;
  private readonly curves = new Map<string, Curve>();
  private readonly latest = new Map<string, number>();
  private readonly resourceValues = new Map<string, number | string>();
  /** Last 40 values of each numeric resource. */
  private readonly resourceRecent = new Map<string, number[]>();
  private offset = 0;
  private carry: Buffer = Buffer.alloc(0);
  private discarding = false;
  private timer: NodeJS.Timeout | null = null;
  private active = false;
  private inflight: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly onActivity: () => void,
  ) {}

  /** Creates the empty progress file and starts polling. */
  async start(): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(this.file, "");
    this.active = true;
    this.schedule();
  }

  /** Stops polling, then reads whatever is left, including a last line with no newline. */
  async stop(): Promise<void> {
    this.active = false;
    if (this.timer) clearTimeout(this.timer);
    await this.inflight;
    let changed = false;
    while ((await this.readOnce()) > 0) changed = true;
    if (this.carry.length > 0) {
      this.line(this.carry);
      this.carry = Buffer.alloc(0);
      changed = true;
    }
    if (changed) this.onActivity();
  }

  noteLine(line: string): void {
    this.lastLine = clip(line.trim(), MAX_MESSAGE);
    this.onActivity();
  }

  async writeSeries(file: string): Promise<void> {
    const data: SeriesFile = { metrics: this.series() };
    await writeFile(file, JSON.stringify(data));
  }

  series(): Record<string, [number, number][]> {
    return Object.fromEntries([...this.curves].map(([name, curve]) => [name, curve.all()]));
  }

  metrics(): Record<string, number> {
    return Object.fromEntries(this.latest);
  }

  recent(): Record<string, number[]> {
    return Object.fromEntries(
      [...this.curves]
        .slice(0, RECENT_METRICS)
        .map(([name, curve]) => [name, curve.recent(RECENT_POINTS)]),
    );
  }

  resources(): Record<string, number | string> {
    return Object.fromEntries(this.resourceValues);
  }

  resourcesRecent(): Record<string, number[]> {
    return Object.fromEntries(this.resourceRecent);
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      this.inflight = this.tick().finally(() => {
        if (this.active) this.schedule();
      });
    }, POLL_MS);
  }

  private async tick(): Promise<void> {
    try {
      if ((await this.readOnce()) > 0) this.onActivity();
    } catch {
      // A missing or unreadable file is retried on the next tick; the final read in stop() reports nothing more.
    }
  }

  /** Reads at most 256 KB from the saved offset. Returns the bytes read. */
  private async readOnce(): Promise<number> {
    const handle = await open(this.file, "r");
    try {
      const { size } = await handle.stat();
      if (size < this.offset) {
        // The evaluator truncated its file; nothing before `size` is new.
        this.offset = size;
        this.carry = Buffer.alloc(0);
      }
      const length = Math.min(size - this.offset, MAX_READ_BYTES);
      if (length <= 0) return 0;
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, this.offset);
      this.offset += bytesRead;
      this.consume(buffer.subarray(0, bytesRead));
      return bytesRead;
    } finally {
      await handle.close();
    }
  }

  private consume(chunk: Buffer): void {
    let data = chunk;
    if (this.discarding) {
      const end = data.indexOf(0x0a);
      if (end === -1) return;
      data = data.subarray(end + 1);
      this.discarding = false;
    }
    if (this.carry.length > 0) data = Buffer.concat([this.carry, data]);
    let start = 0;
    for (;;) {
      const end = data.indexOf(0x0a, start);
      if (end === -1) break;
      this.line(data.subarray(start, end));
      start = end + 1;
    }
    const rest = data.subarray(start);
    if (rest.length > MAX_LINE_BYTES) {
      this.skipped += 1;
      this.carry = Buffer.alloc(0);
      this.discarding = true;
    } else {
      this.carry = Buffer.from(rest);
    }
  }

  private line(raw: Buffer): void {
    if (raw.length > MAX_LINE_BYTES) {
      this.skipped += 1;
      return;
    }
    const text = raw.toString("utf8").trim();
    if (text === "") return;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      this.skipped += 1;
      return;
    }
    const parsed = ProgressLineSchema.safeParse(json);
    if (!parsed.success) {
      this.skipped += 1;
      return;
    }
    this.apply(parsed.data);
  }

  private apply(line: z.output<typeof ProgressLineSchema>): void {
    // Only a line with numeric metrics counts as a step; resource or message lines keep the current step.
    const numericMetrics = Object.entries(line.metrics ?? {}).filter(
      (entry): entry is [string, number] => entry[1] !== null,
    );
    const step = line.step ?? (numericMetrics.length > 0 ? (this.step ?? 0) + 1 : this.step);
    this.step = step;
    if (line.totalSteps !== undefined) this.totalSteps = line.totalSteps;
    if (line.message !== undefined) this.message = clip(line.message, MAX_MESSAGE);
    // A line with metrics always has a step here.
    if (step !== null) {
      for (const [name, value] of numericMetrics) {
        let curve = this.curves.get(name);
        if (!curve) {
          if (name.length > MAX_KEY_LENGTH || this.curves.size >= MAX_NAMES) {
            this.collected.dropped += 1;
            continue;
          }
          curve = new Curve();
          this.curves.set(name, curve);
        }
        curve.add(step, value);
        this.latest.set(name, value);
        this.seq += 1;
      }
    }
    this.addResources(line.resources);
    this.collected.addParams(line.params);
    this.collected.addSamples(line.samples, step);
    this.collected.addCheckpoints(line.checkpoints, step);
  }

  /** Keeps at most 24 names; text values are clipped to 80 characters. */
  private addResources(resources: Record<string, number | string> | undefined): void {
    for (const [name, value] of Object.entries(resources ?? {})) {
      const known = this.resourceValues.has(name);
      if (name.length > MAX_KEY_LENGTH || (!known && this.resourceValues.size >= MAX_RESOURCES)) {
        this.collected.dropped += 1;
        continue;
      }
      if (typeof value === "string") {
        this.resourceValues.set(name, clip(value, MAX_RESOURCE_TEXT));
        this.resourceRecent.delete(name);
        continue;
      }
      this.resourceValues.set(name, value);
      const recent = this.resourceRecent.get(name) ?? [];
      recent.push(value);
      if (recent.length > RECENT_POINTS) recent.shift();
      this.resourceRecent.set(name, recent);
    }
  }
}

export interface LiveMeta {
  runId: string;
  candidateId: string;
  attempt: number;
  repeat: number;
  repeats: number;
  startedAt: number;
  /** Mean evaluation time per repeat of the parent, for an ETA before steps are known. */
  parentEvalMs: number | null;
}

interface LiveEntry {
  meta: LiveMeta;
  tailer: ProgressTailer;
}

function liveEvalOf(entry: LiveEntry, now: number): LiveEval {
  const { meta, tailer } = entry;
  const elapsed = now - meta.startedAt;
  let etaMs: number | null = null;
  let etaSource: LiveEval["etaSource"] = null;
  if (tailer.totalSteps !== null && tailer.step !== null && tailer.step > 0) {
    etaMs =
      tailer.step >= tailer.totalSteps
        ? 0
        : Math.round((elapsed * (tailer.totalSteps - tailer.step)) / tailer.step);
    etaSource = "steps";
  } else if (meta.parentEvalMs !== null) {
    etaMs = Math.max(0, meta.parentEvalMs - elapsed);
    etaSource = "parent";
  }
  return {
    runId: meta.runId,
    candidateId: meta.candidateId,
    attempt: meta.attempt,
    repeat: meta.repeat,
    repeats: meta.repeats,
    startedAt: meta.startedAt,
    step: tailer.step,
    totalSteps: tailer.totalSteps,
    etaMs,
    etaSource,
    metrics: tailer.metrics(),
    recent: tailer.recent(),
    resources: tailer.resources(),
    resourcesRecent: tailer.resourcesRecent(),
    message: tailer.message,
    lastLine: tailer.lastLine,
    seq: tailer.seq,
  };
}

/**
 * The running evaluations. Publishes them at most once a second, on the trailing edge, and only
 * after a tailer saw new bytes, stdout produced a line, or an evaluation started or ended.
 */
export class LiveHub {
  private readonly entries = new Set<LiveEntry>();
  private timer: NodeJS.Timeout | null = null;
  private lastPublishAt = 0;

  constructor(private readonly publish: (evals: LiveEval[]) => void) {}

  /** Returns the function that detaches the evaluation. */
  attach(meta: LiveMeta, tailer: ProgressTailer): () => void {
    const entry = { meta, tailer };
    this.entries.add(entry);
    this.touch();
    return () => {
      this.entries.delete(entry);
      this.touch();
    };
  }

  /** The tailer of the evaluation running for this candidate, if any. */
  running(runId: string, candidateId: string): LiveEntry | undefined {
    for (const entry of this.entries) {
      if (entry.meta.runId === runId && entry.meta.candidateId === candidateId) return entry;
    }
    return undefined;
  }

  /** What the run's evaluations report right now. */
  ofRun(runId: string): LiveEval[] {
    const now = Date.now();
    return [...this.entries]
      .filter((entry) => entry.meta.runId === runId)
      .map((entry) => liveEvalOf(entry, now));
  }

  touch(): void {
    if (this.timer) return;
    const wait = Math.max(0, PUBLISH_MS - (Date.now() - this.lastPublishAt));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.lastPublishAt = Date.now();
      const now = Date.now();
      this.publish([...this.entries].map((entry) => liveEvalOf(entry, now)));
    }, wait);
  }
}
