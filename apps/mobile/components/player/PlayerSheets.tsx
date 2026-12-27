import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import { useQueryClient } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import * as MediaLibrary from "expo-media-library";
import { useRouter } from "expo-router";
import AudioLines from "lucide-react-native/icons/audio-lines";
import BookHeadphones from "lucide-react-native/icons/book-headphones";
import BookmarkPlus from "lucide-react-native/icons/bookmark-plus";
import CircleMinus from "lucide-react-native/icons/circle-minus";
import PlusCircle from "lucide-react-native/icons/circle-plus";
import Disc3 from "lucide-react-native/icons/disc-3";
import Download from "lucide-react-native/icons/download";
import EyeOff from "lucide-react-native/icons/eye-off";
import Gauge from "lucide-react-native/icons/gauge";
import Info from "lucide-react-native/icons/info";
import ListPlus from "lucide-react-native/icons/list-plus";
import ListStart from "lucide-react-native/icons/list-start";
import PodcastIcon from "lucide-react-native/icons/mic-signal";
import Mic2 from "lucide-react-native/icons/mic-vocal";
import Radar from "lucide-react-native/icons/radar";
import RadioIcon from "lucide-react-native/icons/radio";
import Share2 from "lucide-react-native/icons/share-2";
import Sparkles from "lucide-react-native/icons/sparkles";
import TextSearch from "lucide-react-native/icons/text-search";
import ThumbsDown from "lucide-react-native/icons/thumbs-down";
import ThumbsUp from "lucide-react-native/icons/thumbs-up";
import Type from "lucide-react-native/icons/type";
import User from "lucide-react-native/icons/user";
import Waypoints from "lucide-react-native/icons/waypoints";
import { type RefObject, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking } from "react-native";
import Share from "react-native-share";
import { Uniwind } from "uniwind";
import MusicBrainz from "@/assets/images/musicbrainz.svg";
import BottomSheetModalComponent from "@/components/CenteredBottomSheetModal";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import InternetRadioStationActions from "@/components/internetRadioStations/InternetRadioStationActions";
import LrclibPickerSheet from "@/components/player/LrclibPickerSheet";
import LyricsDisplaySheet from "@/components/player/LyricsDisplaySheet";
import ShareLinkSheet from "@/components/player/ShareLinkSheet";
import SleepTimerActionRow from "@/components/player/SleepTimerActionRow";
import ShareOptionsSheet from "@/components/shares/ShareOptionsSheet";
import TrackInfoModal from "@/components/tracks/TrackInfoModal";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { VStack } from "@/components/ui/vstack";
import { useSong } from "@/hooks/backend/useBrowsing";
import { useCreateShare } from "@/hooks/backend/useSharing";
import { useCanTranscodeShares } from "@/hooks/navidrome/useShares";
import {
  useIsCollectionAvailableOffline,
  useIsDetailCached,
} from "@/hooks/offline";
import { usePlaybackProgress } from "@/hooks/player";
import { useCapabilities } from "@/hooks/useCapabilities";
import {
  useUnrecommendedCause,
  useUnrecommendedReason,
} from "@/hooks/useHiddenTracks";
import { useHiddenTracksToast } from "@/hooks/useHiddenTracksToast";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useTrackArtwork } from "@/hooks/useTrackArtwork";
import type { ShareLinkOptions } from "@/services/backend/sharing";
import { isTlsTrustFailure } from "@/services/errorReporting";
import { useEnabledFeatures } from "@/services/features";
import {
  hideTrack,
  recommendCause,
  recommendTrack,
  restoreToQueue,
  unhideTrack,
  unrecommendTrack,
} from "@/services/hiddenTracks";
import { getCurrentTime } from "@/services/player";
import { saveTrackToDevice } from "@/services/saveTrackToDevice";
import useApp, { PODCAST_PLAYBACK_RATES } from "@/stores/app";
import useAudioMuse, {
  selectSimilarTracksAvailable,
  selectSongPathAvailable,
} from "@/stores/audioMuse";
import useBookmarks from "@/stores/bookmarks";
import usePodcasts from "@/stores/podcasts";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { formatSeconds } from "@/utils/date";
import { formatRichTextPlain } from "@/utils/formatRichText";
import { logError } from "@/utils/log";
import type { LyricLayers } from "@/utils/lyrics";
import { TOAST_DURATION } from "@/utils/toastDuration";
import { isLibraryTrack } from "@/utils/trackSource";
import {
  recommendCauseLabel,
  recommendedCauseMessage,
} from "@/utils/unrecommendedCauseText";

