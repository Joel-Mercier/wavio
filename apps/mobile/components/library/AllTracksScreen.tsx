import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useForm, useSelector } from "@tanstack/react-form";
import { useLocalSearchParams, useRouter } from "expo-router";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Search from "lucide-react-native/icons/search";
import X from "lucide-react-native/icons/x";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import FastScroller, { useFastScroll } from "@/components/FastScroller";
import PlayPauseButton from "@/components/PlayPauseButton";
import ShuffleToggle from "@/components/ShuffleToggle";
import SortOptionsSheet, {
  useSortFieldLabel,
} from "@/components/SortOptionsSheet";
import TrackListItem from "@/components/tracks/TrackListItem";
import TrackListItemSkeleton from "@/components/tracks/TrackListItemSkeleton";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField, InputIcon, InputSlot } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useInfiniteSongs } from "@/hooks/backend/useLists";
import { useHasPlayableTracks, useOfflineTracks } from "@/hooks/offline";
import { useIsPlaying, usePlayingTrack } from "@/hooks/player";
import { useCapabilities } from "@/hooks/useCapabilities";
import useDebounce from "@/hooks/useDebounce";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { useSongSort } from "@/hooks/useSongSort";
import { useSourceShuffle } from "@/hooks/useSourceShuffle";
import { useTrackListPress } from "@/hooks/useTrackListPress";
import type { Child } from "@/services/openSubsonic/types";
import { playTracks, togglePlayPause } from "@/services/player";
import { createSearchMatcher, toSearchHaystack } from "@/services/searchText";
import {
  orderedLibraryWindow,
  randomLibraryWindow,
} from "@/services/shuffleLibrary";
import useApp from "@/stores/app";
import { everyTrackHidden } from "@/stores/hiddenTracks";
import { useCurrentMusicFolderIds } from "@/stores/musicFolders";
import useQueue, { MAX_QUEUE_TRACKS, type QueueSource } from "@/stores/queue";
import { childToTrack } from "@/utils/childToTrack";
import { loadingData } from "@/utils/loadingData";
import { goBackOrHome } from "@/utils/navigation";
import { randomSeed, sampleWithSeed } from "@/utils/shuffle";
import {
  DEFAULT_SONG_SORT,
  downloadedSongSortFields,
  OFFLINE_SONG_SORT_FIELDS,
  SONG_SORT_SPECS,
  type SongSortType,
} from "@/utils/songSort";
import {
  availableSortFields,
  effectiveSort,
  parseSortType,
  sortItems,
} from "@/utils/sort";

const PAGE_SIZE = 50;
// Enough rows to fill a tall screen, like the other full-screen track lists.
const SKELETON_DATA = loadingData(16);

