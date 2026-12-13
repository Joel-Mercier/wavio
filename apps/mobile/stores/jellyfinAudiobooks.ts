import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createDynamicScopedStorage } from "@/config/storage";
import type { JellyfinBookLibrary } from "@/services/jellyfin/audiobooks";
import { currentAuthScope } from "@/stores/auth";

// The Jellyfin books libraries that hold audiobooks, per (server, user). Kept so
// the Audiobooks section knows Jellyfin is a source before anything is fetched,
// a cold Android Auto boot included.

interface JellyfinAudiobooksStore {
  libraries: JellyfinBookLibrary[];
  checkedAt: number;
  setLibraries: (libraries: JellyfinBookLibrary[]) => void;
  __reset: () => void;
}

const initialState = {
  libraries: [] as JellyfinBookLibrary[],
  checkedAt: 0,
};

const useJellyfinAudiobooksBase = create<JellyfinAudiobooksStore>()(
  persist(
    (set) => ({
      ...initialState,

      __reset: () => {
        set(() => ({ ...initialState }));
      },

      setLibraries: (libraries) => {
        set({ libraries, checkedAt: Date.now() });
      },
    }),
    {
      name: "jellyfinAudiobooksStore",
      storage: createJSONStorage(() =>
        createDynamicScopedStorage(currentAuthScope),
      ),
      skipHydration: true,
      partialize: (state) => ({
        libraries: state.libraries,
        checkedAt: state.checkedAt,
      }),
    },
  ),
);

export default useJellyfinAudiobooksBase;
export { useJellyfinAudiobooksBase };