// Live label for the "set bookmark at" action. Isolated in its own component so
// only this row re-renders on the ~4 Hz progress tick (it's only mounted while
// the action sheet is open).
function SetBookmarkLabel() {
  const { t } = useTranslation();
  const { currentTime } = usePlaybackProgress();
  return (
    <Text className="ml-4 text-lg text-gray-200">
      {t("app.player.setBookmarkAt", { time: formatSeconds(currentTime) })}
    </Text>
  );
}

// The player screen's bottom sheets (track actions, sleep timer, artist picker,
// share link). The parent owns the actions sheet ref since its trigger lives in
// the player chrome. The output sheet lives app-wide (see OutputSheet in
// app/(app)/_layout).
export default function PlayerSheets({
  actionsSheetRef,
  speedSheetRef,
  lyricsPickerSheetRef,
  playingTrack,
  lyricsDisplaySheetRef,
  hideLyricsAction,
  hasKaraoke,
  lyricLayers,
  onAddFavoritePodcast,
  onRemoveFavoritePodcast,
}: {
  actionsSheetRef: RefObject<BottomSheetModal | null>;
  speedSheetRef?: RefObject<BottomSheetModal | null>;
  // Only the player chrome has a button of its own for the lyrics picker; the
  // lyrics screen reaches it through the action below, so the ref is optional
  // and falls back to one owned here.
  lyricsPickerSheetRef?: RefObject<BottomSheetModal | null>;
  lyricsDisplaySheetRef?: RefObject<BottomSheetModal | null>;
  playingTrack: QueueTrack | null;
  hideLyricsAction?: boolean;
  hasKaraoke?: boolean;
  lyricLayers?: LyricLayers;
  onAddFavoritePodcast?: () => void;
  onRemoveFavoritePodcast?: () => void;
}) {
  const [emerald500, white, gray200] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-white",
    "--color-gray-200",
  ]) as string[];
  const { t } = useTranslation();
  const capabilities = useCapabilities();
  const isOnline = useIsOnline();
  const artwork = useTrackArtwork(playingTrack);
  const audioMuseSimilarAvailable = useAudioMuse(selectSimilarTracksAvailable);
  const audioMuseSongPathAvailable = useAudioMuse(selectSongPathAvailable);
  const lyricsSource = useApp((s) => s.lyricsSource);
  const karaokeEnabled = useApp((s) => s.karaokeEnabled);
  const setKaraokeEnabled = useApp((s) => s.setKaraokeEnabled);
  const podcastPlaybackRate = useApp((s) => s.podcastPlaybackRate);
  const setPodcastPlaybackRate = useApp((s) => s.setPodcastPlaybackRate);
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const showHiddenToast = useHiddenTracksToast();
  const unrecommendedReason = useUnrecommendedReason(playingTrack);
  const unrecommendedCause = useUnrecommendedCause(playingTrack);
  const [shareUrl, setShareUrl] = useState("");
  const [showInfoModal, setShowInfoModal] = useState(false);
  const ownLyricsPickerSheetRef = useRef<BottomSheetModal>(null);
  const lyricsPickerRef = lyricsPickerSheetRef ?? ownLyricsPickerSheetRef;
  const ownLyricsDisplaySheetRef = useRef<BottomSheetModal>(null);
  const lyricsDisplayRef = lyricsDisplaySheetRef ?? ownLyricsDisplaySheetRef;
  const bottomSheetArtistsModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetShareModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetShareOptionsModalRef = useRef<BottomSheetModal>(null);
  const doShare = useCreateShare();
  const canTranscodeShares = useCanTranscodeShares();
  const [permissionResponse, requestPermission] = MediaLibrary.usePermissions();

  const isRadio = !!playingTrack?.isRadio;
  const isPodcast = playingTrack?.source === "podcast";
  const isAudiobook = playingTrack?.source === "audiobook";
  const features = useEnabledFeatures();
  const { data: songData } = useSong(playingTrack?.id ?? "", {
    enabled: showInfoModal && isLibraryTrack(playingTrack),
  });
  const podcastSeries = isPodcast ? playingTrack?.podcastSeries : null;
  const isPodcastFavorite = usePodcasts((store) =>
    podcastSeries
      ? store.favoritePodcasts.some((fav) => fav.uuid === podcastSeries.uuid)
      : false,
  );

  const trackArtists: { id: string; name: string }[] = playingTrack?.artists
    ?.length
    ? playingTrack.artists
    : playingTrack?.artistId
      ? [{ id: playingTrack.artistId, name: playingTrack.artist ?? "" }]
      : [];
  const hasMultipleArtists = trackArtists.length > 1;
  const primaryArtistId = trackArtists[0]?.id ?? playingTrack?.artistId;
  const albumDetailCached = useIsDetailCached(
    playingTrack?.albumId ? ["album", playingTrack.albumId] : null,
  );
  const albumDownloaded = useIsCollectionAvailableOffline(
    "album",
    playingTrack?.albumId,
  );
  const albumReachable = albumDetailCached || albumDownloaded;
  const artistDetailCached = useIsDetailCached(
    primaryArtistId ? ["artist", primaryArtistId] : null,
  );
  const artistReachable = !!primaryArtistId && artistDetailCached;

  const handleSetBookmarkPress = () => {
    actionsSheetRef.current?.dismiss();
    if (!playingTrack?.id) return;
    // Read the live position at press time so the saved bookmark matches what
    // the dynamic label was showing.
    useBookmarks.getState().addBookmark(playingTrack.id, getCurrentTime());
    toast.show({
      placement: "top",
      duration: TOAST_DURATION.default,
      render: () => (
        <Toast action="success">
          <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
          <ToastDescription>{t("app.player.bookmarkAdded")}</ToastDescription>
        </Toast>
      ),
    });
  };

  const handleGoToArtistPress = () => {
    actionsSheetRef.current?.dismiss();
    if (hasMultipleArtists) {
      bottomSheetArtistsModalRef.current?.present();
      return;
    }
    const artistId = trackArtists[0]?.id ?? playingTrack?.artistId;
    if (artistId) {
      router.replace(`/artists/${artistId}`);
    }
  };

  const handleArtistPickPress = (artistId: string) => {
    bottomSheetArtistsModalRef.current?.dismiss();
    router.replace(`/artists/${artistId}`);
  };

  const handleGoToAlbumPress = () => {
    actionsSheetRef.current?.dismiss();
    if (!playingTrack?.albumId) return;
    router.replace(`/albums/${playingTrack.albumId}`);
  };

  const handleMusicBrainzPress = async () => {
    actionsSheetRef.current?.dismiss();
    if (
      playingTrack?.musicBrainzId &&
      (await Linking.canOpenURL(
        `https://musicbrainz.org/recording/${playingTrack?.musicBrainzId}`,
      ))
    ) {
      Linking.openURL(
        `https://musicbrainz.org/recording/${playingTrack?.musicBrainzId}`,
      );
    }
  };

  const handleShowLyricsPress = () => {
    actionsSheetRef.current?.dismiss();
    router.push("/lyrics");
  };

  const handleToggleKaraokePress = () => {
    setKaraokeEnabled(!karaokeEnabled);
  };

  const handleLyricsDisplayPress = () => {
    actionsSheetRef.current?.dismiss();
    lyricsDisplayRef.current?.present();
  };

  const handleChooseLyricsPress = () => {
    actionsSheetRef.current?.dismiss();
    lyricsPickerRef.current?.present();
  };

  const handleInfoPress = () => {
    actionsSheetRef.current?.dismiss();
    setShowInfoModal(true);
  };

  const handleCloseInfoModal = () => setShowInfoModal(false);

  const handleSimilarSongsPress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    router.replace({
      pathname: "/tracks/[id]/similar",
      params: {
        id: playingTrack.id,
        title: playingTrack.title ?? "",
        artist: playingTrack.artist ?? "",
      },
    });
  };

  const handleAudioMuseSimilarPress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    router.replace({
      pathname: "/tracks/[id]/audiomuse-similar",
      params: { id: playingTrack.id, title: playingTrack.title ?? "" },
    });
  };

  const handleAudioMuseSongPathPress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    router.replace({
      pathname: "/playlists/new-path",
      params: {
        startId: playingTrack.id,
        startTitle: playingTrack.title ?? "",
        startAuthor: playingTrack.artist ?? "",
      },
    });
  };

  const handlePlayNextPress = () => {
    if (!playingTrack) return;
    const added = useQueue.getState().enqueueNext(playingTrack);
    actionsSheetRef.current?.dismiss();
    if (added === 0) return;
    toast.show({
      placement: "top",
      duration: TOAST_DURATION.default,
      render: () => (
        <Toast action="success">
          <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
          <ToastDescription>
            {t("app.shared.addedToPlayNextMessage", { count: added })}
          </ToastDescription>
        </Toast>
      ),
    });
  };

  const handleAddToQueuePress = () => {
    if (!playingTrack) return;
    const added = useQueue.getState().addToQueue(playingTrack);
    actionsSheetRef.current?.dismiss();
    if (added === 0) return;
    toast.show({
      placement: "top",
      duration: TOAST_DURATION.default,
      render: () => (
        <Toast action="success">
          <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
          <ToastDescription>
            {t("app.shared.addedToQueueMessage", { count: added })}
          </ToastDescription>
        </Toast>
      ),
    });
  };

  const handleHidePress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    const hidden = playingTrack;
    const removed = hideTrack(hidden);
    showHiddenToast(
      t("app.hiddenTracks.trackHiddenMessage", { title: hidden.title ?? "" }),
      () => {
        unhideTrack(hidden.id);
        restoreToQueue(removed);
      },
    );
  };

  const handleUnrecommendPress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    const unrecommended = playingTrack;
    const removed = unrecommendTrack(unrecommended);
    showHiddenToast(
      t("app.hiddenTracks.trackUnrecommendedMessage", {
        title: unrecommended.title ?? "",
      }),
      () => {
        recommendTrack(unrecommended.id);
        restoreToQueue(removed);
      },
    );
  };

  const handleRecommendPress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    if (unrecommendedCause) {
      recommendCause(unrecommendedCause);
      showHiddenToast(recommendedCauseMessage(t, unrecommendedCause));
      return;
    }
    recommendTrack(playingTrack.id);
    showHiddenToast(
      t("app.hiddenTracks.trackRecommendedMessage", {
        title: playingTrack.title ?? "",
      }),
    );
  };

  const sleepTimerRow = (
    <SleepTimerActionRow onPress={() => actionsSheetRef.current?.dismiss()} />
  );

  const handlePlaybackRatePress = (rate: number) => {
    setPodcastPlaybackRate(rate);
    speedSheetRef?.current?.dismiss();
  };

  const handleGoToPodcastSeriesPress = () => {
    actionsSheetRef.current?.dismiss();
    if (!podcastSeries) return;
    router.navigate({
      pathname: "/podcast-series/[id]",
      params: {
        id: podcastSeries.uuid,
        uuid: podcastSeries.uuid,
        name: podcastSeries.name,
        description: podcastSeries.description,
        imageUrl: podcastSeries.imageUrl,
        authorName: podcastSeries.authorName,
        genres: podcastSeries.genres?.join(","),
      },
    });
  };

  const handleSharePodcastEpisodePress = async () => {
    actionsSheetRef.current?.dismiss();
    if (!playingTrack) return;
    try {
      const plain = formatRichTextPlain(playingTrack.description);
      const excerpt =
        plain.length > 240 ? `${plain.slice(0, 240).trimEnd()}…` : plain;
      const message = [playingTrack.title, excerpt]
        .filter(Boolean)
        .join("\n\n");

      const linkUrl =
        playingTrack.websiteUrl ||
        playingTrack.podcastSeries?.websiteUrl ||
        undefined;

      if (linkUrl) {
        await Share.open({
          title: playingTrack.title,
          message,
          url: linkUrl,
          failOnCancel: false,
        });
        return;
      }

      let localImageUri: string | undefined;
      if (playingTrack.artwork) {
        try {
          const ext = playingTrack.artwork.split("?")[0].split(".").pop();
          const safeExt = ext && ext.length <= 5 ? ext : "jpg";
          const fileName = `podcast-share-${playingTrack.id}.${safeExt}`;
          const dest = new File(Paths.cache, fileName);
          if (dest.exists) dest.delete();
          const downloaded = await File.downloadFileAsync(
            playingTrack.artwork,
            dest,
          );
          localImageUri = downloaded.uri;
        } catch (e) {
          console.warn("Failed to download podcast cover for sharing", e);
        }
      }

      await Share.open({
        title: playingTrack.title,
        message,
        ...(localImageUri ? { url: localImageUri, type: "image/jpeg" } : {}),
        failOnCancel: false,
      });
    } catch (error) {
      logError(error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.podcasts.shareErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  const handleAddToPlaylistPress = () => {
    if (!playingTrack) return;
    actionsSheetRef.current?.dismiss();
    router.replace({
      pathname: "/playlists/add-to-playlist",
      params: { ids: [playingTrack.id] },
    });
  };

  const createShareLink = (options?: ShareLinkOptions) => {
    if (!playingTrack) return;
    doShare.mutate(
      { id: playingTrack.id, ...options },
      {
        onSuccess: (data) => {
          actionsSheetRef.current?.dismiss();
          setShareUrl(data?.shares?.share?.[0]?.url ?? "");
          queryClient.invalidateQueries({ queryKey: ["shares"] });
          bottomSheetShareModalRef.current?.present();
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.tracks.shareSuccessMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
        onError: () => {
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.tracks.shareErrorMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
  };

  const handleSharePress = () => {
    if (!playingTrack) return;
    if (canTranscodeShares) {
      actionsSheetRef.current?.dismiss();
      bottomSheetShareOptionsModalRef.current?.present();
      return;
    }
    createShareLink();
  };

  const handleDownloadPress = async () => {
    actionsSheetRef.current?.dismiss();
    if (!playingTrack) return;
    if (permissionResponse?.status !== "granted") {
      await requestPermission();
    }
    try {
      await saveTrackToDevice(playingTrack);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.tracks.downloadSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error downloading track to device:", error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t(
                isTlsTrustFailure(error)
                  ? "app.tracks.downloadErrorCertificateMessage"
                  : "app.tracks.downloadErrorMessage",
              )}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  return (
    <>
      <BottomSheetModalComponent
        ref={actionsSheetRef}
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
              <ImageWithFallback
                source={artwork ? { uri: artwork } : undefined}
                recyclingKey={null}
                className="w-16 h-16 rounded-md aspect-square"
                alt="Track cover"
                contentFit={isRadio ? "contain" : "cover"}
                fallback={
                  <Box className="w-16 h-16 aspect-square rounded-md bg-primary-800 items-center justify-center">
                    {isRadio ? (
                      <RadioIcon size={24} color={white} />
                    ) : (
                      <AudioLines size={24} color={white} />
                    )}
                  </Box>
                }
              />
              <VStack className="ml-4 flex-1">
                <Heading
                  className="text-white font-normal"
                  size="lg"
                  numberOfLines={1}
                >
                  {playingTrack?.title}
                </Heading>
                {!isRadio && !isPodcast && !isAudiobook && (
                  <Text numberOfLines={1} className="text-md text-primary-100">
                    {playingTrack?.artist || t("app.shared.unknownArtist")} ⦁{" "}
                    {playingTrack?.album || t("app.shared.unknownAlbum")}
                  </Text>
                )}
                {(isPodcast || isAudiobook) && (
                  <Text numberOfLines={1} className="text-md text-primary-100">
                    {playingTrack?.artist}
                  </Text>
                )}
                {isRadio && (
                  <Text numberOfLines={1} className="text-md text-primary-100">
                    {playingTrack?.streamUrl}
                  </Text>
                )}
              </VStack>
            </HStack>
            {isRadio ? (
              <InternetRadioStationActions
                id={playingTrack?.id ?? ""}
                name={playingTrack?.title ?? ""}
                streamUrl={playingTrack?.streamUrl ?? playingTrack?.url ?? ""}
                homePageUrl={playingTrack?.homePageUrl}
                source={
                  playingTrack?.source === "radioBrowser"
                    ? "radioBrowser"
                    : "server"
                }
                onActionStart={() => actionsSheetRef.current?.dismiss()}
                onDeleted={() => {
                  if (router.canGoBack()) router.back();
                  else router.replace("/");
                }}
              >
                {sleepTimerRow}
              </InternetRadioStationActions>
            ) : isAudiobook ? (
              <VStack className="mt-6 gap-y-8">
                {features.audiobooks && (
                  <FadeOutScaleDown
                    onPress={() => {
                      actionsSheetRef.current?.dismiss();
                      if (!playingTrack?.audiobookItemId) return;
                      router.replace({
                        pathname: "/audiobooks/[id]",
                        params: { id: playingTrack.audiobookItemId },
                      });
                    }}
                  >
                    <HStack className="items-center">
                      <BookHeadphones size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.audiobooks.goToBook")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {sleepTimerRow}
              </VStack>
            ) : isPodcast ? (
              <VStack className="mt-6 gap-y-8">
                {podcastSeries && features.podcasts && (
                  <FadeOutScaleDown onPress={handleGoToPodcastSeriesPress}>
                    <HStack className="items-center">
                      <PodcastIcon size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.podcasts.goToPodcastSeries")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {podcastSeries &&
                  (isPodcastFavorite ? (
                    <FadeOutScaleDown onPress={onRemoveFavoritePodcast}>
                      <HStack className="items-center">
                        <CircleMinus size={24} color={gray200} />
                        <Text className="ml-4 text-lg text-gray-200">
                          {t("app.podcasts.removeFromFavorites")}
                        </Text>
                      </HStack>
                    </FadeOutScaleDown>
                  ) : (
                    <FadeOutScaleDown onPress={onAddFavoritePodcast}>
                      <HStack className="items-center">
                        <PlusCircle size={24} color={gray200} />
                        <Text className="ml-4 text-lg text-gray-200">
                          {t("app.podcasts.addToFavorites")}
                        </Text>
                      </HStack>
                    </FadeOutScaleDown>
                  ))}
                <FadeOutScaleDown onPress={handleSharePodcastEpisodePress}>
                  <HStack className="items-center">
                    <Share2 size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.tracks.share")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                {sleepTimerRow}
              </VStack>
            ) : (
              <VStack className="mt-6 gap-y-8">
                <FadeOutScaleDown onPress={handleAddToPlaylistPress}>
                  <HStack className="items-center">
                    <PlusCircle size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.tracks.addToPlaylist")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                <FadeOutScaleDown
                  onPress={handleGoToArtistPress}
                  disabled={!artistReachable}
                >
                  <HStack className="items-center">
                    <User size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.tracks.goToArtist", {
                        count: trackArtists.length || 1,
                      })}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                {playingTrack?.albumId && (
                  <FadeOutScaleDown
                    onPress={handleGoToAlbumPress}
                    disabled={!albumReachable}
                  >
                    <HStack className="items-center">
                      <Disc3 size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.tracks.goToAlbum")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                <FadeOutScaleDown onPress={handlePlayNextPress}>
                  <HStack className="items-center">
                    <ListStart size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.player.playNext")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                <FadeOutScaleDown onPress={handleAddToQueuePress}>
                  <HStack className="items-center">
                    <ListPlus size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.player.addToQueue")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                {isLibraryTrack(playingTrack) && (
                  <FadeOutScaleDown
                    testID="player-hide-track-button"
                    onPress={handleHidePress}
                  >
                    <HStack className="items-center">
                      <EyeOff size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.hiddenTracks.hideTrack")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {isLibraryTrack(playingTrack) &&
                  (unrecommendedReason === null ? (
                    <FadeOutScaleDown
                      testID="player-unrecommend-button"
                      onPress={handleUnrecommendPress}
                    >
                      <HStack className="items-center">
                        <ThumbsDown size={24} color={gray200} />
                        <Text className="ml-4 text-lg text-gray-200">
                          {t("app.hiddenTracks.unrecommendTrack")}
                        </Text>
                      </HStack>
                    </FadeOutScaleDown>
                  ) : (
                    <FadeOutScaleDown
                      testID="player-recommend-button"
                      onPress={handleRecommendPress}
                    >
                      <HStack className="items-center">
                        <ThumbsUp size={24} color={gray200} />
                        <Text
                          className="ml-4 text-lg text-gray-200 flex-1"
                          numberOfLines={1}
                        >
                          {unrecommendedCause
                            ? recommendCauseLabel(t, unrecommendedCause)
                            : t("app.hiddenTracks.recommendTrack")}
                        </Text>
                      </HStack>
                    </FadeOutScaleDown>
                  ))}
                <FadeOutScaleDown onPress={handleSetBookmarkPress}>
                  <HStack className="items-center">
                    <BookmarkPlus size={24} color={gray200} />
                    <SetBookmarkLabel />
                  </HStack>
                </FadeOutScaleDown>
                {!hideLyricsAction && lyricsSource !== "off" && (
                  <FadeOutScaleDown onPress={handleShowLyricsPress}>
                    <HStack className="items-center">
                      <Mic2 size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.player.lyrics")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {hasKaraoke && lyricsSource !== "off" && (
                  <FadeOutScaleDown onPress={handleToggleKaraokePress}>
                    <HStack className="items-center">
                      <AudioLines
                        size={24}
                        color={karaokeEnabled ? emerald500 : gray200}
                      />
                      <Text
                        className="ml-4 text-lg"
                        style={{ color: karaokeEnabled ? emerald500 : gray200 }}
                      >
                        {t("app.player.karaoke")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {lyricLayers && lyricsSource !== "off" && (
                  <FadeOutScaleDown onPress={handleLyricsDisplayPress}>
                    <HStack className="items-center">
                      <Type size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.player.lyricsDisplay")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {lyricsSource === "all" && (
                  <FadeOutScaleDown
                    onPress={handleChooseLyricsPress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <TextSearch size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.player.lyricsPicker")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {capabilities.similarSongs && (
                  <FadeOutScaleDown
                    onPress={handleSimilarSongsPress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <Sparkles size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.tracks.similarSongs")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {audioMuseSimilarAvailable && (
                  <FadeOutScaleDown
                    onPress={handleAudioMuseSimilarPress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <Radar size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.tracks.audioMuseSimilarTracks")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {audioMuseSongPathAvailable && (
                  <FadeOutScaleDown
                    onPress={handleAudioMuseSongPathPress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <Waypoints size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.tracks.audioMuseSongPath")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                {capabilities.sharing && (
                  <FadeOutScaleDown
                    onPress={handleSharePress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <Share2 size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.tracks.share")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
                <FadeOutScaleDown onPress={handleInfoPress}>
                  <HStack className="items-center">
                    <Info size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.tracks.getInfo")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                <FadeOutScaleDown
                  onPress={handleDownloadPress}
                  disabled={!isOnline}
                >
                  <HStack className="items-center">
                    <Download size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.tracks.download")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
                {sleepTimerRow}
                {playingTrack?.musicBrainzId && (
                  <FadeOutScaleDown
                    onPress={handleMusicBrainzPress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <MusicBrainz width={24} height={24} fill={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.tracks.musicBrainz")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
              </VStack>
            )}
          </Box>
        </BottomSheetScrollView>
      </BottomSheetModalComponent>
      <BottomSheetModalComponent
        ref={speedSheetRef}
        enableHalfExpand={false}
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
            <HStack className="items-center mb-6">
              <Gauge size={24} color={gray200} />
              <Heading
                className="ml-4 text-white font-normal"
                size="lg"
                numberOfLines={1}
              >
                {t("app.player.playbackSpeed")}
              </Heading>
            </HStack>
            <VStack className="gap-y-6">
              {PODCAST_PLAYBACK_RATES.map((rate) => (
                <FadeOutScaleDown
                  key={rate}
                  onPress={() => handlePlaybackRatePress(rate)}
                >
                  <Text
                    className="text-lg"
                    style={{
                      color:
                        rate === podcastPlaybackRate ? emerald500 : gray200,
                    }}
                  >
                    {rate === 1
                      ? t("app.player.playbackSpeedNormal")
                      : t("app.player.playbackSpeedValue", { rate })}
                  </Text>
                </FadeOutScaleDown>
              ))}
            </VStack>
          </Box>
        </BottomSheetScrollView>
      </BottomSheetModalComponent>
      <BottomSheetModalComponent
        ref={bottomSheetArtistsModalRef}
        enableHalfExpand={false}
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
            <VStack className="gap-y-6">
              {trackArtists.map((artist) => (
                <FadeOutScaleDown
                  key={artist.id}
                  onPress={() => handleArtistPickPress(artist.id)}
                >
                  <HStack className="items-center">
                    <User size={24} color={gray200} />
                    <Text
                      className="ml-4 text-lg text-gray-200"
                      numberOfLines={1}
                    >
                      {artist.name}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              ))}
            </VStack>
          </Box>
        </BottomSheetScrollView>
      </BottomSheetModalComponent>
      <LrclibPickerSheet sheetRef={lyricsPickerRef} track={playingTrack} />
      {lyricLayers && (
        <LyricsDisplaySheet sheetRef={lyricsDisplayRef} layers={lyricLayers} />
      )}
      <ShareOptionsSheet
        sheetRef={bottomSheetShareOptionsModalRef}
        onConfirm={createShareLink}
      />
      <ShareLinkSheet sheetRef={bottomSheetShareModalRef} url={shareUrl} />
      <TrackInfoModal
        isOpen={showInfoModal}
        onClose={handleCloseInfoModal}
        track={songData?.song ?? playingTrack}
      />
    </>
  );
}
