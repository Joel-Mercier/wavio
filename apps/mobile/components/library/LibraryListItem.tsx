import type { QueryKey } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import type { Href } from "expo-router";
import AudioLines from "lucide-react-native/icons/audio-lines";
import Disc3 from "lucide-react-native/icons/disc-3";
import Download from "lucide-react-native/icons/download";
import Folder from "lucide-react-native/icons/folder";
import Heart from "lucide-react-native/icons/heart";
import LibraryBig from "lucide-react-native/icons/library-big";
import ListMusic from "lucide-react-native/icons/list-music";
import Podcast from "lucide-react-native/icons/mic-signal";
import Radio from "lucide-react-native/icons/radio";
import User from "lucide-react-native/icons/user";
import Users from "lucide-react-native/icons/users";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import type { LibraryLayout } from "@/app/(app)/(tabs)/(library)/index";
import DownloadedBadge from "@/components/DownloadedBadge";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { ART_GRADIENT_END, ART_GRADIENT_START } from "@/config/gradients";
import {
  useHasDownloadedTracks,
  useHasOfflineAlbumCollections,
  useIsArtistAvailableOffline,
  useIsCollectionAvailableOffline,
  useIsDetailCached,
  useOfflineModeEnabled,
} from "@/hooks/offline";
import { useAlbumSort } from "@/hooks/useAlbumSort";
import { useGridArtworkSize } from "@/hooks/useGridArtworkSize";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useSongSort } from "@/hooks/useSongSort";
import useWebsiteMetadata from "@/hooks/useWebsiteMetadata";
import type {
  AlbumID3,
  ArtistID3,
  Playlist,
} from "@/services/openSubsonic/types";
import { useCurrentMusicFolderIds } from "@/stores/musicFolders";
import type { PodcastSource } from "@/stores/podcasts";
import useRadioStations, {
  type RadioStationSource,
} from "@/stores/radioStations";
import { ARTWORK_THUMB_SIZE, artworkUrl } from "@/utils/artwork";
import {
  PLAYLIST_FOLDER_COLOR_CLASSES,
  type PlaylistFolderColor,
} from "@/utils/playlistFolders";
import { cn } from "@/utils/tailwind";

export type Favorites = {
  name: string;
  isFavorites: boolean;
  songCount: number;
};
export type LibraryPodcast = {
  isPodcast?: boolean;
  imageUrl?: string;
  authorName?: string;
  description?: string;
  // "taddy" podcasts open the Taddy series screen; "server" podcasts open the
  // OpenSubsonic channel screen.
  podcastSource?: PodcastSource;
  coverArt?: string;
  url?: string;
};
export type LibraryFolder = {
  isFolder?: boolean;
};
export type LibraryPlaylistFolder = {
  isPlaylistFolder?: boolean;
  folderKey?: string;
  folderColor?: PlaylistFolderColor | null;
  playlistCount?: number;
};
export type LibraryAllAlbums = {
  isAllAlbums?: boolean;
};
export type LibraryAllArtists = {
  isAllArtists?: boolean;
};
export type LibraryAllTracks = {
  isAllTracks?: boolean;
  isDownloadedTracks?: boolean;
};
export type LibraryRadioStation = {
  isRadioStation?: boolean;
  imageUrl?: string;
  streamUrl?: string;
  homePageUrl?: string;
  tags?: string;
  source?: RadioStationSource;
};
interface LibraryListItemProps {
  item: Playlist &
    AlbumID3 &
    ArtistID3 &
    Favorites &
    LibraryPodcast &
    LibraryFolder &
    LibraryPlaylistFolder &
    LibraryRadioStation &
    LibraryAllAlbums &
    LibraryAllArtists &
    LibraryAllTracks;
  layout: LibraryLayout;
  // Shown instead of the item's name, for playlists listed inside a folder
  // under their name minus its folder prefix.
  title?: string;
}

function LibraryListItemIcon({ type }: { type: string }) {
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  if (type === "favorites") {
    return <Heart size={24} color={white} fill={white} />;
  }
  if (type === "album") {
    return <Disc3 size={32} color={white} />;
  }
  if (type === "allAlbums") {
    return <LibraryBig size={32} color={white} />;
  }
  if (type === "allArtists") {
    return <Users size={32} color={white} />;
  }
  if (type === "downloadedTracks") {
    return <Download size={32} color={white} />;
  }
  if (type === "allTracks") {
    return <AudioLines size={32} color={white} />;
  }
  if (type === "artist") {
    return <User size={32} color={white} />;
  }
  if (type === "podcast") {
    return <Podcast size={32} color={white} />;
  }
  if (type === "radioStation") {
    return <Radio size={32} color={white} />;
  }
  if (type === "folder" || type === "playlistFolder") {
    return <Folder size={32} color={white} />;
  }
  return <ListMusic size={32} color={white} />;
}

