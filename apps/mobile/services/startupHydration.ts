import { getLocales } from "expo-localization";
import i18n, {
  applyZodLocale,
  SupportedLanguages,
  type TSupportedLanguages,
} from "@/config/i18n";
import { initLastFmScrobbler } from "@/services/lastFm/scrobbler";
import { initListenBrainzScrobbler } from "@/services/listenBrainz/scrobbler";
import { initOfflineMutationReplay } from "@/services/offlineMutations/replay";
import { runStorageScopeMigration } from "@/services/storageScopeMigration";
import useApp from "@/stores/app";
import { useAudiobookProgressBase } from "@/stores/audiobookProgress";
import { useAudiobookshelfBase } from "@/stores/audiobookshelf";
import { useAuthBase } from "@/stores/auth";
import { useCarAutoBase } from "@/stores/carAuto";
import useHiddenTracks from "@/stores/hiddenTracks";
import { useJellyfinAudiobooksBase } from "@/stores/jellyfinAudiobooks";
import useLastFm from "@/stores/lastFm";
import useListenBrainz from "@/stores/listenBrainz";
import useOffline from "@/stores/offline";
import useOfflineMutations from "@/stores/offlineMutations";
import usePlaylists from "@/stores/playlists";
import useQueue from "@/stores/queue";
import useRecentPlays from "@/stores/recentPlays";

// Startup work that app/_layout.tsx and app/(app)/_layout.tsx normally own, in a
// form a headless boot can run too. Android Auto binds the media service without
// ever starting an Activity, so nothing under app/ mounts: the locale stays "en"
// and every scoped store (they are all `skipHydration`) still holds its defaults
// — an empty queue for a car "play" to resume, no recent plays to build the
// tree's radio nodes from, and no downloads to resolve offline file paths.
// services/carAuto/session.ts runs this before it answers the car.

// Some locales only ship region-qualified, so a device reporting the bare base
// code ("zh" for zh-Hans/zh-TW, "pt" for pt-PT) would otherwise fall back to
// English. Map each such base code onto the variant we ship.
const REGIONAL_LOCALES: Record<string, TSupportedLanguages> = {
  zh: "zh-CN",
  pt: "pt-BR",
};

export function resolveDeviceLocale(): TSupportedLanguages {
  for (const { languageCode } of getLocales()) {
    const base = languageCode?.toLowerCase();
    if (!base) continue;
    if ((SupportedLanguages as string[]).includes(base)) {
      return base as TSupportedLanguages;
    }
    if (REGIONAL_LOCALES[base]) return REGIONAL_LOCALES[base];
  }
  return "en";
}

// The saved locale is passed in so the React caller can key an effect off it;
// the headless boot reads it from the store itself.
export function applyStartupLocale(
  locale: TSupportedLanguages | null = useApp.getState().locale,
) {
  if (locale) {
    i18n.changeLanguage(locale);
    applyZodLocale(locale);
    return;
  }
  // setLocale applies the locale to i18n and zod itself.
  useApp.getState().setLocale(resolveDeviceLocale());
}

let scopedHydration: Promise<void> | null = null;

// Restores the scoped stores playback depends on. Only ever awaited before the
// car session goes live, which is well before app/(app)/_layout.tsx can mount,
// so this never re-reads storage over live in-memory state.
export function hydratePlaybackStores(): Promise<void> {
  // Must beat the rehydrates below for the same reason app/_layout.tsx runs it
  // at module scope: hydrating a scoped store before its legacy URL-keyed bucket
  // has been renamed reads an empty bucket and then persists that emptiness over
  // the real data. Sentinel-guarded, so the layout's call stays a no-op.
  runStorageScopeMigration();
  if (!useAuthBase.getState().isAuthenticated) return Promise.resolve();
  scopedHydration ??= Promise.all([
    Promise.resolve(useRecentPlays.persist.rehydrate()),
    Promise.resolve(useOffline.persist.rehydrate()),
    // A play from the car filters hidden tracks; an unhydrated store would
    // let them all through.
    Promise.resolve(useHiddenTracks.persist.rehydrate()),
    Promise.resolve(useQueue.persist.rehydrate()),
    // A playlist played in the car is stamped here; writing into an
    // unhydrated store would overwrite the scope's playlist settings.
    Promise.resolve(usePlaylists.persist.rehydrate()),
    // The car's tabs and buttons, and the audiobook account and positions its
    // Audiobooks section reads, all have to be there on a headless boot.
    Promise.resolve(useCarAutoBase.persist.rehydrate()),
    Promise.resolve(useAudiobookshelfBase.persist.rehydrate()),
    Promise.resolve(useAudiobookProgressBase.persist.rehydrate()),
    Promise.resolve(useJellyfinAudiobooksBase.persist.rehydrate()),
    // Playback in the car scrobbles like any other playback, and nothing under
    // app/ mounts here to hydrate this store or start the drain loop.
    Promise.resolve(useListenBrainz.persist.rehydrate()).then(() => {
      initListenBrainzScrobbler();
    }),
    Promise.resolve(useLastFm.persist.rehydrate()).then(() => {
      initLastFmScrobbler();
    }),
    // Server scrobbles made while unreachable land in this queue, and a persist
    // store writes through on every set: enqueuing into an unhydrated store
    // would overwrite whatever the last session left pending.
    Promise.resolve(useOfflineMutations.persist.rehydrate()).then(() => {
      initOfflineMutationReplay();
    }),
  ]).then(() => undefined);
  return scopedHydration;
}
