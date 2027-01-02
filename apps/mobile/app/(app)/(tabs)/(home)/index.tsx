import type { ViewToken } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LayoutChangeEvent } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import CustomizeHomeCard from "@/components/home/CustomizeHomeCard";
import {
  createEnabledSectionsStore,
  EnabledSectionsProvider,
} from "@/components/home/enabledSections";
import HomeTabsNav from "@/components/home/HomeTabsNav";
import AlbumCarouselSection from "@/components/home/sections/AlbumCarouselSection";
import ArtistAlbumsSection from "@/components/home/sections/ArtistAlbumsSection";
import ArtistCarouselSection from "@/components/home/sections/ArtistCarouselSection";
import BecauseYouListenedSection from "@/components/home/sections/BecauseYouListenedSection";
import CreatedForYouSection from "@/components/home/sections/CreatedForYouSection";
import {
  HomeSectionIdContext,
  homeScrollActivity,
  setHomeScreenFocused,
  setViewableHomeSections,
} from "@/components/home/sections/carouselWarmup";
import InternetRadioSection from "@/components/home/sections/InternetRadioSection";
import LeastPlayedAlbumsSection from "@/components/home/sections/LeastPlayedAlbumsSection";
import NowPlayingSection from "@/components/home/sections/NowPlayingSection";
import PlaylistCarouselSection from "@/components/home/sections/PlaylistCarouselSection";
import PodcastCarouselSection from "@/components/home/sections/PodcastCarouselSection";
import RecentPlaysSection from "@/components/home/sections/RecentPlaysSection";
import {
  MostPlayedTracksSection,
  RandomSongsSection,
  SongsByGenreSection,
} from "@/components/home/sections/SongCarouselSection";
import StarredAlbumsSection from "@/components/home/sections/StarredAlbumsSection";
import StarredSongsSection from "@/components/home/sections/StarredSongsSection";
import TabHeaderGradient, {
  TabHeaderGradientBackdrop,
} from "@/components/TabHeaderGradient";
import { Box } from "@/components/ui/box";
import { useGenres } from "@/hooks/backend/useBrowsing";
import { useAlbumList2 } from "@/hooks/backend/useLists";
import { useHomeSectionAvailability } from "@/hooks/useHomeSectionAvailability";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useAnyFeatureEnabled } from "@/services/features";
import { getIsEffectivelyOnline } from "@/services/network";
import type { AlbumID3 } from "@/services/openSubsonic/types";
import useApp from "@/stores/app";
import { useCurrentMusicFolderIds } from "@/stores/musicFolders";
import { buildHomeFeed, type HomeSectionDescriptor } from "@/utils/homeFeed";
import { invalidateKeys } from "@/utils/invalidateKeys";

// A section counts as "seen" once half of it is on screen (not a 1px sliver).
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50 };
// Sections within this many slots below the last-seen one are enabled eagerly,
// so their data is ready before the user scrolls them into view.
const SECTION_LOOKAHEAD = 2;
// Index up to which sections are enabled on first mount: roughly what's above
// the fold, plus SECTION_LOOKAHEAD, so the first scroll has data waiting.
const INITIAL_ENABLED_INDEX = 4;
// After first paint, sections up to BACKFILL_AHEAD slots below the furthest one
// seen are unlocked in small batches on an idle timer, so scrolling rarely has
// to trigger loads. It stops there rather than unlocking the whole feed: every
// section stays mounted, so an enabled one fetches even if never scrolled to.
const BACKFILL_AHEAD = 4;
const BACKFILL_BATCH = 2;
const BACKFILL_INTERVAL_MS = 350;
const BACKFILL_START_DELAY_MS = 800;