function LibraryListItemSubtitle({
  type,
  item,
}: {
  type: { id: string; label: string };
  item: LibraryListItemProps["item"];
}) {
  const { t } = useTranslation();
  // The "All albums" / "All artists" / "All tracks" rows already say what they
  // are in their title, so they get no subtitle.
  if (
    type.id === "allAlbums" ||
    type.id === "allArtists" ||
    type.id === "allTracks" ||
    type.id === "downloadedTracks"
  ) {
    return null;
  }
  const songCount = t("app.shared.songCount", { count: item.songCount ?? 0 });
  const label = (() => {
    switch (type.id) {
      case "podcast":
        return item.authorName
          ? `${type.label} ⦁ ${item.authorName}`
          : type.label;
      case "radioStation":
        return item.tags ? `${type.label} ⦁ ${item.tags}` : type.label;
      // Backends that don't report a count (Jellyfin) get the bare label rather
      // than a wrong "0 albums".
      case "artist":
        return item.albumCount
          ? `${type.label} ⦁ ${t("app.shared.albumCount", { count: item.albumCount })}`
          : type.label;
      case "folder":
        return type.label;
      case "playlistFolder":
        return `${type.label} ⦁ ${t("app.shared.playlistCount", { count: item.playlistCount ?? 0 })}`;
      case "playlist":
        return `${type.label} ⦁ ${songCount}${item.owner ? ` ⦁ ${item.owner}` : ""}`;
      default:
        return `${type.label} ⦁ ${songCount}`;
    }
  })();
  return (
    <Text numberOfLines={1} className="text-md text-primary-100 flex-1">
      {label}
    </Text>
  );
}

