import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { LegendListRef } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import LayoutGrid from "lucide-react-native/icons/layout-grid";
import List from "lucide-react-native/icons/list";
import Plus from "lucide-react-native/icons/plus";
import Search from "lucide-react-native/icons/search";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type LayoutChangeEvent,
  type ScrollViewInstance,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import AddBottomSheet from "@/components/AddBottomSheet";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import LibraryPickerSheet from "@/components/libraries/LibraryPickerSheet";
import LibraryListItem, {
  type Favorites,
  type LibraryAllAlbums,
  type LibraryAllArtists,
  type LibraryAllTracks,
  type LibraryFolder,
  type LibraryPlaylistFolder,
  type LibraryPodcast,
  type LibraryRadioStation,
} from "@/components/library/LibraryListItem";
import LibraryListItemSkeleton from "@/components/library/LibraryListItemSkeleton";
import ShuffleLibraryButton from "@/components/library/ShuffleLibraryButton";
import SortOptionsSheet, {
  useSortFieldLabel,
} from "@/components/SortOptionsSheet";
import TabHeaderGradient, {
  TabHeaderGradientBackdrop,
  tabHeaderTintAt,
} from "@/components/TabHeaderGradient";
import { Avatar, AvatarFallbackText } from "@/components/ui/avatar";
import { Badge, BadgeText } from "@/components/ui/badge";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { ScrollView } from "@/components/ui/scroll-view";
import { Text } from "@/components/ui/text";
import { useMusicFolders } from "@/hooks/backend/useBrowsing";
import { useStarred2 } from "@/hooks/backend/useLists";
import { usePlaylists } from "@/hooks/backend/usePlaylists";
import {
  isCollectionAvailableOffline,
  useDownloadedCollections,
  useHasDownloadedTracks,
} from "@/hooks/offline";
import { useAlbumScreenLayout } from "@/hooks/useAlbumScreenLayout";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useKeepListInBounds } from "@/hooks/useKeepListInBounds";
import useLibraryPicker from "@/hooks/useLibraryPicker";
import { usePlaylistFolderOptions } from "@/hooks/usePlaylistFolderOptions";
import {
  useScopedPodcastFavorites,
  useSyncServerPodcastFavorites,
} from "@/hooks/usePodcastFavorites";
import {
  useScopedRadioFavorites,
  useSyncServerRadioFavorites,
} from "@/hooks/useRadioFavorites";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { isNetworkNoise } from "@/services/errorReporting";
import { useEnabledFeatures } from "@/services/features";
import type {
  AlbumID3,
  ArtistID3,
  Playlist,
} from "@/services/openSubsonic/types";
import useApp, {
  type LibraryBucketFilter,
  type LibraryFilter,
} from "@/stores/app";
import useAuth from "@/stores/auth";
import { useCurrentMusicFolderIds } from "@/stores/musicFolders";
import usePodcasts from "@/stores/podcasts";
import { COVER_GRID, gridColumnCount } from "@/utils/grid";
import {
  showsDownloadedTracks,
  visibleLibraryFilters,
} from "@/utils/libraryFilters";
import {
  availableLibrarySortFields,
  DEFAULT_LIBRARY_SORT,
  LIBRARY_LOCKED_DIRECTIONS,
  type LibrarySort,
  type LibrarySortEntry,
  librarySortSpecs,
} from "@/utils/librarySort";
import { loadingData } from "@/utils/loadingData";
import {
  groupPlaylistsIntoFolders,
  playlistFolderRow,
} from "@/utils/playlistFolders";
import { randomSeed } from "@/utils/shuffle";
import { effectiveSort, parseSortType, sortItems } from "@/utils/sort";
import { cn } from "@/utils/tailwind";

export type LibraryLayout = "list" | "grid";

const AnimatedBox = Animated.createAnimatedComponent(Box);

// Space left above the filter row once it's pinned at the top, matching the
// search screen: the header stops collapsing this many px short of the title's
// full height (the title has faded out by then, so it reads as plain padding).
const PINNED_TOP_GAP = 16;

