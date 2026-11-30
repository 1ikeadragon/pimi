import { createHash } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import type {
  PluginTimeSeries,
  PluginTimeSeriesPoint,
  PluginTimeSeriesSample,
} from "@pimi/plugin/server";

const DAY_MS = 86_400_000;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const DEFAULT_RETENTION_DAYS = 30;
const MAX_NAME_LENGTH = 256;

function dayOf(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

function assertPoint(point: PluginTimeSeriesPoint): void {
  if (typeof point !== "object" || point === null || Array.isArray(point)) {
    throw new TypeError("A time series point must be an object");
  }
  for (const [key, value] of Object.entries(point)) {
    const valid =
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value));
    if (!valid)
      throw new TypeError(
        `Time series field ${key} must be a finite number, string, boolean or null`,
      );
  }
}

class DaySeries<Point extends PluginTimeSeriesPoint> implements PluginTimeSeries<Point> {
  retentionDays = DEFAULT_RETENTION_DAYS;
  private chain: Promise<unknown> = Promise.resolve();
  private prunedOn: string | null = null;

  private readonly directory: string;

  // Plugin children run under Node type stripping, which rejects parameter properties.
  constructor(directory: string) {
    this.directory = directory;
  }

  async append(point: Point, at: number = Date.now()): Promise<void> {
    assertPoint(point);
    if (!Number.isFinite(at)) throw new TypeError("A time series timestamp must be finite");
    const line = `${JSON.stringify({ t: at, v: point })}\n`;
    return this.enqueue(async () => {
      await mkdir(this.directory, { recursive: true });
      const today = dayOf(Date.now());
      if (this.prunedOn !== today) await this.prune(today);
      await appendFile(path.join(this.directory, `${dayOf(at)}.jsonl`), line, "utf8");
    });
  }

  async range(
    query: { from?: number; to?: number; limit?: number } = {},
  ): Promise<Array<PluginTimeSeriesSample<Point>>> {
    const { from = -Infinity, to = Infinity, limit } = query;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      throw new RangeError("limit must be a positive integer");
    }
    return this.enqueue(async () => {
      const days = (await this.dayFiles())
        .filter(({ day }) => {
          const start = Date.parse(`${day}T00:00:00.000Z`);
          return start + DAY_MS > from && start <= to;
        })
        .sort((left, right) => right.day.localeCompare(left.day));
      const newestFirst: Array<PluginTimeSeriesSample<Point>> = [];
      for (const { file } of days) {
        const samples = await this.readDay(file, from, to);
        samples.sort((left, right) => right.t - left.t);
        newestFirst.push(...samples);
        if (limit !== undefined && newestFirst.length >= limit) break;
      }
      const picked = limit === undefined ? newestFirst : newestFirst.slice(0, limit);
      return picked.toReversed();
    });
  }

  clear(): Promise<void> {
    return this.enqueue(async () => {
      await rm(this.directory, { recursive: true, force: true });
      this.prunedOn = null;
    });
  }

  // One writer per series: appends, reads and clears run in order, and one failure never poisons the next.
  private enqueue<Result>(operation: () => Promise<Result>): Promise<Result> {
    const result = this.chain.then(operation, operation);
    this.chain = result.catch(() => undefined);
    return result;
  }

  private async dayFiles(): Promise<Array<{ day: string; file: string }>> {
    let names: string[];
    try {
      names = await readdir(this.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const files: Array<{ day: string; file: string }> = [];
    for (const name of names) {
      const match = DAY_FILE.exec(name);
      if (match?.[1]) files.push({ day: match[1], file: path.join(this.directory, name) });
    }
    return files;
  }

  private async readDay(
    file: string,
    from: number,
    to: number,
  ): Promise<Array<PluginTimeSeriesSample<Point>>> {
    const samples: Array<PluginTimeSeriesSample<Point>> = [];
    for (const line of (await readFile(file, "utf8")).split("\n")) {
      if (!line) continue;
      let parsed: { t?: unknown; v?: unknown };
      try {
        parsed = JSON.parse(line) as { t?: unknown; v?: unknown };
      } catch {
        continue; // a torn last line from a crash mid-append
      }
      if (typeof parsed.t !== "number" || typeof parsed.v !== "object" || parsed.v === null)
        continue;
      if (parsed.t < from || parsed.t > to) continue;
      samples.push({ t: parsed.t, v: parsed.v as Point });
    }
    return samples;
  }

  // Retention drops whole day files, checked on the first append of each UTC day.
  private async prune(today: string): Promise<void> {
    const oldestKept = dayOf(Date.parse(`${today}T00:00:00.000Z`) - this.retentionDays * DAY_MS);
    try {
      for (const { day, file } of await this.dayFiles()) {
        if (day < oldestKept) await rm(file, { force: true });
      }
      this.prunedOn = today;
    } catch (error) {
      console.error("Time series retention failed", error);
    }
  }
}

/** Per-plugin factory. Series live under `<dataDirectory>/series/<sha256(name)>/<YYYY-MM-DD>.jsonl`. */
export class PluginTimeSeriesStore {
  private readonly series = new Map<string, DaySeries<PluginTimeSeriesPoint>>();

  private readonly dataDirectory: string;

  constructor(dataDirectory: string) {
    this.dataDirectory = dataDirectory;
  }

  open<Point extends PluginTimeSeriesPoint>(
    name: string,
    options: { retentionDays?: number } = {},
  ): PluginTimeSeries<Point> {
    if (!name || name.length > MAX_NAME_LENGTH) {
      throw new Error(`Time series names must be 1 to ${MAX_NAME_LENGTH} characters`);
    }
    const retentionDays = options.retentionDays ?? DEFAULT_RETENTION_DAYS;
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
      throw new RangeError("retentionDays must be an integer from 1 to 3650");
    }
    let series = this.series.get(name);
    if (!series) {
      const hash = createHash("sha256").update(name).digest("hex");
      series = new DaySeries(path.join(this.dataDirectory, "series", hash));
      this.series.set(name, series);
    }
    series.retentionDays = retentionDays;
    return series as unknown as PluginTimeSeries<Point>;
  }
}
