import BottomSheet, {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as MediaLibrary from "expo-media-library";
import { useRouter } from "expo-router";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import AudioLines from "lucide-react-native/icons/audio-lines";
import PlusCircle from "lucide-react-native/icons/circle-plus";
import CircleX from "lucide-react-native/icons/circle-x";
import ClipboardIcon from "lucide-react-native/icons/clipboard";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Disc3 from "lucide-react-native/icons/disc-3";
import Download from "lucide-react-native/icons/download";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import Heart from "lucide-react-native/icons/heart";
import Info from "lucide-react-native/icons/info";
import ListChecks from "lucide-react-native/icons/list-checks";
import ListMusic from "lucide-react-native/icons/list-music";
import ListPlus from "lucide-react-native/icons/list-plus";
import ListStart from "lucide-react-native/icons/list-start";
import ListX from "lucide-react-native/icons/list-x";
import Radar from "lucide-react-native/icons/radar";
import Share2 from "lucide-react-native/icons/share-2";
import Sparkles from "lucide-react-native/icons/sparkles";
import Star from "lucide-react-native/icons/star";
import ThumbsDown from "lucide-react-native/icons/thumbs-down";
import ThumbsUp from "lucide-react-native/icons/thumbs-up";
import User from "lucide-react-native/icons/user";
import UserCheck from "lucide-react-native/icons/user-check";
import Waypoints from "lucide-react-native/icons/waypoints";
import X from "lucide-react-native/icons/x";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Linking, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import MusicBrainz from "@/assets/images/musicbrainz.svg";
import CenteredBottomSheetModal, {
  renderBackdrop,
} from "@/components/CenteredBottomSheetModal";
import DangerZone, {
  DangerZoneDeleteRow,
} from "@/components/deletion/DangerZone";
import DeleteFilesDialog, {
  type DeletionTarget,
} from "@/components/deletion/DeleteFilesDialog";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import FrozenWhileHidden from "@/components/FrozenWhileHidden";
import RatingModal from "@/components/RatingModal";
import ShareOptionsSheet from "@/components/shares/ShareOptionsSheet";
import TrackInfoModal from "@/components/tracks/TrackInfoModal";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Icon } from "@/components/ui/icon";
import { Image } from "@/components/ui/image";
import {
  Modal,
  ModalBackdrop,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
} from "@/components/ui/modal";
import { Text } from "@/components/ui/text";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { VStack } from "@/components/ui/vstack";
import {
  useSetRating,
  useStar,
  useUnstar,
} from "@/hooks/backend/useMediaAnnotation";
import { useUpdatePlaylist } from "@/hooks/backend/usePlaylists";
import { useCreateShare } from "@/hooks/backend/useSharing";
import { useCanTranscodeShares } from "@/hooks/navidrome/useShares";
import {
  useDownloadProgress,
  useIsCollectionAvailableOffline,
  useIsDetailCached,
  useIsTrackAvailableOffline,
} from "@/hooks/offline";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useCenteredSheetLayout } from "@/hooks/useCenteredSheetLayout";
import { useFileDeletionAvailable } from "@/hooks/useFileDeletion";
import {
  useBlockedArtist,
  useHiddenReason,
  useUnrecommendedCause,
  useUnrecommendedReason,
} from "@/hooks/useHiddenTracks";
import { useHiddenTracksToast } from "@/hooks/useHiddenTracksToast";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useLiveSong } from "@/hooks/useLiveSong";
import { usePersistentBottomSheet } from "@/hooks/usePersistentBottomSheet";
import { useQueueRemovalToast } from "@/hooks/useQueueRemovalToast";
import type { ShareLinkOptions } from "@/services/backend/sharing";
import { isTlsTrustFailure } from "@/services/errorReporting";
import {
  allowArtist,
  allowTrack,
  hideTrack,
  recommendCause,
  recommendTrack,
  restoreToQueue,
  unhideTrack,
  unrecommendTrack,
} from "@/services/hiddenTracks";
import { isPermanentWriteRefusal } from "@/services/notFound";
import { offlineDownloadService } from "@/services/offline";
import type { Child, PlaylistWithSongs } from "@/services/openSubsonic/types";
import { saveTrackToDevice } from "@/services/saveTrackToDevice";
import useAudioMuse, {
  selectSimilarTracksAvailable,
  selectSongPathAvailable,
} from "@/stores/audioMuse";
import usePlaylistsStore from "@/stores/playlists";
import usePlaylistTargets from "@/stores/playlistTargets";
import useQueue, { type QueueTrack, upcomingIndicesOf } from "@/stores/queue";
import useTrackSelection from "@/stores/trackSelection";
import { ARTWORK_THUMB_SIZE, artworkUrl } from "@/utils/artwork";
import { childToTrack } from "@/utils/childToTrack";
import { logError } from "@/utils/log";
import { TOAST_DURATION } from "@/utils/toastDuration";
import {
  recommendCauseLabel,
  recommendedCauseMessage,
} from "@/utils/unrecommendedCauseText";

