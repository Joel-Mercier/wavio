import type { QueryClient } from "@tanstack/react-query";
import type { Child } from "@/services/openSubsonic/types";
import { matchesAnyKey } from "@/utils/invalidateKeys";

export type SongAnnotation = Partial<Pick<Child, "starred" | "userRating">>;

// Every query whose data holds songs. Most are never refetched after a like or
// a rating (a paginated browse, a generated mix), so the change is written into
// them; a new query that returns songs belongs here.
export const SONG_QUERY_KEYS = [
  ["album"],
  ["artistSongs:infinite"],
  ["audiomuse", "hydrate"],
  ["indexes"],
  ["listenbrainz", "resolve"],
  ["mix"],
  ["mostPlayedSongs"],
  ["mostPlayedSongs:infinite"],
  ["musicDirectory"],
  ["nowPlaying"],
  ["playlist"],
  ["randomSongs"],
  ["search"],
  ["search2"],
  ["search3"],
  ["similarSongs"],
  ["similarSongs2"],
  ["similarTracks"],
  ["song"],
  ["songs:infinite"],
  ["songsByGenre"],
  ["starred"],
  ["starred2"],
  ["topSongs"],
] as const;

type Listener = (id: string, annotation: SongAnnotation) => void;
const listeners = new Set<Listener>();

// For a view holding its own copy of a song, like the open track menu.
export function subscribeSongAnnotations(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  Object.getPrototypeOf(value) === Object.prototype;

const isSong = (value: Record<string, unknown>) =>
  typeof value.id === "string" &&
  typeof value.title === "string" &&
  !value.isDir &&
  !Array.isArray(value.song);

// The queries share no shape beyond "songs somewhere inside". Whatever doesn't
// hold the song keeps its reference, so only the rows that changed re-render.
function annotate(
  value: unknown,
  id: string,
  annotation: SongAnnotation,
): unknown {
  if (Array.isArray(value)) {
    let next: unknown[] | undefined;
    for (const [index, item] of value.entries()) {
      const annotated = annotate(item, id, annotation);
      if (annotated === item) continue;
      next ??= value.slice();
      next[index] = annotated;
    }
    return next ?? value;
  }
  if (!isRecord(value)) return value;
  if (isSong(value)) {
    return value.id === id ? { ...value, ...annotation } : value;
  }
  let next: Record<string, unknown> | undefined;
  for (const key in value) {
    const annotated = annotate(value[key], id, annotation);
    if (annotated === value[key]) continue;
    next ??= { ...value };
    next[key] = annotated;
  }
  return next ?? value;
}

const songQueries = (queryClient: QueryClient) =>
  queryClient.getQueryCache().findAll({
    predicate: (query) => matchesAnyKey(query, SONG_QUERY_KEYS),
  });

function find(value: unknown, id: string): Child | undefined {
  const isList = Array.isArray(value);
  if (!isList && !isRecord(value)) return undefined;
  if (!isList && isSong(value)) {
    return value.id === id ? (value as unknown as Child) : undefined;
  }
  for (const item of isList ? value : Object.values(value)) {
    const song = find(item, id);
    if (song) return song;
  }
  return undefined;
}

export function findCachedSong(
  queryClient: QueryClient,
  id: string,
): Child | undefined {
  for (const query of songQueries(queryClient)) {
    const song = find(query.state.data, id);
    if (song) return song;
  }
  return undefined;
}

export function annotateSong(
  queryClient: QueryClient,
  id: string,
  annotation: SongAnnotation,
): void {
  for (const query of songQueries(queryClient)) {
    const { data, dataUpdatedAt, isInvalidated } = query.state;
    const annotated = annotate(data, id, annotation);
    if (annotated === data) continue;
    // Writing one song into a list doesn't make the rest of it any fresher.
    queryClient.setQueryData(query.queryKey, annotated, {
      updatedAt: dataUpdatedAt,
    });
    if (isInvalidated) query.invalidate();
  }
  for (const listener of listeners) listener(id, annotation);
}
