import { create } from "zustand";

export interface BtwMessage {
  id: string;
  turnId?: string;
  role: "user" | "assistant";
  text: string;
  streaming?: boolean;
  error?: string;
  provider?: string;
  model?: string | null;
}

export interface BtwThreadState {
  open: boolean;
  messages: BtwMessage[];
  streamingTurnId: string | null;
  pendingQuestion: string | null;
}

const EMPTY_THREAD: BtwThreadState = {
  open: false,
  messages: [],
  streamingTurnId: null,
  pendingQuestion: null,
};

export function buildBtwThreadKey(serverId: string, agentId: string): string {
  return `${serverId}:${agentId}`;
}

interface BtwStoreState {
  threads: Record<string, BtwThreadState>;
  openBtw: (key: string, question?: string) => void;
  closeBtw: (key: string) => void;
  toggleBtw: (key: string) => void;
  clearBtw: (key: string) => void;
  consumePendingQuestion: (key: string) => string | null;
  startTurn: (key: string, turnId: string, question: string) => void;
  appendDelta: (key: string, turnId: string, chunk: string) => void;
  finishTurn: (
    key: string,
    turnId: string,
    finalText: string,
    provider: string,
    model: string | null,
  ) => void;
  failTurn: (key: string, turnId: string, error: string) => void;
  stopTurn: (key: string, turnId: string) => void;
}

function mapAssistantTurnMessage(
  messages: BtwMessage[],
  turnId: string,
  updater: (msg: BtwMessage) => BtwMessage,
): BtwMessage[] {
  return messages.map((m) => (m.turnId === turnId && m.role === "assistant" ? updater(m) : m));
}

function updateThread(
  threads: Record<string, BtwThreadState>,
  key: string,
  updater: (current: BtwThreadState) => BtwThreadState,
): Record<string, BtwThreadState> {
  const current = threads[key] ?? EMPTY_THREAD;
  return { ...threads, [key]: updater(current) };
}

export const useBtwStore = create<BtwStoreState>((set, get) => ({
  threads: {},

  openBtw: (key, question) => {
    const trimmed = question?.trim() || null;
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        open: true,
        pendingQuestion: trimmed ?? cur.pendingQuestion,
      })),
    }));
  },

  closeBtw: (key) => {
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        open: false,
      })),
    }));
  },

  toggleBtw: (key) => {
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        open: !cur.open,
      })),
    }));
  },

  clearBtw: (key) => {
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        messages: [],
        streamingTurnId: null,
        pendingQuestion: null,
      })),
    }));
  },

  consumePendingQuestion: (key) => {
    const pending = get().threads[key]?.pendingQuestion ?? null;
    if (!pending) return null;
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        pendingQuestion: null,
      })),
    }));
    return pending;
  },

  startTurn: (key, turnId, question) => {
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        open: true,
        streamingTurnId: turnId,
        messages: [
          ...cur.messages,
          { id: `${turnId}-u`, turnId, role: "user", text: question },
          { id: `${turnId}-a`, turnId, role: "assistant", text: "", streaming: true },
        ],
      })),
    }));
  },

  appendDelta: (key, turnId, chunk) => {
    const patch = (m: BtwMessage): BtwMessage => ({ ...m, text: m.text + chunk });
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        messages: mapAssistantTurnMessage(cur.messages, turnId, patch),
      })),
    }));
  },

  finishTurn: (key, turnId, finalText, provider, model) => {
    const patch = (m: BtwMessage): BtwMessage => ({
      ...m,
      text: finalText || m.text,
      streaming: false,
      provider,
      model,
    });
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        streamingTurnId: cur.streamingTurnId === turnId ? null : cur.streamingTurnId,
        messages: mapAssistantTurnMessage(cur.messages, turnId, patch),
      })),
    }));
  },

  failTurn: (key, turnId, error) => {
    const patch = (m: BtwMessage): BtwMessage => ({ ...m, streaming: false, error });
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        streamingTurnId: cur.streamingTurnId === turnId ? null : cur.streamingTurnId,
        messages: mapAssistantTurnMessage(cur.messages, turnId, patch),
      })),
    }));
  },

  stopTurn: (key, turnId) => {
    const patch = (m: BtwMessage): BtwMessage => ({ ...m, streaming: false });
    set((state) => ({
      threads: updateThread(state.threads, key, (cur) => ({
        ...cur,
        streamingTurnId: cur.streamingTurnId === turnId ? null : cur.streamingTurnId,
        messages: mapAssistantTurnMessage(cur.messages, turnId, patch),
      })),
    }));
  },
}));

export function useBtwThread(serverId: string, agentId: string): BtwThreadState {
  const key = buildBtwThreadKey(serverId, agentId);
  return useBtwStore((state) => state.threads[key] ?? EMPTY_THREAD);
}
