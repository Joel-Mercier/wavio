import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useLocalSearchParams, useRouter } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import Disc3 from "lucide-react-native/icons/disc-3";
import EllipsisVertical from "lucide-react-native/icons/ellipsis-vertical";
import LayoutGrid from "lucide-react-native/icons/layout-grid";
import List from "lucide-react-native/icons/list";
import Tag from "lucide-react-native/icons/tag";
import ThumbsDown from "lucide-react-native/icons/thumbs-down";
import ThumbsUp from "lucide-react-native/icons/thumbs-up";
import { useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useWindowDimensions } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import AlbumListItem from "@/components/albums/AlbumListItem";
import AlbumListItemSkeleton from "@/components/albums/AlbumListItemSkeleton";
import CenteredBottomSheetModal from "@/components/CenteredBottomSheetModal";
import { DetailStickyHeader } from "@/components/DetailScreenHeader";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import FastScroller, {
  STICKY_HEADER_CLEARANCE,
  useFastScroll,
} from "@/components/FastScroller";
import ScreenHeaderGradient from "@/components/ScreenHeaderGradient";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useInfiniteAlbumList2 } from "@/hooks/backend/useLists";
import { useAlbumScreenLayout } from "@/hooks/useAlbumScreenLayout";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useIsGenreUnrecommended } from "@/hooks/useHiddenTracks";
import { useHiddenTracksToast } from "@/hooks/useHiddenTracksToast";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import {
  recommendGenre,
  restoreToQueue,
  unrecommendGenre,
} from "@/services/hiddenTracks";
import type { AlbumID3 } from "@/services/openSubsonic/types";
import { useCurrentMusicFolderIds } from "@/stores/musicFolders";
import { COVER_GRID, gridColumnCount } from "@/utils/grid";
import { loadingData } from "@/utils/loadingData";
import { goBackOrHome } from "@/utils/navigation";

