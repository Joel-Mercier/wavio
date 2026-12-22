import { reportError } from "@/services/errorReporting";
import type { Child } from "@/services/openSubsonic/types";
import {
  selectedMusicFolderIds,
  withinSelectedLibraries,
} from "@/services/selectedLibraries";
import { fetchSimilarSongs } from "@/services/similarSongs";
import { fetchTopSongs } from "@/services/topSongs";
import { withoutHidden, withoutUnrecommended } from "@/stores/hiddenTracks";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { childToTrack } from "@/utils/childToTrack";

const FETCH_COUNT = 20;

// `kept` is what stays in the queue around the extension; its tracks are left
// out of it. It defaults to the whole queue, which is right when appending.
export async function fetchEndlessExtension(
  seed: QueueTrack,
  { kept }: { kept?: QueueTrack[] } = {},
): Promise<QueueTrack[]> {
  const usable = (candidates: Child[]) => {
    const existingIds = new Set(
      (kept ?? useQueue.getState().queue).map((t) => t.id),
    );
    return withoutUnrecommended(withoutHidden(candidates)).filter(
      (s) => !existingIds.has(s.id),
    );
  };

  let songs: Child[] = [];

  try {
    // The seed's own metadata is passed alongside the id because the Last.fm
    // tier identifies a track by name, not by the active server's id.
    songs = usable(
      await fetchSimilarSongs(seed.id, FETCH_COUNT, {
        title: seed.title,
        artist: seed.artist,
        musicBrainzId: (seed as { musicBrainzId?: string }).musicBrainzId,
      }),
    );
  } catch (error) {
    reportError(error, { area: "api", endpoint: "songIdsInMusicFolders" });
    songs = [];
  }

  // Only `artists[0]` is the track's own artist — `artistId` is the album
  // artist, so seeding from it would extend a compilation track with "Various
  // Artists" instead of the artist actually playing. Without it we go by name,
  // which fetchTopSongs resolves on every backend.
  const artistId = seed.artists?.[0]?.id;

  if (songs.length === 0 && (artistId || seed.artist)) {
    try {
      songs = usable(
        await withinSelectedLibraries(
          await fetchTopSongs({
            id: artistId,
            name: seed.artist,
            count: FETCH_COUNT,
          }),
          selectedMusicFolderIds(),
        ),
      );
    } catch {
      songs = [];
    }
  }

  // Marked as picked by the app rather than by the listener. Last.fm's
  // track.scrobble takes this as `chosenByUser` and weights its
  // recommendations with it, defaulting to "the user chose this" — so an
  // untagged endless-radio play quietly overstates the listener's intent.
  return songs.map((s) => ({ ...childToTrack(s), autoQueued: true }));
}
