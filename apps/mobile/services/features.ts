import { useShallow } from "zustand/react/shallow";
import { APP_FEATURES, type AppFeature, useAppBase } from "@/stores/app";
import type { RecentPlay } from "@/stores/recentPlays";

export type FeatureFlags = Record<AppFeature, boolean>;

const flagsOf = (hidden: readonly AppFeature[]): FeatureFlags => ({
  podcasts: !hidden.includes("podcasts"),
  internetRadio: !hidden.includes("internetRadio"),
  audiobooks: !hidden.includes("audiobooks"),
});

export function isFeatureEnabled(feature: AppFeature): boolean {
  return !useAppBase.getState().hiddenFeatures.includes(feature);
}

export function getEnabledFeatures(): FeatureFlags {
  return flagsOf(useAppBase.getState().hiddenFeatures);
}

export function useFeatureEnabled(feature: AppFeature): boolean {
  return useAppBase((state) => !state.hiddenFeatures.includes(feature));
}

export function useEnabledFeatures(): FeatureFlags {
  return useAppBase(useShallow((state) => flagsOf(state.hiddenFeatures)));
}

export function useAnyFeatureEnabled(): boolean {
  return useAppBase((state) =>
    APP_FEATURES.some((feature) => !state.hiddenFeatures.includes(feature)),
  );
}

export function subscribeEnabledFeatures(listener: () => void): () => void {
  return useAppBase.subscribe((state, prev) => {
    if (state.hiddenFeatures !== prev.hiddenFeatures) listener();
  });
}

export function visibleRecentPlays<T extends Pick<RecentPlay, "type">>(
  plays: readonly T[],
  features: FeatureFlags = getEnabledFeatures(),
): T[] {
  return features.internetRadio
    ? [...plays]
    : plays.filter((play) => play.type !== "internetRadioStation");
}
