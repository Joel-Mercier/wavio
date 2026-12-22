import {
  type BottomSheetModal,
  BottomSheetScrollView,
  type BottomSheetScrollViewMethods,
} from "@gorhom/bottom-sheet";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useQueryClient } from "@tanstack/react-query";
import { parse } from "date-fns/parse";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import PlusCircle from "lucide-react-native/icons/circle-plus";
import ClipboardIcon from "lucide-react-native/icons/clipboard";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Disc3 from "lucide-react-native/icons/disc-3";
import Download from "lucide-react-native/icons/download";
import EllipsisVertical from "lucide-react-native/icons/ellipsis-vertical";
import Heart from "lucide-react-native/icons/heart";
import ListChecks from "lucide-react-native/icons/list-checks";
import ListPlus from "lucide-react-native/icons/list-plus";
import ListStart from "lucide-react-native/icons/list-start";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import Share2 from "lucide-react-native/icons/share-2";
import Star from "lucide-react-native/icons/star";
import ThumbsDown from "lucide-react-native/icons/thumbs-down";
import ThumbsUp from "lucide-react-native/icons/thumbs-up";
import User from "lucide-react-native/icons/user";
import X from "lucide-react-native/icons/x";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Linking } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import LastFM from "@/assets/images/lastfm.svg";
import MusicBrainz from "@/assets/images/musicbrainz.svg";
import AnimatedHeart from "@/components/AnimatedHeart";
import AlbumListItem from "@/components/albums/AlbumListItem";
import AlbumListItemSkeleton from "@/components/albums/AlbumListItemSkeleton";
import CenteredBottomSheetModal from "@/components/CenteredBottomSheetModal";
import DownloadedBadge from "@/components/DownloadedBadge";
import DangerZone, {
  DangerZoneDeleteRow,
} from "@/components/deletion/DangerZone";
import DeleteFilesDialog from "@/components/deletion/DeleteFilesDialog";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ImageWithFallback from "@/components/ImageWithFallback";
import CollectionDownloadedCount from "@/components/offline/CollectionDownloadedCount";
import RemoveDownloadsDialog from "@/components/offline/RemoveDownloadsDialog";
import PlayPauseButton from "@/components/PlayPauseButton";
import RatingModal from "@/components/RatingModal";
import ShuffleToggle from "@/components/ShuffleToggle";
import ShareOptionsSheet from "@/components/shares/ShareOptionsSheet";
import TrackListItem from "@/components/tracks/TrackListItem";
import TrackListItemSkeleton from "@/components/tracks/TrackListItemSkeleton";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { ScrollView } from "@/components/ui/scroll-view";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { VStack } from "@/components/ui/vstack";
import { useAlbum, useArtist } from "@/hooks/backend/useBrowsing";
import {
  useSetRating,
  useStar,
  useUnstar,
} from "@/hooks/backend/useMediaAnnotation";
import { useCreateShare } from "@/hooks/backend/useSharing";
import { useCanTranscodeShares } from "@/hooks/navidrome/useShares";
import {
  type DownloadCollectionMeta,
  useCollectionDownload,
  useHasPlayableTracks,
  useIsDetailCached,
  useOfflineAlbum,
} from "@/hooks/offline";
import { useIsPlaying } from "@/hooks/player";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useFileDeletionAvailable } from "@/hooks/useFileDeletion";
import { useIsAlbumUnrecommended } from "@/hooks/useHiddenTracks";
import { useHiddenTracksToast } from "@/hooks/useHiddenTracksToast";
import useImageColors from "@/hooks/useImageColors";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useRefreshRecentPlay } from "@/hooks/useRefreshRecentPlay";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useSourceShuffle } from "@/hooks/useSourceShuffle";
import { useTrackListPress } from "@/hooks/useTrackListPress";
import type { ShareLinkOptions } from "@/services/backend/sharing";
import {
  recommendAlbum,
  restoreToQueue,
  unrecommendAlbum,
} from "@/services/hiddenTracks";
import { isNotFoundError } from "@/services/notFound";
import { playTracks, togglePlayPause } from "@/services/player";
import useApp from "@/stores/app";
import useQueue, { type QueueSource } from "@/stores/queue";
import useRecentPlays from "@/stores/recentPlays";
import useTrackSelection from "@/stores/trackSelection";
import { laterReleaseYear } from "@/utils/albumDates";
import type { AlbumListRow } from "@/utils/albumDiscRows";
import { buildAlbumListRows } from "@/utils/albumDiscRows";
import { ARTWORK_THUMB_SIZE, artworkUrl } from "@/utils/artwork";
import { childToTrack } from "@/utils/childToTrack";
import { format, formatDuration } from "@/utils/date";
import { loadingData } from "@/utils/loadingData";
import { logError } from "@/utils/log";
import { goBackOrHome } from "@/utils/navigation";
import { formatReleaseTypes } from "@/utils/releaseTypes";
import { TOAST_DURATION } from "@/utils/toastDuration";

