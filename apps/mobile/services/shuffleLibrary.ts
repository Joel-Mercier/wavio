import { useSyncExternalStore } from "react";
import i18n from "@/config/i18n";
import { getRandomSongs, getSongs } from "@/services/backend/lists";
import { currentLibrarySearchContext } from "@/services/libraryContext";
import { getIsEffectivelyOnline } from "@/services/network";
import { offlineTrackToChild } from "@/services/offline/collections";
import type { Child } from "@/services/openSubsonic/types";
import { playTracks } from "@/services/player";
import { everyTrackHidden, withoutUnrecommended } from "@/stores/hiddenTracks";
import useOffline from "@/stores/offline";
import usePlaybackNotice from "@/stores/playbackNotice";
import useQueue, { MAX_QUEUE_TRACKS, type QueueSource } from "@/stores/queue";
import { childToTrack } from "@/utils/childToTrack";

// Subsonic caps getRandomSongs at 500, so the window is filled with a couple
// of pages rather than one big request.
const PAGE_SIZE = 500;
// Independent random draws overlap, so a small library can never fill the
// window no matter how many times we ask. Bound the loop instead of spinning.
const RANDOM_SEED_ATTEMPTS = 3;

type WindowOptions = { musicFolderIds?: string[]; limit?: number };

// Offsets come from the running total rather than the page index, so a short
// page can't make the next one skip rows, and only an empty page stops the loop
// (a short page can still have more behind it — same rule as useInfiniteSongs).
// Not routed through react-query: this window is nothing the UI reads back.
export async function orderedLibraryWindow({
  musicFolderIds,
  sort,
}: WindowOptions & { sort?: Parameters<typeof getSongs>[0]["sort"] }) {
  const tracks: Child[] = [];
  while (tracks.length < MAX_QUEUE_TRACKS) {
    const page = await getSongs({
      size: PAGE_SIZE,
      offset: tracks.length,
      sort,
      musicFolderIds,
    });
    const pageSongs = page.songs?.song ?? [];
    if (pageSongs.length === 0) break;
    tracks.push(...pageSongs);
  }
  return tracks.slice(0, MAX_QUEUE_TRACKS);
}

// Seeded from the server's own random pick so a shuffle reaches across the
// whole library instead of only its first MAX_QUEUE_TRACKS in server order.
// Not cached: a cached random draw would hand back the same "shuffle" twice.
export async function randomLibraryWindow({
  musicFolderIds,
  limit = MAX_QUEUE_TRACKS,
}: WindowOptions) {
  const byId = new Map<string, Child>();
  for (let attempt = 0; attempt < RANDOM_SEED_ATTEMPTS; attempt++) {
    const before = byId.size;
    // A server that doesn't implement getRandomSongs rejects rather than
    // returning nothing. Stop and hand back what we have, so the caller's
    // ordered-window fallback stays reachable.
    const page = await getRandomSongs({
      size: Math.min(PAGE_SIZE, limit),
      musicFolderIds,
    }).catch(() => null);
    if (!page) break;
    for (const song of page.songs?.song ?? []) {
      if (byId.size >= limit) break;
      byId.set(song.id, song);
    }
    if (byId.size === before || byId.size >= limit) break;
  }
  return [...byId.values()];
}

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function downloadedLibraryWindow(limit: number): Child[] {
  const downloaded = Object.values(useOffline.getState().downloadedTracks);
  return shuffled(downloaded).slice(0, limit).map(offlineTrackToChild);
}

// The whole library as one window in random order, on every backend: a random
// draw where the server serves one, the library in server order shuffled here
// where it doesn't, and the downloads when the server can't be reached. The
// order is random whoever plays it, so a caller that doesn't force the queue's
// shuffle (Android Auto) still plays a shuffle.
export async function libraryShuffleWindow(
  options: { limit?: number } = {},
): Promise<Child[]> {
  return withoutUnrecommended(await drawLibraryWindow(options));
}

async function drawLibraryWindow({
  limit = MAX_QUEUE_TRACKS,
}: {
  limit?: number;
}): Promise<Child[]> {
  if (!getIsEffectivelyOnline()) return downloadedLibraryWindow(limit);
  const { musicFolderIds } = currentLibrarySearchContext();
  try {
    const random = await randomLibraryWindow({ musicFolderIds, limit });
    if (random.length > 0) return random;
    const ordered = await orderedLibraryWindow({ musicFolderIds });
    return shuffled(ordered).slice(0, limit);
  } catch (error) {
    const downloaded = downloadedLibraryWindow(limit);
    if (downloaded.length > 0) return downloaded;
    throw error;
  }
}

// Its own source rather than "allTracks": playing it forces shuffle on, and
// sharing the key would turn the All tracks screen's shuffle toggle on too.
export const shuffleLibrarySource = (): QueueSource => ({
  type: "shuffleLibrary",
  name: i18n.t("app.home.shuffleLibrary"),
});

let inFlight: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

const setInFlight = (next: Promise<boolean> | null) => {
  inFlight = next;
  for (const listener of listeners) listener();
};

async function drawAndPlay(): Promise<boolean> {
  try {
    const drawn = await drawLibraryWindow({});
    const tracks = withoutUnrecommended(drawn).map(childToTrack);
    if (drawn.length > 0 && tracks.length === 0) {
      usePlaybackNotice.getState().raise("SHUFFLE_LIBRARY_ALL_UNRECOMMENDED");
      return false;
    }
    if (
      playTracks(tracks, 0, {
        shuffleFromRandom: true,
        shuffle: true,
        source: shuffleLibrarySource(),
      })
    ) {
      return true;
    }
    // playTracks already raised its own notice for an all-hidden window.
    if (tracks.length === 0 || !everyTrackHidden(tracks)) {
      usePlaybackNotice.getState().raise("SHUFFLE_LIBRARY_FAILED");
    }
    return false;
  } catch {
    usePlaybackNotice.getState().raise("SHUFFLE_LIBRARY_FAILED");
    return false;
  }
}

// Every press draws a fresh shuffle. A press while one is being drawn joins it
// instead of starting a second, so the tile, the Library button and a launcher
// shortcut can't race each other into the queue.
export function shuffleLibrary(): Promise<boolean> {
  if (inFlight) return inFlight;
  const run = drawAndPlay().finally(() => setInFlight(null));
  setInFlight(run);
  return run;
}

// A launcher shortcut can arrive before the scoped stores have rehydrated on a
// cold start. Playing then would be overwritten by the persisted queue, so the
// draw waits for it.
export function shuffleLibraryWhenReady() {
  useQueue.persist.onFinishHydration(() => {
    shuffleLibrary();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useShuffleLibraryPending() {
  return useSyncExternalStore(subscribe, () => inFlight != null);
}
