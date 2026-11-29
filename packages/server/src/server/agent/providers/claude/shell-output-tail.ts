import { watch, type FSWatcher } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { Logger } from "pino";
import type { ToolCallOutputStream } from "../../tool-call-output-stream.js";

// Claude Code writes the output of every shell command, foreground or background, to
// `<tmp>/claude-<uid>/<cwd slug>/<session id>/tasks/<task id>.output` while it runs. The SDK
// streams none of it, so a running Bash row reads that file and feeds the shared live output.

/** More than this behind the writer and the reader skips ahead instead of reading it all. */
const MAX_CATCH_UP_BYTES = 1024 * 1024;
const KEEP_AFTER_SKIP_BYTES = 128 * 1024;
const READ_CHUNK_BYTES = 64 * 1024;

interface ShellOutputTailOptions {
  output: ToolCallOutputStream;
  logger: () => Logger;
  /** The environment the Claude Code process runs with. */
  env: () => NodeJS.ProcessEnv;
  cwd: () => string;
}

interface Tail {
  stop(): void;
}

/** Follows the output file of each running foreground shell, one tail per tool call. */
export class ClaudeShellOutputTail {
  private readonly tails = new Map<string, Tail>();
  private tasksDirs = new Map<string, string>();

  constructor(private readonly options: ShellOutputTailOptions) {}

  /** A foreground shell task started for tool call `callId`. */
  start(input: { callId: string; taskId: string; sessionId: string }): void {
    if (this.tails.has(input.callId)) return;
    const controller = new AbortController();
    const tail: Tail = { stop: () => controller.abort() };
    this.tails.set(input.callId, tail);
    void this.follow(input, controller.signal)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          this.options
            .logger()
            .warn({ err: error, taskId: input.taskId }, "claude.shell_output_tail_failed");
        }
      })
      .finally(() => {
        if (this.tails.get(input.callId) === tail) this.tails.delete(input.callId);
      });
  }

  /** The tool call settled. */
  finished(callId: string): void {
    this.tails.get(callId)?.stop();
    this.tails.delete(callId);
  }

  /** The turn ended or the session closed. */
  stopAll(): void {
    for (const tail of this.tails.values()) tail.stop();
    this.tails.clear();
  }

  reset(): void {
    this.stopAll();
    this.tasksDirs = new Map();
  }

  private async follow(
    input: { callId: string; taskId: string; sessionId: string },
    signal: AbortSignal,
  ): Promise<void> {
    const tasksDir = await this.findTasksDir(input.sessionId, signal);
    if (!tasksDir || signal.aborted) return;
    const file = path.join(tasksDir, `${input.taskId}.output`);
    const reader = new FileTail(file, (text) => this.options.output.append(input.callId, text));
    const wake = () => void reader.drain().catch(() => undefined);
    // The writer holds the file open, and a directory watcher only reports changes on close on
    // some platforms, so the file itself is watched once it exists; until then its directory is.
    const watchers: FSWatcher[] = [];
    const watchFile = (): boolean => {
      try {
        const watcher = watch(file, wake);
        watcher.on("error", () => undefined);
        watchers.push(watcher);
        return true;
      } catch {
        return false;
      }
    };
    signal.addEventListener("abort", () => watchers.forEach((watcher) => watcher.close()), {
      once: true,
    });
    if (!watchFile()) {
      const dirWatcher = watch(tasksDir, (_event, name) => {
        if (name !== `${input.taskId}.output` || watchers.length > 1) return;
        if (watchFile()) dirWatcher.close();
        wake();
      });
      dirWatcher.on("error", () => undefined);
      watchers.push(dirWatcher);
    }
    await reader.drain();
    if (signal.aborted) return;
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
  }

  /** `<tmp>/claude-<uid>/<cwd slug>/<session id>/tasks`, found once per session. */
  private async findTasksDir(sessionId: string, signal: AbortSignal): Promise<string | null> {
    const known = this.tasksDirs.get(sessionId);
    if (known) return known;
    const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
    const roots = new Set<string>();
    const configured = this.options.env().CLAUDE_CODE_TMPDIR;
    if (configured) roots.add(configured);
    if (uid !== undefined) {
      roots.add(path.join("/tmp", `claude-${uid}`));
      roots.add(path.join(os.tmpdir(), `claude-${uid}`));
    }
    const cwd = await realpath(this.options.cwd()).catch(() => this.options.cwd());
    const slug = cwd.replace(/[^a-zA-Z0-9]/g, "-");
    for (const root of roots) {
      const resolvedRoot = await realpath(root).catch(() => null);
      if (!resolvedRoot) continue;
      const direct = path.join(resolvedRoot, slug, sessionId, "tasks");
      if (await isDirectory(direct)) return this.remember(sessionId, direct);
      for (const entry of await readdir(resolvedRoot).catch(() => [])) {
        if (signal.aborted) return null;
        const candidate = path.join(resolvedRoot, entry, sessionId, "tasks");
        if (await isDirectory(candidate)) return this.remember(sessionId, candidate);
      }
    }
    return null;
  }

  private remember(sessionId: string, dir: string): string {
    this.tasksDirs.set(sessionId, dir);
    return dir;
  }
}

async function isDirectory(dir: string): Promise<boolean> {
  return (await stat(dir).catch(() => null))?.isDirectory() ?? false;
}

/** Reads what a growing file gained since the last read, one writer at a time. */
class FileTail {
  private offset = 0;
  private reading = false;
  private again = false;
  private readonly decoder = new StringDecoder("utf8");

  constructor(
    private readonly file: string,
    private readonly emit: (text: string) => void,
  ) {}

  async drain(): Promise<void> {
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    try {
      do {
        this.again = false;
        await this.readNew();
      } while (this.again);
    } finally {
      this.reading = false;
    }
  }

  private async readNew(): Promise<void> {
    const handle = await open(this.file, "r").catch(() => null);
    if (!handle) return;
    try {
      const { size } = await handle.stat();
      if (size < this.offset) this.offset = 0;
      if (size - this.offset > MAX_CATCH_UP_BYTES) {
        this.offset = size - KEEP_AFTER_SKIP_BYTES;
        this.decoder.end();
      }
      const buffer = Buffer.allocUnsafe(READ_CHUNK_BYTES);
      while (this.offset < size) {
        const { bytesRead } = await handle.read(
          buffer,
          0,
          Math.min(buffer.length, size - this.offset),
          this.offset,
        );
        if (bytesRead === 0) break;
        this.offset += bytesRead;
        const text = this.decoder.write(buffer.subarray(0, bytesRead));
        if (text) this.emit(text);
      }
    } finally {
      await handle.close();
    }
  }
}