const AnimatedBox = Animated.createAnimatedComponent(Box);

export default function AlbumDetail() {
  const [white, emerald500, gray200, black, gray400, red500] =
    Uniwind.getCSSVariable([
      "--color-white",
      "--color-emerald-500",
      "--color-gray-200",
      "--color-black",
      "--color-gray-400",
      "--color-red-500",
    ]) as string[];
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [showRatingModal, setShowRatingModal] = useState<boolean>(false);
  const [showRemoveDownloadsDialog, setShowRemoveDownloadsDialog] =
    useState<boolean>(false);
  const [clipboardText, setClipboardText] = useState("");
  const [clipoardCopyDone, setClipoardCopyDone] = useState(false);
  const isWideLayout = useApp((s) => s.isWideLayout);
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  const sheetScrollRef = useRef<BottomSheetScrollViewMethods>(null);
  const bottomSheetShareModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetShareOptionsModalRef = useRef<BottomSheetModal>(null);
  const doFavorite = useStar();
  const doUnfavorite = useUnstar();
  const doShare = useCreateShare();
  const canTranscodeShares = useCanTranscodeShares();
  const doSetRating = useSetRating();
  const capabilities = useCapabilities();
  const isAlbumUnrecommended = useIsAlbumUnrecommended(id);
  const showHiddenToast = useHiddenTracksToast();
  const fileDeletionAvailable = useFileDeletionAvailable();
  const [showDeleteFilesDialog, setShowDeleteFilesDialog] = useState(false);
  const isOnline = useIsOnline();
  const toast = useToast();
  const { data: serverData, isLoading, error } = useAlbum(id);
  const offlineAlbumData = useOfflineAlbum(id);
  // Its files were deleted, here or elsewhere: what is cached is stale.
  const isGone = !!error && isNotFoundError(error);
  // Offline (or before the server query resolves) fall back to the downloaded
  // collection so a saved album stays browsable after a logout clears the React
  // Query cache.
  const data = isGone ? undefined : (serverData ?? offlineAlbumData);
  const reissueYear = laterReleaseYear(data?.album);
  // A rename or new cover on the server reaches the home shortcut from here.
  useRefreshRecentPlay(
    serverData?.album
      ? {
          id,
          type: "album",
          title: serverData.album.name,
          coverArt: serverData.album.coverArt,
        }
      : undefined,
  );
  const artistReachable = useIsDetailCached(
    data?.album?.artistId ? ["artist", data.album.artistId] : null,
  );
  const {
    data: discoverMoreData,
    isLoading: discoverMoreIsLoading,
    error: discoverMoreError,
  } = useArtist(data?.album?.artistId ?? "");
  const colors = useImageColors(
    data?.album?.coverArt
      ? artworkUrl(data?.album?.coverArt, ARTWORK_THUMB_SIZE)
      : undefined,
  );
  const topColor =
    (colors?.platform === "ios"
      ? colors.primary
      : colors?.muted === black
        ? colors?.darkVibrant
        : colors?.muted) || black;
  const addRecentPlay = useRecentPlays((store) => store.addRecentPlay);
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const offsetY = useSharedValue(0);
  const headerStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      offsetY.value,
      [0, 220],
      [0, 1],
      Extrapolation.CLAMP,
    );
    // While the bar is (near-)invisible it must not intercept touches, else it
    // sits on top of the static back button in the list header and swallows it.
    return {
      opacity,
      pointerEvents: opacity > 0.5 ? "auto" : "none",
    };
  });
  const artworkStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          scale: interpolate(
            offsetY.value,
            [0, 220],
            [1, 0.5],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });
  const scrollHandler = useAnimatedScrollHandler((event) => {
    offsetY.value = event.contentOffset.y;
  });
  const handlePresentModalPress = useCallback(() => {
    bottomSheetModalRef.current?.present();
  }, []);

  const handleGoToArtistPress = () => {
    bottomSheetModalRef.current?.dismiss();
    router.navigate(`/artists/${data?.album.artists?.[0].id}`);
  };

  const handleFavoritePress = () => {
    if (!data?.album?.id) return;
    const albumId = data.album.id;
    queryClient.setQueryData(["album", id], {
      ...data,
      album: {
        ...data?.album,
        starred: new Date().toISOString(),
      },
    });
    doFavorite.mutate(
      { id: albumId, albumId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: ["starred2"] });
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.albums.favoriteSuccessMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
        onError: () => {
          queryClient.setQueryData(["album", id], {
            ...data,
            album: {
              ...data?.album,
              starred: undefined,
            },
          });
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.albums.favoriteErrorMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
  };

  const handleUnfavoritePress = () => {
    if (!data?.album?.id) return;
    const albumId = data.album.id;
    queryClient.setQueryData(["album", id], {
      ...data,
      album: {
        ...data?.album,
        starred: undefined,
      },
    });
    doUnfavorite.mutate(
      { id: albumId, albumId },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: ["starred2"] });
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.albums.unfavoriteSuccessMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
        onError: () => {
          queryClient.setQueryData(["album", id], {
            ...data,
            album: {
              ...data?.album,
              starred: new Date().toISOString(),
            },
          });
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.albums.unfavoriteErrorMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
  };

  const handlePlayNextPress = () => {
    const songs = data?.album?.song;
    if (!songs || songs.length === 0) return;
    const tracks = songs.map(childToTrack);
    const added = useQueue.getState().enqueueNext(tracks);
    bottomSheetModalRef.current?.dismiss();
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
    const songs = data?.album?.song;
    if (!songs || songs.length === 0) return;
    const tracks = songs.map(childToTrack);
    const added = useQueue.getState().addToQueue(tracks);
    bottomSheetModalRef.current?.dismiss();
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

  // Opened with nothing selected: the sheet acts on the album as a whole, so
  // the point of this row is to start picking rows, not to seed one.
  const handleSelectMultiplePress = () => {
    bottomSheetModalRef.current?.dismiss();
    useTrackSelection.getState().enter();
  };

  const createShareLink = (options?: ShareLinkOptions) => {
    doShare.mutate(
      { id, ...options },
      {
        onSuccess: (data) => {
          setClipboardText(data?.shares?.share?.[0]?.url ?? "");
          queryClient.invalidateQueries({ queryKey: ["shares"] });
          bottomSheetModalRef.current?.dismiss();
          bottomSheetShareModalRef.current?.present();

          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.albums.shareSuccessMessage")}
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
                  {t("app.albums.shareErrorMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
  };

  const handleSharePress = () => {
    if (canTranscodeShares) {
      bottomSheetModalRef.current?.dismiss();
      bottomSheetShareOptionsModalRef.current?.present();
      return;
    }
    createShareLink();
  };

  const handleUnrecommendAlbumPress = () => {
    bottomSheetModalRef.current?.dismiss();
    const name = data?.album?.name || t("app.shared.unknownAlbum");
    const removed = unrecommendAlbum({
      id,
      name: data?.album?.name,
      artist: data?.album?.artist,
      coverArt: data?.album?.coverArt,
    });
    showHiddenToast(
      t("app.hiddenTracks.albumUnrecommendedMessage", { name }),
      () => {
        recommendAlbum(id);
        restoreToQueue(removed);
      },
    );
  };

  const handleRecommendAlbumPress = () => {
    bottomSheetModalRef.current?.dismiss();
    recommendAlbum(id);
    showHiddenToast(
      t("app.hiddenTracks.albumRecommendedMessage", {
        name: data?.album?.name || t("app.shared.unknownAlbum"),
      }),
    );
  };

  const handleAddToPlaylistPress = () => {
    bottomSheetModalRef.current?.dismiss();
    router.navigate({
      pathname: "/playlists/add-to-playlist",
      params: { ids: data?.album.song?.map((song) => song.id) },
    });
  };

  const handleAddAllToFavoritesPress = async () => {
    bottomSheetModalRef.current?.dismiss();
    const songs = data?.album?.song;
    if (!songs || songs.length === 0) return;
    try {
      for (const song of songs) {
        await doFavorite.mutateAsync({ id: song.id, song });
      }
      queryClient.invalidateQueries({ queryKey: ["starred2"] });
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.albums.addAllToFavoritesSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (e) {
      logError(e);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.albums.addAllToFavoritesErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  const isPlaying = useIsPlaying();
  const albumTracks = data?.album?.song;
  // See PlaylistDetail: drift has to be measured against the server's list, not
  // the downloaded-only fallback.
  const serverAlbumTracks = serverData?.album?.song;
  const hasPlayableTracks = useHasPlayableTracks(albumTracks);
  const albumSource = useMemo<QueueSource>(
    () =>
      data?.album
        ? {
            type: "album",
            name: data.album.name,
            id: data.album.id,
            coverArt: data.album.coverArt,
          }
        : null,
    [data?.album],
  );
  const handleTrackPress = useTrackListPress(albumTracks, albumSource);
  const { rows: discRows, isMultiDisc } = useMemo(
    () => buildAlbumListRows(albumTracks, data?.album?.discTitles),
    [albumTracks, data?.album?.discTitles],
  );
  const albumMeta = useMemo<DownloadCollectionMeta | undefined>(
    () =>
      data?.album
        ? {
            id,
            kind: "album",
            name: data.album.name,
            coverArt: data.album.coverArt,
            artist: data.album.artist,
            artistId: data.album.artistId,
            artists: data.album.artists,
            year: data.album.year,
          }
        : undefined,
    [id, data?.album],
  );
  const albumDownload = useCollectionDownload(serverAlbumTracks, albumMeta);

  const handleSaveOfflinePress = async () => {
    bottomSheetModalRef.current?.dismiss();
    try {
      await albumDownload.saveAll();
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.offline.saveSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error saving album for offline:", error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.offline.saveErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  const handleUpdateOfflinePress = async () => {
    bottomSheetModalRef.current?.dismiss();
    try {
      await albumDownload.updateToServer();
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.offline.updateSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error updating album offline downloads:", error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.offline.updateErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  const handleRemoveOfflinePress = () => {
    bottomSheetModalRef.current?.dismiss();
    setShowRemoveDownloadsDialog(true);
  };

  const handleConfirmRemoveOffline = async () => {
    setShowRemoveDownloadsDialog(false);
    try {
      await albumDownload.removeAll();
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.offline.removeSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error removing album offline downloads:", error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.offline.removeErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };
  const queueSource = useQueue((store) => store.source);
  const isActiveSource = queueSource?.type === "album" && queueSource.id === id;
  const handlePlayPress = () => {
    if (isActiveSource) {
      togglePlayPause();
      return;
    }
    if (!albumTracks || albumTracks.length === 0) return;
    playTracks(albumTracks.map(childToTrack), 0, {
      shuffleFromRandom: true,
      source: albumSource,
    });
    if (data?.album) {
      addRecentPlay({
        id,
        title: data.album.name,
        type: "album",
        coverArt: data.album.coverArt,
      });
    }
  };

  const { active: shuffle, toggle: handleShufflePress } = useSourceShuffle(
    albumSource ?? { type: "album", name: "", id },
  );

  const album = data?.album;
  const handleTrackPressCallback = useCallback(() => {
    if (album) {
      addRecentPlay({
        id,
        title: album.name,
        type: "album",
        coverArt: album.coverArt,
      });
    }
  }, [album, id, addRecentPlay]);

  const handleMusicBrainzPress = async () => {
    bottomSheetModalRef.current?.dismiss();
    if (
      data?.album?.musicBrainzId &&
      (await Linking.canOpenURL(
        `https://musicbrainz.org/album/${data?.album?.musicBrainzId}`,
      ))
    ) {
      Linking.openURL(
        `https://musicbrainz.org/album/${data?.album?.musicBrainzId}`,
      );
    }
  };

  const handleLastFMPress = async () => {
    if (
      data?.album?.name &&
      data?.album?.artist &&
      (await Linking.canOpenURL(
        `https://www.last.fm/music/${encodeURIComponent(data?.album?.artist)}/${encodeURIComponent(data?.album?.name)}`,
      ))
    ) {
      Linking.openURL(
        `https://www.last.fm/music/${encodeURIComponent(data?.album?.artist)}/${encodeURIComponent(data?.album?.name)}`,
      );
    }
  };

  const handleRatingPress = () => {
    bottomSheetModalRef.current?.dismiss();
    setShowRatingModal(true);
  };

  const handleCloseRatingModal = () => setShowRatingModal(false);

  const handleRatingChange = (rating: number) => {
    if (!data?.album?.id) return;
    doSetRating.mutate(
      { id: data.album.id, rating },
      {
        onSuccess: () => {
          setShowRatingModal(false);
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.shared.rateSuccessMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
        onError: (error) => {
          logError(error);
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.shared.rateErrorMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
  };

  useEffect(() => {
    if (clipoardCopyDone) {
      const timer = setTimeout(() => {
        setClipoardCopyDone(false);
      }, 1000);
      return () => {
        clearTimeout(timer);
      };
    }
  }, [clipoardCopyDone]);

  const handleCopyShareUrlPress = async () => {
    try {
      if (clipboardText) {
        await Clipboard.setStringAsync(clipboardText);
        setClipoardCopyDone(true);
        toast.show({
          placement: "top",
          duration: TOAST_DURATION.default,
          render: () => (
            <Toast action="success">
              <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
              <ToastDescription>
                {t("app.shared.shareUrlCopiedMessage")}
              </ToastDescription>
            </Toast>
          ),
        });
      }
    } catch (e) {
      logError(e);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.shared.shareUrlErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  return (
    <Box className="h-full w-full">
      <AnimatedBox
        className="w-full z-10 absolute top-0 left-0 right-0"
        style={[headerStyle]}
      >
        <LinearGradient colors={[topColor, black]}>
          <HStack
            className="items-center justify-between pb-4 px-6 bg-black/25"
            style={{ paddingTop: insets.top + (isWideLayout ? 0 : 16) }}
          >
            <FadeOutScaleDown onPress={() => goBackOrHome(router)}>
              <Box className="w-10 h-10 rounded-full bg-black/40 items-center justify-center">
                <ArrowLeft size={24} color={white} />
              </Box>
            </FadeOutScaleDown>
            <Heading
              numberOfLines={1}
              className="text-white text-center font-bold truncate flex-1"
              size="lg"
            >
              {data?.album?.name}
            </Heading>
            <Box className="w-10" />
          </HStack>
        </LinearGradient>
      </AnimatedBox>
      <AnimatedLegendList
        recycleItems
        onScroll={scrollHandler}
        contentContainerStyle={{
          paddingBottom: screenBottomPadding,
        }}
        data={isLoading ? loadingData(16) : discRows}
        keyExtractor={(item: AlbumListRow, index: number) =>
          isLoading ? `skeleton-${index}` : item.key
        }
        getItemType={(item: AlbumListRow) => (isLoading ? "track" : item.kind)}
        renderItem={({
          item,
          index,
        }: {
          item: AlbumListRow;
          index: number;
        }) => {
          // A cold start can render one more frame with a stale placeholder row
          // after isLoading flips, so the row itself decides, not isLoading.
          if (isLoading || !item.kind) {
            return (
              <TrackListItemSkeleton
                index={index}
                showCoverArt={false}
                className="px-6"
              />
            );
          }
          if (item.kind === "disc") {
            return (
              <HStack className="items-center gap-x-2 px-6 mt-6 mb-2">
                <Disc3 size={16} color={gray400} />
                <Heading size="sm" className="text-gray-300">
                  {item.title || t("app.albums.disc", { number: item.disc })}
                </Heading>
              </HStack>
            );
          }
          return (
            <TrackListItem
              track={item.track}
              index={item.trackIndex}
              onPress={handleTrackPress}
              className="px-6"
              onPlayCallback={handleTrackPressCallback}
              showCoverArt={false}
              disableFirstItemMargin={isMultiDisc}
            />
          );
        }}
        ListHeaderComponent={
          <LinearGradient
            colors={[topColor, black]}
            locations={[0, 0.8]}
            className="px-6"
            style={{
              paddingTop: insets.top,
              paddingHorizontal: 24,
            }}
          >
            <HStack className="mt-6 items-start justify-between">
              <FadeOutScaleDown
                onPress={() => goBackOrHome(router)}
                className="w-10 h-10 rounded-full bg-black/40 items-center justify-center"
              >
                <ArrowLeft size={24} color={white} />
              </FadeOutScaleDown>
              <AnimatedBox
                style={artworkStyle}
                className={
                  isWideLayout
                    ? "w-[45%] aspect-square"
                    : "w-[70%] aspect-square"
                }
              >
                <ImageWithFallback
                  source={
                    data?.album?.coverArt
                      ? { uri: artworkUrl(data?.album?.coverArt) }
                      : undefined
                  }
                  className="w-full h-full aspect-square rounded-md"
                  alt="Album cover"
                  fallback={
                    <Box className="w-full h-full aspect-square rounded-md bg-primary-600 items-center justify-center">
                      <Disc3 size={48} color={white} />
                    </Box>
                  }
                />
              </AnimatedBox>
              <Box className="w-10" />
            </HStack>
            <VStack>
              <HStack className="mt-5 items-center">
                <Heading numberOfLines={2} className="text-white" size="2xl">
                  {data?.album?.name}
                </Heading>
              </HStack>
              <HStack className="mt-4 items-center">
                <ImageWithFallback
                  source={
                    data?.album?.artistId
                      ? {
                          uri: artworkUrl(
                            data?.album?.artistId,
                            ARTWORK_THUMB_SIZE,
                          ),
                        }
                      : undefined
                  }
                  className="w-8 h-8 rounded-full aspect-square"
                  alt="Artist cover"
                  fallback={
                    <Box className="w-8 h-8 rounded-full bg-primary-600 items-center justify-center">
                      <User size={16} color={white} />
                    </Box>
                  }
                />
                <Text className="ml-4 text-white text-md font-bold flex-1">
                  {((data?.album?.artists?.length || 0) > 1 &&
                    data?.album?.artists?.map((artist) => (
                      <React.Fragment key={artist.id}>
                        {artistReachable ? (
                          <Link href={`/artists/${artist.id}`}>
                            {artist.name}
                          </Link>
                        ) : (
                          <Text>{artist.name}</Text>
                        )}
                        {artist.id ===
                        data?.album?.artists?.[
                          (data?.album?.artists?.length ?? 0) - 1
                        ]?.id ? null : (
                          <Text>, </Text>
                        )}
                      </React.Fragment>
                    ))) ||
                    (artistReachable && data?.album?.artistId ? (
                      <Link href={`/artists/${data.album.artistId}`}>
                        {data.album.displayArtist ||
                          data.album.artist ||
                          t("app.shared.unknownArtist")}
                      </Link>
                    ) : (
                      <Text>
                        {data?.album
                          ? data.album.displayArtist ||
                            data.album.artist ||
                            t("app.shared.unknownArtist")
                          : ""}
                      </Text>
                    ))}
                </Text>
              </HStack>
              <HStack className="mt-2 items-center">
                <Text className="text-primary-100">
                  {data?.album?.releaseTypes &&
                  data.album.releaseTypes.length > 0
                    ? formatReleaseTypes(data.album.releaseTypes, t)
                    : data?.album?.isCompilation
                      ? t("app.albums.typeCompilation")
                      : t("app.albums.typeAlbum")}{" "}
                  ⦁{" "}
                  {data?.album?.originalReleaseDate?.day &&
                  data?.album.originalReleaseDate?.month &&
                  data?.album.originalReleaseDate?.year
                    ? format(
                        parse(
                          `${data?.album.originalReleaseDate?.day}/${data?.album.originalReleaseDate?.month}/${data?.album.originalReleaseDate?.year}`,
                          "d/M/yyyy",
                          new Date(),
                        ),
                        "dd MMM yyyy",
                      )
                    : data?.album?.year}
                  {reissueYear
                    ? ` ⦁ ${t("app.albums.reissued", { year: reissueYear })}`
                    : null}
                </Text>
              </HStack>
              <HStack className="mt-4 items-center justify-between">
                <HStack className="items-center gap-x-4">
                  <AnimatedHeart
                    filled={!!data?.album?.starred}
                    onPress={
                      data?.album?.starred
                        ? handleUnfavoritePress
                        : handleFavoritePress
                    }
                  />
                  {capabilities.offlineDownload &&
                    (albumDownload.isRemoving ? (
                      <Box className="size-6 items-center justify-center">
                        <Spinner size="small" color={gray400} />
                      </Box>
                    ) : albumDownload.status === "downloading" ? (
                      <Download size={24} color={gray400} />
                    ) : albumDownload.status === "all" ? (
                      <FadeOutScaleDown onPress={handleRemoveOfflinePress}>
                        <DownloadedBadge size={24} />
                      </FadeOutScaleDown>
                    ) : (
                      <FadeOutScaleDown
                        onPress={handleSaveOfflinePress}
                        disabled={!isOnline}
                      >
                        <Box className="size-6 rounded-full border-2 border-gray-200 items-center justify-center">
                          <ArrowDown size={16} color={gray200} />
                        </Box>
                      </FadeOutScaleDown>
                    ))}
                  <FadeOutScaleDown
                    testID="album-menu-button"
                    onPress={handlePresentModalPress}
                  >
                    <EllipsisVertical color={white} />
                  </FadeOutScaleDown>
                </HStack>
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
                    // Offline, an album whose detail is only cached has nothing
                    // to play — pressing would leave the queue untouched.
                    disabled={!isActiveSource && !hasPlayableTracks}
                    testID="album-play-button"
                  />
                </HStack>
              </HStack>
            </VStack>
            {isGone ? (
              <Text className="text-primary-100 px-6 mt-6">
                {t("app.albums.goneMessage")}
              </Text>
            ) : (
              error && <ErrorDisplay error={error} />
            )}
          </LinearGradient>
        }
        ListFooterComponent={
          <VStack className="my-6">
            <Text className="text-white font-bold px-6">
              {`${t("app.shared.songCount", { count: data?.album?.songCount ?? 0 })} `}{" "}
              ⦁ {formatDuration(data?.album?.duration || 0)}
            </Text>
            {data?.album?.recordLabels?.map((recordLabel) => (
              <Text
                className="text-primary-100 text-sm px-6"
                key={recordLabel.name}
              >
                © {recordLabel.name}
              </Text>
            ))}
            {(() => {
              const moreAlbums = discoverMoreData?.artist?.album
                ?.filter((album) => album.id !== data?.album?.id)
                ?.slice(0, 4);
              if (
                !discoverMoreIsLoading &&
                !discoverMoreError &&
                !moreAlbums?.length
              ) {
                return null;
              }
              return (
                <VStack>
                  <HStack className="mt-6 mb-4 items-center justify-between gap-x-4 px-6">
                    <Heading
                      numberOfLines={1}
                      size="xl"
                      className="text-white flex-1 truncate"
                    >
                      {t("app.albums.moreFromArtist", {
                        artist: discoverMoreData?.artist?.name,
                      })}
                    </Heading>
                    <FadeOutScaleDown
                      href={{
                        pathname: "/artists/[id]/discography",
                        params: {
                          id: discoverMoreData?.artist?.id ?? "",
                          name: t("app.albums.moreFromArtist", {
                            artist: discoverMoreData?.artist?.name,
                          }),
                        },
                      }}
                    >
                      <Text numberOfLines={1} className="text-gray-200">
                        {t("app.albums.seeAll")}
                      </Text>
                    </FadeOutScaleDown>
                  </HStack>
                  {discoverMoreError ? (
                    <ErrorDisplay error={discoverMoreError} />
                  ) : (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerClassName="pl-6 mb-6"
                    >
                      {discoverMoreIsLoading
                        ? loadingData(4).map((placeholder, index) => (
                            <AlbumListItemSkeleton
                              key={`discover-more-${placeholder.id}`}
                              index={index}
                              layout="horizontal"
                            />
                          ))
                        : moreAlbums?.map((album, index) => (
                            <AlbumListItem
                              key={album.id}
                              album={album}
                              index={index}
                              layout="horizontal"
                            />
                          ))}
                    </ScrollView>
                  )}
                </VStack>
              );
            })()}
          </VStack>
        }
        ListEmptyComponent={<EmptyDisplay />}
        // contentContainerStyle={{ paddingHorizontal: 24 }}
        showsVerticalScrollIndicator={false}
      />
      <ShareOptionsSheet
        sheetRef={bottomSheetShareOptionsModalRef}
        onConfirm={createShareLink}
      />
      <CenteredBottomSheetModal
        ref={bottomSheetShareModalRef}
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
            <HStack className="items-center">
              <FadeOutScaleDown
                className="flex-row gap-x-4 items-center justify-between flex-1  overflow-hidden"
                onPress={handleCopyShareUrlPress}
              >
                {clipoardCopyDone ? (
                  <ClipboardCheck size={24} color={emerald500} />
                ) : (
                  <ClipboardIcon size={24} color={gray200} />
                )}
                <Text
                  className="text-lg text-gray-200 py-1 px-3 bg-primary-900 rounded-xl  flex-1 grow"
                  ellipsizeMode="tail"
                  numberOfLines={1}
                >
                  {clipboardText}
                </Text>
              </FadeOutScaleDown>
            </HStack>
          </Box>
        </BottomSheetScrollView>
      </CenteredBottomSheetModal>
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
          ref={sheetScrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ alignItems: "center" }}
        >
          <Box className="p-6 w-full mb-12">
            <HStack className="items-center">
              <ImageWithFallback
                source={
                  data?.album?.coverArt
                    ? {
                        uri: artworkUrl(
                          data?.album?.coverArt,
                          ARTWORK_THUMB_SIZE,
                        ),
                      }
                    : undefined
                }
                className="w-16 h-16 rounded-md aspect-square"
                alt="Album cover"
                fallback={
                  <Box className="w-16 h-16 aspect-square rounded-md bg-primary-800 items-center justify-center">
                    <Disc3 size={24} color={white} />
                  </Box>
                }
              />
              <VStack className="ml-4 flex-1">
                <Heading
                  className="text-white font-normal"
                  size="lg"
                  numberOfLines={1}
                >
                  {data?.album?.name}
                </Heading>
                <Text numberOfLines={1} className="text-md text-primary-100">
                  {data?.album?.artist}
                </Text>
              </VStack>
            </HStack>
            <VStack className="mt-6 gap-y-8">
              <FadeOutScaleDown onPress={handleAddAllToFavoritesPress}>
                <HStack className="items-center">
                  <Heart size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.albums.addAllToFavorites")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown onPress={handleAddToPlaylistPress}>
                <HStack className="items-center">
                  <PlusCircle size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.albums.addToPlaylist")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              {capabilities.offlineDownload &&
                albumDownload.status !== "none" &&
                albumDownload.drift.added.length +
                  albumDownload.drift.removed.length >
                  0 && (
                  <FadeOutScaleDown
                    onPress={handleUpdateOfflinePress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <RefreshCw size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.shared.offline.updateDownloads", {
                          added: albumDownload.drift.added.length,
                          removed: albumDownload.drift.removed.length,
                        })}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
              {capabilities.offlineDownload &&
                (albumDownload.isRemoving ? (
                  <HStack className="items-center">
                    <Box className="size-6 items-center justify-center">
                      <Spinner size="small" color={gray400} />
                    </Box>
                    <Text className="ml-4 text-lg text-gray-400">
                      {t("app.shared.offline.removingDownloads")}
                    </Text>
                  </HStack>
                ) : albumDownload.status === "downloading" ? (
                  <HStack className="items-center">
                    <Download size={24} color={gray400} />
                    <Text className="ml-4 text-lg text-gray-400">
                      {t("app.shared.offline.savingForOffline")} (
                      <CollectionDownloadedCount
                        trackedIds={albumDownload.trackedIds}
                      />
                      /{albumDownload.total})
                    </Text>
                  </HStack>
                ) : albumDownload.status === "all" ? (
                  <FadeOutScaleDown onPress={handleRemoveOfflinePress}>
                    <HStack className="items-center">
                      <X size={24} color={red500} />
                      <Text className="ml-4 text-lg text-red-400">
                        {t("app.shared.offline.removeOfflineDownloads")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                ) : (
                  <>
                    <FadeOutScaleDown
                      onPress={handleSaveOfflinePress}
                      disabled={!isOnline}
                    >
                      <HStack className="items-center">
                        <Box className="size-6 rounded-full bg-emerald-500 items-center justify-center">
                          <ArrowDown size={20} color={black} />
                        </Box>
                        <Text className="ml-4 text-lg text-emerald-400">
                          {t("app.shared.offline.saveForOfflineListening")}
                        </Text>
                      </HStack>
                    </FadeOutScaleDown>
                    {albumDownload.status === "partial" &&
                      albumDownload.isRegistered && (
                        <FadeOutScaleDown onPress={handleRemoveOfflinePress}>
                          <HStack className="items-center">
                            <X size={24} color={red500} />
                            <Text className="ml-4 text-lg text-red-400">
                              {t("app.shared.offline.removeOfflineDownloads")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                  </>
                ))}
              <FadeOutScaleDown
                onPress={handleGoToArtistPress}
                disabled={!artistReachable}
              >
                <HStack className="items-center">
                  <User size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.albums.goToArtist")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown onPress={handlePlayNextPress}>
                <HStack className="items-center">
                  <ListStart size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.albums.playNext")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown onPress={handleAddToQueuePress}>
                <HStack className="items-center">
                  <ListPlus size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.albums.addToQueue")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown
                testID="album-select-multiple-button"
                onPress={handleSelectMultiplePress}
                disabled={!albumTracks?.length}
              >
                <HStack className="items-center">
                  <ListChecks size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.albums.selectTracks")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              {isAlbumUnrecommended ? (
                <FadeOutScaleDown
                  testID="album-recommend-button"
                  onPress={handleRecommendAlbumPress}
                >
                  <HStack className="items-center">
                    <ThumbsUp size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.hiddenTracks.recommendAlbum")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              ) : (
                <FadeOutScaleDown
                  testID="album-unrecommend-button"
                  onPress={handleUnrecommendAlbumPress}
                >
                  <HStack className="items-center">
                    <ThumbsDown size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.hiddenTracks.unrecommendAlbum")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {capabilities.setRating && (
                <FadeOutScaleDown onPress={handleRatingPress}>
                  <HStack className="items-center justify-between">
                    <HStack className="items-center">
                      <Star size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.albums.rate")}
                      </Text>
                    </HStack>
                    <HStack className="items-center">
                      {!!data?.album?.userRating && (
                        <Text className="ml-4 text-lg text-emerald-500">
                          {data?.album?.userRating}/5
                        </Text>
                      )}
                    </HStack>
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
                      {t("app.albums.share")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {data?.album?.musicBrainzId && (
                <FadeOutScaleDown
                  onPress={handleMusicBrainzPress}
                  disabled={!isOnline}
                >
                  <HStack className="items-center">
                    <MusicBrainz width={24} height={24} fill={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.albums.musicBrainz")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {data?.album?.name && data?.album?.artist && (
                <FadeOutScaleDown
                  onPress={handleLastFMPress}
                  disabled={!isOnline}
                >
                  <HStack className="items-center">
                    <LastFM width={24} height={24} fill={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.albums.lastFM")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {fileDeletionAvailable && !!data?.album && (
                <DangerZone
                  onReveal={() => sheetScrollRef.current?.scrollToEnd()}
                  itemId={id}
                >
                  <DangerZoneDeleteRow
                    label={t("app.fileDeletion.deleteAlbum")}
                    onPress={() => {
                      bottomSheetModalRef.current?.dismiss();
                      setShowDeleteFilesDialog(true);
                    }}
                  />
                </DangerZone>
              )}
            </VStack>
          </Box>
        </BottomSheetScrollView>
      </CenteredBottomSheetModal>
      <RatingModal
        isOpen={showRatingModal}
        onClose={handleCloseRatingModal}
        title={t("app.albums.rateModalTitle")}
        value={data?.album?.userRating || 0}
        onConfirm={handleRatingChange}
        isPending={doSetRating.isPending}
      />
      <DeleteFilesDialog
        isOpen={showDeleteFilesDialog}
        onClose={() => setShowDeleteFilesDialog(false)}
        target={
          data?.album
            ? { kind: "album", id, name: data.album.name ?? "" }
            : null
        }
        onDeleted={(result) => {
          if (result.failed.length === 0 && !result.cancelled) {
            goBackOrHome(router);
          }
        }}
      />
      <RemoveDownloadsDialog
        isOpen={showRemoveDownloadsDialog}
        onClose={() => setShowRemoveDownloadsDialog(false)}
        onConfirm={handleConfirmRemoveOffline}
        trackedIds={albumDownload.trackedIds}
      />
    </Box>
  );
}
