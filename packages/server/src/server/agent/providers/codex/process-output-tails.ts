import { BackgroundWorkOutputUnavailableError } from "../claude/background-output.js";
import {
  BACKGROUND_OUTPUT_PAGE_LIMIT,
  type BackgroundWorkOutputPage,
} from "../../background-work/output.js";

const KEPT_CHARS = 256 * 1024;
const KEPT_FINISHED = 4;

interface Tail {
  callId: string;
  text: string;
  /** Characters dropped from the front of `text`; `base + text.length` is the running total. */
  base: number;
  finished: boolean;
}

/**
 * Newest output of each Codex command that has a terminal process. The app-server lists a
 * background terminal but cannot read it back; its `item/commandExecution/outputDelta`
 * notifications keep arriving after the turn ends, so the tail is built from them.
 * Cursors are character totals, so a reader that fell behind is told output was skipped.
 */
export class CodexProcessOutputTails {
  private readonly byCallId = new Map<string, Tail>();
  private readonly callIdByProcessId = new Map<string, string>();

  /** Starts tailing a command once its process id is known. */
  track(callId: string, processId: string, finished: boolean): void {
    let tail = this.byCallId.get(callId);
    if (!tail) {
      tail = { callId, text: "", base: 0, finished: false };
      this.byCallId.set(callId, tail);
    }
    this.callIdByProcessId.set(processId, callId);
    if (finished && !tail.finished) {
      tail.finished = true;
      this.evict();
    }
  }

  append(callId: string, chunk: string): void {
    const tail = this.byCallId.get(callId);
    if (!tail) return;
    tail.text += chunk;
    const over = tail.text.length - KEPT_CHARS;
    if (over > 0) {
      tail.text = tail.text.slice(over);
      tail.base += over;
    }
  }

  read(processId: string, cursor: number | null): BackgroundWorkOutputPage {
    const callId = this.callIdByProcessId.get(processId);
    const tail = callId ? this.byCallId.get(callId) : undefined;
    if (!tail) throw new BackgroundWorkOutputUnavailableError();
    const total = tail.base + tail.text.length;
    const newest = Math.max(tail.base, total - BACKGROUND_OUTPUT_PAGE_LIMIT);
    const behind = cursor === null || cursor < newest;
    const from = behind ? newest : Math.min(cursor, total);
    return {
      output: tail.text.slice(from - tail.base),
      cursor: total,
      skipped: behind && newest > 0,
    };
  }

  clear(): void {
    this.byCallId.clear();
    this.callIdByProcessId.clear();
  }

  private evict(): void {
    const finished = [...this.byCallId.values()].filter((tail) => tail.finished);
    for (const tail of finished.slice(0, Math.max(0, finished.length - KEPT_FINISHED))) {
      this.byCallId.delete(tail.callId);
      for (const [processId, callId] of this.callIdByProcessId) {
        if (callId === tail.callId) this.callIdByProcessId.delete(processId);
      }
    }
  }
}
