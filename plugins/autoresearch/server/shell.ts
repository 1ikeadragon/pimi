import { spawn } from "node:child_process";

export const TAIL_BYTES = 8 * 1024;

export interface ShellResult {
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  stdoutTail: string;
  stderrTail: string;
}

class Tail {
  private buffer = Buffer.alloc(0);

  push(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > TAIL_BYTES * 2) this.buffer = this.buffer.subarray(-TAIL_BYTES);
  }

  text(): string {
    return this.buffer.subarray(-TAIL_BYTES).toString("utf8");
  }
}

function killTree(pid: number): void {
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" }).on("error", () => {});
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    // The group is already gone when the process exited between the timeout and the kill.
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

/** Strips ANSI CSI escape sequences (ESC '[' ... final byte 0x40..0x7E) without control-char regexes. */
function stripAnsi(text: string): string {
  if (!text.includes("\u001b[")) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0x1b && text.charCodeAt(i + 1) === 0x5b) {
      i += 2;
      while (i < text.length) {
        const code = text.charCodeAt(i);
        if (code >= 0x40 && code <= 0x7e) break;
        i += 1;
      }
      continue;
    }
    out += text[i]!;
  }
  return out;
}

function cleanLine(line: string): string {
  return stripAnsi(line).trim();
}

function feedLines(partial: string, chunk: Buffer, emit: (line: string) => void): string {
  const lines = (partial + chunk.toString("utf8")).split(/\r?\n|\r/);
  // A line that never ends is cut so memory stays bounded.
  const next = lines.pop()!.slice(-TAIL_BYTES);
  for (const raw of lines) {
    const cleaned = cleanLine(raw);
    if (cleaned !== "") emit(cleaned);
  }
  return next;
}

/**
 * Runs `command` through the platform shell with the process in its own group, so a timeout or an
 * abort kills the whole tree. Keeps only the last 8 KB of each stream.
 */
export function runShell(options: {
  command: string;
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  signal: AbortSignal;
  /** Called with each complete stdout or stderr line (ANSI stripped, CR/LF split for tqdm). */
  onOutputLine?: (line: string) => void;
}): Promise<ShellResult> {
  const { command, cwd, env, timeoutMs, signal, onOutputLine } = options;
  return new Promise((resolve, reject) => {
    const windows = process.platform === "win32";
    const child = windows
      ? spawn("cmd.exe", ["/d", "/s", "/c", command], {
          cwd,
          env: { ...process.env, ...env },
          windowsVerbatimArguments: true,
        })
      : spawn("/bin/sh", ["-c", command], {
          cwd,
          env: { ...process.env, ...env },
          detached: true,
        });
    const stdout = new Tail();
    const stderr = new Tail();
    let timedOut = false;
    let aborted = false;
    let partialOut = "";
    let partialErr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout.push(chunk);
      if (onOutputLine) partialOut = feedLines(partialOut, chunk, onOutputLine);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk);
      if (onOutputLine) partialErr = feedLines(partialErr, chunk, onOutputLine);
    });
    const kill = () => {
      if (child.pid !== undefined) killTree(child.pid);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      kill();
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    child.once("error", (error) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(error);
    });
    child.once("close", (exitCode) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (onOutputLine) {
        const out = cleanLine(partialOut);
        if (out !== "") onOutputLine(out);
        const err = cleanLine(partialErr);
        if (err !== "") onOutputLine(err);
      }
      resolve({
        exitCode,
        timedOut,
        aborted,
        stdoutTail: stdout.text(),
        stderrTail: stderr.text(),
      });
    });
  });
}
