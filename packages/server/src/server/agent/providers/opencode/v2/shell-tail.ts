import { setTimeout as delay } from "node:timers/promises";
import type { V2Api } from "./api.js";
import type { ToolCallOutputStream } from "../../../tool-call-output-stream.js";

// OpenCode reports a running shell tool only by its shell id (`session.tool.progress`); the
// output reaches the tool call once the command exits. Reading the shell while it runs feeds the
// shared live output stream.
const POLL_INTERVAL_MS = 500;
const PAGE_LIMIT = 64 * 1024;

interface ShellOutputTailOptions {
  client: () => V2Api;
  cwd: string;
  signal: AbortSignal;
  output: ToolCallOutputStream;
  reportError: (error: unknown) => void;
}

interface ShellEntry {
  controller: AbortController;
  shellId: string;
  cursor: number;
}

/** Reads the shells behind running shell tool calls, one loop per call. */
export class ShellOutputTail {
  private readonly running = new Map<string, ShellEntry>();

  constructor(private readonly options: ShellOutputTailOptions) {}

  /** A tool call reported progress; a shell id in it means its output can be read. */
  progress(callId: string, metadata: unknown) {
    const shellId =
      metadata && typeof metadata === "object"
        ? (metadata as { shellID?: unknown }).shellID
        : undefined;
    if (typeof shellId !== "string" || this.running.has(callId)) return;
    const controller = new AbortController();
    const entry = { controller, shellId, cursor: 0 };
    this.running.set(callId, entry);
    void this.tail({ callId, entry })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !this.options.signal.aborted)
          this.options.reportError(error);
      })
      .finally(() => {
        if (this.running.get(callId) === entry) this.running.delete(callId);
      });
  }

  /**
   * The call finished. Reads what the shell wrote since the last poll so the live output ends
   * with the same last line as the result; the settled tool call then closes the stream.
   */
  finished(callId: string) {
    const entry = this.running.get(callId);
    if (!entry) return;
    this.running.delete(callId);
    entry.controller.abort();
    void this.drain(callId, entry, this.options.signal).catch((error: unknown) => {
      if (!this.options.signal.aborted) this.options.reportError(error);
    });
  }

  /** The turn ended; no call of it is still running. */
  stopAll() {
    for (const entry of this.running.values()) entry.controller.abort();
    this.running.clear();
  }

  /** Appends everything the shell has past the entry's cursor. */
  private async drain(callId: string, entry: ShellEntry, signal: AbortSignal) {
    const location = { directory: this.options.cwd };
    for (;;) {
      const page = await this.options.client().shell.output(
        {
          id: entry.shellId,
          location,
          cursor: entry.cursor,
          limit: PAGE_LIMIT,
        },
        { signal },
      );
      if (signal.aborted) return;
      this.options.output.append(callId, page.data.output);
      const advanced = page.data.cursor > entry.cursor;
      entry.cursor = Math.max(entry.cursor, page.data.cursor);
      if (!advanced || page.data.cursor >= page.data.size) return;
    }
  }

  private async tail(input: { callId: string; entry: ShellEntry }) {
    const signal = AbortSignal.any([this.options.signal, input.entry.controller.signal]);
    const location = { directory: this.options.cwd };
    while (!signal.aborted) {
      await this.drain(input.callId, input.entry, signal);
      const shell = await this.options
        .client()
        .shell.get({ id: input.entry.shellId, location }, { signal });
      if (shell.data.status !== "running") return;
      await delay(POLL_INTERVAL_MS, undefined, { signal });
    }
  }
}