export interface TrackActionsContextValue {
  index?: number;
  handleRemoveFromPlaylist?: (index: string) => void;
  queueIndex?: number;
}

export interface TrackActionsApi {
  open: (track: Child, ctx?: TrackActionsContextValue) => void;
  // Direct action entry points (used by the track-row swipe gesture) that skip
  // the bottom sheet. They reuse the same mutations/navigation/toasts as the
  // sheet, but operate on an explicit track passed by the caller.
  addToQueue: (track: Child) => void;
  playNext: (track: Child) => void;
  addToPlaylist: (track: Child) => void;
  showInfo: (track: Child) => void;
  rate: (track: Child) => void;
  toggleFavorite: (track: Child) => void;
}

// From the Queue screen the sheet knows the exact row; anywhere else it only
// knows the id, so every upcoming copy of the track goes.
function removableQueueIndices(
  queue: QueueTrack[],
  currentIndex: number | null,
  trackId: string,
  queueIndex: number | undefined,
): number[] {
  if (queueIndex === undefined) {
    return upcomingIndicesOf(queue, currentIndex, trackId);
  }
  return queueIndex > (currentIndex ?? -1) && queue[queueIndex]?.id === trackId
    ? [queueIndex]
    : [];
}

const TrackActionsContext = createContext<TrackActionsApi | null>(null);

export function useTrackActions(): TrackActionsApi {
  const ctx = useContext(TrackActionsContext);
  if (!ctx) {
    throw new Error(
      "useTrackActions must be used within a TrackActionsProvider",
    );
  }
  return ctx;
}