export default function LibraryListItem({
  item,
  layout,
  title,
}: LibraryListItemProps) {
  const [blue500, emerald500] = Uniwind.getCSSVariable([
    "--color-blue-500",
    "--color-emerald-500",
  ]) as string[];
  const { t, i18n } = useTranslation();
  const isOnline = useIsOnline();
  const gridArtworkSize = useGridArtworkSize();
  const artworkSize = layout === "grid" ? gridArtworkSize : ARTWORK_THUMB_SIZE;
  const offlineModeEnabled = useOfflineModeEnabled();
  const musicFolderIds = useCurrentMusicFolderIds();
  const { sortParam } = useSongSort();
  const { listParams: albumListParams } = useAlbumSort();
  // biome-ignore lint/correctness/useExhaustiveDependencies: i18n.language recomputes the translated labels when the locale changes
  const type = useMemo<{ id: string; label: string; url: Href }>(() => {
    if (item.isFavorites) {
      return {
        id: "favorites",
        label: t("app.shared.favorites"),
        url: "/favorites",
      };
    }
    if (item.isAllArtists) {
      return {
        id: "allArtists",
        label: t("app.library.allArtists"),
        url: "/artists",
      };
    }
    if (item.isAllAlbums) {
      return {
        id: "allAlbums",
        label: t("app.library.allAlbums"),
        url: "/albums",
      };
    }
    if (item.isDownloadedTracks) {
      return {
        id: "downloadedTracks",
        label: t("app.library.downloadedTracks"),
        url: "/tracks?downloaded=1",
      };
    }
    if (item.isAllTracks) {
      return {
        id: "allTracks",
        label: t("app.library.allTracks"),
        url: "/tracks",
      };
    }
    if (item.isFolder) {
      return {
        id: "folder",
        label: t("app.shared.folder_one"),
        url: {
          pathname: "/folders/[id]",
          params: { id: item.id, name: item.name, root: "1" },
        } as Href,
      };
    }
    if (item.isPlaylistFolder && item.folderKey) {
      return {
        id: "playlistFolder",
        label: t("app.shared.playlistFolder"),
        url: {
          pathname: "/playlist-folders/[key]",
          params: { key: item.folderKey },
        } as Href,
      };
    }
    if (item.isPodcast) {
      if (item.podcastSource === "server") {
        return {
          id: "podcast",
          label: t("app.shared.podcast_one"),
          url: {
            pathname: "/podcast-channels/[id]",
            params: {
              id: item.id,
              title: item.name,
              imageUrl: item.imageUrl,
              coverArt: item.coverArt,
              url: item.url,
              description: item.description ?? "",
            },
          } as Href,
        };
      }
      return {
        id: "podcast",
        label: t("app.shared.podcast_one"),
        url: {
          pathname: "/podcast-series/[id]",
          params: {
            id: item.id,
            uuid: item.id,
            name: item.name,
            description: item.description ?? "",
            imageUrl: item.imageUrl,
            authorName: item.authorName,
          },
        } as Href,
      };
    }
    if (item.isRadioStation) {
      return {
        id: "radioStation",
        label: t("app.shared.radioStation_one"),
        url: {
          pathname: "/internet-radio-stations/[id]",
          params: {
            id: item.id,
            name: item.name,
            streamUrl: item.streamUrl,
            homePageUrl: item.homePageUrl,
            imageUrl: item.imageUrl,
            tags: item.tags,
            source: item.source ?? "radioBrowser",
          },
        } as Href,
      };
    }
    // Presence, not truthiness: Jellyfin's /Artists never returns a count
    // (no Fields combination produces AlbumCount/ChildCount), so its artists
    // map to albumCount 0 and used to fall through to the playlist branch —
    // rendering a starred artist as a 0-track playlist whose detail 404s.
    if (item.albumCount !== undefined) {
      return {
        id: "artist",
        label: t("app.shared.artist_one"),
        url: `/artists/${item.id}`,
      };
    }
    // Albums carry an `artistId` (or at least a year); playlists never do, and
    // artists are already handled above via `albumCount`. Keying off `artistId`
    // keeps albums whose tracks lack year metadata (common in local libraries)
    // from falling through to the playlist branch.
    if (item.year || item.artistId) {
      return {
        id: "album",
        label: t("app.shared.album_one"),
        url: `/albums/${item.id}`,
      };
    }
    return {
      id: "playlist",
      label: t("app.shared.playlist_one"),
      url: `/playlists/${item.id}`,
    };
  }, [item, i18n.language]);

  const updateFavoriteRadioStation = useRadioStations(
    (store) => store.updateFavoriteRadioStation,
  );

  // Server radio stations carry no cover art, so scrape the homepage for an
  // image just like InternetRadioStationListItem does. Radio-Browser stations
  // already ship an imageUrl, so skip the network round-trip for them.
  const radioMeta = useWebsiteMetadata(
    type.id === "radioStation" && item.source === "server" && !item.imageUrl
      ? item.homePageUrl
      : undefined,
  );
  const scrapedRadioImage = radioMeta.image || radioMeta["twitter:image"];
  const radioImage =
    type.id === "radioStation" ? item.imageUrl || scrapedRadioImage : undefined;

  // Persist the scraped image back onto the favorite so we don't re-scrape the
  // homepage on every render / app launch (the detail screen can miss it when
  // the user favorites before the async scrape resolves).
  useEffect(() => {
    if (
      type.id === "radioStation" &&
      item.source === "server" &&
      !item.imageUrl &&
      scrapedRadioImage
    ) {
      updateFavoriteRadioStation(item.id, { imageUrl: scrapedRadioImage });
    }
  }, [
    type.id,
    item.source,
    item.imageUrl,
    item.id,
    scrapedRadioImage,
    updateFavoriteRadioStation,
  ]);

  // Forward the resolved cover art to the detail screen so it doesn't have to
  // scrape again.
  const href = useMemo<Href>(() => {
    if (radioImage && typeof type.url === "object") {
      // Narrow before spreading: spreading the Href union itself makes TS
      // compare ~1000 route variants on both sides and bail with TS2859.
      const url = type.url as { params?: Record<string, unknown> };
      return {
        ...url,
        params: { ...url.params, imageUrl: radioImage },
      } as unknown as Href;
    }
    return type.url;
  }, [type.url, radioImage]);

  // Offline greying: a row is reachable offline only if its destination's
  // content query is cached. Keys must match the destination screens exactly
  // (the "all albums/artists" and root-folder browse lists are music-folder
  // scoped, and the album list is the infinite variant). Podcasts/radio have no
  // cacheable detail here, so they stay enabled (null key).
  const detailKey = useMemo<QueryKey | null>(() => {
    switch (type.id) {
      case "album":
        return ["album", item.id];
      case "artist":
        return ["artist", item.id];
      case "playlist":
        return ["playlist", item.id];
      case "favorites":
        return ["starred2"];
      case "allAlbums":
        // Same rule as allTracks below: `order` is undefined in the album-list
        // type's own direction and JSON.stringify drops it, so the default sort
        // reproduces the exact key it had before the browse could be reordered.
        return ["albumList2:infinite", { ...albumListParams, musicFolderIds }];
      case "allArtists":
        return ["artists", { musicFolderIds }];
      case "allTracks":
        // `sort` is undefined in the backend's own order, and JSON.stringify
        // drops it — so the unsorted key is byte-identical to what it was
        // before the browse could sort.
        return [
          "songs:infinite",
          { query: "", size: 50, sort: sortParam, musicFolderIds },
        ];
      case "folder":
        return ["indexes", { musicFolderIds: item.id }];
      default:
        return null;
    }
  }, [type.id, item.id, musicFolderIds, sortParam, albumListParams]);
  const isDetailCached = useIsDetailCached(detailKey);

  // Downloaded badge: albums/playlists show it when the collection is available
  // offline (explicitly saved, or detail cached + every track on disk);
  // favorites mirror the auto-download toggle.
  const isCollectionAvailableOffline = useIsCollectionAvailableOffline(
    type.id === "playlist" ? "playlist" : "album",
    type.id === "album" || type.id === "playlist" ? item.id : undefined,
  );
  const showDownloadedBadge =
    isCollectionAvailableOffline ||
    (type.id === "favorites" && offlineModeEnabled);

  // The "All albums"/"All artists" browse screens and ArtistDetail fall back
  // to downloaded album collections (extended offline mode caches the whole
  // library), so those rows stay tappable offline without a cached list query.
  // "All tracks" falls back to the downloaded tracks themselves.
  const hasOfflineAlbumCollections = useHasOfflineAlbumCollections();
  const hasDownloadedTracks = useHasDownloadedTracks();
  const isArtistAvailableOffline = useIsArtistAvailableOffline(
    type.id === "artist" ? item.id : undefined,
  );
  const offlineBrowseAvailable =
    ((type.id === "allAlbums" || type.id === "allArtists") &&
      hasOfflineAlbumCollections) ||
    (type.id === "allTracks" && hasDownloadedTracks) ||
    isArtistAvailableOffline;

  return (
    <FadeOutScaleDown
      href={href}
      disabled={
        !isDetailCached &&
        !isCollectionAvailableOffline &&
        !offlineBrowseAvailable
      }
      // Grid cells use symmetric horizontal padding so every column has the
      // same content width; the parent list offsets its own paddingHorizontal
      // by that amount to keep the outer edge aligned.
      className={cn("mb-4", { "px-2": layout === "grid" })}
    >
      <HStack
        className={cn("flex-row transition duration-100 items-center", {
          "flex-col items-start": layout === "grid",
        })}
      >
        <ImageWithFallback
          source={
            item.coverArt || radioImage || item.imageUrl
              ? {
                  uri:
                    radioImage ||
                    item.imageUrl ||
                    // artistImageUrl points at a third-party image host
                    // (last.fm and friends), which is unreachable offline —
                    // only the server's own cover goes through the offline
                    // artwork cache, so it wins while offline.
                    (isOnline
                      ? item.artistImageUrl ||
                        artworkUrl(item.coverArt, artworkSize)
                      : artworkUrl(item.coverArt, artworkSize) ||
                        item.artistImageUrl),
                }
              : undefined
          }
          // Radio-station logos are often transparent PNGs with a dark mark
          // ("logo_noir"), so give them a backdrop and contain them like
          // InternetRadioStationListItem does — otherwise they render
          // invisibly on the dark background.
          contentFit={type.id === "radioStation" ? "contain" : undefined}
          // size="none" so the Image's default md size (h-20 w-20) isn't injected;
          // in grid the class only sets w-full, and a stray h-20 would make cover
          // art shorter than the square fallback boxes (favorites/folders).
          size="none"
          className={cn("rounded-md aspect-square", {
            "w-full": layout === "grid",
            "w-20 h-20": layout === "list",
            "rounded-full": type.id === "artist",
            "bg-primary-600": type.id === "radioStation",
          })}
          alt="Libray item cover"
          fallback={
            <Box
              className={cn(
                "rounded-md bg-primary-600 items-center justify-center overflow-hidden aspect-square",
                {
                  "w-full": layout === "grid",
                  "w-20 h-20": layout === "list",
                  "rounded-full": type.id === "artist",
                },
                type.id === "playlistFolder" &&
                  item.folderColor &&
                  PLAYLIST_FOLDER_COLOR_CLASSES[item.folderColor],
              )}
            >
              {type.id === "favorites" ? (
                <LinearGradient
                  colors={[blue500, emerald500]}
                  start={ART_GRADIENT_START}
                  end={ART_GRADIENT_END}
                  style={{
                    width: "100%",
                    height: "100%",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  className="w-full h-full items-center justify-center"
                >
                  <LibraryListItemIcon type={type.id} />
                </LinearGradient>
              ) : (
                <LibraryListItemIcon type={type.id} />
              )}
            </Box>
          }
        />
        <VStack
          className={cn("ml-4 flex-1", { "ml-0 mt-2": layout === "grid" })}
        >
          <Heading
            numberOfLines={layout === "grid" ? 2 : 1}
            className="text-white text-md font-normal"
          >
            {item.isFavorites ||
            item.isAllAlbums ||
            item.isAllArtists ||
            item.isAllTracks ||
            item.isDownloadedTracks
              ? type.label
              : (title ?? item.name)}
          </Heading>
          <HStack className="items-center w-full">
            {showDownloadedBadge && <DownloadedBadge className="mr-2" />}
            <LibraryListItemSubtitle type={type} item={item} />
          </HStack>
        </VStack>
      </HStack>
    </FadeOutScaleDown>
  );
}
