import { LegendList } from "@legendapp/list/react-native";
import { useRouter } from "expo-router";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import AudioLines from "lucide-react-native/icons/audio-lines";
import Disc3 from "lucide-react-native/icons/disc-3";
import Tag from "lucide-react-native/icons/tag";
import User from "lucide-react-native/icons/user";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import ConfirmActionDialog from "@/components/settings/ConfirmActionDialog";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useHiddenTracksToast } from "@/hooks/useHiddenTracksToast";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import {
  allowArtist,
  recommendAlbum,
  recommendArtist,
  recommendCause,
  recommendTrack,
  unhideTrack,
} from "@/services/hiddenTracks";
import useApp from "@/stores/app";
import useHiddenTracks, {
  type HiddenArtistEntry,
  type HiddenTrackEntry,
  type UnrecommendedAlbumEntry,
  type UnrecommendedGenreEntry,
} from "@/stores/hiddenTracks";
import { ARTWORK_THUMB_SIZE, artworkUrl } from "@/utils/artwork";
import { goBackOrHome } from "@/utils/navigation";
import { cn } from "@/utils/tailwind";

type List = "hidden" | "unrecommended";

type Row =
  | { kind: "header"; key: string; label: string }
  | {
      kind: "track";
      list: List;
      key: string;
      id: string;
      entry: HiddenTrackEntry;
    }
  | {
      kind: "artist";
      list: List;
      key: string;
      id: string;
      entry: HiddenArtistEntry;
    }
  | {
      kind: "album";
      list: "unrecommended";
      key: string;
      id: string;
      entry: UnrecommendedAlbumEntry;
    }
  | {
      kind: "genre";
      list: "unrecommended";
      key: string;
      id: string;
      entry: UnrecommendedGenreEntry;
    };

const newestFirst = <T extends { hiddenAt: number }>(
  record: Record<string, T>,
): [string, T][] =>
  Object.entries(record).sort(([, a], [, b]) => b.hiddenAt - a.hiddenAt);