export default function AllTracksScreen() {
  const [white, primary50, emerald500] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-primary-50",
    "--color-emerald-500",
  ]) as string[];
  const { t } = useTranslation();
  const router = useRouter();
  const { downloaded } = useLocalSearchParams<{ downloaded?: string }>();
  const downloadsOnly = downloaded === "1";
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const musicFolderIds = useCurrentMusicFolderIds();
  const { showErrorToast } = useSettingsToast();
  const form = useForm({ defaultValues: { query: "" } });
  const query = useSelector(form.store, (state) => state.values.query);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const debounce = useDebounce(150);
  const fastScroll = useFastScroll();

  useEffect(() => {
    debounce(() => setDebouncedQuery(query));
  }, [query, debounce]);

  const isSearching = debouncedQuery.length > 0;

  // This list is paginated, so — unlike every other sorted list in the app — it
  // can't be ordered client-side: only the fetched pages are in memory. The
  // order goes into the backend call instead, which is why not every backend
  // offers one (see utils/songSort.ts).
  const sort = useApp((store) => store.allTracksSort);
  const setAllTracksSort = useApp((store) => store.setAllTracksSort);
  const bottomSheetSortModalRef = useRef<BottomSheetModal>(null);
  const sortFieldLabel = useSortFieldLabel();
  // Falls back to the backend's own order when the saved field isn't offerable
  // here, without overwriting the preference.
  const {
    sortFields: serverSortFields,
    activeSort: serverSort,
    sortParam: browseSortParam,
  } = useSongSort();
  // Searching, the order is the backend's search order on every backend (see
  // the getSongs implementations), so the control is hidden rather than lying.
  const sortParam = isSearching ? undefined : browseSortParam;

  const {
    data,
    isLoading: isLoadingServer,
    error: serverError,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteSongs(
    { query: debouncedQuery, size: PAGE_SIZE, sort: sortParam, musicFolderIds },
    { enabled: !downloadsOnly },
  );
  const serverSongs = useMemo(
    () => data?.pages.flatMap((page) => page.songs?.song ?? []) ?? [],
    [data],
  );

  // Offline the paginated browse has no data (infinite queries aren't
  // persisted) and the server query is paused — fall back to the downloaded
  // tracks, filtered client-side while searching.
  const isOnline = useIsOnline();
  const capabilities = useCapabilities();
  const offlineTracks = useOfflineTracks(downloadsOnly || !isOnline);
  const showDownloads = downloadsOnly || (!isOnline && offlineTracks != null);
  // Downloads sit in one array, so there the same fields sort client-side,
  // minus the ones a downloaded track carries no data for. The fallback offers
  // them on the same backends as online; the downloads view on every backend.
  const offlineSortFields = useMemo(
    () =>
      availableSortFields(
        offlineTracks ?? [],
        SONG_SORT_SPECS,
        downloadsOnly
          ? downloadedSongSortFields(capabilities)
          : serverSortFields.filter((field) =>
              OFFLINE_SONG_SORT_FIELDS.includes(field),
            ),
      ),
    [offlineTracks, downloadsOnly, capabilities, serverSortFields],
  );
  const offlineSort = effectiveSort(
    sort,
    offlineSortFields,
    DEFAULT_SONG_SORT,
  ) as SongSortType;
  const offlineTrackHaystacks = useMemo(
    () =>
      (offlineTracks ?? []).map((track) => ({
        track,
        haystack: toSearchHaystack([track.title, track.artist, track.album]),
      })),
    [offlineTracks],
  );
  const songs = useMemo(() => {
    if (!showDownloads) return serverSongs;
    if (!offlineTracks) return [];
    if (isSearching) {
      // A plain substring filter rather than a fuzzy index: offline this list is
      // the whole synced library, and building an index over it would run on
      // the JS thread (same trade-off as the albums browse). The haystacks are
      // normalised once per list above so a keystroke only pays for the match.
      const matches = createSearchMatcher(debouncedQuery);
      if (!matches) return offlineTracks;
      return offlineTrackHaystacks
        .filter(({ haystack }) => matches(haystack))
        .map(({ track }) => track);
    }
    return sortItems(offlineTracks, offlineSort, SONG_SORT_SPECS);
  }, [
    showDownloads,
    serverSongs,
    offlineTracks,
    offlineTrackHaystacks,
    isSearching,
    debouncedQuery,
    offlineSort,
  ]);
  const sortFields = showDownloads ? offlineSortFields : serverSortFields;
  const activeSort = showDownloads ? offlineSort : serverSort;
  const activeSortField = parseSortType(activeSort).field;

  // Editing the query — or the sort — swaps the result set; without this the
  // list keeps its old offset and hides the new top rows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: debouncedQuery and activeSort are triggers: a new result set resets the list to the top
  useEffect(() => {
    fastScroll.getList()?.scrollToOffset({ offset: 0, animated: false });
  }, [debouncedQuery, activeSort, fastScroll.getList]);

  const isLoading = isLoadingServer && !showDownloads;
  // A stale error from a previous online attempt must not block the offline
  // fallback list.
  const error = showDownloads ? null : serverError;

  const heading = downloadsOnly
    ? t("app.library.downloadedTracks")
    : t("app.library.allTracks");
  const sourceId = downloadsOnly ? "downloads" : undefined;
  const source = useMemo<QueueSource>(
    () => ({ type: "allTracks", id: sourceId, name: heading }),
    [heading, sourceId],
  );
  const handleTrackPress = useTrackListPress(songs, source);
  const isPlaying = useIsPlaying();
  const playingTrack = usePlayingTrack();
  // Membership in the list (the convention elsewhere) can't tell this screen
  // apart from any other: the list *is* the whole library, so every playing
  // track is in it. The queue's own source is the exact test.
  const isAllTracksSource = useQueue(
    (store) =>
      store.source?.type === "allTracks" && store.source.id === sourceId,
  );
  const isPlayingFromList = !!playingTrack && isAllTracksSource;
  const hasPlayableTracks = useHasPlayableTracks(songs);
  const { active: shuffle, toggle: handleShufflePress } =
    useSourceShuffle(source);
  const [preparing, setPreparing] = useState(false);

  const buildOrderedWindow = () =>
    orderedLibraryWindow({ sort: sortParam, musicFolderIds });
  const buildRandomWindow = () => randomLibraryWindow({ musicFolderIds });
  // The queue keeps MAX_QUEUE_TRACKS neighbours of the lead track, so a longer
  // list is drawn from first or the shuffle never leaves that stretch. The draw
  // keeps the list's order, which is what turning shuffle off goes back to.
  const buildShownWindow = () => {
    if (!shuffle || songs.length <= MAX_QUEUE_TRACKS) return songs;
    const drawn = new Set(
      sampleWithSeed(songs, MAX_QUEUE_TRACKS, randomSeed()),
    );
    return songs.filter((song) => drawn.has(song));
  };

  const handlePlayPress = async () => {
    if (isPlayingFromList) {
      togglePlayPause();
      return;
    }
    if (preparing) return;
    setPreparing(true);
    try {
      // Searching, the visible results *are* the list — playing something else
      // would ignore what the user just typed.
      let tracks =
        isSearching || showDownloads
          ? buildShownWindow()
          : shuffle
            ? await buildRandomWindow()
            : await buildOrderedWindow();
      // A server that doesn't serve getRandomSongs leaves the shuffle window
      // empty (buildRandomWindow swallows the rejection so this stays reachable).
      // The random draw only widens the pool past the first
      // MAX_QUEUE_TRACKS in server order — playNow still shuffles the queue and
      // playTracks still picks a random lead — so falling back to the ordered
      // window costs reach, not shuffling.
      if (tracks.length === 0 && shuffle && !isSearching && !showDownloads) {
        tracks = await buildOrderedWindow();
      }
      // Whatever the reason, an empty window has to say so: silently returning
      // here is what hid #169 for as long as it did.
      if (tracks.length === 0) {
        showErrorToast(t("app.home.playErrorMessage"));
        return;
      }
      // Offline none of these may be downloaded, in which case playTracks
      // leaves the queue alone rather than stranding the player.
      const queueTracks = tracks.map(childToTrack);
      if (
        !playTracks(queueTracks, 0, { shuffleFromRandom: true, source }) &&
        !everyTrackHidden(queueTracks)
      ) {
        showErrorToast(t("app.home.playErrorMessage"));
      }
    } catch {
      showErrorToast(t("app.home.playErrorMessage"));
    } finally {
      setPreparing(false);
    }
  };

  const handleSearchClearPress = () => {
    form.setFieldValue("query", "");
  };

  const handlePresentSortModalPress = () => {
    bottomSheetSortModalRef.current?.present();
  };

  // "Default" is the backend's own order — there is no reverse of it to flip
  // to, so re-tapping the row keeps it ascending instead of silently doing
  // nothing (offline it would reverse the array, which is a different list).
  const handleSortSelect = (next: SongSortType) => {
    setAllTracksSort(
      parseSortType(next).field === "default" ? DEFAULT_SONG_SORT : next,
    );
  };

  const showSortControl = sortFields.length > 0 && !isSearching;

  return (
    <Box className="h-full flex-1">
      <Box
        className="bg-primary-600 px-6 py-6 mb-6"
        style={{ paddingTop: insets.top + 24 }}
      >
        <HStack className="items-center mb-4">
          <FadeOutScaleDown
            className="mr-4"
            onPress={() => goBackOrHome(router)}
          >
            <ArrowLeft size={24} color={white} />
          </FadeOutScaleDown>
          <Heading className="text-white flex-1" size="xl">
            {heading}
          </Heading>
        </HStack>
        <form.Field name="query">
          {(field) => (
            <Input className="border-0">
              <InputSlot className="pl-3">
                <InputIcon as={Search} />
              </InputSlot>
              <InputField
                disableFullscreenUI
                className="text-white text-lg"
                placeholder={t("app.library.search.inputPlaceholder")}
                placeholderTextColor={primary50}
                type="text"
                value={field.state.value}
                onChangeText={field.handleChange}
                onBlur={field.handleBlur}
                enterKeyHint="search"
              />
              {query ? (
                <InputSlot className="pr-3" onPress={handleSearchClearPress}>
                  <InputIcon as={X} />
                </InputSlot>
              ) : null}
            </Input>
          )}
        </form.Field>
      </Box>
      <Box className="flex-1">
        <AnimatedLegendList
          recycleItems
          {...fastScroll.listProps}
          data={isLoading ? SKELETON_DATA : songs}
          keyExtractor={(item, index) =>
            isLoading ? `skeleton-${index}` : (item as Child).id
          }
          renderItem={({ item, index }: { item: Child; index: number }) =>
            isLoading ? (
              <TrackListItemSkeleton index={index} className="px-6" />
            ) : (
              <TrackListItem
                track={item}
                index={index}
                onPress={handleTrackPress}
                showCoverArt
                className="px-6"
              />
            )
          }
          ListHeaderComponent={
            <VStack className="px-6">
              <HStack className="items-center justify-between mb-4 gap-x-4">
                {showSortControl ? (
                  <FadeOutScaleDown onPress={handlePresentSortModalPress}>
                    <HStack className="items-center gap-x-2">
                      {activeSort.endsWith("Desc") ? (
                        <ArrowDown size={16} color={white} />
                      ) : (
                        <ArrowUp size={16} color={white} />
                      )}
                      <Text className="text-white font-bold">
                        {sortFieldLabel(activeSortField)}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                ) : (
                  <Box />
                )}
                <HStack className="items-center gap-x-4">
                  <ShuffleToggle
                    active={shuffle}
                    onPress={handleShufflePress}
                  />
                  <PlayPauseButton
                    isPlaying={isPlayingFromList && isPlaying}
                    onPress={handlePlayPress}
                    size={48}
                    iconSize={24}
                    color={white}
                    className="bg-emerald-500"
                    disabled={
                      preparing || (!isPlayingFromList && !hasPlayableTracks)
                    }
                  />
                </HStack>
              </HStack>
              {error && <ErrorDisplay error={error as Error} />}
            </VStack>
          }
          ListEmptyComponent={() => (isLoading ? null : <EmptyDisplay />)}
          ListFooterComponent={
            !showDownloads && isFetchingNextPage ? (
              <Box className="py-6">
                <ActivityIndicator color={emerald500} />
              </Box>
            ) : null
          }
          contentContainerStyle={{ paddingBottom: screenBottomPadding }}
          showsVerticalScrollIndicator={false}
          onEndReached={() => {
            if (!showDownloads && hasNextPage && !isFetchingNextPage) {
              fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.5}
        />
        <FastScroller
          fastScroll={fastScroll}
          itemCount={isLoading ? 0 : songs.length}
          top={8}
          bottom={screenBottomPadding}
        />
      </Box>
      <SortOptionsSheet
        ref={bottomSheetSortModalRef}
        fields={sortFields}
        sort={activeSort}
        onSelect={handleSortSelect}
      />
    </Box>
  );
}
