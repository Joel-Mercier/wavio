import { useMemo } from "react";
import {
  blockedArtistKey,
  filterUnrecommended,
  genreKey,
  type HiddenMatchable,
  type HiddenReason,
  hiddenReason,
  type UnrecommendedCause,
  type UnrecommendedExceptions,
  type UnrecommendedReason,
  unrecommendedCause,
  unrecommendedReason,
} from "@/services/hiddenTracks/match";
import { useAuthBase } from "@/stores/auth";
import useHiddenTracks from "@/stores/hiddenTracks";

// One primitive per row, like useIsTrackAvailableOffline: a hide redraws only
// the rows whose answer flipped. The server type is read through the hook, not
// at call time, so the React Compiler can't freeze a stale value.
export function useHiddenReason(
  track: HiddenMatchable | null | undefined,
): HiddenReason {
  const serverType = useAuthBase((state) => state.serverType);
  return useHiddenTracks((state) =>
    track ? hiddenReason(state, track, serverType) : null,
  );
}

export function useBlockedArtist(
  track: HiddenMatchable | null | undefined,
): { id: string; name?: string } | null {
  const serverType = useAuthBase((state) => state.serverType);
  const id = useHiddenTracks((state) =>
    track ? blockedArtistKey(state, track, serverType) : null,
  );
  const name = useHiddenTracks((state) =>
    id ? state.artists[id]?.name : undefined,
  );
  return id ? { id, name } : null;
}

export function useIsArtistBlocked(artistId: string | undefined): boolean {
  return useHiddenTracks((state) => !!artistId && artistId in state.artists);
}

export function useUnrecommendedReason(
  track: HiddenMatchable | null | undefined,
): UnrecommendedReason {
  const serverType = useAuthBase((state) => state.serverType);
  return useHiddenTracks((state) =>
    track ? unrecommendedReason(state, track, serverType) : null,
  );
}

export function useUnrecommendedCause(
  track: HiddenMatchable | null | undefined,
): (UnrecommendedCause & { name?: string }) | null {
  const serverType = useAuthBase((state) => state.serverType);
  const kind = useHiddenTracks((state) =>
    track ? (unrecommendedCause(state, track, serverType)?.kind ?? null) : null,
  );
  const key = useHiddenTracks((state) =>
    track ? (unrecommendedCause(state, track, serverType)?.key ?? null) : null,
  );
  const name = useHiddenTracks((state) => {
    if (!key) return undefined;
    if (kind === "artist") return state.unrecommendedArtists[key]?.name;
    if (kind === "album") return state.unrecommendedAlbums[key]?.name;
    if (kind === "genre") return state.unrecommendedGenres[key]?.name;
    return undefined;
  });
  return kind && key ? { kind, key, name } : null;
}

export function useIsArtistUnrecommended(artistId: string | undefined) {
  return useHiddenTracks(
    (state) => !!artistId && artistId in state.unrecommendedArtists,
  );
}

export function useIsAlbumUnrecommended(albumId: string | undefined) {
  return useHiddenTracks(
    (state) => !!albumId && albumId in state.unrecommendedAlbums,
  );
}

export function useIsGenreUnrecommended(genre: string | undefined) {
  return useHiddenTracks((state) => {
    const key = genreKey(genre);
    return !!key && key in state.unrecommendedGenres;
  });
}

// Generated lists are cached by their query, so they filter as they render: a
// track marked afterwards drops out without regenerating the list.
export function useWithoutUnrecommended<T extends HiddenMatchable>(
  tracks: T[] | undefined,
  { exceptArtistId, exceptGenre }: UnrecommendedExceptions = {},
): T[] | undefined {
  const serverType = useAuthBase((state) => state.serverType);
  const unrecommendedTracks = useHiddenTracks(
    (state) => state.unrecommendedTracks,
  );
  const unrecommendedArtists = useHiddenTracks(
    (state) => state.unrecommendedArtists,
  );
  const unrecommendedAlbums = useHiddenTracks(
    (state) => state.unrecommendedAlbums,
  );
  const unrecommendedGenres = useHiddenTracks(
    (state) => state.unrecommendedGenres,
  );
  return useMemo(
    () =>
      tracks &&
      filterUnrecommended(
        tracks,
        {
          unrecommendedTracks,
          unrecommendedArtists,
          unrecommendedAlbums,
          unrecommendedGenres,
        },
        serverType,
        { exceptArtistId, exceptGenre },
      ),
    [
      tracks,
      unrecommendedTracks,
      unrecommendedArtists,
      unrecommendedAlbums,
      unrecommendedGenres,
      serverType,
      exceptArtistId,
      exceptGenre,
    ],
  );
}

export function useWithoutUnrecommendedArtists<T extends { id: string }>(
  artists: T[] | undefined,
): T[] | undefined {
  const unrecommendedArtists = useHiddenTracks(
    (state) => state.unrecommendedArtists,
  );
  return useMemo(
    () => artists?.filter((artist) => !(artist.id in unrecommendedArtists)),
    [artists, unrecommendedArtists],
  );
}
