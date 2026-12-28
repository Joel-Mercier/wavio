import { create } from "zustand";
import type { Transition } from "@/services/queueStyle/transitions";

/**
 * The current transition once a queue style is done with it, so the UI doesn't
 * promise songs that were swiped away or never found. Not persisted.
 */
export const useSettledTransition = create<{ settled: Transition | null }>()(
  () => ({ settled: null }),
);
