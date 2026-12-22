import { useEffect, useMemo, useState } from "react";
import type { Child } from "@/services/openSubsonic/types";
import { createSearchIndex, type SearchIndex } from "@/services/searchIndex";
import {
  createSearchMatcher,
  type SearchHaystack,
  toSearchHaystack,
} from "@/services/searchText";

const FUZZY_KEYS = ["title", "artist", "artists.name", "album"];
const FUZZY_DELAY_MS = 400;

// Jellyfin's `artist` is the album artist ("Various Artists" on compilations),
// so the track's own artists are only in `artists`.
const toHaystack = (track: Child) =>
  toSearchHaystack([
    track.title,
    track.artist,
    ...(track.artists?.map((artist) => artist.name) ?? []),
    track.album,
  ]);

export function useTrackFilter(
  tracks: Child[] | null | undefined,
  query: string,
): { tracks: Child[] | undefined; isSearching: boolean } {
  const [settledQuery, setSettledQuery] = useState(query);
  useEffect(() => {
    if (settledQuery === query) return;
    const timer = setTimeout(() => setSettledQuery(query), FUZZY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, settledQuery]);

  const getHaystacks = useMemo(() => {
    let haystacks: SearchHaystack[] | undefined;
    return () => {
      haystacks ??= (tracks ?? []).map(toHaystack);
      return haystacks;
    };
  }, [tracks]);

  const getFuzzyIndex = useMemo(() => {
    let index: SearchIndex<Child> | undefined;
    return () => {
      index ??= createSearchIndex(tracks ?? [], FUZZY_KEYS);
      return index;
    };
  }, [tracks]);

  const exactMatches = useMemo(() => {
    if (!tracks) return undefined;
    const matches = createSearchMatcher(query);
    if (!matches) return tracks;
    const haystacks = getHaystacks();
    return tracks.filter((_, index) => matches(haystacks[index]));
  }, [tracks, getHaystacks, query]);

  const needsFuzzy = exactMatches?.length === 0;
  const isSettled = settledQuery === query;
  const fuzzyMatches = useMemo(
    () =>
      needsFuzzy && isSettled
        ? getFuzzyIndex()
            .search(query)
            .map((hit) => hit.item)
        : undefined,
    [needsFuzzy, isSettled, getFuzzyIndex, query],
  );

  if (!needsFuzzy) return { tracks: exactMatches, isSearching: false };
  return { tracks: fuzzyMatches ?? [], isSearching: !fuzzyMatches };
}
