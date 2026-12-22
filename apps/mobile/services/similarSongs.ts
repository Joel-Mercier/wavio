import {
  getSimilarSongs2,
  getSonicSimilarTracks,
} from "@/services/backend/browsing";
import {
  fetchLastFmSimilarSongs,
  type LastFmSeed,
} from "@/services/lastFm/recommendations";
import type { Child } from "@/services/openSubsonic/types";
import {
  selectedMusicFolderIds,
  songsInSelectedLibraries,
} from "@/services/selectedLibraries";
import { useServerExtensionsBase } from "@/stores/serverExtensions";

const SELECTION_OVERFETCH = 2;

async function sonicSimilarSongs(id: string, count?: number) {
  try {
    const rsp = await getSonicSimilarTracks(id, { count });
    return (
      rsp.sonicSimilarTracks?.sonicMatch
        ?.map((match) => match.entry)
        .filter((entry): entry is Child => !!entry) ?? []
    );
  } catch {
    return [];
  }
}

async function serverSimilarSongs(id: string, count?: number) {
  try {
    const rsp = await getSimilarSongs2(id, { count });
    return rsp.similarSongs2?.song ?? [];
  } catch {
    // Best-effort feature: the plugin backing getSimilarSongs2 (AudioMuse-AI on
    // Navidrome) can time out or be unavailable. Fall through rather than
    // failing — genuine failures are still reported at the service chokepoint
    // (subsonicEnvelope).
    return [];
  }
}

// Resolve similar songs for a track, preferring the OpenSubsonic
// `sonicSimilarity` extension (audio-based similarity via a plugin such as
// AudioMuse-AI) when the active server advertises it, and falling back to the
// universally-supported getSimilarSongs2. The fallback also keeps older
// Navidrome and OpenSubsonic/Jellyfin servers working unchanged — and even on
// sonicSimilarity-capable servers, getSimilarSongs2 is overridden by the same
// plugin, so behaviour degrades gracefully if the extension call comes back
// empty or errors.
//
// Last.fm is the last tier, and only when the user has connected an account. It
// is what a plain Subsonic server or a local library has instead of nothing:
// those backends have no similarity of their own, so their getSimilarSongs2
// returns an empty list and endless radio falls back to the seed artist's own
// top songs, which is a much narrower thing than "music like this".
//
// A failed library-selection check throws rather than resolving empty, so it is
// never cached as "nothing similar".
export async function fetchSimilarSongs(
  id: string,
  count?: number,
  seed?: LastFmSeed,
): Promise<Child[]> {
  const musicFolderIds = selectedMusicFolderIds();
  const requested =
    musicFolderIds && count ? count * SELECTION_OVERFETCH : count;
  const inSelection = async (songs: Child[]) => {
    const kept = await songsInSelectedLibraries(songs, musicFolderIds);
    return count ? kept.slice(0, count) : kept;
  };

  if (useServerExtensionsBase.getState().hasExtension("sonicSimilarity")) {
    const songs = await inSelection(await sonicSimilarSongs(id, requested));
    if (songs.length > 0) return songs;
  }

  const songs = await inSelection(await serverSimilarSongs(id, requested));
  if (songs.length > 0) return songs;

  // Last.fm's names are resolved by a search that already takes the selection.
  try {
    return await fetchLastFmSimilarSongs(seed, { count });
  } catch {
    // Degrade to an empty list so the UI shows an empty state instead of an
    // error screen.
    return [];
  }
}
