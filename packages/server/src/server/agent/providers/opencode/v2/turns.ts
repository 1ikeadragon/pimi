import { structuredOutput } from "./structured-output.js";
import { findOpenCodeHttpError, openCodeHttpFailureCode } from "../http-error.js";
import type { OpenCodeEvent, SessionInfo, SessionMessageInfo } from "@opencode/client";

import { randomUUID } from "node:crypto";

import type {
  AgentPromptInput,
  AgentRunOptions,
  AgentStreamEvent,
  SteerActiveTurnOptions,
  SteerResult,
} from "../../../agent-sdk-types.js";

import { toDiagnosticErrorMessage } from "../../diagnostic-utils.js";

import { renderPromptAttachmentAsText } from "../../../prompt-attachments.js";

import { usageFromV2 } from "./mapping.js";

import { commands } from "./commands.js";

import type { V2Api } from "./api.js";
type ExecutionEvent = Extract<
  OpenCodeEvent,
  {
    type:
      | "session.execution.started"
      | "session.execution.succeeded"
      | "session.execution.failed"
      | "session.execution.interrupted";
  }
>;
function isExecutionEvent(event: { type: string }): event is ExecutionEvent {
  return (
    event.type === "session.execution.started" ||
    event.type === "session.execution.succeeded" ||
    event.type === "session.execution.failed" ||
    event.type === "session.execution.interrupted"
  );
}

interface TurnSnapshot {
  info: SessionInfo;
  history: SessionMessageInfo[];
}
interface TurnOptions {
  client(): V2Api;
  id: string;
  cwd: string;
  signal: AbortSignal;
  emit(event: AgentStreamEvent): void;
  reconcile(): Promise<TurnSnapshot>;
  clearPermissions(): Promise<void>;
  reportReconciliationError(error: unknown): void;
}
interface Turn {
  output?: ReturnType<typeof structuredOutput>;
  id: string;
  abort: AbortController;
  submitted: Promise<void>;
  completion: Promise<void>;
  settle(): void;
  accepted: boolean;
  requestDenied: boolean;
  interruptRequested: boolean;
  idleObservations: number;
}

const NORMAL_RECOVERY_POLL_MS = 5_000;
const INTERRUPT_RECOVERY_POLL_MS = 150;
const INTERRUPT_REQUEST_TIMEOUT_MS = 1_500;
const INTERRUPT_PRE_DISPATCH_WAIT_MS = 400;
const REPLACE_INTERRUPTED_WAIT_MS = 1_500;

function raceTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new DOMException(`Timed out after ${timeoutMs}ms`, "TimeoutError"));
    }, timeoutMs);
    timer.unref();
    void promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
        return undefined;
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
        return undefined;
      },
    );
  });
}

function isSteerUnavailableError(error: unknown): boolean {
  const http = findOpenCodeHttpError(error);
  if (
    http &&
    (http.status === 400 || http.status === 404 || http.status === 409 || http.status === 422)
  ) {
    return true;
  }
  const message = toDiagnosticErrorMessage(error).toLowerCase();
  return (
    message.includes("not running") ||
    message.includes("not active") ||
    message.includes("no active") ||
    message.includes("idle") ||
    message.includes("already finished") ||
    message.includes("already completed") ||
    message.includes("steer")
  );
}

function isAlreadyIdleInterruptError(error: unknown): boolean {
  const http = findOpenCodeHttpError(error);
  if (http && (http.status === 404 || http.status === 409)) return true;
  const message = toDiagnosticErrorMessage(error).toLowerCase();
  return (
    message.includes("not running") ||
    message.includes("not active") ||
    message.includes("no active") ||
    message.includes("already idle")
  );
}

