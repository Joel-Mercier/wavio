import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import ArrowDown from "lucide-react-native/icons/arrow-down";
import ArrowLeft from "lucide-react-native/icons/arrow-left";
import ArrowUp from "lucide-react-native/icons/arrow-up";
import Camera from "lucide-react-native/icons/camera";
import ClipboardIcon from "lucide-react-native/icons/clipboard";
import ClipboardCheck from "lucide-react-native/icons/clipboard-check";
import Clock from "lucide-react-native/icons/clock";
import Download from "lucide-react-native/icons/download";
import EllipsisVertical from "lucide-react-native/icons/ellipsis-vertical";
import FolderInput from "lucide-react-native/icons/folder-input";
import ListChecks from "lucide-react-native/icons/list-checks";
import ListMusic from "lucide-react-native/icons/list-music";
import ListOrdered from "lucide-react-native/icons/list-ordered";
import ListPlus from "lucide-react-native/icons/list-plus";
import ListStart from "lucide-react-native/icons/list-start";
import Pencil from "lucide-react-native/icons/pencil";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import RotateCw from "lucide-react-native/icons/rotate-cw";
import Search from "lucide-react-native/icons/search";
import Share2 from "lucide-react-native/icons/share-2";
import Wand2 from "lucide-react-native/icons/wand-sparkles";
import X from "lucide-react-native/icons/x";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import CenteredBottomSheetModal from "@/components/CenteredBottomSheetModal";
import DownloadedBadge from "@/components/DownloadedBadge";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import FastScroller, {
  STICKY_HEADER_CLEARANCE,
  useFastScroll,
} from "@/components/FastScroller";
import ImageWithFallback from "@/components/ImageWithFallback";
import CollectionDownloadedCount from "@/components/offline/CollectionDownloadedCount";
import RemoveDownloadsDialog from "@/components/offline/RemoveDownloadsDialog";
import PlayPauseButton from "@/components/PlayPauseButton";
import MoveToFolderSheet from "@/components/playlistFolders/MoveToFolderSheet";
import SaveGeneratedPlaylistDialog from "@/components/playlists/SaveGeneratedPlaylistDialog";
import RichText from "@/components/RichText";
import ShuffleToggle from "@/components/ShuffleToggle";
import SortOptionsSheet, {
  useSortFieldLabel,
} from "@/components/SortOptionsSheet";
import ShareOptionsSheet from "@/components/shares/ShareOptionsSheet";
import TrackListItem from "@/components/tracks/TrackListItem";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallbackText } from "@/components/ui/avatar";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { VStack } from "@/components/ui/vstack";
import { forgetPlaylistQueries } from "@/hooks/backend/forgetPlaylistQueries";
import {
  useDeletePlaylist,
  usePlaylist,
  useUpdatePlaylist,
} from "@/hooks/backend/usePlaylists";
import { useCreateShare } from "@/hooks/backend/useSharing";
import { useCanTranscodeShares } from "@/hooks/navidrome/useShares";
import { useSmartPlaylist } from "@/hooks/navidrome/useSmartPlaylists";
import {
  type DownloadCollectionMeta,
  useCollectionDownload,
  useHasPlayableTracks,
  useOfflinePlaylist,
} from "@/hooks/offline";
import { useIsPlaying } from "@/hooks/player";
import { useCapabilities } from "@/hooks/useCapabilities";
import useImageColors from "@/hooks/useImageColors";
import { useIsOnline } from "@/hooks/useIsOnline";
import { useRefreshRecentPlay } from "@/hooks/useRefreshRecentPlay";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import { useSourceShuffle } from "@/hooks/useSourceShuffle";
import { useTrackListPress } from "@/hooks/useTrackListPress";
import { useTrackSort } from "@/hooks/useTrackSort";
import type { ShareLinkOptions } from "@/services/backend/sharing";
import { forgetDeletedPlaylist } from "@/services/forgetPlaylist";
import { isNotFoundError } from "@/services/notFound";
import type { Child } from "@/services/openSubsonic/types";
import { playTracks, togglePlayPause } from "@/services/player";
import { refreshSnapshot } from "@/services/playlistSnapshot";
import useApp from "@/stores/app";
import usePlaylists, { type PlaylistSortType } from "@/stores/playlists";
import useQueue, { type QueueSource } from "@/stores/queue";
import useRecentPlays from "@/stores/recentPlays";
import useTrackSelection from "@/stores/trackSelection";
import { ARTWORK_THUMB_SIZE, artworkUrl } from "@/utils/artwork";
import { childToTrack } from "@/utils/childToTrack";
import { formatDuration } from "@/utils/date";
import { loadingData } from "@/utils/loadingData";
import { logError } from "@/utils/log";
import { goBackOrHome } from "@/utils/navigation";
import { playlistEditing } from "@/utils/playlistEditing";
import { playlistTracks } from "@/utils/playlistOrder";
import { TOAST_DURATION } from "@/utils/toastDuration";
import type { TrackSortField } from "@/utils/trackSort";
import TrackListItemSkeleton from "../tracks/TrackListItemSkeleton";

