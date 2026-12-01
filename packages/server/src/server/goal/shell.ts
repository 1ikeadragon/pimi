import { spawn } from "node:child_process";

export interface ShellResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

export function stripAnsi(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const code = input.charCodeAt(i);
    if (code === 27 && input[i + 1] === "[") {
      i += 2;
      while (i < input.length) {
        const ch = input.charCodeAt(i);
        i += 1;
        if (ch >= 0x40 && ch <= 0x7e) break;
      }
      continue;
    }
    out += input[i];
    i += 1;
  }
  return out;
}

export function tailLines(text: string, maxLines = 60, maxChars = 4000): string {
  const clean = stripAnsi(text).replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim();
  if (!clean) return "";
  const lines = clean.split("\n");
  const sliced = lines.slice(-maxLines).join("\n");
  return sliced.length > maxChars ? `...${sliced.slice(-maxChars)}` : sliced;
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

    let stdout = "";
    let stderr = "";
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
        stdout,
        stderr,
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

    const maxBuf = 256 * 1024;
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = (stdout + chunk.toString("utf8")).slice(-maxBuf);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-maxBuf);
    });
    child.on("error", (err) => {
      stderr += `\n${err.message}`;
      finish(null);
    });
    child.on("close", (code) => {
      finish(code);
    });
  });
}
