import { queryClient } from "@/config/queryClient";
import { getTopSongs } from "@/services/backend/browsing";
import { getCapabilities } from "@/services/backend/capabilities";
import { popularityToken } from "@/services/listenBrainz/popularity";
import type { Child } from "@/services/openSubsonic/types";
import {
  type PopularityMode,
  rankTopSongsByPopularity,
} from "@/services/topSongsPopularity";
import { useAuthBase } from "@/stores/auth";
import { useListenBrainzBase } from "@/stores/listenBrainz";
import { useServerExtensionsBase } from "@/stores/serverExtensions";

// Whether the active server can resolve top songs from an artist id. Two
// sources: a static per-backend floor (Jellyfin, local library) and the
// OpenSubsonic `topSongsByArtistId` extension, which Navidrome advertises from
// 0.64 and any other OpenSubsonic server may too.
export function supportsTopSongsById(): boolean {
  return (
    getCapabilities(useAuthBase.getState().serverType).topSongsByArtistId ||
    useServerExtensionsBase.getState().hasExtension("topSongsByArtistId")
  );
}

export type TopSongsSource = "listenbrainz" | "server";

// Where top songs come from right now. ListenBrainz ranking needs a backend
// without its own popularity source, the user's opt-in (on by default) and a
// token for api.listenbrainz.org itself.
export function topSongsSource(): TopSongsSource {
  const capable = getCapabilities(
    useAuthBase.getState().serverType,
  ).topSongsPopularityRanking;
  return capable &&
    useListenBrainzBase.getState().rankTopSongsByPopularity &&
    popularityToken() !== null
    ? "listenbrainz"
    : "server";
}

// The topSongs query key deliberately ignores the source (see useTopSongs), so
// whatever changes it refetches instead.
export function invalidateTopSongs(): void {
  void queryClient.invalidateQueries({ queryKey: ["topSongs"] });
}

// Resolve an artist's top songs by id where the server supports it, falling
// back to the display name everywhere else. The id path is both faster (callers
// hold the id up front, so they skip the getArtist round-trip a name costs) and
// exact — Navidrome's name lookup is a `LIKE ... LIMIT 1`, so two artists
// sharing a name, or a name containing a `%`/`_`, can resolve to the wrong one.
//
// Callers may pass both — the id path ignores the name, so a name arriving late
// never changes the request that goes out.
//
// Errors propagate — the artist screen surfaces them; callers that degrade
// silently do their own catching.
//
// With ListenBrainz ranking on, an id goes there first; any miss or failure
// falls through to the server path below, unchanged. `popularity: "cachedOnly"`
// is for callers walking many artists, which must not queue one ListenBrainz
// request per artist.
export async function fetchTopSongs({
  id,
  name,
  count,
  popularity = "fetch",
  popularityBudgetMs,
}: {
  id?: string;
  name?: string;
  count?: number;
  popularity?: PopularityMode;
  popularityBudgetMs?: number;
}): Promise<Child[]> {
  if (id && topSongsSource() === "listenbrainz") {
    const ranked = await rankTopSongsByPopularity({
      id,
      count,
      mode: popularity,
      budgetMs: popularityBudgetMs,
    });
    if (ranked && ranked.length > 0) return ranked;
  }
  if (id && supportsTopSongsById()) {
    const rsp = await getTopSongs("", { count, id });
    return rsp.topSongs?.song ?? [];
  }
  // An id the server can't resolve and no name leaves nothing to ask for — a
  // request here would just be error 10 (missing parameter).
  if (!name) return [];
  const rsp = await getTopSongs(name, { count });
  return rsp.topSongs?.song ?? [];
}