export default function HiddenTracksDetail() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const isWideLayout = useApp((s) => s.isWideLayout);
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  const tracks = useHiddenTracks((state) => state.tracks);
  const artists = useHiddenTracks((state) => state.artists);
  const unrecommendedTracks = useHiddenTracks(
    (state) => state.unrecommendedTracks,
  );
  const unrecommendedArtists = useHiddenTracks(
    (state) => state.unrecommendedArtists,
  );
  const unrecommendedAlbums = useHiddenTracks(
    (state) => state.unrecommendedAlbums,
  );
  const unrecommendedGenres = useHiddenTracks(
    (state) => state.unrecommendedGenres,
  );
  const showToast = useHiddenTracksToast();
  const [showClearAll, setShowClearAll] = useState(false);

  const rows = useMemo<Row[]>(() => {
    const next: Row[] = [];
    const artistRows = newestFirst(artists);
    const trackRows = newestFirst(tracks);
    if (artistRows.length > 0) {
      next.push({
        kind: "header",
        key: "header:artists",
        label: t("app.hiddenTracks.blockedArtistsHeading", {
          count: artistRows.length,
        }),
      });
      for (const [id, entry] of artistRows) {
        next.push({
          kind: "artist",
          list: "hidden",
          key: `artist:${id}`,
          id,
          entry,
        });
      }
    }
    if (trackRows.length > 0) {
      next.push({
        kind: "header",
        key: "header:tracks",
        label: t("app.hiddenTracks.hiddenTracksHeading", {
          count: trackRows.length,
        }),
      });
      for (const [id, entry] of trackRows) {
        next.push({
          kind: "track",
          list: "hidden",
          key: `track:${id}`,
          id,
          entry,
        });
      }
    }
    const unrecommendedArtistRows = newestFirst(unrecommendedArtists);
    if (unrecommendedArtistRows.length > 0) {
      next.push({
        kind: "header",
        key: "header:unrecommendedArtists",
        label: t("app.hiddenTracks.unrecommendedArtistsHeading", {
          count: unrecommendedArtistRows.length,
        }),
      });
      for (const [id, entry] of unrecommendedArtistRows) {
        next.push({
          kind: "artist",
          list: "unrecommended",
          key: `unrecommendedArtist:${id}`,
          id,
          entry,
        });
      }
    }
    const unrecommendedAlbumRows = newestFirst(unrecommendedAlbums);
    if (unrecommendedAlbumRows.length > 0) {
      next.push({
        kind: "header",
        key: "header:unrecommendedAlbums",
        label: t("app.hiddenTracks.unrecommendedAlbumsHeading", {
          count: unrecommendedAlbumRows.length,
        }),
      });
      for (const [id, entry] of unrecommendedAlbumRows) {
        next.push({
          kind: "album",
          list: "unrecommended",
          key: `unrecommendedAlbum:${id}`,
          id,
          entry,
        });
      }
    }
    const unrecommendedGenreRows = newestFirst(unrecommendedGenres);
    if (unrecommendedGenreRows.length > 0) {
      next.push({
        kind: "header",
        key: "header:unrecommendedGenres",
        label: t("app.hiddenTracks.unrecommendedGenresHeading", {
          count: unrecommendedGenreRows.length,
        }),
      });
      for (const [id, entry] of unrecommendedGenreRows) {
        next.push({
          kind: "genre",
          list: "unrecommended",
          key: `unrecommendedGenre:${id}`,
          id,
          entry,
        });
      }
    }
    const unrecommendedTrackRows = newestFirst(unrecommendedTracks);
    if (unrecommendedTrackRows.length > 0) {
      next.push({
        kind: "header",
        key: "header:unrecommendedTracks",
        label: t("app.hiddenTracks.unrecommendedTracksHeading", {
          count: unrecommendedTrackRows.length,
        }),
      });
      for (const [id, entry] of unrecommendedTrackRows) {
        next.push({
          kind: "track",
          list: "unrecommended",
          key: `unrecommendedTrack:${id}`,
          id,
          entry,
        });
      }
    }
    return next;
  }, [
    tracks,
    artists,
    unrecommendedTracks,
    unrecommendedArtists,
    unrecommendedAlbums,
    unrecommendedGenres,
    t,
  ]);

  const handleUnhideTrack = (id: string, entry: HiddenTrackEntry) => {
    unhideTrack(id);
    showToast(
      t("app.hiddenTracks.trackUnhiddenMessage", {
        title: entry.title || t("app.shared.unknown"),
      }),
    );
  };

  const handleAllowArtist = (id: string, entry: HiddenArtistEntry) => {
    allowArtist(id);
    showToast(
      t("app.hiddenTracks.artistAllowedMessage", {
        name: entry.name || t("app.shared.unknownArtist"),
      }),
    );
  };

  const handleRecommendTrack = (id: string, entry: HiddenTrackEntry) => {
    recommendTrack(id);
    showToast(
      t("app.hiddenTracks.trackRecommendedMessage", {
        title: entry.title || t("app.shared.unknown"),
      }),
    );
  };

  const handleRecommendArtist = (id: string, entry: HiddenArtistEntry) => {
    recommendArtist(id);
    showToast(
      t("app.hiddenTracks.artistRecommendedMessage", {
        name: entry.name || t("app.shared.unknownArtist"),
      }),
    );
  };

  const handleRestore = (item: Exclude<Row, { kind: "header" }>) => {
    if (item.kind === "album") {
      recommendAlbum(item.id);
      showToast(
        t("app.hiddenTracks.albumRecommendedMessage", {
          name: item.entry.name || t("app.shared.unknownAlbum"),
        }),
      );
      return;
    }
    if (item.kind === "genre") {
      recommendCause({ kind: "genre", key: item.id });
      showToast(
        t("app.hiddenTracks.genreRecommendedMessage", {
          name: item.entry.name,
        }),
      );
      return;
    }
    if (item.kind === "artist") {
      if (item.list === "hidden") handleAllowArtist(item.id, item.entry);
      else handleRecommendArtist(item.id, item.entry);
    } else if (item.list === "hidden") {
      handleUnhideTrack(item.id, item.entry);
    } else {
      handleRecommendTrack(item.id, item.entry);
    }
  };

  const restoreLabel = (item: Exclude<Row, { kind: "header" }>) => {
    if (item.list === "unrecommended") return t("app.hiddenTracks.recommend");
    return item.kind === "artist"
      ? t("app.hiddenTracks.allow")
      : t("app.hiddenTracks.unhide");
  };

  const rowTitle = (item: Exclude<Row, { kind: "header" }>) => {
    if (item.kind === "artist") {
      return item.entry.name || t("app.shared.unknownArtist");
    }
    if (item.kind === "album") {
      return item.entry.name || t("app.shared.unknownAlbum");
    }
    if (item.kind === "genre") return item.entry.name;
    return item.entry.title || t("app.shared.unknown");
  };

  const handleClearAll = () => {
    setShowClearAll(false);
    useHiddenTracks.getState().clearAll();
    showToast(t("app.hiddenTracks.clearAllSuccessMessage"));
  };

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === "header") {
      return (
        <Heading size="sm" className="text-gray-300 mt-4 mb-3">
          {item.label}
        </Heading>
      );
    }
    const isArtist = item.kind === "artist";
    const fallbackIcon =
      item.kind === "artist" ? (
        <User size={24} color={white} />
      ) : item.kind === "album" ? (
        <Disc3 size={24} color={white} />
      ) : item.kind === "genre" ? (
        <Tag size={24} color={white} />
      ) : (
        <AudioLines size={24} color={white} />
      );
    const coverArt = item.kind === "genre" ? undefined : item.entry.coverArt;
    return (
      <HStack
        testID={`${item.list}-${item.kind}-row`}
        className="items-center gap-x-4 py-2"
      >
        <ImageWithFallback
          source={
            coverArt
              ? { uri: artworkUrl(coverArt, ARTWORK_THUMB_SIZE) }
              : undefined
          }
          className={cn("w-12 h-12 aspect-square", {
            "rounded-full": isArtist,
            "rounded-md": !isArtist,
          })}
          alt={isArtist ? "Artist cover" : "Track cover"}
          fallback={
            <Box
              className={cn(
                "w-12 h-12 bg-primary-600 items-center justify-center",
                { "rounded-full": isArtist, "rounded-md": !isArtist },
              )}
            >
              {fallbackIcon}
            </Box>
          }
        />
        <VStack className="flex-1">
          <Heading
            className="text-white font-normal"
            size="sm"
            numberOfLines={1}
          >
            {rowTitle(item)}
          </Heading>
          {(item.kind === "track" || item.kind === "album") && (
            <Text className="text-primary-100" size="sm" numberOfLines={1}>
              {item.entry.artist || t("app.shared.unknownArtist")}
            </Text>
          )}
        </VStack>
        <FadeOutScaleDown
          testID={`${item.list}-${item.kind}-restore-button`}
          onPress={() => handleRestore(item)}
          className="py-2 px-4 rounded-full border border-white"
        >
          <Text className="text-white font-bold">{restoreLabel(item)}</Text>
        </FadeOutScaleDown>
      </HStack>
    );
  };

  return (
    <Box className="h-full">
      <Box className={cn("px-6 pb-6 flex-1", isWideLayout ? "mb-6" : "mt-6")}>
        <HStack
          className="items-center justify-between mb-2"
          style={{ paddingTop: insets.top }}
        >
          <FadeOutScaleDown onPress={() => goBackOrHome(router)}>
            <ArrowLeft size={24} color={white} />
          </FadeOutScaleDown>
          <Heading className="text-white text-center flex-1" size="lg">
            {t("app.hiddenTracks.screenTitle")}
          </Heading>
          <Box className="w-6" />
        </HStack>
        {rows.length === 0 ? (
          <VStack className="gap-y-2 py-8">
            <Text className="text-white text-center" size="md">
              {t("app.hiddenTracks.empty")}
            </Text>
            <Text className="text-primary-100 text-center" size="sm">
              {t("app.hiddenTracks.emptyHint")}
            </Text>
          </VStack>
        ) : (
          <LegendList
            recycleItems
            data={rows}
            renderItem={renderRow}
            keyExtractor={(item) => item.key}
            getItemType={(item) => item.kind}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: screenBottomPadding }}
            ListFooterComponent={
              <FadeOutScaleDown
                testID="hidden-tracks-clear-all-button"
                onPress={() => setShowClearAll(true)}
                className="items-center justify-center py-3 px-8 mt-6 border border-red-500 bg-red-500 rounded-full self-center"
              >
                <Text className="text-primary-800 font-bold text-lg">
                  {t("app.hiddenTracks.clearAll")}
                </Text>
              </FadeOutScaleDown>
            }
          />
        )}
      </Box>
      <ConfirmActionDialog
        isOpen={showClearAll}
        onClose={() => setShowClearAll(false)}
        title={t("app.hiddenTracks.clearAllConfirmTitle")}
        description={t("app.hiddenTracks.clearAllConfirmDescription")}
        cancelLabel={t("app.shared.cancel")}
        confirmLabel={t("app.hiddenTracks.clearAll")}
        confirmVariant="danger"
        onConfirm={handleClearAll}
      />
    </Box>
  );
}
