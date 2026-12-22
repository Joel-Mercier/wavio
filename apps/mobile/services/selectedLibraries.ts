import { songIdsInMusicFolders } from "@/services/backend/browsing";
import { reportError } from "@/services/errorReporting";
import {
  currentLibraryCapabilities,
  currentLibrarySearchContext,
} from "@/services/libraryContext";
import { chunk } from "@/utils/chunk";
import { mapWithConcurrency } from "@/utils/mapWithConcurrency";
import { AbortedError } from "@/utils/rateLimitedQueue";

// Keeps each request URL well under the 8 KB request line reverse proxies allow.
const IDS_PER_REQUEST = 50;
const CONCURRENT_REQUESTS = 3;

export function selectedMusicFolderIds(): string[] | undefined {
  if (!currentLibraryCapabilities().musicFolderScoping) return undefined;
  const { musicFolderIds } = currentLibrarySearchContext();
  return musicFolderIds?.length ? musicFolderIds : undefined;
}

/**
 * Drops the songs outside the selected libraries (issue #307): similarity, top
 * songs and an artist's albums ignore the folder on every server. Servers that
 * can't say where a song lives keep everything. Throws when the check fails.
 */
export async function songsInSelectedLibraries<T extends { id: string }>(
  songs: T[],
  musicFolderIds: string[] | undefined,
  { signal }: { signal?: AbortSignal } = {},
): Promise<T[]> {
  if (
    songs.length === 0 ||
    !musicFolderIds?.length ||
    !currentLibraryCapabilities().musicFolderScoping
  ) {
    return songs;
  }
  const ids = [...new Set(songs.map((song) => song.id))];
  const answers = await mapWithConcurrency(
    chunk(ids, IDS_PER_REQUEST),
    CONCURRENT_REQUESTS,
    (batch) => {
      if (signal?.aborted) throw new AbortedError();
      return songIdsInMusicFolders(batch, musicFolderIds);
    },
  );
  if (answers.some((answer) => answer === null)) return songs;
  const inSelection = new Set(answers.flatMap((answer) => answer ?? []));
  return songs.filter((song) => inSelection.has(song.id));
}

/**
 * songsInSelectedLibraries that keeps nothing when the check fails, for queues
 * that would rather stop short than play a library the user turned off.
 */
export async function withinSelectedLibraries<T extends { id: string }>(
  songs: T[],
  musicFolderIds: string[] | undefined,
): Promise<T[]> {
  try {
    return await songsInSelectedLibraries(songs, musicFolderIds);
  } catch (error) {
    reportError(error, { area: "api", endpoint: "songIdsInMusicFolders" });
    return [];
  }
}
