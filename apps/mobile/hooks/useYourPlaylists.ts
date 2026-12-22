import { useMemo } from "react";
import { usePlaylists } from "@/hooks/backend/usePlaylists";
import type { Playlist } from "@/services/openSubsonic/types";
import useApp from "@/stores/app";
import usePlaylistsStore from "@/stores/playlists";
import { effectiveSort, parseSortType, sortItems } from "@/utils/sort";
import {
  availableYourPlaylistsSortFields,
  DEFAULT_YOUR_PLAYLISTS_SORT,
  YOUR_PLAYLISTS_SORT_FIELDS,
  yourPlaylistsSortSpecs,
} from "@/utils/yourPlaylistsSort";

const NO_PLAYLISTS: Playlist[] = [];
const NO_PLAYS: Record<string, number> = {};

export function useYourPlaylists(seed: number, enabled = true) {
  const { data, isLoading, error } = usePlaylists({}, { enabled });
  const sort = useApp((store) => store.yourPlaylistsSort);
  const byLastPlayed = parseSortType(sort).field === "lastPlayed";
  const lastPlayed = usePlaylistsStore((store) =>
    byLastPlayed ? store.playlistLastPlayed : NO_PLAYS,
  );
  const all = data?.playlists?.playlist ?? NO_PLAYLISTS;
  const sorted = useMemo(() => {
    const specs = yourPlaylistsSortSpecs(seed, lastPlayed);
    if (all.length === 0) {
      return {
        playlists: all,
        sortFields: YOUR_PLAYLISTS_SORT_FIELDS,
        activeSort: sort,
      };
    }
    const sortFields = availableYourPlaylistsSortFields(all, specs);
    const activeSort = effectiveSort(
      sort,
      sortFields,
      DEFAULT_YOUR_PLAYLISTS_SORT,
    );
    return {
      playlists: sortItems(all, activeSort, specs),
      sortFields,
      activeSort,
    };
  }, [all, sort, seed, lastPlayed]);
  return { ...sorted, all, isLoading, error };
}
