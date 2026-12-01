import { spawn } from "node:child_process";

export interface ShellResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

// Matches CSI ANSI escape sequences like `\x1b[31m`.
const CSI_ESCAPE_PATTERN = new RegExp(
  `${String.fromCharCode(27)}\\[[\\x20-\\x3f]*[\\x40-\\x7e]`,
  "g",
);

export function stripAnsi(input: string): string {
  if (!input.includes("\u001b[")) return input;
  return input.replace(CSI_ESCAPE_PATTERN, "");
}

export function tailLines(text: string, maxLines = 60, maxChars = 4000): string {
  if (!text) return "";
  // Trim oversized buffers before ANSI stripping and line splitting.
  const windowSize = Math.max(maxChars * 4, 16_384);
  const raw = text.length > windowSize ? text.slice(-windowSize) : text;
  const clean = stripAnsi(raw).replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim();
  if (!clean) return "";
  const lines = clean.split("\n");
  const sliced = lines.slice(-maxLines).join("\n");
  return sliced.length > maxChars ? `...${sliced.slice(-maxChars)}` : sliced;
}

class TailBuffer {
  private chunks: string[] = [];
  private total = 0;

  constructor(private readonly maxChars: number) {}

  push(chunk: string): void {
    if (!chunk) return;
    this.chunks.push(chunk);
    this.total += chunk.length;
    if (this.total > this.maxChars * 2) {
      const joined = this.chunks.join("").slice(-this.maxChars);
      this.chunks = [joined];
      this.total = joined.length;
    }
  }

  toString(): string {
    if (this.chunks.length === 0) return "";
    const joined = this.chunks.length === 1 ? this.chunks[0] : this.chunks.join("");
    return joined.length > this.maxChars ? joined.slice(-this.maxChars) : joined;
  }
}

export function runShell(
  command: string,
  options: { cwd: string; timeoutMs: number; env?: Record<string, string>; signal?: AbortSignal },
): Promise<ShellResult> {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: options.cwd,
      shell: true,
      env: { ...process.env, FORCE_COLOR: "0", CI: "1", ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const maxBuf = 64 * 1024;
    const stdoutBuf = new TailBuffer(maxBuf);
    const stderrBuf = new TailBuffer(maxBuf);
    let timedOut = false;
    let done: ((value: ShellResult) => void) | null = resolve;

    const finish = (code: number | null) => {
      const cb = done;
      if (!cb) return;
      done = null;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      cb({
        code,
        stdout: stdoutBuf.toString(),
        stderr: stderrBuf.toString(),
        timedOut,
        durationMs: Date.now() - startedAt,
      });
    };

    const killChild = () => {
      try {
        child.kill("SIGTERM");
        setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // already exited
          }
        }, 2000).unref();
      } catch {
        // already exited
      }
    };

    const onAbort = () => {
      killChild();
      finish(null);
    };

    if (options.signal?.aborted) {
      killChild();
      finish(null);
      return;
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, options.timeoutMs);
    timer.unref();

    child.stdout?.on("data", (chunk: Buffer) => {
      stdoutBuf.push(chunk.toString("utf8"));
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderrBuf.push(chunk.toString("utf8"));
    });
    child.on("error", (err) => {
      stderrBuf.push(`\n${err.message}`);
      finish(null);
    });
    child.on("close", (code) => {
      finish(code);
    });
  });
}
