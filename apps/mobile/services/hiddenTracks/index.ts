import {
  type RemovedFromQueue,
  removeFromQueueWhere,
} from "@/services/queuePrune";
import { useAuthBase } from "@/stores/auth";
import useHiddenTracks, {
  hiddenReasonNow,
  unrecommendedReasonNow,
} from "@/stores/hiddenTracks";
import useQueue, { type QueueTrack } from "@/stores/queue";
import {
  artistMatchKeys,
  genreKey,
  type HiddenMatchable,
  type UnrecommendedCause,
} from "./match";

type HideableTrack = HiddenMatchable & {
  title?: string;
  album?: string;
  albumId?: string;
  coverArt?: string;
};

export type { RemovedFromQueue } from "@/services/queuePrune";
export { restoreToQueue } from "@/services/queuePrune";

const isHiddenNow = (track: QueueTrack) => hiddenReasonNow(track) != null;

// Hidden tracks never enter the queue, so the only way one is in it is being
// hidden while already queued.
const pruneQueue = (): RemovedFromQueue => removeFromQueueWhere(isHiddenNow);

export function hideTrack(track: HideableTrack): RemovedFromQueue {
  useHiddenTracks.getState().hideTrack(track.id, {
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumId: track.albumId,
    coverArt: track.coverArt,
  });
  return pruneQueue();
}

export function unhideTrack(id: string) {
  useHiddenTracks.getState().unhideTrack(id);
}

export function allowTrack(track: HiddenMatchable) {
  const { artists } = useHiddenTracks.getState();
  const keys = artistMatchKeys(track, useAuthBase.getState().serverType).filter(
    (key) => key in artists,
  );
  useHiddenTracks.getState().allowTrack(track.id, keys);
}

export function blockArtist(artist: {
  id: string;
  name?: string;
  coverArt?: string;
}): RemovedFromQueue {
  useHiddenTracks.getState().hideArtist(artist.id, {
    name: artist.name,
    coverArt: artist.coverArt,
  });
  return pruneQueue();
}

export function allowArtist(id: string) {
  useHiddenTracks.getState().unhideArtist(id);
}

// Only what radio and endless playback queued goes: the current track and
// anything the listener queued or picked themselves stay. Played copies only
// matter when repeat-all will wrap back to them.
function pruneAutoQueued(): RemovedFromQueue {
  const { queue, currentIndex, repeatMode, removeAtIndices } =
    useQueue.getState();
  const removed: RemovedFromQueue = [];
  for (let index = 0; index < queue.length; index += 1) {
    if (index === currentIndex) continue;
    const played = currentIndex != null && index < currentIndex;
    if (played && repeatMode !== "all") continue;
    const track = queue[index];
    if (
      track.autoQueued &&
      !track.queuedManually &&
      unrecommendedReasonNow(track) != null
    ) {
      removed.push({ track, index, played });
    }
  }
  if (removed.length > 0) removeAtIndices(removed.map(({ index }) => index));
  return removed;
}

export function unrecommendTrack(track: HideableTrack): RemovedFromQueue {
  useHiddenTracks.getState().unrecommendTrack(track.id, {
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumId: track.albumId,
    coverArt: track.coverArt,
  });
  return pruneAutoQueued();
}

export function recommendTrack(id: string) {
  useHiddenTracks.getState().recommendTrack(id);
}

export function unrecommendArtist(artist: {
  id: string;
  name?: string;
  coverArt?: string;
}): RemovedFromQueue {
  useHiddenTracks.getState().unrecommendArtist(artist.id, {
    name: artist.name,
    coverArt: artist.coverArt,
  });
  return pruneAutoQueued();
}

export function recommendArtist(id: string) {
  useHiddenTracks.getState().recommendArtist(id);
}

export function unrecommendAlbum(album: {
  id: string;
  name?: string;
  artist?: string;
  coverArt?: string;
}): RemovedFromQueue {
  useHiddenTracks.getState().unrecommendAlbum(album.id, {
    name: album.name,
    artist: album.artist,
    coverArt: album.coverArt,
  });
  return pruneAutoQueued();
}

export function recommendAlbum(id: string) {
  useHiddenTracks.getState().recommendAlbum(id);
}

export function unrecommendGenre(name: string): RemovedFromQueue {
  const key = genreKey(name);
  if (!key) return [];
  useHiddenTracks.getState().unrecommendGenre(key, name.trim());
  return pruneAutoQueued();
}

export function recommendGenre(name: string) {
  const key = genreKey(name);
  if (key) useHiddenTracks.getState().recommendGenre(key);
}

export function recommendCause({ kind, key }: UnrecommendedCause) {
  const store = useHiddenTracks.getState();
  if (kind === "artist") store.recommendArtist(key);
  else if (kind === "album") store.recommendAlbum(key);
  else store.recommendGenre(key);
}
