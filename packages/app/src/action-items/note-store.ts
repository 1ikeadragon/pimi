import { create } from "zustand";

interface ActionItemsNoteStore {
  /** The workspace whose floating note is open; one at a time. Not persisted. */
  openFor: string | null;
  toggle: (workspaceKey: string) => void;
}

export const useActionItemsNote = create<ActionItemsNoteStore>((set) => ({
  openFor: null,
  toggle: (workspaceKey) =>
    set((state) => ({ openFor: state.openFor === workspaceKey ? null : workspaceKey })),
}));