export class SessionTurns {
  private turn: Turn | null = null;
  private stopping: Promise<void> | null = null;
  private revision = 0;
  private execution: ExecutionEvent | null = null;
  private sequence = 0;
  private sequenceInitialized = false;
  private syncingSequence: Promise<void> | null = null;
  private refresh: Promise<void> | null = null;
  private dirty = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly options: TurnOptions) {}
  get id() {
    return this.turn?.id;
  }
  get hasStructuredOutput() {
    return Boolean(this.turn?.output);
  }
  fail(error: unknown) {
    const turn = this.turn;
    if (!turn) return;
    this.release(turn);
    this.options.emit({
      type: "turn_failed",
      provider: "opencode",
      turnId: turn.id,
      error: toDiagnosticErrorMessage(error),
      code: openCodeHttpFailureCode(findOpenCodeHttpError(error)?.status),
    });
  }
  private cancelTurn(turn: Turn, reason: string) {
    if (this.turn !== turn) return;
    this.release(turn);
    this.options.emit({
      type: "turn_canceled",
      provider: "opencode",
      turnId: turn.id,
      reason,
    });
  }
  private release(turn: Turn) {
    turn.abort.abort();
    if (this.turn === turn) {
      this.turn = null;
    }
    this.revision += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    turn.settle();
  }
  close() {
    if (this.turn) this.release(this.turn);
  }
  private createTurn(
    submitted: Promise<void>,
    accepted: boolean,
    abort: AbortController,
    output?: Turn["output"],
  ): Turn {
    let settle!: () => void;
    const completion = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const turn: Turn = {
      id: randomUUID(),
      abort,
      submitted,
      completion,
      settle,
      accepted,
      output,
      requestDenied: false,
      interruptRequested: false,
      idleObservations: 0,
    };
    this.turn = turn;
    this.execution = null;
    this.revision += 1;
    this.options.emit({ type: "turn_started", provider: "opencode", turnId: turn.id });
    this.scheduleRecovery();
    return turn;
  }
  async startTurn(prompt: AgentPromptInput, options?: AgentRunOptions) {
    if (this.stopping) {
      await this.stopping.catch(() => undefined);
    }
    if (this.options.signal.aborted) throw new Error("OpenCode session is closed");
    if (this.turn?.interruptRequested) {
      // Wait briefly for an already-interrupted turn to settle before replacing it.
      const interruptedTurn = this.turn;
      this.requestReconciliation();
      await raceTimeout(interruptedTurn.completion, REPLACE_INTERRUPTED_WAIT_MS).catch(
        () => undefined,
      );
      if (this.turn === interruptedTurn) {
        this.cancelTurn(interruptedTurn, "OpenCode interrupted execution");
      }
    }
    if (this.turn) throw new Error("OpenCode session already has an active turn");
    const input = this.promptInput(prompt);
    let accept!: () => void;
    const submitted = new Promise<void>((resolve) => {
      accept = resolve;
    });
    const abort = new AbortController();
    const output =
      options?.outputSchema === undefined ? undefined : structuredOutput(options.outputSchema);
    const turn = this.createTurn(submitted, false, abort, output);
    void this.submit(turn, input, accept, options);
    return { turnId: turn.id };
  }
  private async submit(
    turn: Turn,
    input: ReturnType<SessionTurns["promptInput"]>,
    accept: () => void,
    options?: AgentRunOptions,
  ) {
    const turnSignal = AbortSignal.any([this.options.signal, turn.abort.signal]);
    try {
      if (turnSignal.aborted || this.turn !== turn) return;
      if (!this.sequenceInitialized) {
        await this.syncSequence(turnSignal);
        if (turnSignal.aborted || this.turn !== turn) return;
      }
      await this.dispatch(input, options, turn.output, turnSignal);
      if (this.turn !== turn) return;
      turn.accepted = true;
      this.revision += 1;
      if (turn.interruptRequested) {
        // An interrupt arrived while dispatch was in flight; make sure OpenCode cancels it now.
        void this.options
          .client()
          .session.interrupt({ sessionID: this.options.id })
          .catch(() => undefined);
      }
      // Covers a fast execution whose terminal event preceded the admission response.
      this.requestReconciliation();
    } catch (error) {
      if (turn.interruptRequested || turn.abort.signal.aborted) {
        if (this.turn === turn) {
          this.cancelTurn(turn, "OpenCode interrupted execution");
        }
        return;
      }
      if (this.turn === turn) this.fail(error);
    } finally {
      accept();
    }
  }
  observe(event: OpenCodeEvent) {
    if (!isExecutionEvent(event) || event.durable.seq <= this.sequence) return;
    this.revision += 1;
    if (event.type === "session.execution.started") this.observeActiveTurn();
    this.execution = event;
    this.sequence = event.durable.seq;
    this.sequenceInitialized = true;
    this.requestReconciliation();
  }
  // OpenCode ends the execution when the user denies its permission or dismisses its question,
  // but reports the interruption as "shutdown", the same reason as an execution it will resume.
  requestDenied() {
    if (!this.turn) return;
    this.turn.requestDenied = true;
    this.requestReconciliation();
  }
  private requestReconciliation() {
    void this.reconcile().catch((error: unknown) => this.options.reportReconciliationError(error));
  }
  // Recovery reads state. A quiet event feed is healthy, so it never triggers a reconnect here;
  // a quiet transport (no bytes, not even heartbeats) is caught by `createGuardedFetch`.
  private scheduleRecovery(delayMs?: number) {
    if (!this.turn || this.options.signal.aborted) return;
    const targetDelay =
      delayMs ??
      (this.turn.interruptRequested ? INTERRUPT_RECOVERY_POLL_MS : NORMAL_RECOVERY_POLL_MS);
    if (this.retryTimer) {
      if (delayMs === undefined) return;
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.requestReconciliation();
    }, targetDelay);
    this.retryTimer.unref();
  }
  reconcile(): Promise<void> {
    this.dirty = true;
    if (this.refresh) return this.refresh;
    this.refresh = Promise.resolve()
      .then(() => this.drainReconciliation())
      .finally(() => {
        this.refresh = null;
        this.scheduleRecovery();
      });
    return this.refresh;
  }
  private async drainReconciliation() {
    while (this.dirty && !this.options.signal.aborted) {
      this.dirty = false;
      await this.reconcileTurn();
    }
  }
  private shouldDeferIdleExecution(
    turn: Turn,
    execution: ExecutionEvent | null,
  ): "wait" | "cancel" | "finish" {
    if (!execution || execution.type === "session.execution.started") {
      return turn.interruptRequested ? "cancel" : "wait";
    }
    if (
      execution.type === "session.execution.interrupted" &&
      execution.data.reason === "shutdown" &&
      !turn.requestDenied &&
      !turn.interruptRequested &&
      turn.idleObservations < 2
    ) {
      return "wait";
    }
    return "finish";
  }

  private async reconcileTurn() {
    const revision = this.revision;
    const turn = this.turn;
    const active = await this.options.client().session.active({ signal: this.options.signal });
    if (revision !== this.revision) {
      this.dirty = true;
      return;
    }
    if (active[this.options.id]) {
      if (turn) turn.idleObservations = 0;
      this.observeActiveTurn();
      return;
    }
    if (!turn) {
      if (!this.sequenceInitialized) await this.syncSequence();
      return;
    }
    if (!turn.accepted) {
      if (turn.interruptRequested) this.cancelTurn(turn, "OpenCode interrupted execution");
      return;
    }
    turn.idleObservations += 1;
    // Idle outcome survives shutdown, and /event has no replay. Recover the latest
    // durable execution even when its start or terminal was lost across reconnect.
    const execution = await this.readExecution();
    if (revision !== this.revision) {
      this.dirty = true;
      return;
    }
    if (execution) {
      this.execution = execution;
      this.sequence = execution.durable.seq;
      this.sequenceInitialized = true;
    }
    const action = this.shouldDeferIdleExecution(turn, execution);
    if (action === "wait") return;
    if (action === "cancel" || !execution) {
      this.cancelTurn(turn, "OpenCode interrupted execution");
      return;
    }
    await this.finishAfterReconcile(turn, revision, execution);
  }

  private async finishAfterReconcile(turn: Turn, revision: number, execution: ExecutionEvent) {
    // Read the final history only after observing idle. Never turn an observation transport error
    // into an execution failure, and never let a slow history sync block an explicit cancellation.
    let snapshot: TurnSnapshot;
    try {
      snapshot = await this.options.reconcile();
    } catch (error) {
      if (turn.interruptRequested || execution.type === "session.execution.interrupted") {
        this.cancelTurn(turn, "OpenCode interrupted execution");
        return;
      }
      throw error;
    }
    if (revision !== this.revision) {
      this.dirty = true;
      return;
    }
    try {
      this.finish(turn, snapshot, execution);
    } catch (error) {
      if (this.turn === turn) this.fail(error);
    }
  }
  private async dispatch(
    input: ReturnType<SessionTurns["promptInput"]>,
    options?: AgentRunOptions,
    output?: ReturnType<typeof structuredOutput>,
    signal?: AbortSignal,
  ) {
    const command = input.text.trim().match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
    if (command?.[1] === "compact" || command?.[1] === "summarize") {
      await this.options.client().session.compact({ sessionID: this.options.id }, { signal });
      return;
    }
    const selected = command
      ? (await commands(this.options.client(), this.options.cwd)).find(
          (item) => item.name === command[1],
        )
      : undefined;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    if (selected && selected.kind !== "skill") {
      await this.options.client().session.command(
        {
          sessionID: this.options.id,
          name: selected.name,
          text: command?.[2] ?? "",
          files: input.files,
        },
        { signal },
      );
      return;
    }
    await this.options.client().session.prompt(
      {
        sessionID: this.options.id,
        ...input,
        ...(selected?.kind === "skill"
          ? {
              skills: [{ id: selected.name }],
              text: command?.[2] ?? `Use the ${selected.name} skill.`,
            }
          : {}),
        metadata: {
          ...(options?.clientMessageId ? { pimiClientMessageId: options.clientMessageId } : {}),
          ...(output ? { pimiOutputSchema: output.schema } : {}),
        },
      },
      { signal },
    );
  }
  private finish(turn: Turn, { info, history }: TurnSnapshot, execution: ExecutionEvent) {
    if (execution.type === "session.execution.succeeded") turn.output?.assert(history);
    this.release(turn);
    if (execution.type === "session.execution.interrupted")
      this.options.emit({
        type: "turn_canceled",
        provider: "opencode",
        turnId: turn.id,
        reason: "OpenCode interrupted execution",
      });
    else if (execution.type === "session.execution.failed")
      this.options.emit({
        type: "turn_failed",
        provider: "opencode",
        turnId: turn.id,
        error: execution.data.error.message,
        code: openCodeHttpFailureCode(execution.data.error.status),
      });
    else
      this.options.emit({
        type: "turn_completed",
        provider: "opencode",
        turnId: turn.id,
        usage: usageFromV2(info),
      });
  }
  // Advances the durable sequence cursor past prior executions on resumed/reopened sessions so a
  // newly accepted command (e.g. /compact) cannot mistake a previous turn's terminal event for its own.
  private syncSequence(signal?: AbortSignal): Promise<void> {
    if (this.sequenceInitialized) return Promise.resolve();
    this.syncingSequence ??= (async () => {
      try {
        const latest = await this.readExecution(signal);
        if (latest && latest.durable.seq > this.sequence) {
          this.sequence = latest.durable.seq;
        }
        this.sequenceInitialized = true;
      } finally {
        this.syncingSequence = null;
      }
    })();
    return this.syncingSequence;
  }
  private async readExecution(signal?: AbortSignal): Promise<ExecutionEvent | null> {
    let execution = this.execution;
    for await (const event of this.options
      .client()
      .session.log(
        { sessionID: this.options.id, follow: false, after: this.sequence },
        { signal: signal ?? this.options.signal },
      )) {
      if (isExecutionEvent(event) && event.durable.seq > (execution?.durable.seq ?? this.sequence))
        execution = event;
    }
    return execution;
  }
  private promptInput(prompt: AgentPromptInput) {
    if (typeof prompt === "string") return { text: prompt, files: [] };
    const text: string[] = [];
    const files: Array<{ uri: string }> = [];
    for (const part of prompt) {
      if (part.type === "text") text.push(part.text);
      else if (part.type === "image")
        files.push({ uri: `data:${part.mimeType};base64,${part.data}` });
      else text.push(renderPromptAttachmentAsText(part));
    }
    return { text: text.join("\n"), files };
  }
  async steerActiveTurn(
    prompt: AgentPromptInput,
    options: SteerActiveTurnOptions,
  ): Promise<SteerResult> {
    const turn = this.turn;
    if (!turn || turn.id !== options.expectedTurnId || this.stopping || turn.interruptRequested) {
      return { status: "unavailable" };
    }
    const input = this.promptInput(prompt);
    if (/^\/[^\s]+/.test(input.text.trim())) {
      return { status: "unavailable" };
    }
    if (!turn.accepted) {
      await turn.submitted;
      if (this.turn !== turn || !turn.accepted || this.stopping || turn.interruptRequested) {
        return { status: "unavailable" };
      }
    }
    try {
      await this.options.client().session.prompt({
        sessionID: this.options.id,
        ...input,
        delivery: "steer",
        metadata: options.clientMessageId
          ? { pimiClientMessageId: options.clientMessageId }
          : undefined,
      });
    } catch (error) {
      if (isSteerUnavailableError(error)) {
        return { status: "unavailable" };
      }
      throw error;
    }
    if (options.clearPendingPermissions) {
      await this.options.clearPermissions().catch(() => undefined);
    }
    return { status: "accepted" };
  }
  async interrupt() {
    if (this.options.signal.aborted) return;
    const turn = this.turn;
    if (!turn) return;
    turn.interruptRequested = true;
    turn.abort.abort();
    if (this.stopping) {
      await this.stopping;
      return;
    }
    const stop = (async () => {
      // If the prompt has not finished submitting yet, give abort a brief window to unwind cleanly.
      if (!turn.accepted) {
        await raceTimeout(turn.submitted, INTERRUPT_PRE_DISPATCH_WAIT_MS).catch(() => undefined);
        if (this.turn !== turn) return;
        if (!turn.accepted) {
          this.cancelTurn(turn, "OpenCode interrupted execution");
          return;
        }
      }
      await this.options.clearPermissions().catch(() => undefined);
      try {
        await raceTimeout(
          this.options.client().session.interrupt({ sessionID: this.options.id }),
          INTERRUPT_REQUEST_TIMEOUT_MS,
        );
      } catch (error) {
        if (!isAlreadyIdleInterruptError(error)) {
          throw error;
        }
      }
      // Poll rapidly in the background so `turn_canceled` emits as soon as OpenCode finishes
      // teardown, without blocking interrupt acknowledgment on full history hydration.
      this.scheduleRecovery(INTERRUPT_RECOVERY_POLL_MS);
      this.requestReconciliation();
    })();
    this.stopping = stop;
    try {
      await stop;
    } finally {
      if (this.stopping === stop) {
        this.stopping = null;
      }
    }
  }
  private observeActiveTurn() {
    if (this.turn || this.options.signal.aborted) return;
    this.createTurn(Promise.resolve(), true, new AbortController());
  }
}
