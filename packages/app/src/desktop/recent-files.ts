import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { createValidatedPersistStorage } from "@/storage/validated-persist-storage";

const MAX_RECENT_FILES = 10;
const PersistedSchema = z.strictObject({
  files: z.array(z.strictObject({ serverId: z.string(), path: z.string() })),
});

export interface RecentFile {
  serverId: string;
  /** Absolute path on the host. */
  path: string;
}

interface RecentFilesState {
  files: RecentFile[];
  record: (file: RecentFile) => void;
}

/** Files opened in the editor, newest first, for File > Open Recent. Remembered per device. */
export const useRecentFiles = create<RecentFilesState>()(
  persist(
    (set) => ({
      files: [],
      record: (file) =>
        set((state) => {
          if (state.files[0]?.serverId === file.serverId && state.files[0].path === file.path) {
            return state;
          }
          const rest = state.files.filter(
            (item) => item.serverId !== file.serverId || item.path !== file.path,
          );
          return { files: [file, ...rest].slice(0, MAX_RECENT_FILES) };
        }),
    }),
    {
      name: "recent-files",
      version: 1,
      storage: createValidatedPersistStorage(AsyncStorage, PersistedSchema),
      partialize: (state) => ({ files: state.files }),
    },
  ),
);
