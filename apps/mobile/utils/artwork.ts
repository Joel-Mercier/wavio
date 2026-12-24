import { isIndexBackedType } from "@/services/backend/serverTraits";
import { artworkUrl as jellyfinArtworkUrl } from "@/services/jellyfin/streaming";
import { getIsEffectivelyOnline } from "@/services/network";
import { subsonicAuthQuery } from "@/services/openSubsonic/auth";
import { useAuthBase } from "@/stores/auth";
import useOffline from "@/stores/offline";
import { artworkCacheKey } from "@/utils/artworkCacheKey";
import { normalizeServerUrl } from "@/utils/serverUrl";

const navidromeSubsonicApiVersion =
  process.env.EXPO_PUBLIC_OPENSUBSONIC_API_VERSION || "";
const navidromeClient = process.env.EXPO_PUBLIC_CLIENT_NAME || "";

// Resolves a cover id against the offline artwork cache, following the alias
// table when the id has no file of its own (track covers point at their
// album's, artist ids at the artist's cover — see stores/offline.ts). Takes the
// maps rather than reading the store so React consumers can memoize on them.
export const resolveCachedArtwork = (
  id: string | undefined,
  artworkCache: Record<string, string>,
  artworkAliases: Record<string, string>,
): string | undefined => {
  if (!id) return undefined;
  const key = artworkCacheKey(id);
  const direct = artworkCache[key];
  if (direct) return direct;
  const alias = artworkAliases[key];
  return alias ? artworkCache[alias] : undefined;
};

// The size every list row and card asks for (grid tiles may ask for more, see
// hooks/useGridArtworkSize). Matches Navidrome's default UICoverArtSize, which
// it pre-generates for every album and artist at scan time, so these requests
// are served straight from its image cache.
export const ARTWORK_THUMB_SIZE = 300;
// For grid tiles drawn well past the thumbnail's pixels (tablets, foldables).
export const ARTWORK_GRID_LARGE_SIZE = 600;

// Some `coverArt` values are already a URI rather than a server cover id: the
// local backend stores a `file://` path to the artwork it extracted, and
// on-device podcasts (which back Navidrome and Jellyfin too, see
// services/backend/podcasts.ts) store the feed's image URL. Wrapping either in a
// /getCoverArt request would ask the server for an id it never issued.
const isArtworkUri = (id?: string) => !!id && /^(https?|file|data):/i.test(id);

export const artworkUrl = (id?: string, size?: number) => {
  const { url, serverType } = useAuthBase.getState();
  // Covers cached to disk by the extended-offline library sync replace the
  // server URL while it's unreachable, so offline screens keep their artwork.
  // Checked ahead of the index-backed shortcut below, not after: such a backend
  // hands its ids back untouched, and one of them — an on-device podcast's
  // `https://` feed image — is a remote URL that a downloaded episode has a
  // cached copy of and would otherwise dead-end on offline.
  if (id && !getIsEffectivelyOnline()) {
    const { artworkCache, artworkAliases } = useOffline.getState();
    const cached = resolveCachedArtwork(id, artworkCache, artworkAliases);
    if (cached) return cached;
  }
  if (isIndexBackedType(serverType)) return id ?? "";
  if (isArtworkUri(id)) return id as string;
  if (serverType === "jellyfin") return jellyfinArtworkUrl(id, size);
  const sizeParam = size ? `&size=${size}` : "";
  return `${normalizeServerUrl(url)}/rest/getCoverArt?id=${encodeURIComponent(id ?? "")}&${subsonicAuthQuery()}&v=${navidromeSubsonicApiVersion}&c=${navidromeClient}${sizeParam}`;
};

type ArtworkTrack = {
  artwork?: string;
  coverArt?: string;
  albumId?: string;
};

type ArtworkMaps = {
  artworkCache: Record<string, string>;
  artworkAliases: Record<string, string>;
  downloadedCollections: Record<string, { coverArt?: string }>;
};

const cachedTrackArtwork = (
  track: ArtworkTrack,
  { artworkCache, artworkAliases, downloadedCollections }: ArtworkMaps,
): string | undefined => {
  const cached = resolveCachedArtwork(
    track.coverArt,
    artworkCache,
    artworkAliases,
  );
  if (cached) return cached;

  // Backstop for a track the sync never enumerated (so it has no alias) but
  // whose album collection is registered.
  const albumCoverArt = track.albumId
    ? downloadedCollections[track.albumId]?.coverArt
    : undefined;
  // Resolved through resolveCachedArtwork, never read out of artworkCache
  // directly: a collection stores the *raw* server id while the cache is keyed
  // by artworkCacheKey(), and on Navidrome those differ by the updated-at token
  // every album id carries (`al-<id>_<token>` vs `al-<id>`) — so a direct lookup
  // misses on the one backend this backstop exists for.
  return resolveCachedArtwork(albumCoverArt, artworkCache, artworkAliases);
};

// The cover a queue track should render while the server is unreachable. Split
// out of useTrackArtwork so the resolution order is testable without a renderer.
export const resolveOfflineTrackArtwork = (
  track: ArtworkTrack,
  maps: ArtworkMaps,
): string | undefined => {
  const cached = cachedTrackArtwork(track, maps);
  if (cached) return cached;
  const albumCoverArt = track.albumId
    ? maps.downloadedCollections[track.albumId]?.coverArt
    : undefined;

  // Nothing on disk. Fall back to the album's *server* URL rather than the
  // track's own, even though neither can be fetched offline: every list row and
  // card showing the downloaded album renders this thumbnail URL, so expo-image
  // (cachePolicy "memory-disk") is holding those bytes from earlier browsing —
  // including albums an automatic download fetched without the user ever
  // opening them. A track-level cover is requested nowhere but the player, so
  // its URL is always a cache miss, which is why the player was the only screen
  // that lost its artwork offline.
  if (albumCoverArt) return artworkUrl(albumCoverArt, ARTWORK_THUMB_SIZE);

  return track.artwork;
};

// The cover for a queue track outside React (the OS controls, the car, the
// widget). `track.artwork` is baked at enqueue time by childToTrack, so offline
// it is a server URL that can't be fetched. A cover the downloads or the
// library sync cached wins even online: the device reconnects before the server
// is reached again, and a server URL handed out in that window fails, which
// Android Auto never asks for again.
export const queueTrackArtwork = (track: ArtworkTrack): string | undefined => {
  const { artworkCache, artworkAliases, downloadedCollections } =
    useOffline.getState();
  const maps = { artworkCache, artworkAliases, downloadedCollections };
  const cached = cachedTrackArtwork(track, maps);
  if (cached) return cached;
  if (getIsEffectivelyOnline()) return track.artwork || undefined;
  return resolveOfflineTrackArtwork(track, maps) || undefined;
};