export function TrackActionsProvider({ children }: { children: ReactNode }) {
  const [white, black, emerald500, gray200, gray400, red500] =
    Uniwind.getCSSVariable([
      "--color-white",
      "--color-black",
      "--color-emerald-500",
      "--color-gray-200",
      "--color-gray-400",
      "--color-red-500",
    ]) as string[];
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const capabilities = useCapabilities();
  const isOnline = useIsOnline();
  const audioMuseSimilarAvailable = useAudioMuse(selectSimilarTracksAvailable);
  const audioMuseSongPathAvailable = useAudioMuse(selectSongPathAvailable);
  const [permissionResponse, requestPermission] = MediaLibrary.usePermissions();
  const showRemovalToast = useQueueRemovalToast();
  const showHiddenToast = useHiddenTracksToast();

  // Only `mutate` is referentially stable on a mutation result, and the
  // memoized `api` below reaches every track row through context — depend on
  // it rather than on the mutation object, which changes on every transition.
  const doFavorite = useStar();
  const doUnfavorite = useUnstar();
  const doShare = useCreateShare();
  const canTranscodeShares = useCanTranscodeShares();
  const doSetRating = useSetRating();
  const doUpdatePlaylist = useUpdatePlaylist();

  // The playlist this session last added to (stores/playlistTargets.ts), used
  // for the one-tap row below. Filtered against the known-deleted set so a
  // playlist removed since is not offered.
  const lastTarget = usePlaylistTargets((state) => state.recentTargets[0]);
  const isLastTargetDeleted = usePlaylistsStore((state) =>
    lastTarget ? !!state.deletedPlaylists[lastTarget.id] : false,
  );
  const quickTarget = lastTarget && !isLastTargetDeleted ? lastTarget : null;

  const [track, setTrack] = useLiveSong();
  // Scoped to the open track: this provider sits at the root, and watching the
  // whole downloaded map re-rendered it on every finished download (#205).
  const isDownloaded = useIsTrackAvailableOffline(track?.id ?? "");
  const downloadProgress = useDownloadProgress(track?.id ?? "");
  const isDownloading =
    downloadProgress?.status === "downloading" ||
    downloadProgress?.status === "pending";
  const [ctx, setCtx] = useState<TrackActionsContextValue>({});
  const hiddenReason = useHiddenReason(track);
  const blockedArtist = useBlockedArtist(track);
  const isTrackHidden = hiddenReason != null;
  const unrecommendedReason = useUnrecommendedReason(track);
  const unrecommendedCause = useUnrecommendedCause(track);
  const isUpcomingInQueue = useQueue((state) =>
    track
      ? removableQueueIndices(
          state.queue,
          state.currentIndex,
          track.id,
          ctx.queueIndex,
        ).length > 0
      : false,
  );
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showCreditsModal, setShowCreditsModal] = useState(false);
  const [showRatingModal, setShowRatingModal] = useState(false);
  const fileDeletionAvailable = useFileDeletionAvailable();
  const [deleteTarget, setDeleteTarget] = useState<DeletionTarget | null>(null);
  const [clipboardText, setClipboardText] = useState("");
  const [clipoardCopyDone, setClipoardCopyDone] = useState(false);

  const {
    sheetRef: menuRef,
    scrollRef: sheetScrollRef,
    openCount: menuOpenCount,
    visible: menuVisible,
    requestOpen: requestMenuOpen,
    close: closeMenu,
    handleChange: handleMenuChange,
  } = usePersistentBottomSheet();
  const { style: menuStyle, ...menuLayout } = useCenteredSheetLayout();
  const bottomSheetShareModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetShareOptionsModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetArtistsModalRef = useRef<BottomSheetModal>(null);

  const open = useCallback(
    (nextTrack: Child, nextCtx: TrackActionsContextValue = {}) => {
      setTrack(nextTrack);
      setCtx(nextCtx);
      requestMenuOpen();
    },
    [requestMenuOpen, setTrack],
  );

  const addToQueue = useCallback(
    (target: Child) => {
      const added = useQueue.getState().addToQueue(childToTrack(target));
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
    },
    [toast, t],
  );

  const playNext = useCallback(
    (target: Child) => {
      const added = useQueue.getState().enqueueNext(childToTrack(target));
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
    },
    [toast, t],
  );

  const addToPlaylist = useCallback(
    (target: Child) => {
      router.navigate({
        pathname: "/playlists/add-to-playlist",
        params: { ids: [target.id] },
      });
    },
    [router],
  );

  const showInfo = useCallback(
    (target: Child) => {
      setTrack(target);
      setShowInfoModal(true);
    },
    [setTrack],
  );

  const rate = useCallback(
    (target: Child) => {
      setTrack(target);
      setShowRatingModal(true);
    },
    [setTrack],
  );

  const favorite = useCallback(
    (target: Child) => {
      doFavorite.mutate(
        { id: target.id, song: target },
        {
          onSuccess: () => {
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.default,
              render: () => (
                <Toast action="success">
                  <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("app.tracks.favoriteSuccessMessage")}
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
                    {t("app.tracks.favoriteErrorMessage")}
                  </ToastDescription>
                </Toast>
              ),
            });
          },
        },
      );
    },
    [doFavorite.mutate, toast, t],
  );

  const unfavorite = useCallback(
    (target: Child) => {
      doUnfavorite.mutate(
        { id: target.id, song: target },
        {
          onSuccess: () => {
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.default,
              render: () => (
                <Toast action="success">
                  <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("app.tracks.unfavoriteSuccessMessage")}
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
                    {t("app.tracks.unfavoriteErrorMessage")}
                  </ToastDescription>
                </Toast>
              ),
            });
          },
        },
      );
    },
    [doUnfavorite.mutate, toast, t],
  );

  const toggleFavorite = useCallback(
    (target: Child) => {
      if (target.starred) {
        unfavorite(target);
      } else {
        favorite(target);
      }
    },
    [favorite, unfavorite],
  );

  const trackArtists = track?.artists?.length
    ? track.artists
    : track?.artistId
      ? [{ id: track.artistId, name: track.artist ?? "" }]
      : [];
  const hasMultipleArtists = trackArtists.length > 1;
  const inPlaylistContext = !!ctx.handleRemoveFromPlaylist;
  const primaryArtistId = trackArtists[0]?.id ?? track?.artistId;
  const albumDetailCached = useIsDetailCached(
    track?.albumId ? ["album", track.albumId] : null,
  );
  const albumDownloaded = useIsCollectionAvailableOffline(
    "album",
    track?.albumId,
  );
  const albumReachable = albumDetailCached || albumDownloaded;
  const artistDetailCached = useIsDetailCached(
    primaryArtistId ? ["artist", primaryArtistId] : null,
  );
  const artistReachable = !!primaryArtistId && artistDetailCached;

  const handleGoToArtistPress = () => {
    closeMenu();
    if (hasMultipleArtists) {
      bottomSheetArtistsModalRef.current?.present();
      return;
    }
    const artistId = trackArtists[0]?.id ?? track?.artistId;
    if (artistId) {
      router.navigate(`/artists/${artistId}`);
    }
  };

  const handleArtistPickPress = (artistId: string) => {
    bottomSheetArtistsModalRef.current?.dismiss();
    router.navigate(`/artists/${artistId}`);
  };

  const handleGoToAlbumPress = () => {
    if (!track?.albumId) return;
    closeMenu();
    router.navigate(`/albums/${track.albumId}`);
  };

  const handleFavoritePress = () => {
    if (!track) return;
    favorite(track);
  };

  const handlePlayNextPress = () => {
    if (!track) return;
    const added = useQueue.getState().enqueueNext(childToTrack(track));
    closeMenu();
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
    if (!track) return;
    const added = useQueue.getState().addToQueue(childToTrack(track));
    closeMenu();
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

  const handleRemoveFromQueuePress = () => {
    if (!track) return;
    closeMenu();
    const { queue, currentIndex, removeAtIndices } = useQueue.getState();
    const indices = removableQueueIndices(
      queue,
      currentIndex,
      track.id,
      ctx.queueIndex,
    );
    if (indices.length === 0) return;
    const removed = indices.map((index) => ({ track: queue[index], index }));
    removeAtIndices(indices);
    showRemovalToast(removed);
  };

  const handleHidePress = () => {
    if (!track) return;
    closeMenu();
    const hidden = track;
    const removed = hideTrack(hidden);
    showHiddenToast(
      t("app.hiddenTracks.trackHiddenMessage", { title: hidden.title }),
      () => {
        unhideTrack(hidden.id);
        restoreToQueue(removed);
      },
    );
  };

  const handleUnhidePress = () => {
    if (!track) return;
    closeMenu();
    unhideTrack(track.id);
    showHiddenToast(
      t("app.hiddenTracks.trackUnhiddenMessage", { title: track.title }),
    );
  };

  const handleAllowTrackPress = () => {
    if (!track) return;
    closeMenu();
    allowTrack(track);
    showHiddenToast(
      t("app.hiddenTracks.trackAllowedMessage", { title: track.title }),
    );
  };

  const handleAllowArtistPress = () => {
    if (!blockedArtist) return;
    closeMenu();
    allowArtist(blockedArtist.id);
    showHiddenToast(
      t("app.hiddenTracks.artistAllowedMessage", {
        name: blockedArtist.name || t("app.shared.unknownArtist"),
      }),
    );
  };

  const handleUnrecommendPress = () => {
    if (!track) return;
    closeMenu();
    const unrecommended = track;
    const removed = unrecommendTrack(unrecommended);
    showHiddenToast(
      t("app.hiddenTracks.trackUnrecommendedMessage", {
        title: unrecommended.title,
      }),
      () => {
        recommendTrack(unrecommended.id);
        restoreToQueue(removed);
      },
    );
  };

  const handleRecommendPress = () => {
    if (!track) return;
    closeMenu();
    recommendTrack(track.id);
    showHiddenToast(
      t("app.hiddenTracks.trackRecommendedMessage", { title: track.title }),
    );
  };

  const handleRecommendCausePress = () => {
    if (!unrecommendedCause) return;
    closeMenu();
    recommendCause(unrecommendedCause);
    showHiddenToast(recommendedCauseMessage(t, unrecommendedCause));
  };

  const createShareLink = (options?: ShareLinkOptions) => {
    if (!track) return;
    doShare.mutate(
      { id: track.id, ...options },
      {
        onSuccess: (data) => {
          closeMenu();
          setClipboardText(data?.shares?.share?.[0]?.url ?? "");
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
    if (!track) return;
    if (canTranscodeShares) {
      closeMenu();
      bottomSheetShareOptionsModalRef.current?.present();
      return;
    }
    createShareLink();
  };

  const handleAddToPlaylistPress = () => {
    if (!track) return;
    closeMenu();
    router.navigate({
      pathname: "/playlists/add-to-playlist",
      params: { ids: [track.id] },
    });
  };

  // The whole point of this row is to skip the add-to-playlist screen, so it
  // deliberately does no `fetchQuery`: the duplicate check reads whatever copy
  // of the playlist react-query already has and simply doesn't fire when there
  // is none. A duplicate slipping through is a far smaller cost than a network
  // round trip on the one action that exists to be instant.
  const handleQuickAddToPlaylistPress = () => {
    if (!track || !quickTarget) return;
    closeMenu();
    const cached = queryClient.getQueryData<{ playlist: PlaylistWithSongs }>([
      "playlist",
      quickTarget.id,
    ]);
    if (cached?.playlist.entry?.some((entry) => entry.id === track.id)) {
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="info">
            <ToastTitle>{t("app.playlists.duplicateTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.tracks.alreadyInPlaylistMessage", {
                name: quickTarget.name,
              })}
            </ToastDescription>
          </Toast>
        ),
      });
      return;
    }
    doUpdatePlaylist.mutate(
      { id: quickTarget.id, songIdToAdd: [track.id] },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: ["playlist", quickTarget.id],
          });
          queryClient.invalidateQueries({ queryKey: ["playlists"] });
          usePlaylistTargets.getState().recordTargets([quickTarget]);
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.playlists.addTrackSuccessMessage", { count: 1 })}
                </ToastDescription>
              </Toast>
            ),
          });
        },
        onError: (error) => {
          logError(error);
          // A playlist that refuses the add (deleted, or one this Jellyfin user
          // may not edit) must stop being offered as the shortcut — but only
          // that: a timeout or a 5xx says nothing about the playlist, and
          // dropping the row for the rest of the session on a wifi blip costs
          // the user the whole add-to-playlist screen to get it back.
          if (isPermanentWriteRefusal(error)) {
            usePlaylistTargets.getState().forget(quickTarget.id);
          }
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="error">
                <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.playlists.addTrackErrorMessage", { count: 1 })}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
  };

  const handleSelectMultiplePress = () => {
    if (!track) return;
    closeMenu();
    useTrackSelection.getState().enter(track);
  };

  const handleRemoveFromPlaylistPress = () => {
    closeMenu();
    if (ctx.handleRemoveFromPlaylist && ctx.index !== undefined) {
      ctx.handleRemoveFromPlaylist(ctx.index.toString());
    }
  };

  const handleInfoPress = () => {
    closeMenu();
    setShowInfoModal(true);
  };

  const handleDeleteFilePress = () => {
    if (!track) return;
    closeMenu();
    setDeleteTarget({
      kind: "tracks",
      tracks: [{ id: track.id, title: track.title, albumId: track.albumId }],
    });
  };

  const handleSimilarSongsPress = () => {
    if (!track) return;
    closeMenu();
    router.navigate({
      pathname: "/tracks/[id]/similar",
      params: { id: track.id, title: track.title, artist: track.artist },
    });
  };

  const handleAudioMuseSimilarPress = () => {
    if (!track) return;
    closeMenu();
    router.navigate({
      pathname: "/tracks/[id]/audiomuse-similar",
      params: { id: track.id, title: track.title },
    });
  };

  // Seeds only the start: the path needs somewhere to go, which is picked in the
  // screen.
  const handleAudioMuseSongPathPress = () => {
    if (!track) return;
    closeMenu();
    router.navigate({
      pathname: "/playlists/new-path",
      params: {
        startId: track.id,
        startTitle: track.title ?? "",
        startAuthor: track.artist ?? "",
      },
    });
  };

  const handleCloseInfoModal = () => setShowInfoModal(false);

  const handleCreditsPress = () => {
    closeMenu();
    setShowCreditsModal(true);
  };

  const handleCloseCreditsModal = () => setShowCreditsModal(false);

  const hasCredits =
    !!track?.displayAlbumArtist ||
    !!track?.displayComposer ||
    !!track?.contributors?.length;

  const handleDownloadPress = async () => {
    if (!track) return;
    closeMenu();
    if (permissionResponse?.status !== "granted") {
      await requestPermission();
    }
    try {
      await saveTrackToDevice(track);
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

  const handleRatingPress = () => {
    closeMenu();
    setShowRatingModal(true);
  };

  const handleCloseRatingModal = () => setShowRatingModal(false);

  const handleRatingChange = (rating: number) => {
    if (!track) return;
    doSetRating.mutate(
      { id: track.id, rating },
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
                  {t("app.tracks.rateSuccessMessage")}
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
                  {t("app.tracks.rateErrorMessage")}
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

  const handleMusicBrainzPress = async () => {
    if (!track) return;
    closeMenu();
    if (
      track?.musicBrainzId &&
      (await Linking.canOpenURL(
        `https://musicbrainz.org/recording/${track?.musicBrainzId}`,
      ))
    ) {
      Linking.openURL(
        `https://musicbrainz.org/recording/${track?.musicBrainzId}`,
      );
    }
  };

  const handleOfflineDownloadPress = async () => {
    if (!track) return;
    closeMenu();
    try {
      await offlineDownloadService.downloadTrack(track);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.tracks.offlineDownloadSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error downloading track for offline:", error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.tracks.offlineDownloadErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  const handleRemoveOfflineDownloadPress = async () => {
    if (!track) return;
    closeMenu();
    try {
      await offlineDownloadService.removeDownloadedTrack(track.id);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.tracks.removeOfflineDownloadSuccessMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error removing offline download:", error);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.tracks.removeOfflineDownloadErrorMessage")}
            </ToastDescription>
          </Toast>
        ),
      });
    }
  };

  const api = useMemo<TrackActionsApi>(
    () => ({
      open,
      addToQueue,
      playNext,
      addToPlaylist,
      showInfo,
      rate,
      toggleFavorite,
    }),
    [open, addToQueue, playNext, addToPlaylist, showInfo, rate, toggleFavorite],
  );

  return (
    <TrackActionsContext.Provider value={api}>
      {children}
      <CenteredBottomSheetModal
        ref={bottomSheetArtistsModalRef}
        enableHalfExpand={false}
        backgroundStyle={{ backgroundColor: "rgb(41, 41, 41)" }}
        handleIndicatorStyle={{ backgroundColor: "#b3b3b3" }}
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
      </CenteredBottomSheetModal>
      <ShareOptionsSheet
        sheetRef={bottomSheetShareOptionsModalRef}
        onConfirm={createShareLink}
      />
      <CenteredBottomSheetModal
        ref={bottomSheetShareModalRef}
        enableHalfExpand={false}
        backgroundStyle={{ backgroundColor: "rgb(41, 41, 41)" }}
        handleIndicatorStyle={{ backgroundColor: "#b3b3b3" }}
      >
        <BottomSheetScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ alignItems: "center" }}
        >
          <Box className="p-6 w-full mb-12">
            <HStack className="items-center">
              <FadeOutScaleDown
                testID="share-copy-button"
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
      {/* gorhom leaves a closed sheet where it was when the window grows (a
          rotation to portrait), which put it on screen. `collapsable` keeps
          the native view in place, so opening only updates its props. */}
      <View
        collapsable={false}
        pointerEvents={menuVisible ? "box-none" : "none"}
        style={[StyleSheet.absoluteFill, { opacity: menuVisible ? 1 : 0 }]}
      >
        <FrozenWhileHidden visible={menuVisible} updateOnHide>
          <BottomSheet
            ref={menuRef}
            index={-1}
            enablePanDownToClose
            {...menuLayout}
            style={menuStyle}
            // Like a modal's, the backdrop only exists while the sheet is shown: a
            // transparent one left over the whole app would still be a screen-reader
            // button.
            backdropComponent={menuVisible ? renderBackdrop : undefined}
            onChange={handleMenuChange}
            backgroundStyle={{ backgroundColor: "rgb(41, 41, 41)" }}
            handleIndicatorStyle={{ backgroundColor: "#b3b3b3" }}
          >
            <BottomSheetScrollView
              ref={sheetScrollRef}
              accessibilityElementsHidden={!menuVisible}
              importantForAccessibility={
                menuVisible ? "auto" : "no-hide-descendants"
              }
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ alignItems: "center" }}
            >
              <FrozenWhileHidden visible={menuVisible}>
                {track && (
                  <Box className="p-6 w-full mb-12">
                    <HStack className="items-center">
                      {track.coverArt ? (
                        <Image
                          source={{
                            uri: artworkUrl(track.coverArt, ARTWORK_THUMB_SIZE),
                          }}
                          className="w-16 h-16 rounded-md aspect-square"
                          alt="Track cover"
                        />
                      ) : (
                        <Box className="w-16 h-16 aspect-square rounded-md bg-primary-800 items-center justify-center">
                          <AudioLines size={24} color={white} />
                        </Box>
                      )}
                      <VStack className="ml-4 flex-1">
                        <Heading
                          className="text-white font-normal"
                          size="lg"
                          numberOfLines={1}
                        >
                          {track.title}
                        </Heading>
                        <Text
                          numberOfLines={1}
                          className="text-md text-primary-100"
                        >
                          {track.artist || t("app.shared.unknownArtist")} ⦁{" "}
                          {track.album || t("app.shared.unknownAlbum")}
                        </Text>
                      </VStack>
                    </HStack>
                    <VStack className="mt-6 gap-y-8">
                      {!track.starred && (
                        <FadeOutScaleDown onPress={handleFavoritePress}>
                          <HStack className="items-center">
                            <Heart size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.tracks.addToFavorites")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {quickTarget && (
                        <FadeOutScaleDown
                          testID="track-quick-add-to-playlist-button"
                          onPress={handleQuickAddToPlaylistPress}
                        >
                          <HStack className="items-center">
                            <PlusCircle size={24} color={gray200} />
                            <Text
                              className="ml-4 text-lg text-gray-200 flex-1"
                              numberOfLines={1}
                            >
                              {t("app.tracks.addToLastPlaylist", {
                                name: quickTarget.name,
                              })}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      <FadeOutScaleDown onPress={handleAddToPlaylistPress}>
                        <HStack className="items-center">
                          <PlusCircle size={24} color={gray200} />
                          <Text className="ml-4 text-lg text-gray-200">
                            {inPlaylistContext
                              ? t("app.tracks.addToAnotherPlaylist")
                              : t("app.tracks.addToPlaylist")}
                          </Text>
                        </HStack>
                      </FadeOutScaleDown>
                      {inPlaylistContext && (
                        <FadeOutScaleDown
                          onPress={handleRemoveFromPlaylistPress}
                        >
                          <HStack className="items-center">
                            <CircleX size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.tracks.removeFromPlaylist")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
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
                      {track.albumId && (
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
                      {!isTrackHidden && (
                        <FadeOutScaleDown onPress={handlePlayNextPress}>
                          <HStack className="items-center">
                            <ListStart size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.tracks.playNext")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {!isTrackHidden && (
                        <FadeOutScaleDown onPress={handleAddToQueuePress}>
                          <HStack className="items-center">
                            <ListPlus size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.tracks.addToQueue")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {isUpcomingInQueue && (
                        <FadeOutScaleDown
                          testID="track-remove-from-queue-button"
                          onPress={handleRemoveFromQueuePress}
                        >
                          <HStack className="items-center">
                            <ListX size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.queue.removeFromQueue")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {hiddenReason === null && (
                        <FadeOutScaleDown
                          testID="track-hide-button"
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
                      {hiddenReason === "track" && (
                        <FadeOutScaleDown
                          testID="track-unhide-button"
                          onPress={handleUnhidePress}
                        >
                          <HStack className="items-center">
                            <Eye size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.hiddenTracks.unhideTrack")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {hiddenReason === "artist" && (
                        <FadeOutScaleDown
                          testID="track-allow-button"
                          onPress={handleAllowTrackPress}
                        >
                          <HStack className="items-center">
                            <Eye size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.hiddenTracks.allowTrack")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {hiddenReason === "artist" && blockedArtist && (
                        <FadeOutScaleDown
                          testID="track-allow-artist-button"
                          onPress={handleAllowArtistPress}
                        >
                          <HStack className="items-center">
                            <UserCheck size={24} color={gray200} />
                            <Text
                              className="ml-4 text-lg text-gray-200 flex-1"
                              numberOfLines={1}
                            >
                              {t("app.hiddenTracks.allowArtistNamed", {
                                name:
                                  blockedArtist.name ||
                                  t("app.shared.unknownArtist"),
                              })}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {hiddenReason === null &&
                        unrecommendedReason === null && (
                          <FadeOutScaleDown
                            testID="track-unrecommend-button"
                            onPress={handleUnrecommendPress}
                          >
                            <HStack className="items-center">
                              <ThumbsDown size={24} color={gray200} />
                              <Text className="ml-4 text-lg text-gray-200">
                                {t("app.hiddenTracks.unrecommendTrack")}
                              </Text>
                            </HStack>
                          </FadeOutScaleDown>
                        )}
                      {hiddenReason === null &&
                        unrecommendedReason === "track" && (
                          <FadeOutScaleDown
                            testID="track-recommend-button"
                            onPress={handleRecommendPress}
                          >
                            <HStack className="items-center">
                              <ThumbsUp size={24} color={gray200} />
                              <Text className="ml-4 text-lg text-gray-200">
                                {t("app.hiddenTracks.recommendTrack")}
                              </Text>
                            </HStack>
                          </FadeOutScaleDown>
                        )}
                      {hiddenReason === null && unrecommendedCause && (
                        <FadeOutScaleDown
                          testID={`track-recommend-${unrecommendedCause.kind}-button`}
                          onPress={handleRecommendCausePress}
                        >
                          <HStack className="items-center">
                            <ThumbsUp size={24} color={gray200} />
                            <Text
                              className="ml-4 text-lg text-gray-200 flex-1"
                              numberOfLines={1}
                            >
                              {recommendCauseLabel(t, unrecommendedCause)}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      <FadeOutScaleDown
                        testID="track-select-multiple-button"
                        onPress={handleSelectMultiplePress}
                      >
                        <HStack className="items-center">
                          <ListChecks size={24} color={gray200} />
                          <Text className="ml-4 text-lg text-gray-200">
                            {t("app.tracks.selectMultiple")}
                          </Text>
                        </HStack>
                      </FadeOutScaleDown>
                      {capabilities.offlineDownload &&
                        !isDownloading &&
                        !isDownloaded && (
                          <FadeOutScaleDown
                            onPress={handleOfflineDownloadPress}
                            disabled={!isOnline}
                          >
                            <HStack className="items-center">
                              <Box className="size-6 rounded-full bg-emerald-500 items-center justify-center">
                                <ArrowDown size={20} color={black} />
                              </Box>
                              <Text className="ml-4 text-lg text-emerald-400">
                                {t("app.tracks.downloadForOffline")}
                              </Text>
                            </HStack>
                          </FadeOutScaleDown>
                        )}
                      {capabilities.offlineDownload && isDownloading && (
                        <HStack className="items-center">
                          <Download size={24} color={gray400} />
                          <Text className="ml-4 text-lg text-gray-400">
                            {t("app.tracks.downloadingForOffline")} (
                            {downloadProgress?.progress || 0}%)
                          </Text>
                        </HStack>
                      )}
                      {capabilities.offlineDownload && isDownloaded && (
                        <FadeOutScaleDown
                          onPress={handleRemoveOfflineDownloadPress}
                        >
                          <HStack className="items-center">
                            <X size={24} color={red500} />
                            <Text className="ml-4 text-lg text-red-400">
                              {t("app.tracks.removeOfflineDownload")}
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
                                {t("app.tracks.rate")}
                              </Text>
                            </HStack>
                            <HStack className="items-center">
                              {track?.userRating && (
                                <Text className="ml-4 text-lg text-emerald-500">
                                  {track?.userRating}/5
                                </Text>
                              )}
                            </HStack>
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
                      {hasCredits && (
                        <FadeOutScaleDown onPress={handleCreditsPress}>
                          <HStack className="items-center">
                            <ListMusic size={24} color={gray200} />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.tracks.showCredits")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {track?.musicBrainzId && (
                        <FadeOutScaleDown
                          onPress={handleMusicBrainzPress}
                          disabled={!isOnline}
                        >
                          <HStack className="items-center">
                            <MusicBrainz
                              width={24}
                              height={24}
                              fill={gray200}
                            />
                            <Text className="ml-4 text-lg text-gray-200">
                              {t("app.tracks.musicBrainz")}
                            </Text>
                          </HStack>
                        </FadeOutScaleDown>
                      )}
                      {fileDeletionAvailable && (
                        <DangerZone
                          key={menuOpenCount}
                          onReveal={() => sheetScrollRef.current?.scrollToEnd()}
                          itemId={track.id}
                        >
                          <DangerZoneDeleteRow
                            label={t("app.fileDeletion.deleteTrack")}
                            onPress={handleDeleteFilePress}
                          />
                        </DangerZone>
                      )}
                    </VStack>
                  </Box>
                )}
              </FrozenWhileHidden>
            </BottomSheetScrollView>
          </BottomSheet>
        </FrozenWhileHidden>
      </View>
      <RatingModal
        isOpen={showRatingModal}
        onClose={handleCloseRatingModal}
        title={t("app.tracks.rateModalTitle")}
        value={track?.userRating || 0}
        onConfirm={handleRatingChange}
        isPending={doSetRating.isPending}
        closeButtonTestID="track-rating-close-button"
      />
      <DeleteFilesDialog
        isOpen={deleteTarget != null}
        onClose={() => setDeleteTarget(null)}
        target={deleteTarget}
      />
      <TrackInfoModal
        isOpen={showInfoModal}
        onClose={handleCloseInfoModal}
        track={track}
      />
      <Modal
        isOpen={showCreditsModal}
        onClose={handleCloseCreditsModal}
        closeOnOverlayClick
      >
        <ModalBackdrop />
        <ModalContent
          className="bg-primary-800 border-primary-600 max-h-[80%]"
          style={{ marginBottom: insets.bottom, marginTop: insets.top }}
        >
          <ModalHeader>
            <Heading className="text-white">
              {t("app.tracks.creditsModalTitle")}
            </Heading>
            <ModalCloseButton testID="track-credits-close-button">
              <Icon as={X} size="md" className="color-white" />
            </ModalCloseButton>
          </ModalHeader>
          <ModalBody className="mb-0 pb-0" showsVerticalScrollIndicator={false}>
            {track && (
              <VStack className="gap-y-2">
                {track.displayAlbumArtist && (
                  <VStack className="border-b border-primary-600 py-2">
                    <Text className="text-primary-100 text-sm">
                      {t("app.tracks.creditsModal.albumArtist")}
                    </Text>
                    <Text className="text-white">
                      {track.displayAlbumArtist}
                    </Text>
                  </VStack>
                )}
                {track.displayComposer && (
                  <VStack className="border-b border-primary-600 py-2">
                    <Text className="text-primary-100 text-sm">
                      {t("app.tracks.creditsModal.composer")}
                    </Text>
                    <Text className="text-white">{track.displayComposer}</Text>
                  </VStack>
                )}
                {track.contributors?.map((contributor, index) => (
                  <VStack
                    // biome-ignore lint/suspicious/noArrayIndexKey: a contributor can repeat with the same role and artist
                    key={`${contributor.role}-${contributor.artist.id}-${index}`}
                    className="border-b border-primary-600 py-2"
                  >
                    <Text className="text-primary-100 text-sm">
                      {contributor.subRole
                        ? `${contributor.role} · ${contributor.subRole}`
                        : contributor.role}
                    </Text>
                    <Text className="text-white">
                      {contributor.artist.name}
                    </Text>
                  </VStack>
                ))}
              </VStack>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </TrackActionsContext.Provider>
  );
}
