import { LegendList } from "@legendapp/list/react-native";
import { useForm, useSelector } from "@tanstack/react-form";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { FuseResult } from "fuse.js";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import X from "lucide-react-native/icons/x";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { KeyboardController } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import TrackListItem from "@/components/tracks/TrackListItem";
import TrackListItemSkeleton from "@/components/tracks/TrackListItemSkeleton";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Input, InputField, InputIcon, InputSlot } from "@/components/ui/input";
import { usePlaylist } from "@/hooks/backend/usePlaylists";
import { useSmartPlaylist } from "@/hooks/navidrome/useSmartPlaylists";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useRemoveFromPlaylist } from "@/hooks/useRemoveFromPlaylist";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useTrackListPress } from "@/hooks/useTrackListPress";
import { useTrackSort } from "@/hooks/useTrackSort";
import type { Child } from "@/services/openSubsonic/types";
import { createSearchIndex } from "@/services/searchIndex";
import usePlaylists from "@/stores/playlists";
import { loadingData } from "@/utils/loadingData";
import { goBackOrHome } from "@/utils/navigation";
import { playlistEditing } from "@/utils/playlistEditing";
import { playlistTracks } from "@/utils/playlistOrder";

export default function PlaylistDetailSearch() {
  const [primary50] = Uniwind.getCSSVariable([
    "--color-primary-50",
  ]) as string[];
  const { id } = useLocalSearchParams<{
    id: string;
  }>();
  const playlistSorts = usePlaylists((store) => store.playlistSorts);
  const sort = playlistSorts[id] ?? "addedAtAsc";
  const getPlaylistTrackOrder = usePlaylists(
    (store) => store.getPlaylistTrackOrder,
  );
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const { data: playlistData, isLoading, error } = usePlaylist(id);
  const { activeSort } = useTrackSort(playlistData?.playlist?.entry, sort);
  const isPlaylistDeleted = usePlaylists(
    (store) => !!store.deletedPlaylists[id],
  );
  const capabilities = useCapabilities();
  const { data: ndPlaylist } = useSmartPlaylist(
    capabilities.smartPlaylists && !isPlaylistDeleted ? id : null,
  );
  const { editTracks: tracksEditable } = playlistEditing(
    playlistData?.playlist,
    !!ndPlaylist?.rules,
  );
  const form = useForm({
    defaultValues: {
      query: "",
    },
  });
  const query = useSelector(form.store, (state) => state.values.query);
  const handleSearchClearPress = () => {
    form.setFieldValue("query", "");
  };

  const data = useMemo(() => {
    if (!playlistData?.playlist?.entry) {
      return null;
    }
    // Same ordering as the detail screen, so the search results keep the sort
    // the user picked there.
    const newData = playlistTracks(
      playlistData.playlist.entry,
      getPlaylistTrackOrder(id),
      activeSort,
    );

    if (query.length === 0) {
      const result = newData.map((item, refIndex) => ({
        item,
        refIndex,
        matches: [],
        score: 0,
      }));
      return result;
    }

    return createSearchIndex(newData, ["title"]).search(query);
  }, [playlistData, activeSort, query, id, getPlaylistTrackOrder]);

  const trackList = useMemo(() => data?.map((r) => r.item), [data]);
  const playTrack = useTrackListPress(trackList);
  // Picking a result ends the search, so drop the keyboard: while the IME is up
  // it swallows the Android back press and the screen looks stuck.
  const handleTrackPress = useCallback(
    (index: number, track: Child) => {
      KeyboardController.dismiss();
      playTrack(index, track);
    },
    [playTrack],
  );
  const removeFromPlaylist = useRemoveFromPlaylist(
    id,
    playlistData?.playlist?.entry,
  );
  const handleRemoveFromPlaylist = useCallback(
    (displayIndex: string) =>
      removeFromPlaylist(trackList?.[Number(displayIndex)]),
    [trackList, removeFromPlaylist],
  );

  return (
    <Box className="h-full">
      <Box className="bg-primary-600 px-6 py-6">
        <Box style={{ paddingTop: insets.top }}>
          <HStack className="items-center">
            <FadeOutScaleDown
              className="mr-4"
              onPress={() => goBackOrHome(router)}
            >
              <ArrowLeft size={24} color="white" />
            </FadeOutScaleDown>
            <form.Field name="query">
              {(field) => (
                <Input className="flex-1 border-0">
                  <InputField
                    disableFullscreenUI
                    className="text-white text-xl"
                    placeholder={t("app.playlists.searchPlaceholder")}
                    placeholderTextColor={primary50}
                    type="text"
                    value={field.state.value}
                    onChangeText={field.handleChange}
                    onBlur={field.handleBlur}
                    enterKeyHint="search"
                    autoFocus
                  />
                  <InputSlot className="pr-3" onPress={handleSearchClearPress}>
                    <InputIcon as={X} size="xl" />
                  </InputSlot>
                </Input>
              )}
            </form.Field>
          </HStack>
        </Box>
      </Box>
      <LegendList
        recycleItems
        data={isLoading ? loadingData(6) : (data ?? [])}
        keyExtractor={(item, index) =>
          isLoading ? `skeleton-${index}` : `${item.item.id}-${index}`
        }
        renderItem={({
          item,
          index,
        }: {
          item: FuseResult<Child>;
          index: number;
        }) => (
          <Box className="px-6">
            {isLoading ? (
              <TrackListItemSkeleton index={index} />
            ) : (
              <TrackListItem
                track={item.item}
                index={index}
                onPress={handleTrackPress}
                handleRemoveFromPlaylist={
                  tracksEditable ? handleRemoveFromPlaylist : undefined
                }
              />
            )}
          </Box>
        )}
        ListEmptyComponent={<EmptyDisplay />}
        ListHeaderComponent={error && <ErrorDisplay error={error} />}
        contentContainerStyle={{
          paddingBottom: screenBottomPadding,
        }}
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />
    </Box>
  );
}
