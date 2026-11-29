import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

const PersistedSchema = z.strictObject({ docked: z.boolean(), collapsed: z.boolean() });

interface ActionItemsPreferences {
  /** Pinned into the Explorer instead of floating over the chat. */
  docked: boolean;
  /** The floating note shrunk to its pill. */
  collapsed: boolean;
  /**
   * The workspace whose note was opened by hand. It shows as a card even with no items or in a
   * narrow pane, until collapsed. Not remembered.
   */
  openFor: string | null;
  setDocked: (docked: boolean) => void;
  collapseCard: () => void;
  openCard: (workspaceKey: string | null) => void;
}

/** Where the action items note lives and whether it is collapsed, remembered per device. */
export const useActionItemsPreferences = create<ActionItemsPreferences>()(
  persist(
    (set) => ({
      docked: false,
      collapsed: false,
      openFor: null,
      setDocked: (docked) => set({ docked }),
      collapseCard: () => set({ collapsed: true, openFor: null }),
      openCard: (workspaceKey) => set({ collapsed: false, openFor: workspaceKey }),
    }),
    {
      name: "action-items-preferences",
      version: 1,
      storage: createValidatedPersistStorage(
        {
          getItem: (name) => AsyncStorage.getItem(name),
          setItem: (name, value) => AsyncStorage.setItem(name, value),
          removeItem: (name) => AsyncStorage.removeItem(name),
        },
        PersistedSchema,
      ),
      partialize: (state) => ({ docked: state.docked, collapsed: state.collapsed }),
    },
  ),
);