const AnimatedBox = Animated.createAnimatedComponent(Box);

const SKELETON_DATA = loadingData(16);
const EMPTY_DATA: Child[] = [];
// A playlist can contain the same track more than once, so the track id alone
// isn't unique — pair it with the row index to keep list keys distinct.
const keyExtractor = (item: Child, index: number) =>
  `${item.id ?? "row"}-${index}`;

export default function PlaylistDetail() {
  const [white, emerald500, gray200, red500, black, gray400] =
    Uniwind.getCSSVariable([
      "--color-white",
      "--color-emerald-500",
      "--color-gray-200",
      "--color-red-500",
      "--color-black",
      "--color-gray-400",
    ]) as string[];
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const setPlaylistSort = usePlaylists((store) => store.setPlaylistSort);
  const playlistSorts = usePlaylists((store) => store.playlistSorts);
  const sort = playlistSorts[id] ?? "addedAtAsc";
  const getPlaylistTrackOrder = usePlaylists(
    (store) => store.getPlaylistTrackOrder,
  );
  const [showAlertDialog, setShowAlertDialog] = useState<boolean>(false);
  const [showSnapshotDialog, setShowSnapshotDialog] = useState<boolean>(false);
  const [showRemoveDownloadsDialog, setShowRemoveDownloadsDialog] =
    useState<boolean>(false);
  const [isRefreshingSnapshot, setIsRefreshingSnapshot] =
    useState<boolean>(false);
  const [clipboardText, setClipboardText] = useState("");
  const [clipoardCopyDone, setClipoardCopyDone] = useState(false);
  const isWideLayout = useApp((s) => s.isWideLayout);
  const toast = useToast();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const screenBottomPadding = useScreenBottomPadding();
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetShareModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetShareOptionsModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetSortModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetMoveToFolderModalRef = useRef<BottomSheetModal>(null);
  // Set once this playlist is known not to exist any more, by either path.
  const playlistGoneRef = useRef(false);
  const { data: serverPlaylistData, error, fetchStatus } = usePlaylist(id);
  const offlinePlaylistData = useOfflinePlaylist(id);
  // Offline (or before the server query resolves) fall back to the downloaded
  // collection so a saved playlist stays browsable after a logout clears the
  // React Query cache.
  const playlistData = serverPlaylistData ?? offlinePlaylistData;
  // Server-only, deliberately: the offline fallback lists just the tracks that
  // made it to disk, so anything that treats a list as "what the server holds"
  // — download drift, snapshot writes — would read a pending or failed download
  // as a track the server dropped, and then act on it.
  const serverEntries = serverPlaylistData?.playlist?.entry;
  // A rename or new cover on the server reaches the home shortcut from here.
  useRefreshRecentPlay(
    serverPlaylistData?.playlist
      ? {
          id,
          type: "playlist",
          title: serverPlaylistData.playlist.name,
          coverArt: serverPlaylistData.playlist.coverArt,
        }
      : undefined,
  );
  const owner = playlistData?.playlist?.owner;
  const isPlaylistDeleted = usePlaylists(
    (store) => !!store.deletedPlaylists[id],
  );
  const snapshotId = usePlaylists((store) => store.smartPlaylistSnapshots[id]);
  const setSmartPlaylistSnapshot = usePlaylists(
    (store) => store.setSmartPlaylistSnapshot,
  );
  const clearSmartPlaylistSnapshot = usePlaylists(
    (store) => store.clearSmartPlaylistSnapshot,
  );
  const capabilities = useCapabilities();
  const { data: ndPlaylist } = useSmartPlaylist(
    capabilities.smartPlaylists && !isPlaylistDeleted ? id : null,
  );
  const {
    smart: isSmartPlaylist,
    editRules: canEditRules,
    editTracks: tracksEditable,
  } = playlistEditing(playlistData?.playlist, !!ndPlaylist?.rules);
  const doDeletePlaylist = useDeletePlaylist();
  const doUpdatePlaylist = useUpdatePlaylist();
  const doShare = useCreateShare();
  const canTranscodeShares = useCanTranscodeShares();
  const isOnline = useIsOnline();
  // A saved sort whose field isn't offerable right now (e.g. genre, on a
  // playlist rebuilt from downloads) renders as the playlist's own order without
  // overwriting the preference, so it comes back with the data.
  const { sortFields, activeSort, activeSortField } = useTrackSort(
    playlistData?.playlist?.entry,
    sort,
  );
  const sortLabels = useMemo(
    () => ({ addedAt: t("app.shared.sort.playlistOrder") }),
    [t],
  );
  const sortFieldLabel = useSortFieldLabel<TrackSortField>(sortLabels);
  const addRecentPlay = useRecentPlays((store) => store.addRecentPlay);
  const colors = useImageColors(
    playlistData?.playlist?.coverArt
      ? artworkUrl(playlistData?.playlist?.coverArt, ARTWORK_THUMB_SIZE)
      : undefined,
  );
  const topColor =
    (colors?.platform === "ios"
      ? colors.primary
      : colors?.muted === black
        ? colors?.darkVibrant
        : colors?.muted) || black;
  const fastScroll = useFastScroll();
  const offsetY = fastScroll.offset;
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
  const handlePresentModalPress = useCallback(() => {
    bottomSheetModalRef.current?.present();
  }, []);

  const handleCloseAlertDialog = () => setShowAlertDialog(false);

  const handlePlaylistUpdatePress = () => {
    bottomSheetModalRef.current?.dismiss();
    router.navigate(`/playlists/${id}/edit`);
  };

  const handleMoveToFolderPress = () => {
    bottomSheetModalRef.current?.dismiss();
    bottomSheetMoveToFolderModalRef.current?.present();
  };

  const handlePlaylistReorderPress = () => {
    bottomSheetModalRef.current?.dismiss();
    router.navigate(`/playlists/${id}/reorder`);
  };

  const handleSaveSnapshotPress = () => {
    bottomSheetModalRef.current?.dismiss();
    setShowSnapshotDialog(true);
  };

  const handleSnapshotSaved = (playlistId: string) => {
    setSmartPlaylistSnapshot(id, playlistId);
  };

  const handleOpenSnapshotPress = () => {
    bottomSheetModalRef.current?.dismiss();
    if (snapshotId) router.navigate(`/playlists/${snapshotId}`);
  };

  const handleRefreshSnapshotPress = async () => {
    bottomSheetModalRef.current?.dismiss();
    if (!snapshotId || !serverEntries) {
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.playlists.staticCopyError")}
            </ToastDescription>
          </Toast>
        ),
      });
      return;
    }
    setIsRefreshingSnapshot(true);
    try {
      await refreshSnapshot(
        snapshotId,
        serverEntries.map((entry) => entry.id),
      );
      queryClient.invalidateQueries({ queryKey: ["playlist", snapshotId] });
      queryClient.invalidateQueries({ queryKey: ["playlists"] });
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="success">
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.playlists.staticCopySuccess")}
            </ToastDescription>
          </Toast>
        ),
      });
    } catch (error) {
      logError("Error refreshing playlist snapshot:", error);
      // The copy is gone (deleted on the server or from another client) — drop
      // the link so the action offers to create a new one instead of failing
      // forever.
      if (isNotFoundError(error)) clearSmartPlaylistSnapshot(id);
      toast.show({
        placement: "top",
        duration: TOAST_DURATION.default,
        render: () => (
          <Toast action="error">
            <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
            <ToastDescription>
              {t("app.playlists.staticCopyError")}
            </ToastDescription>
          </Toast>
        ),
      });
    } finally {
      setIsRefreshingSnapshot(false);
    }
  };

  const handleEditRulesPress = () => {
    bottomSheetModalRef.current?.dismiss();
    router.navigate(`/playlists/${id}/edit-rules`);
  };

  const handlePlayNextPress = () => {
    const entries = playlistData?.playlist?.entry;
    if (!entries || entries.length === 0) return;
    const tracks = entries.map(childToTrack);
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
    const entries = playlistData?.playlist?.entry;
    if (!entries || entries.length === 0) return;
    const tracks = entries.map(childToTrack);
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

  // Opened with nothing selected: the sheet acts on the playlist as a whole, so
  // the point of this row is to start picking rows, not to seed one.
  const handleSelectMultiplePress = () => {
    bottomSheetModalRef.current?.dismiss();
    useTrackSelection.getState().enter();
  };

  const handlePlaylistDeletePress = () => {
    bottomSheetModalRef.current?.dismiss();
    // Closed here rather than in onSuccess: the error path leaves the dialog
    // standing behind the toast otherwise.
    setShowAlertDialog(false);
    doDeletePlaylist.mutate(
      { id },
      {
        onSuccess: () => {
          playlistGoneRef.current = true;
          queryClient.invalidateQueries({ queryKey: ["playlists"] });
          goBackOrHome(router);
          toast.show({
            placement: "top",
            duration: TOAST_DURATION.default,
            render: () => (
              <Toast action="success">
                <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                <ToastDescription>
                  {t("app.playlists.deletePlaylistSuccessMessage")}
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
                  {t("app.playlists.deletePlaylistErrorMessage")}
                </ToastDescription>
              </Toast>
            ),
          });
        },
      },
    );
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
                  {t("app.playlists.sharePlaylistSuccessMessage")}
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
                  {t("app.playlists.sharePlaylistErrorMessage")}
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

  const isPlaying = useIsPlaying();

  const handleTrackPressCallback = useCallback(() => {
    if (playlistData?.playlist) {
      addRecentPlay({
        id,
        title: playlistData?.playlist.name,
        type: "playlist",
        coverArt: playlistData?.playlist?.coverArt,
      });
    }
  }, [playlistData?.playlist, id, addRecentPlay]);

  // The playlist was deleted from another client: drop the local traces that
  // would otherwise keep offering it (home shortcut, saved sort/order). Pruning
  // is destructive, so it only acts on an error that reflects the query's
  // current state: react-query keeps the previous error through a remount's
  // `refetchOnMount` window and through the whole time a query sits paused
  // offline, and `isOnline` flips back to true before the recovery refetch has
  // resolved. `fetchStatus === "idle"` is the one value neither window has.
  const isPlaylistGone =
    isOnline && fetchStatus === "idle" && !!error && isNotFoundError(error);
  useEffect(() => {
    if (!isPlaylistGone) return;
    playlistGoneRef.current = true;
    forgetDeletedPlaylist(id, { keepIfDownloaded: true });
  }, [isPlaylistGone, id]);

  // Dropping the cached queries has to wait for this screen to go: removing
  // them while its observers are live leaves the next render with no data and
  // an error display where the 404 used to be. Covers both the delete above and
  // our own successful delete. It's only a cache reclaim — the `deletedPlaylists`
  // marker is what stops the refetch, which matters because this screen isn't
  // always unmounted on the way out (`goBackOrHome` navigates when there's
  // nothing to pop) and a second instance of the same id may still be stacked
  // below.
  useEffect(
    () => () => {
      if (playlistGoneRef.current) forgetPlaylistQueries(queryClient, id);
    },
    [id, queryClient],
  );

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

  const handlePresentSortModalPress = useCallback(() => {
    bottomSheetSortModalRef.current?.present();
  }, []);

  const handleSortSelect = (type: PlaylistSortType) => {
    setPlaylistSort(id, type);
  };

  const data = useMemo(() => {
    if (!playlistData?.playlist?.entry) {
      return null;
    }
    return playlistTracks(
      playlistData.playlist.entry,
      getPlaylistTrackOrder(id),
      activeSort,
    );
  }, [playlistData, activeSort, id, getPlaylistTrackOrder]);
  const hasPlayableTracks = useHasPlayableTracks(data);

  const handleDeleteFromPlaylistPress = useCallback(
    (displayIndex: string) => {
      const entries = playlistData?.playlist?.entry ?? [];
      const item = data?.[Number(displayIndex)];
      const serverIndex = item ? entries.indexOf(item) : -1;
      if (serverIndex < 0) return;
      doUpdatePlaylist.mutate(
        { id, songIndexToRemove: [String(serverIndex)] },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["playlist", id] });
            queryClient.invalidateQueries({ queryKey: ["playlists"] });
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.default,
              render: () => (
                <Toast action="success">
                  <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("app.playlists.removeTrackSuccessMessage")}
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
                    {t("app.playlists.removeTrackErrorMessage")}
                  </ToastDescription>
                </Toast>
              ),
            });
          },
        },
      );
    },
    [
      data,
      playlistData?.playlist?.entry,
      doUpdatePlaylist.mutate,
      id,
      queryClient,
      toast,
      t,
    ],
  );

  const queueSource = useQueue((store) => store.source);
  const isActiveSource =
    queueSource?.type === "playlist" && queueSource.id === id;

  const isLoadingRows = !playlistData;
  const playlistSource = useMemo<QueueSource>(
    () =>
      playlistData?.playlist
        ? {
            type: "playlist",
            name: playlistData.playlist.name,
            id: playlistData.playlist.id,
            coverArt: playlistData.playlist.coverArt,
          }
        : null,
    [playlistData?.playlist],
  );
  const handleTrackPress = useTrackListPress(data, playlistSource);
  const playlistMeta = useMemo<DownloadCollectionMeta | undefined>(
    () =>
      playlistData?.playlist
        ? {
            id,
            kind: "playlist",
            name: playlistData.playlist.name,
            coverArt: playlistData.playlist.coverArt,
            owner: playlistData.playlist.owner,
          }
        : undefined,
    [id, playlistData?.playlist],
  );
  const playlistDownload = useCollectionDownload(serverEntries, playlistMeta);

  const handleSaveOfflinePress = async () => {
    bottomSheetModalRef.current?.dismiss();
    try {
      await playlistDownload.saveAll();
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
      logError("Error saving playlist for offline:", error);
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
      await playlistDownload.updateToServer();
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
      logError("Error updating playlist offline downloads:", error);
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
      await playlistDownload.removeAll();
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
      logError("Error removing playlist offline downloads:", error);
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
  const renderRow = useCallback(
    ({ item, index }: { item: Child; index: number }) =>
      isLoadingRows ? (
        <TrackListItemSkeleton index={index} className="px-6" />
      ) : (
        <TrackListItem
          track={item}
          index={index}
          onPress={handleTrackPress}
          handleRemoveFromPlaylist={
            tracksEditable ? handleDeleteFromPlaylistPress : undefined
          }
          onPlayCallback={handleTrackPressCallback}
          className="px-6"
        />
      ),
    [
      isLoadingRows,
      handleTrackPress,
      handleDeleteFromPlaylistPress,
      tracksEditable,
      handleTrackPressCallback,
    ],
  );
  const handlePlayPress = () => {
    if (isActiveSource) {
      togglePlayPause();
      return;
    }
    if (!data || data.length === 0) return;
    playTracks(data.map(childToTrack), 0, {
      shuffleFromRandom: true,
      source: playlistSource,
    });
    if (playlistData?.playlist) {
      addRecentPlay({
        id,
        title: playlistData.playlist.name,
        type: "playlist",
        coverArt: playlistData.playlist.coverArt,
      });
    }
  };

  const { active: shuffle, toggle: handleShufflePress } = useSourceShuffle(
    playlistSource ?? { type: "playlist", name: "", id },
  );

  return (
    <Box className="h-full">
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
              className="text-white font-bold text-center truncate flex-1"
              size="lg"
            >
              {playlistData?.playlist.name}
            </Heading>
            <Box className="w-10" />
          </HStack>
        </LinearGradient>
      </AnimatedBox>
      <AnimatedLegendList
        recycleItems
        {...fastScroll.listProps}
        data={!playlistData ? SKELETON_DATA : data || EMPTY_DATA}
        keyExtractor={keyExtractor}
        renderItem={renderRow}
        ListEmptyComponent={!playlistData ? null : <EmptyDisplay />}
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
              <FadeOutScaleDown onPress={() => goBackOrHome(router)}>
                <ArrowLeft size={24} color={white} />
              </FadeOutScaleDown>
              {/* https://github.com/navidrome/navidrome/issues/406 */}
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
                    playlistData?.playlist?.coverArt
                      ? { uri: artworkUrl(playlistData?.playlist?.coverArt) }
                      : undefined
                  }
                  className="w-full h-full aspect-square rounded-md"
                  alt="Playlist cover"
                  fallback={
                    <Box className="w-full h-full aspect-square rounded-md bg-primary-600 items-center justify-center">
                      <ListMusic size={48} color={white} />
                    </Box>
                  }
                />
              </AnimatedBox>

              <Box className="w-6" />
            </HStack>
            <VStack>
              <VStack className="mt-5">
                <Heading numberOfLines={2} className="text-white" size="2xl">
                  {playlistData?.playlist.name}
                </Heading>
                <RichText
                  className="text-md text-primary-100"
                  containerClassName="mt-2"
                  collapsedLines={3}
                  openLinksExternally
                >
                  {playlistData?.playlist.comment}
                </RichText>
              </VStack>
              {owner && (
                <FadeOutScaleDown
                  onPress={() =>
                    router.navigate({
                      pathname: "/profile/[username]",
                      params: { username: owner },
                    })
                  }
                >
                  <HStack className="mt-4 mb-2 items-center">
                    <Avatar size="sm" className="bg-primary-400 mr-3 w-8 h-8">
                      <AvatarFallbackText>{owner}</AvatarFallbackText>
                    </Avatar>
                    <Text
                      className="text-white text-md font-bold"
                      numberOfLines={1}
                    >
                      {owner}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              <HStack className="mt-2 items-center gap-x-1">
                <Clock color={"#808080"} size={16} />
                <Text className="ml-2 text-primary-100">
                  {formatDuration(playlistData?.playlist.duration || 0)}
                </Text>
              </HStack>
              <HStack className="mt-4 items-center justify-between">
                <HStack className="items-center gap-x-4">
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
                  {capabilities.offlineDownload &&
                    (playlistDownload.isRemoving ? (
                      <Box className="size-6 items-center justify-center">
                        <Spinner size="small" color={gray400} />
                      </Box>
                    ) : playlistDownload.status === "downloading" ? (
                      <Download size={24} color={gray400} />
                    ) : playlistDownload.status === "all" ? (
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
                    testID="playlist-menu-button"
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
                    // Offline, a playlist whose detail is only cached has
                    // nothing to play — pressing would leave the queue
                    // untouched.
                    disabled={!isActiveSource && !hasPlayableTracks}
                  />
                </HStack>
              </HStack>
              <FadeOutScaleDown
                href={{
                  pathname: "/playlists/[id]/search",
                  params: { id, sort },
                }}
                className="my-4"
              >
                <HStack className="px-4 gap-x-4 h-10 rounded-lg bg-primary-600 items-center">
                  <Search
                    size={20}
                    color={"rgb(128, 128, 128)"}
                    className="text-primary-100"
                  />
                  <Text className="text-primary-100 text-sm">
                    {t("app.playlists.searchPlaceholder")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
            </VStack>
            {error && <ErrorDisplay error={error} />}
          </LinearGradient>
        }
        ListFooterComponent={
          <VStack className="my-6 px-6">
            <Text className="text-white font-bold">
              {`${t("app.shared.songCount", { count: playlistData?.playlist.songCount ?? 0 })} `}{" "}
              ⦁ {formatDuration(playlistData?.playlist.duration || 0)}
            </Text>
          </VStack>
        }
        contentContainerStyle={{
          paddingBottom: screenBottomPadding,
        }}
        showsVerticalScrollIndicator={false}
      />
      <FastScroller
        fastScroll={fastScroll}
        itemCount={data?.length ?? 0}
        top={insets.top + STICKY_HEADER_CLEARANCE - (isWideLayout ? 16 : 0)}
        bottom={screenBottomPadding}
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
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ alignItems: "center" }}
        >
          <Box className="p-6 w-full mb-12">
            <HStack className="items-center">
              <ImageWithFallback
                source={
                  playlistData?.playlist?.coverArt
                    ? {
                        uri: artworkUrl(
                          playlistData?.playlist?.coverArt,
                          ARTWORK_THUMB_SIZE,
                        ),
                      }
                    : undefined
                }
                className="w-16 h-16 rounded-md aspect-square"
                alt="Playlist cover"
                fallback={
                  <Box className="w-16 h-16 aspect-square rounded-md bg-primary-800 items-center justify-center">
                    <ListMusic size={24} color={white} />
                  </Box>
                }
              />
              <VStack className="ml-4 flex-1">
                <Heading
                  className="text-white font-normal"
                  size="lg"
                  numberOfLines={1}
                >
                  {playlistData?.playlist.name}
                </Heading>
              </VStack>
            </HStack>
            <VStack className="mt-6 gap-y-8">
              {tracksEditable && (
                <FadeOutScaleDown onPress={handlePlaylistReorderPress}>
                  <HStack className="items-center">
                    <ListOrdered size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.playlists.reorder")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {canEditRules && (
                <FadeOutScaleDown
                  onPress={handleEditRulesPress}
                  disabled={!isOnline}
                >
                  <HStack className="items-center">
                    <Wand2 size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.playlists.editRules")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {isSmartPlaylist && !snapshotId && (
                <FadeOutScaleDown
                  onPress={handleSaveSnapshotPress}
                  disabled={!isOnline || !playlistData?.playlist?.entry?.length}
                >
                  <HStack className="items-center">
                    <Camera size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.playlists.saveAsStaticPlaylist")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              {isSmartPlaylist && !!snapshotId && (
                <>
                  <FadeOutScaleDown
                    onPress={handleRefreshSnapshotPress}
                    disabled={!isOnline || isRefreshingSnapshot}
                  >
                    <HStack className="items-center">
                      <RotateCw size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.playlists.refreshStaticCopy")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                  <FadeOutScaleDown onPress={handleOpenSnapshotPress}>
                    <HStack className="items-center">
                      <ListMusic size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.playlists.openStaticCopy")}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                </>
              )}
              <FadeOutScaleDown onPress={handlePlayNextPress}>
                <HStack className="items-center">
                  <ListStart size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.playlists.playNext")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown onPress={handleAddToQueuePress}>
                <HStack className="items-center">
                  <ListPlus size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.playlists.addToQueue")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown
                testID="playlist-select-multiple-button"
                onPress={handleSelectMultiplePress}
                disabled={!data?.length}
              >
                <HStack className="items-center">
                  <ListChecks size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.playlists.selectTracks")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              {capabilities.offlineDownload &&
                playlistDownload.status !== "none" &&
                playlistDownload.drift.added.length +
                  playlistDownload.drift.removed.length >
                  0 && (
                  <FadeOutScaleDown
                    onPress={handleUpdateOfflinePress}
                    disabled={!isOnline}
                  >
                    <HStack className="items-center">
                      <RefreshCw size={24} color={gray200} />
                      <Text className="ml-4 text-lg text-gray-200">
                        {t("app.shared.offline.updateDownloads", {
                          added: playlistDownload.drift.added.length,
                          removed: playlistDownload.drift.removed.length,
                        })}
                      </Text>
                    </HStack>
                  </FadeOutScaleDown>
                )}
              {capabilities.offlineDownload &&
                (playlistDownload.isRemoving ? (
                  <HStack className="items-center">
                    <Box className="size-6 items-center justify-center">
                      <Spinner size="small" color={gray400} />
                    </Box>
                    <Text className="ml-4 text-lg text-gray-400">
                      {t("app.shared.offline.removingDownloads")}
                    </Text>
                  </HStack>
                ) : playlistDownload.status === "downloading" ? (
                  <HStack className="items-center">
                    <Download size={24} color={gray400} />
                    <Text className="ml-4 text-lg text-gray-400">
                      {t("app.shared.offline.savingForOffline")} (
                      <CollectionDownloadedCount
                        trackedIds={playlistDownload.trackedIds}
                      />
                      /{playlistDownload.total})
                    </Text>
                  </HStack>
                ) : playlistDownload.status === "all" ? (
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
                    {playlistDownload.status === "partial" &&
                      playlistDownload.isRegistered && (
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
              <FadeOutScaleDown onPress={handlePlaylistUpdatePress}>
                <HStack className="items-center">
                  <Pencil size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.playlists.edit")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              <FadeOutScaleDown onPress={handleMoveToFolderPress}>
                <HStack className="items-center">
                  <FolderInput size={24} color={gray200} />
                  <Text className="ml-4 text-lg text-gray-200">
                    {t("app.playlistFolders.moveToFolder")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
              {capabilities.sharing && (
                <FadeOutScaleDown
                  onPress={handleSharePress}
                  disabled={!isOnline}
                >
                  <HStack className="items-center">
                    <Share2 size={24} color={gray200} />
                    <Text className="ml-4 text-lg text-gray-200">
                      {t("app.playlists.share")}
                    </Text>
                  </HStack>
                </FadeOutScaleDown>
              )}
              <FadeOutScaleDown
                onPress={() => {
                  bottomSheetModalRef.current?.dismiss();
                  setShowAlertDialog(true);
                }}
              >
                <HStack className="items-center">
                  <X size={24} color={red500} />
                  <Text className="ml-4 text-lg text-red-400">
                    {t("app.playlists.delete")}
                  </Text>
                </HStack>
              </FadeOutScaleDown>
            </VStack>
          </Box>
        </BottomSheetScrollView>
      </CenteredBottomSheetModal>
      <MoveToFolderSheet
        modalRef={bottomSheetMoveToFolderModalRef}
        playlist={playlistData?.playlist}
      />
      <SortOptionsSheet
        ref={bottomSheetSortModalRef}
        fields={sortFields}
        sort={activeSort}
        onSelect={handleSortSelect}
        labels={sortLabels}
      />
      <SaveGeneratedPlaylistDialog
        isOpen={showSnapshotDialog}
        onClose={() => setShowSnapshotDialog(false)}
        trackIds={(serverEntries ?? []).map((entry) => entry.id)}
        defaultName={t("app.playlists.staticCopyName", {
          name: playlistData?.playlist?.name ?? "",
        })}
        target="backend"
        onSaved={handleSnapshotSaved}
      />
      <RemoveDownloadsDialog
        isOpen={showRemoveDownloadsDialog}
        onClose={() => setShowRemoveDownloadsDialog(false)}
        onConfirm={handleConfirmRemoveOffline}
        trackedIds={playlistDownload.trackedIds}
      />
      <AlertDialog
        isOpen={showAlertDialog}
        onClose={handleCloseAlertDialog}
        size="md"
      >
        <AlertDialogBackdrop />
        <AlertDialogContent className="bg-primary-800 border-primary-400">
          <AlertDialogHeader>
            <Heading className="text-white font-bold" size="md">
              {t("app.playlists.deletePlaylistConfirmTitle")}
            </Heading>
          </AlertDialogHeader>
          <AlertDialogBody className="mt-3 mb-4">
            <Text className="text-primary-50" size="sm">
              {t("app.playlists.deletePlaylistConfirmDescription")}
            </Text>
          </AlertDialogBody>
          <AlertDialogFooter className="items-center justify-center">
            <FadeOutScaleDown
              onPress={handleCloseAlertDialog}
              className="items-center justify-center py-3 px-8 border border-white rounded-full mr-4"
            >
              <Text className="text-white font-bold text-lg">
                {t("app.shared.cancel")}
              </Text>
            </FadeOutScaleDown>
            <FadeOutScaleDown
              onPress={handlePlaylistDeletePress}
              className="items-center justify-center py-3 px-8 border border-emerald-500 bg-emerald-500 rounded-full ml-4"
            >
              <Text className="text-primary-800 font-bold text-lg">
                {t("app.shared.delete")}
              </Text>
            </FadeOutScaleDown>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Box>
  );
}
