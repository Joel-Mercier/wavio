import { useMemo } from "react";
import { useStarred2 } from "@/hooks/backend/useLists";
import {
  offlineTrackToChild,
  withLibraryState,
} from "@/services/offline/collections";
import type { Child } from "@/services/openSubsonic/types";
import useOffline from "@/stores/offline";
import { useSettledDownloadedTracks } from "./useDownloads";

// Hoisted, and a collator rather than localeCompare per comparison: with the
// whole library synced this sorts tens of thousands of rows during render.
const collator = new Intl.Collator(undefined, { sensitivity: "base" });

// Every downloaded track, in the alphabetical order the server browse uses: the
// "Downloaded tracks" view, and the offline fallback for "All tracks".
// `enabled: false` skips the derivation while fresh server data is present.
export function useOfflineTracks(enabled = true): Child[] | undefined {
  const downloadedTracks = useSettledDownloadedTracks();
  const { data: starredData } = useStarred2({}, { enabled });
  const likedSongs = starredData?.starred2?.song;

  const tracks = useMemo(() => {
    if (!enabled) return undefined;
    const sorted = Object.values(downloadedTracks)
      .map(offlineTrackToChild)
      .sort((a, b) => collator.compare(a.title ?? "", b.title ?? ""));
    return sorted.length > 0 ? sorted : undefined;
  }, [enabled, downloadedTracks]);

  // Apart from the sort, so liking a song doesn't run it again. The collections
  // are read, not subscribed to: a library sync rewrites them many times over,
  // and they only fill in downloads that were there before it.
  return useMemo(() => {
    const { downloadedCollections } = useOffline.getState();
    const likedById = new Map(likedSongs?.map((song) => [song.id, song]));
    return tracks?.map((track) =>
      withLibraryState(
        track,
        likedById.get(track.id),
        track.albumId ? downloadedCollections[track.albumId] : undefined,
      ),
    );
  }, [tracks, likedSongs]);
}