// Query-key prefixes backing the home feed sections, refetched on pull-to-refresh
// so the constant-key random rows (random songs/albums, most played) return new
// content. Dynamic genre/decade/artist rows change via a fresh sessionSeed.
const HOME_REFRESH_KEYS = [
  ["albumList2"],
  ["leastPlayedAlbums"],
  ["randomSongs"],
  ["mostPlayedSongs"],
  ["songsByGenre"],
  ["artists"],
  ["artist"],
  ["starred2"],
  ["playlists"],
  ["nowPlaying"],
  ["genres"],
  // Only the playlist *list*. The resolve keys are deliberately absent: they
  // each cost ~60 backend searches, which is not what a pull on Home asks for.
  ["listenbrainz", "createdFor"],
] as const;

const HEADER_OVERLAY_STYLE = {
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  zIndex: 10,
} as const;

const musicCustomizeCard = <CustomizeHomeCard target="music" />;

const keyExtractor = (item: HomeSectionDescriptor) => item.id;
const focusHomeScreen = () => {
  setHomeScreenFocused(true);
  return () => setHomeScreenFocused(false);
};
const getItemType = (item: HomeSectionDescriptor) => item.kind;
const noop = () => {};

export default function HomeScreen() {
  const { t } = useTranslation();
  const screenBottomPadding = useScreenBottomPadding();
  const availability = useHomeSectionAvailability();
  const musicFolderIds = useCurrentMusicFolderIds();
  const hiddenHomeSections = useApp((store) => store.hiddenHomeSections);
  const homeSectionOrder = useApp((store) => store.homeSectionOrder);
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const headerCollapses = !useAnyFeatureEnabled();
  const [sessionSeed, setSessionSeed] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = useCallback(async () => {
    // Don't hit an unreachable server / dead network — bail so the spinner
    // retracts and the RQ cache is left untouched.
    if (!getIsEffectivelyOnline()) return;
    setRefreshing(true);
    // New seed reshuffles the dynamic picks (featured artists, genres, decade).
    setSessionSeed(Date.now());
    try {
      await invalidateKeys(queryClient, HOME_REFRESH_KEYS);
    } finally {
      setRefreshing(false);
    }
  }, [queryClient]);

  // Eager seed data — drives the dynamic picks (featured artists / decades).
  const { data: recentlyPlayedData } = useAlbumList2({
    type: "recent",
    size: 12,
    musicFolderIds,
  });
  const { data: newestData } = useAlbumList2({
    type: "newest",
    size: 12,
    musicFolderIds,
  });
  const { data: frequentData } = useAlbumList2({
    type: "frequent",
    size: 12,
    musicFolderIds,
  });
  const { data: genresData } = useGenres({ musicFolderIds });

  const seedAlbums = useMemo<AlbumID3[]>(() => {
    const out: AlbumID3[] = [];
    const seen = new Set<string>();
    for (const a of [
      ...(recentlyPlayedData?.albumList2?.album ?? []),
      ...(frequentData?.albumList2?.album ?? []),
      ...(newestData?.albumList2?.album ?? []),
    ]) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      out.push(a);
    }
    return out;
  }, [
    recentlyPlayedData?.albumList2?.album,
    frequentData?.albumList2?.album,
    newestData?.albumList2?.album,
  ]);

  const sections = useMemo(
    () =>
      buildHomeFeed({
        seedAlbums,
        genres: genresData?.genres?.genre ?? [],
        availability,
        sessionSeed,
        hiddenSections: hiddenHomeSections,
        order: homeSectionOrder,
      }),
    [
      seedAlbums,
      genresData?.genres?.genre,
      availability,
      sessionSeed,
      hiddenHomeSections,
      homeSectionOrder,
    ],
  );

  // Sections read their gate from this store rather than from a prop computed
  // here, so scrolling doesn't change renderItem's identity — see
  // components/home/enabledSections.tsx. Scroll and the idle backfill both feed
  // the same monotonic counter, so whichever reaches a section first enables it.
  const [enabledSections] = useState(() =>
    createEnabledSectionsStore(INITIAL_ENABLED_INDEX),
  );

  const seenThroughRef = useRef(0);
  const resumeBackfillRef = useRef(noop);
  const sectionCount = sections.length;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const target = () =>
      Math.min(seenThroughRef.current + BACKFILL_AHEAD, sectionCount - 1);
    const schedule = (delay: number) => {
      if (timer !== undefined) return;
      if (enabledSections.getEnabledThrough() >= target()) return;
      timer = setTimeout(() => {
        timer = undefined;
        enabledSections.advanceTo(
          Math.min(
            enabledSections.getEnabledThrough() + BACKFILL_BATCH,
            target(),
          ),
        );
        schedule(BACKFILL_INTERVAL_MS);
      }, delay);
    };
    resumeBackfillRef.current = () => schedule(BACKFILL_INTERVAL_MS);
    schedule(BACKFILL_START_DELAY_MS);
    return () => {
      clearTimeout(timer);
      resumeBackfillRef.current = noop;
    };
  }, [sectionCount, enabledSections]);

  const handleViewableItemsChanged = useCallback(
    ({
      viewableItems,
    }: {
      viewableItems: ViewToken<HomeSectionDescriptor>[];
    }) => {
      let maxIndex = -1;
      for (const v of viewableItems) {
        if (typeof v.index === "number" && v.index > maxIndex) {
          maxIndex = v.index;
        }
      }
      setViewableHomeSections(viewableItems.map((v) => v.key));
      if (maxIndex >= 0) {
        enabledSections.advanceTo(maxIndex + SECTION_LOOKAHEAD);
      }
      if (maxIndex > seenThroughRef.current) {
        seenThroughRef.current = maxIndex;
        resumeBackfillRef.current();
      }
    },
    [enabledSections],
  );

  useFocusEffect(focusHomeScreen);

  const renderSection = useCallback(
    (item: HomeSectionDescriptor, index: number) => {
      switch (item.kind) {
        case "recentPlays":
          return <RecentPlaysSection />;
        case "nowPlaying":
          return <NowPlayingSection sectionIndex={index} />;
        case "albumList":
          return (
            <AlbumCarouselSection
              title={t(item.titleKey)}
              type={item.albumType}
              sectionIndex={index}
              seeAllHref={item.seeAllHref}
            />
          );
        case "albumsByGenre":
          return (
            <AlbumCarouselSection
              title={t("app.home.albumsByGenre", { genre: item.genre })}
              type="byGenre"
              genre={item.genre}
              sectionIndex={index}
            />
          );
        case "albumsByDecade":
          return (
            <AlbumCarouselSection
              title={t("app.home.albumsByDecade", { decade: item.decade })}
              type="byYear"
              fromYear={item.fromYear}
              toYear={item.toYear}
              sectionIndex={index}
            />
          );
        case "moreFromArtist":
          return (
            <ArtistAlbumsSection
              artistId={item.artistId}
              sectionIndex={index}
            />
          );
        case "songsByGenre":
          return (
            <SongsByGenreSection
              title={t("app.home.songsByGenre", { genre: item.genre })}
              genre={item.genre}
              sectionIndex={index}
            />
          );
        case "randomSongs":
          return (
            <RandomSongsSection
              title={t("app.home.randomSongs")}
              sectionIndex={index}
            />
          );
        case "mostPlayedTracks":
          return (
            <MostPlayedTracksSection
              title={t("app.home.mostPlayedTracks")}
              sectionIndex={index}
            />
          );
        case "leastPlayedAlbums":
          return <LeastPlayedAlbumsSection sectionIndex={index} />;
        case "randomArtists":
          return (
            <ArtistCarouselSection
              sectionIndex={index}
              shuffleSeed={sessionSeed}
            />
          );
        case "playlists":
          return (
            <PlaylistCarouselSection
              sectionIndex={index}
              shuffleSeed={sessionSeed}
            />
          );
        case "listenBrainzCreatedForYou":
          return <CreatedForYouSection sectionIndex={index} />;
        case "lastFmBecauseYouListened":
          return (
            <BecauseYouListenedSection
              sectionIndex={index}
              sessionSeed={sessionSeed}
            />
          );
        case "starred":
          return <StarredAlbumsSection sectionIndex={index} />;
        case "starredSongs":
          return <StarredSongsSection sectionIndex={index} />;
        case "podcasts":
          return <PodcastCarouselSection sectionIndex={index} />;
        case "internetRadio":
          return <InternetRadioSection sectionIndex={index} />;
      }
    },
    [t, sessionSeed],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: HomeSectionDescriptor; index: number }) => (
      <HomeSectionIdContext value={item.id}>
        {renderSection(item, index)}
      </HomeSectionIdContext>
    ),
    [renderSection],
  );

  const [headerHeight, setHeaderHeight] = useState(0);
  const collapseMax = useSharedValue(0);
  const collapsed = useSharedValue(0);
  const lastOffset = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler((event) => {
    const y = event.contentOffset.y;
    const diff = y - lastOffset.value;
    lastOffset.value = y;
    collapsed.value = Math.min(
      Math.max(collapsed.value + diff, 0),
      collapseMax.value,
    );
  });
  const headerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -collapsed.value }],
  }));
  const headerContentStyle = useAnimatedStyle(() => ({
    opacity: interpolate(
      collapsed.value,
      [0, Math.max(collapseMax.value, 1)],
      [1, 0],
      Extrapolation.CLAMP,
    ),
  }));
  const handleHeaderLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    setHeaderHeight(height);
    collapseMax.value = Math.max(height - insets.top, 0);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: headerCollapses is the trigger: the header must start expanded whenever it starts collapsing again
  useEffect(() => {
    collapsed.value = 0;
  }, [headerCollapses, collapsed]);

  const listTopPadding = headerCollapses ? headerHeight : 0;

  const contentContainerStyle = useMemo(
    () => ({ paddingTop: listTopPadding, paddingBottom: screenBottomPadding }),
    [listTopPadding, screenBottomPadding],
  );

  return (
    <Box className="flex-1">
      <TabHeaderGradient />
      {headerCollapses ? (
        <Animated.View
          onLayout={handleHeaderLayout}
          style={[HEADER_OVERLAY_STYLE, headerStyle]}
        >
          <TabHeaderGradientBackdrop offsetY={collapsed} />
          <Animated.View style={headerContentStyle}>
            <HomeTabsNav active="music" />
          </Animated.View>
        </Animated.View>
      ) : (
        <HomeTabsNav active="music" />
      )}
      <EnabledSectionsProvider store={enabledSections}>
        <AnimatedLegendList
          onScroll={scrollHandler}
          progressViewOffset={listTopPadding}
          recycleItems
          data={sections}
          keyExtractor={keyExtractor}
          getItemType={getItemType}
          renderItem={renderItem}
          onViewableItemsChanged={handleViewableItemsChanged}
          viewabilityConfig={VIEWABILITY_CONFIG}
          {...homeScrollActivity}
          drawDistance={500}
          // LegendList starts with about list height / estimatedItemSize containers. The default 100 gives
          // fewer than the feed has sections, so scrolling hands containers to other rows and rebuilds
          // whole carousels; a small estimate gives each section its own container.
          estimatedItemSize={30}
          // Every section keeps its container (above), so without clipping all
          // of them stay attached and every scroll frame redraws the whole feed.
          removeClippedSubviews
          // Clipping also detaches the off-screen marker LegendList anchors on, so Android would anchor on
          // the footer instead and open Home at the end of the feed.
          maintainVisibleContentPosition={false}
          ListFooterComponent={musicCustomizeCard}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={contentContainerStyle}
        />
      </EnabledSectionsProvider>
    </Box>
  );
}
