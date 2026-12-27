import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import type { LegendListRef } from "@legendapp/list/react-native";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useQueryClient } from "@tanstack/react-query";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { Uniwind } from "uniwind";
import {
  DetailHero,
  DetailStickyHeader,
} from "@/components/DetailScreenHeader";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import SortOptionsSheet, {
  useSortFieldLabel,
} from "@/components/SortOptionsSheet";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { useIsPlaying } from "@/hooks/player";
import { useKeepListInBounds } from "@/hooks/useKeepListInBounds";
import { usePlaylistFolderOptions } from "@/hooks/usePlaylistFolderOptions";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import { useSourceShuffle } from "@/hooks/useSourceShuffle";
import { useYourPlaylists } from "@/hooks/useYourPlaylists";
import { getPlaylist } from "@/services/backend/playlists";
import type { Playlist } from "@/services/openSubsonic/types";
import { playTracks, togglePlayPause } from "@/services/player";
import useApp from "@/stores/app";
import { everyTrackHidden } from "@/stores/hiddenTracks";
import useQueue, { MAX_QUEUE_TRACKS, type QueueSource } from "@/stores/queue";
import { childToTrack } from "@/utils/childToTrack";
import { loadingData } from "@/utils/loadingData";
import { mapWithConcurrency } from "@/utils/mapWithConcurrency";
import { playlistFolderPlacements } from "@/utils/playlistFolders";
import { randomSeed } from "@/utils/shuffle";
import { parseSortType } from "@/utils/sort";
import {
  YOUR_PLAYLISTS_LOCKED_DIRECTIONS,
  type YourPlaylistsSort,
} from "@/utils/yourPlaylistsSort";
import EmptyDisplay from "../EmptyDisplay";
import ErrorDisplay from "../ErrorDisplay";
import PlayPauseButton from "../PlayPauseButton";
import ShuffleToggle from "../ShuffleToggle";
import { HStack } from "../ui/hstack";
import { VStack } from "../ui/vstack";
import PlaylistListItem from "./PlaylistListItem";
import PlaylistListItemSkeleton from "./PlaylistListItemSkeleton";

const SOURCE_ID = "home-playlists";

export default function YourPlaylistsDetail() {
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const { t } = useTranslation();
  const { showErrorToast } = useSettingsToast();
  const screenBottomPadding = useScreenBottomPadding();
  const listRef = useRef<LegendListRef>(null);
  useKeepListInBounds(listRef);
  const queryClient = useQueryClient();
  const [seed, setSeed] = useState(() => Date.now());
  const offsetY = useSharedValue(0);
  const headerStyle = useAnimatedStyle(() => ({
    opacity: interpolate(offsetY.value, [0, 50], [0, 1], Extrapolation.CLAMP),
  }));
  const scrollHandler = useAnimatedScrollHandler((event) => {
    offsetY.value = event.contentOffset.y;
  });
  const { playlists, sortFields, activeSort, isLoading, error } =
    useYourPlaylists(seed);
  const setSort = useApp((store) => store.setYourPlaylistsSort);
  const sortFieldLabel = useSortFieldLabel();
  const sortSheetRef = useRef<BottomSheetModal>(null);
  const { field: activeSortField, direction: activeSortDirection } =
    parseSortType(activeSort);
  const handleSortSelect = (next: YourPlaylistsSort) => {
    if (parseSortType(next).field === "random") setSeed(randomSeed());
    setSort(next);
  };
  const folderOptions = usePlaylistFolderOptions();
  const placements = useMemo(
    () => playlistFolderPlacements(playlists, folderOptions),
    [playlists, folderOptions],
  );
  const heading = t("app.home.yourPlaylists");
  const source = useMemo<QueueSource>(
    () => ({ type: "playlistList", name: heading, id: SOURCE_ID }),
    [heading],
  );
  const queueSource = useQueue((store) => store.source);
  const isActiveSource =
    queueSource?.type === "playlistList" && queueSource.id === SOURCE_ID;
  const isPlaying = useIsPlaying();
  const { active: shuffle, toggle: handleShufflePress } =
    useSourceShuffle(source);
  const [preparing, setPreparing] = useState(false);
  const canPlay = !preparing && playlists.length > 0;

  // Fetch playlists in concurrency-limited batches, stopping once the queue
  // cap is covered — the store would drop the excess anyway, so fetching every
  // remaining playlist would be wasted requests.
  const buildTracks = async () => {
    const tracks: ReturnType<typeof childToTrack>[] = [];
    for (
      let i = 0;
      i < playlists.length && tracks.length < MAX_QUEUE_TRACKS;
      i += 4
    ) {
      const results = await mapWithConcurrency(
        playlists.slice(i, i + 4),
        4,
        (playlist) =>
          queryClient.fetchQuery({
            queryKey: ["playlist", playlist.id],
            queryFn: () => getPlaylist(playlist.id),
          }),
      );
      tracks.push(
        ...results
          .flatMap((result) => result?.playlist?.entry ?? [])
          .map(childToTrack),
      );
    }
    return tracks;
  };

  const handlePlayPress = async () => {
    if (isActiveSource) {
      togglePlayPause();
      return;
    }
    if (!canPlay) return;
    setPreparing(true);
    try {
      const tracks = await buildTracks();
      if (tracks.length === 0) return;
      // Offline none of these may be downloaded, in which case playTracks
      // leaves the queue alone rather than stranding the player.
      if (
        !playTracks(tracks, 0, { shuffleFromRandom: true, source }) &&
        !everyTrackHidden(tracks)
      ) {
        showErrorToast(t("app.home.playErrorMessage"));
      }
    } catch {
      showErrorToast(t("app.home.playErrorMessage"));
    } finally {
      setPreparing(false);
    }
  };

  return (
    <Box className="h-full">
      <DetailStickyHeader title={heading} style={headerStyle} />
      <AnimatedLegendList
        recycleItems
        ref={listRef}
        onScroll={scrollHandler}
        data={isLoading ? loadingData(12) : playlists}
        renderItem={({ item, index }: { item: Playlist; index: number }) =>
          isLoading ? (
            <PlaylistListItemSkeleton index={index} />
          ) : (
            <Box className="bg-black">
              <PlaylistListItem
                playlist={item}
                index={index}
                layout="vertical"
                folder={placements.get(item.id)}
              />
            </Box>
          )
        }
        ListHeaderComponent={
          <>
            <DetailHero title={heading} />
            <VStack className="px-6">
              <HStack className="items-center justify-between mb-4">
                <FadeOutScaleDown
                  onPress={() => sortSheetRef.current?.present()}
                >
                  <HStack className="items-center gap-x-2">
                    {activeSortField !== "random" &&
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
                <HStack className="items-center gap-x-4">
                  <ShuffleToggle
                    active={shuffle}
                    onPress={handleShufflePress}
                  />
                  <PlayPauseButton
                    isPlaying={isActiveSource && isPlaying}
                    onPress={handlePlayPress}
                    size={48}
                    iconSize={24}
                    color={white}
                    className="bg-emerald-500"
                  />
                </HStack>
              </HStack>
              {error && <ErrorDisplay error={error} />}
            </VStack>
          </>
        }
        ListEmptyComponent={isLoading ? null : <EmptyDisplay />}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingBottom: screenBottomPadding,
        }}
        showsVerticalScrollIndicator={false}
      />
      <SortOptionsSheet
        ref={sortSheetRef}
        fields={sortFields}
        sort={activeSort}
        onSelect={handleSortSelect}
        lockedDirections={YOUR_PLAYLISTS_LOCKED_DIRECTIONS}
      />
    </Box>
  );
}
