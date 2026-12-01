import { mkdir, readdir, readFile, rename, rm, writeFile, appendFile } from "node:fs/promises";
import path from "node:path";
import {
  EvalRecordSchema,
  NoteSchema,
  RunStateSchema,
  SeriesFileSchema,
  type EvalRecord,
  type Note,
  type RunState,
  type SeriesFile,
} from "../shared/contracts.js";

/** Where one evaluation keeps its files. All of it is deleted with the run. */
export interface EvalPaths {
  record: string;
  /** The evaluator appends JSON lines here while it runs. */
  progress: string;
  /** Curves written when the evaluation ends. */
  series: string;
  /** Files the evaluator wants to keep; the plugin only creates and deletes the folder. */
  artifacts: string;
}

/** Everything one run keeps on disk, under `<dataDirectory>/runs/<runId>/`. */
export class RunStore {
  private readonly writes = new Map<string, Promise<void>>();

  constructor(private readonly root: string) {}

  dir(runId: string): string {
    return path.join(this.root, "runs", runId);
  }

  evaluatorDir(runId: string): string {
    return path.join(this.dir(runId), "evaluator");
  }

  scratchDir(runId: string): string {
    return path.join(this.dir(runId), "scratch");
  }

  /** Every saved run. A run.json that does not parse is logged and skipped; its files stay. */
  async loadAll(): Promise<RunState[]> {
    const runsDir = path.join(this.root, "runs");
    let names: string[];
    try {
      names = await readdir(runsDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const states: RunState[] = [];
    for (const name of names) {
      const file = path.join(runsDir, name, "run.json");
      let raw: string;
      try {
        raw = await readFile(file, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
        throw error;
      }
      // One unreadable run must not stop the others from loading. Its files stay on disk.
      try {
        states.push(RunStateSchema.parse(JSON.parse(raw)));
      } catch (error) {
        console.warn(`[autoresearch] Skipping run ${name}: ${String(error).slice(0, 300)}`);
      }
    }
    return states;
  }

  /** Writes run.json through a temp file and a rename, one write at a time per run. */
  save(state: RunState): Promise<void> {
    const snapshot = JSON.stringify(state);
    const previous = this.writes.get(state.id) ?? Promise.resolve();
    const next = (async () => {
      await previous;
      const dir = this.dir(state.id);
      await mkdir(dir, { recursive: true });
      const temp = path.join(dir, "run.json.tmp");
      await writeFile(temp, snapshot);
      await rename(temp, path.join(dir, "run.json"));
    })();
    this.writes.set(
      state.id,
      next.catch(() => undefined),
    );
    return next;
  }

  async appendNote(runId: string, note: Note): Promise<void> {
    await mkdir(this.dir(runId), { recursive: true });
    await appendFile(path.join(this.dir(runId), "notes.jsonl"), `${JSON.stringify(note)}\n`);
  }

  private async noteLines(runId: string): Promise<string[]> {
    try {
      const raw = await readFile(path.join(this.dir(runId), "notes.jsonl"), "utf8");
      return raw.split("\n").filter(Boolean);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /** The last `limit` notes, oldest first. For prompts. */
  async readNotes(runId: string, limit: number): Promise<Note[]> {
    const lines = await this.noteLines(runId);
    return lines.slice(-limit).map((line) => NoteSchema.parse(JSON.parse(line)));
  }

  /** All notes of a given kind, oldest first. Keeps human steering notes from being evicted. */
  async readNotesByKind(runId: string, kind: Note["kind"]): Promise<Note[]> {
    const lines = await this.noteLines(runId);
    const matches: Note[] = [];
    for (const line of lines) {
      const note = NoteSchema.parse(JSON.parse(line));
      if (note.kind === kind) matches.push(note);
    }
    return matches;
  }

  /** Notes older than `before`, newest first. `at` is strictly increasing, so it is a safe cursor. */
  async pageNotes(
    runId: string,
    before: number | undefined,
    limit: number,
  ): Promise<{ notes: Note[]; more: boolean }> {
    const all = (await this.noteLines(runId)).map((line) => NoteSchema.parse(JSON.parse(line)));
    const older = before === undefined ? all : all.filter((note) => note.at < before);
    return { notes: older.slice(-limit).toReversed(), more: older.length > limit };
  }

  evalPaths(runId: string, candidateId: string, attempt: number, repeat: number): EvalPaths {
    const stem = path.join(this.dir(runId), "evals", candidateId, `${attempt}-${repeat}`);
    return {
      record: `${stem}.json`,
      progress: `${stem}.progress.jsonl`,
      series: `${stem}.series.json`,
      artifacts: path.join(this.dir(runId), "artifacts", candidateId, `${attempt}-${repeat}`),
    };
  }

  async writeEval(runId: string, candidateId: string, record: EvalRecord): Promise<void> {
    const file = this.evalPaths(runId, candidateId, record.attempt, record.repeat).record;
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(record));
  }

  async readEval(
    runId: string,
    candidateId: string,
    attempt: number,
    repeat: number,
  ): Promise<EvalRecord | null> {
    try {
      const raw = await readFile(
        this.evalPaths(runId, candidateId, attempt, repeat).record,
        "utf8",
      );
      return EvalRecordSchema.parse(JSON.parse(raw));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async readEvals(runId: string, candidateId: string): Promise<EvalRecord[]> {
    const dir = path.join(this.dir(runId), "evals", candidateId);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const records = await Promise.all(
      names
        .filter((name) => /^\d+-\d+\.json$/.test(name))
        .map(async (name) =>
          EvalRecordSchema.parse(JSON.parse(await readFile(path.join(dir, name), "utf8"))),
        ),
    );
    return records.sort((a, b) => a.attempt - b.attempt || a.repeat - b.repeat);
  }

  /** Null when the evaluation wrote no series file. */
  async readSeries(
    runId: string,
    candidateId: string,
    attempt: number,
    repeat: number,
  ): Promise<SeriesFile | null> {
    try {
      const raw = await readFile(
        this.evalPaths(runId, candidateId, attempt, repeat).series,
        "utf8",
      );
      return SeriesFileSchema.parse(JSON.parse(raw));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async remove(runId: string): Promise<void> {
    await this.writes.get(runId);
    this.writes.delete(runId);
    await rm(this.dir(runId), { recursive: true, force: true });
  }
}
