import { useMemo } from "react";
import { useStarred2 } from "@/hooks/backend/useLists";
import type { Child } from "@/services/openSubsonic/types";

// Play history records songs without their like or rating, which change after
// the play: read both from the live favorites instead.
export function useWithLikedState(songs: Child[]): Child[] {
  const { data } = useStarred2();
  const likedSongs = data?.starred2?.song;
  return useMemo(() => {
    if (!likedSongs?.length) return songs;
    const likedById = new Map(likedSongs.map((song) => [song.id, song]));
    return songs.map((song) => {
      const liked = likedById.get(song.id);
      return liked
        ? { ...song, starred: liked.starred, userRating: liked.userRating }
        : song;
    });
  }, [songs, likedSongs]);
}