// Depth of the filter row below the safe-area top, used to blend its edge fades
// into the header gradient rather than into black. Taken at the midpoint of the
// header's collapse travel (~103px expanded, ~31px pinned) so neither extreme is
// off by more than a few RGB units — the alternative, animating the gradient's
// colors, is not worth it for a 24px sliver.
const FILTER_ROW_DEPTH = 67;

// "downloaded" is not a bucket of its own: only albums and playlists exist as
// offline collections (`OfflineCollection.kind`), so it narrows those two and
// hides every other bucket instead of listing it unfiltered.
const DOWNLOADABLE_FILTERS: LibraryBucketFilter[] = ["albums", "playlists"];

// Canonical badge order; "downloaded" is placed separately since it depends on
// connectivity and on whether it is active.
const LIBRARY_FILTERS: LibraryBucketFilter[] = [
  "playlists",
  "albums",
  "artists",
  "podcasts",
  "radioStations",
  "folders",
];

export default function LibraryScreen() {
  const [white, emerald500, primary100] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-emerald-500",
    "--color-primary-100",
  ]) as string[];
  const { t } = useTranslation();
  const setShowDrawer = useApp((store) => store.setShowDrawer);
  const username = useAuth((store) => store.username);
  const isWideLayout = useApp((store) => store.isWideLayout);
  const capabilities = useCapabilities();
  const router = useRouter();
  const sort = useApp((store) => store.librarySort);
  const setSort = useApp((store) => store.setLibrarySort);
  const sortFieldLabel = useSortFieldLabel();
  const [shuffleSeed, setShuffleSeed] = useState(randomSeed);
  const sortSpecs = useMemo(() => librarySortSpecs(shuffleSeed), [shuffleSeed]);
  const { layout, toggle: handleLayoutPress } =
    useAlbumScreenLayout("library-index");
  const savedFilter = useApp((store) => store.libraryFilter);
  const setFilter = useApp((store) => store.setLibraryFilter);
  const taddyPodcastsApiKey = usePodcasts((store) => store.taddyPodcastsApiKey);
  const taddyPodcastsUserId = usePodcasts((store) => store.taddyPodcastsUserId);
  const favoritePodcasts = useScopedPodcastFavorites();
  const taddyConfigured = Boolean(taddyPodcastsApiKey && taddyPodcastsUserId);
  const features = useEnabledFeatures();
  // Show the Podcasts bucket when Taddy is configured OR the server hosts
  // podcast channels (opensubsonic capability).
  const showPodcasts =
    features.podcasts && (taddyConfigured || capabilities.podcasts);
  const showRadioStations = features.internetRadio;
  const filter = useMemo(
    () =>
      visibleLibraryFilters(savedFilter, {
        podcasts: showPodcasts,
        radioStations: showRadioStations,
      }),
    [savedFilter, showPodcasts, showRadioStations],
  );
  const favoriteRadioStations = useScopedRadioFavorites();
  useSyncServerRadioFavorites();
  useSyncServerPodcastFavorites();
  const screenBottomPadding = useScreenBottomPadding();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const gridColumns =
    layout === "grid" ? gridColumnCount(width, COVER_GRID) : 1;
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetModalSortRef = useRef<BottomSheetModal>(null);
  const libraryPickerRef = useRef<BottomSheetModal>(null);
  const libraryPicker = useLibraryPicker();
  const filterScrollRef = useRef<ScrollViewInstance>(null);
  const listRef = useRef<LegendListRef>(null);
  useKeepListInBounds(listRef);
  const musicFolderIds = useCurrentMusicFolderIds();
  const isOnline = useIsOnline();
  const queryClient = useQueryClient();
  const downloadedCollections = useDownloadedCollections();
  const hasDownloadedTracks = useHasDownloadedTracks();
  const playlistFolderOptions = usePlaylistFolderOptions();
  const {
    data: starredData,
    isLoading: isLoadingStarred,
    error: starredError,
    refetch: refetchStarred,
  } = useStarred2({ musicFolderIds });
  const {
    data: playlistsData,
    isLoading: isLoadingPlaylists,
    error: playlistsError,
    refetch: refetchPlaylists,
  } = usePlaylists({});
  const { data: musicFoldersData, refetch: refetchMusicFolders } =
    useMusicFolders();

  // Active filters slide to the front so the one in use is never buried at the
  // end of a scrolled-off row; deselecting drops the badge back into its
  // canonical spot. Offline that spot is first for "downloaded" (the most
  // useful filter with no server), last when online. The sort is stable, so
  // badges keep their relative order within the active / inactive groups.
  const orderedFilters = useMemo(() => {
    const options = visibleLibraryFilters(LIBRARY_FILTERS, {
      podcasts: showPodcasts,
      radioStations: showRadioStations,
    });
    const withDownloaded: LibraryFilter[] = isOnline
      ? [...options, "downloaded"]
      : ["downloaded", ...options];
    return withDownloaded.sort(
      (a, b) => Number(filter.includes(b)) - Number(filter.includes(a)),
    );
  }, [filter, isOnline, showPodcasts, showRadioStations]);

  const handleFilterPress = (type: LibraryFilter) => {
    setFilter(
      savedFilter.includes(type)
        ? savedFilter.filter((f) => f !== type)
        : [...savedFilter, type],
    );
  };

  const handlePresentModalPress = useCallback(() => {
    bottomSheetModalRef.current?.present();
  }, []);

  const handlePresentSortModalPress = useCallback(() => {
    bottomSheetModalSortRef.current?.present();
  }, []);

  const handleSearchPress = () => {
    router.navigate("/(app)/(tabs)/(library)/search");
  };

  const isLoading = isLoadingPlaylists || isLoadingStarred;

  const { data, sortFields, activeSort } = useMemo(() => {
    const hasServerData = Boolean(
      starredData?.starred2 || playlistsData?.playlists,
    );
    // Online with nothing loaded yet → null while the skeleton placeholders show.
    // Once both lists have failed we keep going, for the rows that need no server.
    // Offline we keep going so saved collections (and podcasts/radio from local
    // stores) still render even without a cached server list.
    if (!hasServerData && isOnline && isLoading) {
      return {
        data: null,
        sortFields: availableLibrarySortFields([], sortSpecs),
        activeSort: sort,
      };
    }

    const downloadedFilter = filter.includes("downloaded");
    const bucketFilters = filter.filter((f) => f !== "downloaded");

    const favoritesItem = {
      id: "favorites",
      name: "Favorites",
      isFavorites: true,
      songCount: starredData?.starred2?.song?.length || 0,
    };
    const allArtistsItem = {
      id: "all-artists",
      name: "All artists",
      isAllArtists: true,
    };
    const allAlbumsItem = {
      id: "all-albums",
      name: "All albums",
      isAllAlbums: true,
    };
    const allTracksItem = {
      id: "all-tracks",
      name: "All tracks",
      isAllTracks: true,
    };
    const downloadedTracksItem = {
      id: "downloaded-tracks",
      name: "Downloaded tracks",
      isDownloadedTracks: true,
    };

    // Offline only: merge saved collections into their bucket so downloaded
    // playlists/albums appear even when the server list query isn't cached.
    // Deduped by id (server entry wins, since it carries richer metadata).
    const mergeOffline = <T extends { id: string }>(
      serverItems: T[],
      kind: "playlist" | "album",
    ): T[] => {
      let merged = serverItems;
      if (!isOnline) {
        const ids = new Set(serverItems.map((item) => item.id));
        const offlineItems = downloadedCollections
          .filter((c) => c.kind === kind && !ids.has(c.id))
          .map((c) =>
            kind === "playlist"
              ? {
                  id: c.id,
                  name: c.name,
                  songCount: c.songCount,
                  coverArt: c.coverArt,
                  owner: c.owner,
                  created: c.savedAt,
                }
              : {
                  id: c.id,
                  name: c.name,
                  songCount: c.songCount,
                  coverArt: c.coverArt,
                  artist: c.artist,
                  artistId: c.artistId,
                  year: c.year,
                  created: c.savedAt,
                },
          ) as unknown as T[];
        merged = [...serverItems, ...offlineItems];
      }
      if (downloadedFilter) {
        // Same criterion as the row's downloaded badge, so the filter can never
        // hide a row that is badged as downloaded.
        merged = merged.filter((item) =>
          isCollectionAvailableOffline(queryClient, kind, item.id),
        );
      }
      return merged;
    };

    // "downloaded" combines with the bucket filters instead of adding a bucket,
    // so a bucket shows only when it is selected AND (when "downloaded" is on)
    // it can hold downloaded content — never one filter OR the other.
    const noBucketFilter = bucketFilters.length === 0;
    const showBucket = (bucket: LibraryBucketFilter) =>
      (noBucketFilter || bucketFilters.includes(bucket)) &&
      (!downloadedFilter || DOWNLOADABLE_FILTERS.includes(bucket));

    const entries: LibrarySortEntry[] = [];
    const add = (
      bucket: LibraryBucketFilter,
      rows: LibrarySortEntry["row"][],
    ) => {
      for (const row of rows) entries.push({ bucket, row });
    };
    if (showBucket("artists") && starredData?.starred2?.artist) {
      add("artists", starredData.starred2.artist);
    }
    if (showBucket("albums")) {
      add("albums", mergeOffline(starredData?.starred2?.album ?? [], "album"));
    }
    if (showBucket("playlists")) {
      // Favorites is a browse entry, not a downloadable collection.
      if (
        bucketFilters.includes("playlists") &&
        hasServerData &&
        !downloadedFilter
      ) {
        add("playlists", [favoritesItem]);
      }
      const { rootPlaylists, folders } = groupPlaylistsIntoFolders(
        mergeOffline(playlistsData?.playlists?.playlist ?? [], "playlist"),
        playlistFolderOptions,
      );
      add("playlists", rootPlaylists);
      add(
        "playlists",
        folders
          .filter((folder) => !downloadedFilter || folder.members.length > 0)
          .map(playlistFolderRow),
      );
    }
    if (showPodcasts && showBucket("podcasts")) {
      add(
        "podcasts",
        favoritePodcasts.map((p) => ({
          id: p.uuid,
          name: p.name,
          isPodcast: true,
          imageUrl: p.imageUrl,
          authorName: p.authorName,
          dateAdded: p.dateAdded,
          podcastSource: p.source,
          coverArt: p.coverArt,
          url: p.url,
        })),
      );
    }
    if (showRadioStations && showBucket("radioStations")) {
      add(
        "radioStations",
        favoriteRadioStations.map((r) => ({
          id: r.id,
          name: r.name,
          isRadioStation: true,
          imageUrl: r.imageUrl,
          streamUrl: r.streamUrl,
          homePageUrl: r.homePageUrl,
          tags: r.tags,
          source: r.source,
          dateAdded: r.dateAdded,
        })),
      );
    }
    if (showBucket("folders") && musicFoldersData?.musicFolders?.musicFolder) {
      add(
        "folders",
        musicFoldersData.musicFolders.musicFolder.map((f) => ({
          id: String(f.id),
          name: f.name ?? `Library ${f.id}`,
          isFolder: true,
        })),
      );
    }
    // Fields the rows on screen can't carry are dropped from the sheet, and a
    // saved sort among them renders as the default without being overwritten,
    // so it comes back with the filter that supports it.
    const sortFields = availableLibrarySortFields(entries, sortSpecs);
    const activeSort =
      entries.length > 0
        ? effectiveSort(sort, sortFields, DEFAULT_LIBRARY_SORT)
        : sort;
    const sorted = sortItems(entries, activeSort, sortSpecs).map(
      (entry) => entry.row,
    );
    const rows = showsDownloadedTracks(filter, hasDownloadedTracks)
      ? [downloadedTracksItem, ...sorted]
      : sorted;
    // Pin Favorites + the "all albums/artists/tracks" browse entries at the top of the
    // unfiltered library so the sort never scatters them into the list. Offline
    // they stay pinned as long as downloads can back the browse screens
    // (extended offline mode caches the whole library) — downloaded tracks
    // count too, since they back All tracks even with no saved collection.
    const hasOfflineCollections =
      !isOnline && (downloadedCollections.length > 0 || hasDownloadedTracks);
    if (
      noBucketFilter &&
      !downloadedFilter &&
      (hasServerData || hasOfflineCollections)
    ) {
      return {
        data: [
          favoritesItem,
          allArtistsItem,
          allAlbumsItem,
          allTracksItem,
          ...rows,
        ],
        sortFields,
        activeSort,
      };
    }
    return { data: rows, sortFields, activeSort };
  }, [
    starredData,
    playlistsData,
    filter,
    sort,
    sortSpecs,
    showPodcasts,
    showRadioStations,
    favoritePodcasts,
    favoriteRadioStations,
    musicFoldersData,
    isOnline,
    isLoading,
    downloadedCollections,
    hasDownloadedTracks,
    queryClient,
    playlistFolderOptions,
  ]);

  const { field: activeSortField, direction: activeSortDirection } =
    parseSortType(activeSort);
  // Random has no direction, so the trigger shows no arrow for it, the same as
  // the sheet.
  const showSortDirection = activeSortField !== "random";

  // Picking Random again is how a new shuffle is asked for: the sort string is
  // unchanged, so only the new seed reorders the list (and scrolls it back up).
  const handleSortSelect = (next: LibrarySort) => {
    if (parseSortType(next).field === "random") setShuffleSeed(randomSeed());
    setSort(next);
  };

  // A connectivity-class failure (server unreachable / gateway 5xx) is not a
  // fatal error here: fall through to the list so the offline-merged content
  // (downloaded collections, local favorites) — or the empty state — shows
  // instead of a raw error screen. Genuine errors still surface ErrorDisplay.
  // Classify each query's error independently: a network-noise failure on one
  // query must not mask a genuine error on the other (which `a || b` would, by
  // collapsing both into a single value before classification).
  const error = [playlistsError, starredError].find(
    (e) => e && !isNetworkNoise(e),
  );

  const titleHeight = useSharedValue(0);
  // Direction-aware collapse: track how far the title is collapsed (0..max) by
  // accumulating scroll deltas, so scrolling up anywhere reveals it again
  // instead of only when the list returns to the top.
  const collapsed = useSharedValue(0);
  const lastOffset = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler((event) => {
    const y = event.contentOffset.y;
    const max = Math.max(titleHeight.value - PINNED_TOP_GAP, 0);
    const diff = y - lastOffset.value;
    lastOffset.value = y;
    collapsed.value = Math.min(Math.max(collapsed.value + diff, 0), max);
  });
  const headerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -collapsed.value }],
  }));
  // Fade the avatar/title out as it collapses so it doesn't stay visible behind
  // the status bar in the edge-to-edge layout.
  const titleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      collapsed.value,
      [0, Math.max(titleHeight.value - PINNED_TOP_GAP, 1)],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));
  const [headerHeight, setHeaderHeight] = useState(0);
  const handleHeaderLayout = (event: LayoutChangeEvent) => {
    setHeaderHeight(event.nativeEvent.layout.height);
  };
  const handleTitleLayout = (event: LayoutChangeEvent) => {
    titleHeight.value = event.nativeEvent.layout.height;
  };

  // Changing the sort or filter swaps the list contents; without this the
  // list keeps its old offset and can land mid-list or at the bottom. Reset
  // to the top so the new ordering / filtered set starts in view. Toggling the
  // layout remounts the list instead (its `key` changes) and it comes back at
  // offset 0 without emitting a scroll event, so the header has to be brought
  // back by hand in both cases or it stays collapsed over content at the top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: sort, filter and layout are triggers: each change resets the list to the top
  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    collapsed.value = 0;
    lastOffset.value = 0;
  }, [sort, shuffleSeed, filter, layout, gridColumns, collapsed, lastOffset]);

  const [fadeTint, fadeTintTransparent] = tabHeaderTintAt(
    FILTER_ROW_DEPTH,
    insets.top,
  );

  // Toggling a filter reorders the badges, so a row the user had scrolled to
  // the end no longer holds what they were looking at — bring it back to the
  // start, where the badge they just toggled now sits.
  // biome-ignore lint/correctness/useExhaustiveDependencies: filter is the trigger: a toggled badge scrolls the filter row back to the start
  useEffect(() => {
    filterScrollRef.current?.scrollTo({ x: 0, animated: true });
  }, [filter]);

  return (
    <Box className="h-full">
      <TabHeaderGradient />

      <AnimatedBox
        onLayout={handleHeaderLayout}
        className="absolute top-0 left-0 right-0 z-10"
        style={[{ paddingTop: insets.top }, headerStyle]}
      >
        <TabHeaderGradientBackdrop offsetY={collapsed} />
        {/* Vertical spacing lives on this wrapper as padding (not margin) so
              its onLayout height is the exact distance the header collapses,
              letting the filter row pin at the top. The title fades as it
              collapses; the filters and the sort/layout row stay put. */}
        <AnimatedBox
          onLayout={handleTitleLayout}
          style={titleStyle}
          className={cn("px-6 pb-6", { "pt-6": !isWideLayout })}
        >
          <HStack className="items-center justify-between">
            <HStack className="items-center gap-x-4 flex-1 mr-4">
              <FadeOutScaleDown
                testID="open-drawer-button"
                onPress={() => setShowDrawer(true)}
              >
                <Avatar className="border-emerald-500 border-2 w-10 h-10">
                  <AvatarFallbackText className="font-body ">
                    {username}
                  </AvatarFallbackText>
                </Avatar>
              </FadeOutScaleDown>
              {libraryPicker.canPick ? (
                <FadeOutScaleDown
                  testID="library-picker-button"
                  className="shrink"
                  onPress={() => libraryPickerRef.current?.present()}
                >
                  <Heading className="text-white" size="2xl">
                    {t("app.library.title")}
                  </Heading>
                  <HStack className="items-center gap-x-1">
                    <Text
                      numberOfLines={1}
                      className={cn("text-sm font-medium shrink", {
                        "text-emerald-500": libraryPicker.isNarrowed,
                        "text-primary-100": !libraryPicker.isNarrowed,
                      })}
                    >
                      {libraryPicker.summary}
                    </Text>
                    {libraryPicker.summaryExtra && (
                      <Text className="text-sm font-medium text-emerald-500">
                        {libraryPicker.summaryExtra}
                      </Text>
                    )}
                    <ChevronDown
                      size={16}
                      color={libraryPicker.isNarrowed ? emerald500 : primary100}
                    />
                  </HStack>
                </FadeOutScaleDown>
              ) : (
                <Heading className="text-white" size="2xl">
                  {t("app.library.title")}
                </Heading>
              )}
            </HStack>
            <HStack className="items-center gap-x-4">
              <ShuffleLibraryButton />
              <FadeOutScaleDown
                testID="library-search-button"
                onPress={handleSearchPress}
              >
                <Search color={white} />
              </FadeOutScaleDown>
              <FadeOutScaleDown
                testID="library-create-button"
                onPress={handlePresentModalPress}
              >
                <Plus color={white} />
              </FadeOutScaleDown>
            </HStack>
          </HStack>
        </AnimatedBox>
        <Box className="relative mb-6">
          <ScrollView
            ref={filterScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            className="gap-x-4"
            contentContainerStyle={{ paddingHorizontal: 24 }}
          >
            {orderedFilters.map((option, index) => (
              <FadeOutScaleDown
                key={option}
                onPress={() => handleFilterPress(option)}
              >
                <Badge
                  className={cn("rounded-full bg-primary-500 px-4 py-1", {
                    "bg-emerald-500 text-primary-800": filter.includes(option),
                    "mr-2": index < orderedFilters.length - 1,
                  })}
                >
                  <BadgeText className="normal-case text-md text-white">
                    {t(`app.shared.filters.${option}`)}
                  </BadgeText>
                </Badge>
              </FadeOutScaleDown>
            ))}
          </ScrollView>
          <LinearGradient
            colors={[fadeTint, fadeTintTransparent]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: 24,
            }}
          />
          <LinearGradient
            colors={[fadeTintTransparent, fadeTint]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            pointerEvents="none"
            style={{
              position: "absolute",
              right: 0,
              top: 0,
              bottom: 0,
              width: 24,
            }}
          />
        </Box>
        <HStack className="px-6 pb-4 items-center justify-between">
          <FadeOutScaleDown onPress={handlePresentSortModalPress}>
            <HStack className="items-center gap-x-2">
              {showSortDirection &&
                (activeSortDirection === "desc" ? (
                  <ArrowDown size={16} color={white} />
                ) : (
                  <ArrowUp size={16} color={white} />
                ))}
              <Text className="text-white font-bold">
                {sortFieldLabel(activeSortField)}
              </Text>
            </HStack>
          </FadeOutScaleDown>
          <FadeOutScaleDown onPress={handleLayoutPress}>
            {layout === "list" ? (
              <LayoutGrid size={16} color={white} />
            ) : (
              <List size={16} color={white} />
            )}
          </FadeOutScaleDown>
        </HStack>
      </AnimatedBox>
      {/* {(isLoadingPlaylists || isLoadingStarred) && <Spinner size="large" />} */}
      {error && (
        <Box style={{ paddingTop: headerHeight }}>
          <ErrorDisplay error={error} />
        </Box>
      )}

      {!error && (
        <AnimatedLegendList
          recycleItems
          ref={listRef}
          onScroll={scrollHandler}
          key={`library-${layout}-${gridColumns}`}
          data={
            (isLoading ? loadingData(16) : (data ?? [])) as Array<
              Playlist &
                AlbumID3 &
                ArtistID3 &
                Favorites &
                LibraryPodcast &
                LibraryFolder &
                LibraryPlaylistFolder &
                LibraryRadioStation &
                LibraryAllAlbums &
                LibraryAllArtists &
                LibraryAllTracks
            >
          }
          keyExtractor={(item) => item.id}
          numColumns={gridColumns}
          onRefresh={() => {
            if (activeSortField === "random") setShuffleSeed(randomSeed());
            refetchPlaylists();
            refetchStarred();
            refetchMusicFolders();
          }}
          // The header overlays the list, so drop the spinner below it rather
          // than behind it.
          progressViewOffset={headerHeight}
          renderItem={({ item, extraData }) => {
            const { layout: itemLayout } = extraData as {
              layout: LibraryLayout;
            };
            return isLoading ? (
              <LibraryListItemSkeleton layout={itemLayout} />
            ) : (
              <LibraryListItem item={item} layout={itemLayout} key={item.id} />
            );
          }}
          extraData={{ layout, gridColumns }}
          ListEmptyComponent={() =>
            isLoading ? null : (
              <EmptyDisplay
                offline={!isOnline}
                hint={isOnline ? t("app.library.emptyHint") : undefined}
              />
            )
          }
          contentContainerStyle={{
            // Grid cells add their own 8px (px-2) each side; drop the container
            // padding to 16 so the outer edge stays at 24 and every column has
            // equal width. List rows keep the full 24.
            paddingHorizontal: layout === "grid" ? 16 : 24,
            paddingTop: headerHeight,
            paddingBottom: screenBottomPadding,
          }}
          showsVerticalScrollIndicator={false}
        />
      )}
      <AddBottomSheet ref={bottomSheetModalRef} />
      {libraryPicker.canPick && (
        <LibraryPickerSheet sheetRef={libraryPickerRef} />
      )}
      <SortOptionsSheet
        ref={bottomSheetModalSortRef}
        fields={sortFields}
        sort={activeSort}
        onSelect={handleSortSelect}
        lockedDirections={LIBRARY_LOCKED_DIRECTIONS}
      />
    </Box>
  );
}
