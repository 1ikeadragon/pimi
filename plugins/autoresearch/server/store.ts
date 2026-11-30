import { mkdir, readdir, readFile, rename, rm, writeFile, appendFile } from "node:fs/promises";
import path from "node:path";
import {
  EvalTailSchema,
  NoteSchema,
  RunStateSchema,
  type EvalTail,
  type Note,
  type RunState,
} from "../shared/contracts.js";

const MAX_NOTES_SENT = 300;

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

  /** Every saved run. A run.json that does not parse fails loudly instead of being skipped. */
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
      states.push(RunStateSchema.parse(JSON.parse(raw)));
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

  async readNotes(runId: string, limit = MAX_NOTES_SENT): Promise<Note[]> {
    let raw: string;
    try {
      raw = await readFile(path.join(this.dir(runId), "notes.jsonl"), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const lines = raw.split("\n").filter(Boolean);
    return lines.slice(-limit).map((line) => NoteSchema.parse(JSON.parse(line)));
  }

  async writeEval(runId: string, candidateId: string, tail: EvalTail): Promise<void> {
    const dir = path.join(this.dir(runId), "evals", candidateId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${tail.attempt}-${tail.repeat}.json`), JSON.stringify(tail));
  }

  async readEvals(runId: string, candidateId: string): Promise<EvalTail[]> {
    const dir = path.join(this.dir(runId), "evals", candidateId);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const tails = await Promise.all(
      names.map(async (name) =>
        EvalTailSchema.parse(JSON.parse(await readFile(path.join(dir, name), "utf8"))),
      ),
    );
    return tails.sort((a, b) => a.attempt - b.attempt || a.repeat - b.repeat);
  }

  async remove(runId: string): Promise<void> {
    await this.writes.get(runId);
    this.writes.delete(runId);
    await rm(this.dir(runId), { recursive: true, force: true });
  }
}