export default function GenreScreen() {
  const { t } = useTranslation();
  const [white, gray200] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-gray-200",
  ]) as string[];
  const router = useRouter();
  const capabilities = useCapabilities();
  const isOnline = useIsOnline();
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const fastScroll = useFastScroll();
  const offsetY = fastScroll.offset;
  const headerStyle = useAnimatedStyle(() => {
    return {
      opacity: interpolate(offsetY.value, [0, 50], [0, 1], Extrapolation.CLAMP),
    };
  });
  const { id } = useLocalSearchParams<{ id: string }>();
  const isGenreUnrecommended = useIsGenreUnrecommended(id);
  const showHiddenToast = useHiddenTracksToast();
  const { width } = useWindowDimensions();
  const { layout, toggle } = useAlbumScreenLayout("genre-albums");
  const gridColumns =
    layout === "grid" ? gridColumnCount(width, COVER_GRID) : 1;
  const musicFolderIds = useCurrentMusicFolderIds();
  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteAlbumList2({
    type: "byGenre",
    genre: id,
    size: 12,
    musicFolderIds,
  });
  const albums = useMemo(
    () => data?.pages.flatMap((page) => page.albumList2?.album ?? []) ?? [],
    [data],
  );
  const handlePresentModalPress = useCallback(() => {
    bottomSheetModalRef.current?.present();
  }, []);
  const handleCreateMixPress = () => {
    bottomSheetModalRef.current?.dismiss();
    router.push({
      pathname: "/mix",
      params: { kind: "genre", id },
    });
  };
  const handleUnrecommendGenrePress = () => {
    bottomSheetModalRef.current?.dismiss();
    const removed = unrecommendGenre(id);
    showHiddenToast(
      t("app.hiddenTracks.genreUnrecommendedMessage", { name: id }),
      () => {
        recommendGenre(id);
        restoreToQueue(removed);
      },
    );
  };
  const handleRecommendGenrePress = () => {
    bottomSheetModalRef.current?.dismiss();
    recommendGenre(id);
    showHiddenToast(
      t("app.hiddenTracks.genreRecommendedMessage", { name: id }),
    );
  };
  const optionsButton = (
    <FadeOutScaleDown
      testID="genre-options-button"
      onPress={handlePresentModalPress}
    >
      <Box className="w-10 h-10 rounded-full bg-black/40 items-center justify-center">
        <EllipsisVertical size={20} color={white} />
      </Box>
    </FadeOutScaleDown>
  );
  return (
    <Box className="h-full">
      <DetailStickyHeader
        title={id}
        style={headerStyle}
        right={
          <HStack className="items-center gap-x-3">
            <FadeOutScaleDown testID="album-layout-toggle" onPress={toggle}>
              <Box className="w-10 h-10 rounded-full bg-black/40 items-center justify-center">
                {layout === "list" ? (
                  <LayoutGrid size={20} color={white} />
                ) : (
                  <List size={20} color={white} />
                )}
              </Box>
            </FadeOutScaleDown>
            {optionsButton}
          </HStack>
        }
      />
      <AnimatedLegendList
        recycleItems
        key={`genre-albums-${layout}-${gridColumns}`}
        {...fastScroll.listProps}
        data={isLoading ? loadingData(12) : albums}
        numColumns={gridColumns}
        extraData={layout}
        renderItem={({ item, index }: { item: AlbumID3; index: number }) =>
          isLoading ? (
            <AlbumListItemSkeleton
              index={index}
              layout={layout === "grid" ? "grid" : "vertical"}
            />
          ) : (
            <AlbumListItem
              album={item}
              index={index}
              layout={layout === "grid" ? "grid" : "vertical"}
            />
          )
        }
        ListHeaderComponent={
          <ScreenHeaderGradient height={192}>
            <Box className="flex-1" style={{ paddingTop: insets.top }}>
              <VStack className="mt-6 px-6 items-start justify-between h-full -mb-12">
                <HStack className="items-center justify-between w-full">
                  <Pressable onPress={() => goBackOrHome(router)}>
                    {({ pressed }) => (
                      <Animated.View
                        className="transition duration-100 w-10 h-10 rounded-full bg-black/40 items-center justify-center"
                        style={{
                          transform: [{ scale: pressed ? 0.95 : 1 }],
                          opacity: pressed ? 0.5 : 1,
                        }}
                      >
                        <ArrowLeft size={24} color={white} />
                      </Animated.View>
                    )}
                  </Pressable>
                  <HStack className="items-center gap-x-3">
                    <FadeOutScaleDown
                      testID="album-layout-toggle"
                      onPress={toggle}
                    >
                      <Box className="w-10 h-10 rounded-full bg-black/40 items-center justify-center">
                        {layout === "list" ? (
                          <LayoutGrid size={20} color={white} />
                        ) : (
                          <List size={20} color={white} />
                        )}
                      </Box>
                    </FadeOutScaleDown>
                    {optionsButton}
                  </HStack>
                </HStack>
                <Heading
                  numberOfLines={2}
                  className="text-white mb-12"
                  size="xl"
                >
                  {id}
                </Heading>
              </VStack>
              {error && <ErrorDisplay error={error} />}
            </Box>
          </ScreenHeaderGradient>
        }
        ListEmptyComponent={<EmptyDisplay />}
        // The hero header is full-bleed; cancel the grid container padding on it
        // with a matching negative margin so only the album cells get inset.
        ListHeaderComponentStyle={
          layout === "grid" ? { marginHorizontal: -16 } : undefined
        }
        contentContainerStyle={{
          paddingBottom: screenBottomPadding,
          paddingHorizontal: layout === "grid" ? 16 : 0,
        }}
        showsVerticalScrollIndicator={false}
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) {
            fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.5}
      />
      <FastScroller
        fastScroll={fastScroll}
        itemCount={isLoading ? 0 : albums.length}
        top={insets.top + STICKY_HEADER_CLEARANCE}
        bottom={screenBottomPadding}
      />
      <CenteredBottomSheetModal
        ref={bottomSheetModalRef}
        backgroundStyle={{
          backgroundColor: "rgb(41, 41, 41)",
        }}
        handleIndicatorStyle={{
          backgroundColor: "#b3b3b3",
        }}
      >
        <BottomSheetScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ alignItems: "center" }}
        >
          <Box className="p-6 w-full mb-12">
            <HStack className="items-center">
              <Box className="w-16 h-16 aspect-square rounded-md bg-primary-800 items-center justify-center">
                <Tag size={24} color={white} />
              </Box>
              <VStack className="ml-4 flex-1">
                <Heading
                  className="text-white font-normal"
                  size="lg"
                  numberOfLines={1}
                >
                  {id}
                </Heading>
              </VStack>
            </HStack>
            <VStack className="mt-6 gap-y-8">
              {capabilities.songLists && (
                <FadeOutScaleDown
                  onPress={handleCreateMixPress}
                  disabled={!isOnline}
                >
                  <HStack className="items-center">
                    <Disc3 size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.mixes.createGenreMix")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {isGenreUnrecommended ? (
                <FadeOutScaleDown
                  testID="genre-recommend-button"
                  onPress={handleRecommendGenrePress}
                >
                  <HStack className="items-center">
                    <ThumbsUp size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.hiddenTracks.recommendGenre")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              ) : (
                <FadeOutScaleDown
                  testID="genre-unrecommend-button"
                  onPress={handleUnrecommendGenrePress}
                >
                  <HStack className="items-center">
                    <ThumbsDown size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.hiddenTracks.unrecommendGenre")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
            </VStack>
          </Box>
        </BottomSheetScrollView>
      </CenteredBottomSheetModal>
    </Box>
  );
}
