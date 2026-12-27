import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { type Href, useRouter } from "expo-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import AutoDownloadExclusionsSheet, {
  useAutoDownloadExclusions,
} from "@/components/settings/AutoDownloadExclusionsSheet";
import AutoDownloadPlaylistsSheet from "@/components/settings/AutoDownloadPlaylistsSheet";
import OptionsBottomSheetModal from "@/components/settings/OptionsBottomSheetModal";
import {
  SettingsActionRow,
  SettingsSectionTitle,
  SettingsSelectRow,
  SettingsToggleRow,
} from "@/components/settings/SettingsRows";
import SettingsScreenScaffold from "@/components/settings/SettingsScreenScaffold";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
} from "@/components/ui/alert-dialog";
import { Box } from "@/components/ui/box";
import { Divider } from "@/components/ui/divider";
import { Heading } from "@/components/ui/heading";
import { Progress, ProgressFilledTrack } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import {
  useDownloadedCollections,
  useDownloadedTracksCount,
  useDownloadLocation,
  useLibrarySyncStatus,
} from "@/hooks/offline";
import {
  useAutoDownloadCollectionCount,
  useLikedSongsDownloadStatus,
} from "@/hooks/offline/useAutoDownloadStatus";
import { useCapabilities } from "@/hooks/useCapabilities";
import {
  addTransportChangeListener,
  isHttpStackAvailable,
} from "@/modules/http-stack";
import { speaksHttpType } from "@/services/backend/serverTraits";
import { type Http3Status, http3StatusForUrl } from "@/services/httpTransport";
import { folderLabel } from "@/services/local/paths";
import { librarySyncService } from "@/services/offline";
import {
  type AutoDownloadRule,
  autoDownloadService,
} from "@/services/offline/autoDownloadService";
import { clearTrackCache } from "@/services/trackCache";
import useApp, {
  type StreamFormat,
  TRACK_CACHE_BUDGETS_MB,
  TRACK_CACHE_COUNTS,
  type TrackCacheBudgetMb,
  type TrackCacheCount,
} from "@/stores/app";
import useAuth from "@/stores/auth";
import useLibrarySync from "@/stores/librarySync";
import useOffline from "@/stores/offline";
import useOfflineMutations from "@/stores/offlineMutations";
import useTrackCache from "@/stores/trackCache";
import { niceBytes } from "@/utils/fileSize";

const downloadBitRateOptions: (number | null)[] = [
  null,
  64,
  96,
  128,
  192,
  256,
  320,
];

const trackCacheCountOptions: TrackCacheCount[] = [...TRACK_CACHE_COUNTS];
const trackCacheBudgetOptions: TrackCacheBudgetMb[] = [
  ...TRACK_CACHE_BUDGETS_MB,
];

const downloadFormatOptions: StreamFormat[] = [
  "raw",
  "flac",
  "opus",
  "mp3",
  "aac",
];

type DisableTarget = AutoDownloadRule | "library";

const DISABLE_CONFIRM_KEYS: Record<
  DisableTarget,
  { title: string; description: string }
> = {
  likedSongs: {
    title: "app.settings.offlineSettings.autoDownloadDisableConfirmTitle",
    description:
      "app.settings.offlineSettings.autoDownloadLikedSongsDisableConfirmDescription",
  },
  likedAlbums: {
    title: "app.settings.offlineSettings.autoDownloadDisableConfirmTitle",
    description:
      "app.settings.offlineSettings.autoDownloadLikedAlbumsDisableConfirmDescription",
  },
  playlists: {
    title: "app.settings.offlineSettings.autoDownloadDisableConfirmTitle",
    description:
      "app.settings.offlineSettings.autoDownloadPlaylistsDisableConfirmDescription",
  },
  library: {
    title: "app.settings.offlineSettings.extendedOfflineDisableConfirmTitle",
    description:
      "app.settings.offlineSettings.extendedOfflineDisableConfirmDescription",
  },
};

function LikedSongsStatusLine() {
  const { t } = useTranslation();
  const { known, count, done, size } = useLikedSongsDownloadStatus();
  if (!known) return null;
  return (
    <Text className="text-emerald-400 text-sm">
      {t("app.settings.offlineSettings.downloadedTracksProgress", {
        count,
        done,
        size: niceBytes(size),
      })}
    </Text>
  );
}

function CollectionRuleStatusLine({
  kind,
  statusKey,
}: {
  kind: "album" | "playlist";
  statusKey: string;
}) {
  const { t } = useTranslation();
  const count = useAutoDownloadCollectionCount(kind);
  if (count === 0) return null;
  return (
    <Text className="text-emerald-400 text-sm">{t(statusKey, { count })}</Text>
  );
}

const pausedStatusKeys = {
  pausedOffline: "app.settings.offlineSettings.extendedOfflinePausedOffline",
  pausedWifi: "app.settings.offlineSettings.extendedOfflinePausedWifi",
  pausedDisk: "app.settings.offlineSettings.extendedOfflinePausedDisk",
  syncError: "app.settings.offlineSettings.extendedOfflineSyncError",
  unsupported: "app.settings.offlineSettings.extendedOfflineUnsupported",
} as const;

// Android-only. iOS's directory picker grants session-scoped access, so a folder
// chosen there would stop resolving after a restart — see useDownloadLocation.
type DownloadLocationError = "restricted" | "unsupported" | "unwritable";

const DOWNLOAD_LOCATION_ERROR_KEYS: Record<DownloadLocationError, string> = {
  restricted: "app.settings.offlineSettings.downloadLocationRestricted",
  unsupported: "app.settings.offlineSettings.downloadLocationUnsupported",
  unwritable: "app.settings.offlineSettings.downloadLocationUnwritable",
};

function DownloadLocationRow({
  onPress,
  error,
}: {
  onPress: () => void;
  error: DownloadLocationError | null;
}) {
  const { t } = useTranslation();
  const { supported, downloadLocationUri, status } = useDownloadLocation();
  if (!supported) return null;

  return (
    <VStack>
      <SettingsSelectRow
        label={t("app.settings.offlineSettings.downloadLocationLabel")}
        description={t(
          "app.settings.offlineSettings.downloadLocationDescription",
        )}
        badgeText={
          downloadLocationUri
            ? folderLabel(downloadLocationUri)
            : t("app.settings.offlineSettings.downloadLocationAppStorage")
        }
        onPress={onPress}
      />
      {error && (
        <Text className="text-orange-400 text-sm pb-4">
          {t(DOWNLOAD_LOCATION_ERROR_KEYS[error])}
        </Text>
      )}
      {!error && status === "unavailable" && (
        <Text className="text-orange-400 text-sm pb-4">
          {t("app.settings.offlineSettings.downloadLocationUnavailable")}
        </Text>
      )}
    </VStack>
  );
}

function LibrarySyncStatusLine() {
  const { t } = useTranslation();
  const {
    status,
    downloadedCount,
    total,
    size,
    progress,
    artworkDone,
    artworkTotal,
    artworkPending,
  } = useLibrarySyncStatus();
  if (status === "off") return null;
  const statusText =
    status === "syncing"
      ? t("app.settings.offlineSettings.extendedOfflineSyncingProgress", {
          count: total,
          done: downloadedCount,
          size: niceBytes(size),
        })
      : status === "cachingArtwork"
        ? t("app.settings.offlineSettings.extendedOfflineArtworkProgress", {
            count: artworkTotal,
            done: artworkDone,
          })
        : status === "upToDate"
          ? t("app.settings.offlineSettings.extendedOfflineComplete", {
              count: downloadedCount,
              size: niceBytes(size),
            })
          : t(pausedStatusKeys[status]);
  return (
    <VStack className="gap-y-2">
      <Text
        className={
          status === "syncing" ||
          status === "cachingArtwork" ||
          status === "upToDate"
            ? "text-emerald-400 text-sm"
            : "text-orange-400 text-sm"
        }
      >
        {statusText}
      </Text>
      {/* Covers usually finish well before the tracks do, so the artwork-only
          status never gets a turn on a small library. Report it alongside the
          track count instead of leaving it invisible. */}
      {artworkPending > 0 && status !== "cachingArtwork" && (
        <Text className="text-emerald-400 text-sm">
          {t("app.settings.offlineSettings.extendedOfflineArtworkProgress", {
            count: artworkTotal,
            done: artworkDone,
          })}
        </Text>
      )}
      {(status === "syncing" ||
        status === "cachingArtwork" ||
        status === "pausedOffline" ||
        status === "pausedWifi" ||
        status === "pausedDisk" ||
        status === "syncError") && (
        <Box className="h-1.5 rounded-full bg-primary-400 overflow-hidden">
          <Box
            className="h-full rounded-full bg-emerald-500"
            style={{
              width: `${Math.round(
                (status === "cachingArtwork" && artworkTotal > 0
                  ? artworkDone / artworkTotal
                  : progress) * 100,
              )}%`,
            }}
          />
        </Box>
      )}
    </VStack>
  );
}

const HTTP3_STATUS_KEYS: Record<Http3Status, string> = {
  active: "app.settings.offlineSettings.http3StatusActive",
  inactive: "app.settings.offlineSettings.http3StatusInactive",
  cleartext: "app.settings.offlineSettings.http3StatusCleartext",
  customTls: "app.settings.offlineSettings.http3StatusCustomTls",
  tlsFallback: "app.settings.offlineSettings.http3StatusTlsFallback",
  mobileNetwork: "app.settings.offlineSettings.http3StatusMobileNetwork",
  unavailable: "app.settings.offlineSettings.http3StatusUnavailable",
};

function Http3Row() {
  const { t } = useTranslation();
  const http3Enabled = useApp((store) => store.http3Enabled);
  const setHttp3Enabled = useApp((store) => store.setHttp3Enabled);
  const url = useAuth((store) => store.url);
  const serverType = useAuth((store) => store.serverType);
  const status = useSyncExternalStore(addTransportChangeListener, () =>
    http3Enabled ? http3StatusForUrl(url) : null,
  );
  const showStatus =
    status !== null && (status === "unavailable" || speaksHttpType(serverType));

  return (
    <SettingsToggleRow
      label={t("app.settings.offlineSettings.http3Label")}
      description={t("app.settings.offlineSettings.http3Description")}
      value={http3Enabled}
      onToggle={(value) => setHttp3Enabled(value)}
    >
      {showStatus && (
        <Text className="text-primary-100 text-xs">
          {t(HTTP3_STATUS_KEYS[status])}
        </Text>
      )}
    </SettingsToggleRow>
  );
}

export default function DownloadsOfflineSection() {
  const [primary800] = Uniwind.getCSSVariable([
    "--color-primary-800",
  ]) as string[];
  const { t } = useTranslation();
  const router = useRouter();
  const capabilities = useCapabilities();
  const downloadsWifiOnly = useApp((store) => store.downloadsWifiOnly);
  const setDownloadsWifiOnly = useApp((store) => store.setDownloadsWifiOnly);
  const streamOverLossyDownloads = useApp(
    (store) => store.streamOverLossyDownloads,
  );
  const setStreamOverLossyDownloads = useApp(
    (store) => store.setStreamOverLossyDownloads,
  );
  const streamOverLossyDownloadsOnMobileData = useApp(
    (store) => store.streamOverLossyDownloadsOnMobileData,
  );
  const setStreamOverLossyDownloadsOnMobileData = useApp(
    (store) => store.setStreamOverLossyDownloadsOnMobileData,
  );
  const autoSignOutOnServerUnreachable = useApp(
    (store) => store.autoSignOutOnServerUnreachable,
  );
  const setAutoSignOutOnServerUnreachable = useApp(
    (store) => store.setAutoSignOutOnServerUnreachable,
  );
  const downloadFormat = useApp((store) => store.downloadFormat);
  const setDownloadFormat = useApp((store) => store.setDownloadFormat);
  const downloadMaxBitRate = useApp((store) => store.downloadMaxBitRate);
  const setDownloadMaxBitRate = useApp((store) => store.setDownloadMaxBitRate);
  const likedSongsEnabled = useOffline((s) => s.offlineModeEnabled);
  const likedAlbumsEnabled = useOffline((s) => s.autoDownloadLikedAlbums);
  const playlistsEnabled = useOffline((s) => s.autoDownloadPlaylists);
  const exclusions = useAutoDownloadExclusions();
  // Use the plain selector form (not `.use.queue()`): the React Compiler only
  // recognizes a call as a hook by its `use*` call-site name, so the member
  // form gets memoized as a normal call and skips the underlying store hook on
  // some renders — shifting every hook after it and breaking the hook order.
  const pendingChangesCount = useOfflineMutations((s) => s.queue).length;
  const extendedOfflineModeEnabled = useLibrarySync(
    (s) => s.extendedOfflineModeEnabled,
  );
  const setExtendedOfflineModeEnabled = useLibrarySync(
    (s) => s.setExtendedOfflineModeEnabled,
  );
  const downloadedTracksCount = useDownloadedTracksCount();
  const downloadedCollections = useDownloadedCollections();
  const [disableTarget, setDisableTarget] = useState<DisableTarget | null>(
    null,
  );
  const [isDisabling, setIsDisabling] = useState(false);
  const [disableProgress, setDisableProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const bottomSheetDownloadFormatModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetDownloadBitRateModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetTrackCacheCountModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetTrackCacheBudgetModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetDownloadLocationModalRef = useRef<BottomSheetModal>(null);
  const bottomSheetAutoDownloadPlaylistsModalRef =
    useRef<BottomSheetModal>(null);
  const bottomSheetAutoDownloadExclusionsModalRef =
    useRef<BottomSheetModal>(null);
  const {
    downloadLocationUri,
    pick: pickDownloadLocation,
    selectAppStorage,
  } = useDownloadLocation();
  const [downloadLocationError, setDownloadLocationError] =
    useState<DownloadLocationError | null>(null);

  const handleDownloadLocationChoice = async (choice: "app" | "pick") => {
    setDownloadLocationError(null);
    if (choice === "app") {
      selectAppStorage();
      return;
    }
    const result = await pickDownloadLocation();
    if (result !== "picked" && result !== "cancelled") {
      setDownloadLocationError(result);
    }
  };

  const trackCacheEnabled = useApp((store) => store.trackCacheEnabled);
  const setTrackCacheEnabled = useApp((store) => store.setTrackCacheEnabled);
  const trackCacheCount = useApp((store) => store.trackCacheCount);
  const setTrackCacheCount = useApp((store) => store.setTrackCacheCount);
  const trackCacheBudgetMb = useApp((store) => store.trackCacheBudgetMb);
  const setTrackCacheBudgetMb = useApp((store) => store.setTrackCacheBudgetMb);
  const trackCacheOnCellular = useApp((store) => store.trackCacheOnCellular);
  const setTrackCacheOnCellular = useApp(
    (store) => store.setTrackCacheOnCellular,
  );
  // Subscribed rather than read once, so clearing the cache updates the row it
  // is rendered in without a remount.
  const cachedTrackCount = useTrackCache((s) => Object.keys(s.entries).length);
  const trackCacheBytes = useTrackCache((s) => s.totalBytes);

  const handleExtendedOfflineToggle = (value: boolean) => {
    if (value) {
      // The root LibrarySyncController reacts to the flag and starts the crawl.
      setExtendedOfflineModeEnabled(true);
    } else {
      setDisableTarget("library");
    }
  };

  const handleRuleToggle = (rule: AutoDownloadRule, value: boolean) => {
    if (value || !autoDownloadService.holdsContent(rule)) {
      void autoDownloadService.setRuleEnabled(rule, value);
      return;
    }
    setDisableTarget(rule);
  };

  const handleDisableConfirmPress = async () => {
    if (!disableTarget) return;
    setIsDisabling(true);
    setDisableProgress({ done: 0, total: 0 });
    const onProgress = (done: number, total: number) =>
      setDisableProgress({ done, total });
    try {
      if (disableTarget === "library") {
        await librarySyncService.disable(onProgress);
      } else {
        await autoDownloadService.setRuleEnabled(
          disableTarget,
          false,
          onProgress,
        );
      }
    } finally {
      setIsDisabling(false);
      setDisableProgress(null);
      setDisableTarget(null);
    }
  };

  const formatCacheBudget = (value: TrackCacheBudgetMb) =>
    value >= 1000
      ? t("app.settings.offlineSettings.trackCacheBudgetGb", {
          size: value / 1000,
        })
      : t("app.settings.offlineSettings.trackCacheBudgetMb", { size: value });

  const formatBitRate = (value: number | null) =>
    value === null
      ? t("app.settings.streamingSettings.audioQualityOriginal")
      : t("app.settings.streamingSettings.audioQualityKbps", {
          bitrate: value,
        });

  return (
    <SettingsScreenScaffold
      title={t("app.settings.menu.downloads.title")}
      overlays={
        <>
          <AutoDownloadPlaylistsSheet
            modalRef={bottomSheetAutoDownloadPlaylistsModalRef}
          />
          <AutoDownloadExclusionsSheet
            modalRef={bottomSheetAutoDownloadExclusionsModalRef}
          />
          <OptionsBottomSheetModal
            modalRef={bottomSheetDownloadFormatModalRef}
            header={t("app.settings.offlineSettings.downloadFormatLabel")}
            headerDescription={t(
              "app.settings.offlineSettings.downloadFormatDescription",
            )}
            options={downloadFormatOptions.map((option) => ({
              value: option,
              label: t(
                `app.settings.streamingSettings.streamingFormatOptions.${option}`,
              ),
            }))}
            selectedValue={downloadFormat}
            onSelect={setDownloadFormat}
            dismissOnSelect
          />
          <OptionsBottomSheetModal
            modalRef={bottomSheetTrackCacheCountModalRef}
            header={t("app.settings.offlineSettings.trackCacheCountLabel")}
            headerDescription={t(
              "app.settings.offlineSettings.trackCacheCountDescription",
            )}
            options={trackCacheCountOptions.map((option) => ({
              value: option,
              label: t("app.settings.offlineSettings.trackCacheCountValue", {
                count: option,
              }),
            }))}
            selectedValue={trackCacheCount}
            onSelect={setTrackCacheCount}
            dismissOnSelect
          />
          <OptionsBottomSheetModal
            modalRef={bottomSheetDownloadLocationModalRef}
            header={t("app.settings.offlineSettings.downloadLocationLabel")}
            headerDescription={t(
              "app.settings.offlineSettings.downloadLocationSheetDescription",
            )}
            options={[
              {
                value: "app" as const,
                label: t(
                  "app.settings.offlineSettings.downloadLocationAppStorage",
                ),
                description: t(
                  "app.settings.offlineSettings.downloadLocationAppStorageDescription",
                ),
              },
              {
                value: "pick" as const,
                label: t("app.settings.offlineSettings.downloadLocationPick"),
                description: t(
                  "app.settings.offlineSettings.downloadLocationPickDescription",
                ),
              },
            ]}
            selectedValue={downloadLocationUri ? "pick" : "app"}
            onSelect={handleDownloadLocationChoice}
            dismissOnSelect
          />
          <OptionsBottomSheetModal
            modalRef={bottomSheetTrackCacheBudgetModalRef}
            header={t("app.settings.offlineSettings.trackCacheBudgetLabel")}
            headerDescription={t(
              "app.settings.offlineSettings.trackCacheBudgetDescription",
            )}
            options={trackCacheBudgetOptions.map((option) => ({
              value: option,
              label: formatCacheBudget(option),
            }))}
            selectedValue={trackCacheBudgetMb}
            onSelect={setTrackCacheBudgetMb}
            dismissOnSelect
          />
          <OptionsBottomSheetModal
            modalRef={bottomSheetDownloadBitRateModalRef}
            header={t("app.settings.offlineSettings.downloadBitRateLabel")}
            headerDescription={t(
              "app.settings.offlineSettings.downloadBitRateDescription",
            )}
            options={downloadBitRateOptions.map((option) => ({
              value: option,
              label: formatBitRate(option),
            }))}
            selectedValue={downloadMaxBitRate}
            onSelect={setDownloadMaxBitRate}
          />
        </>
      }
    >
      <VStack className="gap-y-4">
        <SettingsSectionTitle
          title={t("app.settings.offlineSettings.autoDownloadsTitle")}
        />
        <Text className="text-primary-100 text-sm">
          {t("app.settings.offlineSettings.autoDownloadsDescription")}
        </Text>
        <SettingsToggleRow
          label={t("app.settings.offlineSettings.autoDownloadLikedSongsLabel")}
          description={t(
            "app.settings.offlineSettings.autoDownloadLikedSongsDescription",
          )}
          value={likedSongsEnabled}
          onToggle={(value) => handleRuleToggle("likedSongs", value)}
        >
          {likedSongsEnabled && <LikedSongsStatusLine />}
        </SettingsToggleRow>
        {capabilities.offlineDownload && (
          <>
            <SettingsToggleRow
              label={t(
                "app.settings.offlineSettings.autoDownloadLikedAlbumsLabel",
              )}
              description={t(
                "app.settings.offlineSettings.autoDownloadLikedAlbumsDescription",
              )}
              value={likedAlbumsEnabled}
              onToggle={(value) => handleRuleToggle("likedAlbums", value)}
            >
              <CollectionRuleStatusLine
                kind="album"
                statusKey="app.settings.offlineSettings.autoDownloadLikedAlbumsStatus"
              />
            </SettingsToggleRow>
            <SettingsToggleRow
              label={t(
                "app.settings.offlineSettings.autoDownloadPlaylistsLabel",
              )}
              description={t(
                "app.settings.offlineSettings.autoDownloadPlaylistsDescription",
              )}
              value={playlistsEnabled}
              onToggle={(value) => handleRuleToggle("playlists", value)}
            >
              <CollectionRuleStatusLine
                kind="playlist"
                statusKey="app.settings.offlineSettings.autoDownloadPlaylistsStatus"
              />
            </SettingsToggleRow>
            {playlistsEnabled && (
              <SettingsActionRow
                label={t(
                  "app.settings.offlineSettings.autoDownloadChoosePlaylistsLabel",
                )}
                description={t(
                  "app.settings.offlineSettings.autoDownloadChoosePlaylistsDescription",
                )}
                actionLabel={t(
                  "app.settings.offlineSettings.autoDownloadChoosePlaylistsAction",
                )}
                onPress={() =>
                  bottomSheetAutoDownloadPlaylistsModalRef.current?.present()
                }
              />
            )}
          </>
        )}
        {capabilities.offlineDownload && (
          <SettingsToggleRow
            label={t("app.settings.offlineSettings.extendedOfflineLabel")}
            description={t(
              "app.settings.offlineSettings.extendedOfflineDescription",
            )}
            value={extendedOfflineModeEnabled}
            onToggle={handleExtendedOfflineToggle}
          >
            <LibrarySyncStatusLine />
          </SettingsToggleRow>
        )}
        {exclusions.length > 0 && (
          <SettingsActionRow
            label={t(
              "app.settings.offlineSettings.autoDownloadExclusionsLabel",
            )}
            description={t(
              "app.settings.offlineSettings.autoDownloadExclusionsDescription",
              { count: exclusions.length },
            )}
            actionLabel={t(
              "app.settings.offlineSettings.autoDownloadExclusionsAction",
            )}
            onPress={() =>
              bottomSheetAutoDownloadExclusionsModalRef.current?.present()
            }
          />
        )}
        <Divider className="bg-primary-400" />
        <SettingsSectionTitle
          title={t("app.settings.offlineSettings.downloadSettingsTitle")}
        />
        <SettingsToggleRow
          label={t("app.settings.offlineSettings.downloadsWifiOnlyLabel")}
          description={t(
            "app.settings.offlineSettings.downloadsWifiOnlyDescription",
          )}
          value={downloadsWifiOnly}
          onToggle={(value) => setDownloadsWifiOnly(value)}
        />
        {capabilities.streamOverLossyDownload && (
          <SettingsToggleRow
            label={t(
              "app.settings.offlineSettings.streamOverLossyDownloadsLabel",
            )}
            description={t(
              "app.settings.offlineSettings.streamOverLossyDownloadsDescription",
            )}
            value={streamOverLossyDownloads}
            onToggle={(value) => setStreamOverLossyDownloads(value)}
          />
        )}
        {capabilities.streamOverLossyDownload && streamOverLossyDownloads && (
          <SettingsToggleRow
            label={t(
              "app.settings.offlineSettings.streamOverLossyDownloadsOnMobileDataLabel",
            )}
            description={t(
              "app.settings.offlineSettings.streamOverLossyDownloadsOnMobileDataDescription",
            )}
            value={streamOverLossyDownloadsOnMobileData}
            onToggle={(value) => setStreamOverLossyDownloadsOnMobileData(value)}
          />
        )}
        {/* Same gate as the extended-offline row: the on-device library's tracks
            are already files here, so there is nothing to prefetch. */}
        {capabilities.offlineDownload && (
          <>
            <SettingsToggleRow
              label={t("app.settings.offlineSettings.trackCacheLabel")}
              description={t(
                "app.settings.offlineSettings.trackCacheDescription",
              )}
              value={trackCacheEnabled}
              onToggle={(value) => setTrackCacheEnabled(value)}
            >
              {cachedTrackCount > 0 && (
                <Text className="text-primary-100 text-sm">
                  {t("app.settings.offlineSettings.trackCacheUsage", {
                    count: cachedTrackCount,
                    size: niceBytes(trackCacheBytes),
                  })}
                </Text>
              )}
            </SettingsToggleRow>
            {trackCacheEnabled && (
              <SettingsSelectRow
                label={t("app.settings.offlineSettings.trackCacheCountLabel")}
                description={t(
                  "app.settings.offlineSettings.trackCacheCountDescription",
                )}
                badgeText={t(
                  "app.settings.offlineSettings.trackCacheCountValue",
                  { count: trackCacheCount },
                )}
                onPress={() =>
                  bottomSheetTrackCacheCountModalRef.current?.present()
                }
              />
            )}
            {trackCacheEnabled && (
              <SettingsSelectRow
                label={t("app.settings.offlineSettings.trackCacheBudgetLabel")}
                description={t(
                  "app.settings.offlineSettings.trackCacheBudgetDescription",
                )}
                badgeText={formatCacheBudget(trackCacheBudgetMb)}
                onPress={() =>
                  bottomSheetTrackCacheBudgetModalRef.current?.present()
                }
              />
            )}
            {trackCacheEnabled && (
              <SettingsToggleRow
                label={t(
                  "app.settings.offlineSettings.trackCacheCellularLabel",
                )}
                description={t(
                  "app.settings.offlineSettings.trackCacheCellularDescription",
                )}
                value={trackCacheOnCellular}
                onToggle={(value) => setTrackCacheOnCellular(value)}
              />
            )}
            <SettingsActionRow
              label={t("app.settings.offlineSettings.clearTrackCacheLabel")}
              description={t(
                "app.settings.offlineSettings.clearTrackCacheDescription",
              )}
              actionLabel={t(
                "app.settings.offlineSettings.clearTrackCacheAction",
              )}
              onPress={clearTrackCache}
              disabled={cachedTrackCount === 0}
            />
          </>
        )}
        {capabilities.streamFormatSelection && (
          <SettingsSelectRow
            label={t("app.settings.offlineSettings.downloadFormatLabel")}
            description={t(
              "app.settings.offlineSettings.downloadFormatDescription",
            )}
            badgeText={t(
              `app.settings.streamingSettings.streamingFormatOptions.${downloadFormat}`,
            )}
            onPress={() => bottomSheetDownloadFormatModalRef.current?.present()}
          />
        )}
        {capabilities.streamFormatSelection && downloadFormat !== "raw" && (
          <SettingsSelectRow
            label={t("app.settings.offlineSettings.downloadBitRateLabel")}
            description={t(
              "app.settings.offlineSettings.downloadBitRateDescription",
            )}
            badgeText={formatBitRate(downloadMaxBitRate)}
            onPress={() =>
              bottomSheetDownloadBitRateModalRef.current?.present()
            }
          />
        )}
        <DownloadLocationRow
          onPress={() => bottomSheetDownloadLocationModalRef.current?.present()}
          error={downloadLocationError}
        />
        <SettingsToggleRow
          label={t("app.settings.offlineSettings.autoSignOutLabel")}
          description={t("app.settings.offlineSettings.autoSignOutDescription")}
          value={autoSignOutOnServerUnreachable}
          onToggle={(value) => setAutoSignOutOnServerUnreachable(value)}
        />
        {isHttpStackAvailable() && <Http3Row />}
        <SettingsActionRow
          label={t("app.settings.offlineSettings.manageDownloadsLabel")}
          description={t(
            "app.settings.offlineSettings.manageDownloadsDescription",
          )}
          actionLabel={t("app.settings.offlineSettings.manageDownloadsAction")}
          onPress={() => router.navigate("/offline-downloads")}
          // Downloads exist independently of both offline toggles (a saved
          // playlist/album/track downloads with them off), so only an empty
          // store closes the screen.
          disabled={
            downloadedTracksCount === 0 && downloadedCollections.length === 0
          }
        />
        {pendingChangesCount > 0 && (
          <SettingsActionRow
            label={t("app.settings.offlineSettings.pendingChangesLabel")}
            description={t(
              "app.settings.offlineSettings.pendingChangesDescription",
              { count: pendingChangesCount },
            )}
            actionLabel={t("app.settings.offlineSettings.pendingChangesAction")}
            onPress={() => router.navigate("/pending-changes" as Href)}
          />
        )}
      </VStack>
      <AlertDialog
        isOpen={disableTarget !== null}
        onClose={() => {
          if (isDisabling) return;
          setDisableTarget(null);
        }}
        size="md"
      >
        <AlertDialogBackdrop />
        <AlertDialogContent className="bg-primary-800 border-primary-400">
          <AlertDialogHeader>
            <Heading className="text-white font-bold" size="md">
              {disableTarget && t(DISABLE_CONFIRM_KEYS[disableTarget].title)}
            </Heading>
          </AlertDialogHeader>
          <AlertDialogBody className="mt-3 mb-4">
            <Text className="text-primary-50" size="sm">
              {disableTarget &&
                t(DISABLE_CONFIRM_KEYS[disableTarget].description)}
            </Text>
          </AlertDialogBody>
          <VStack className="gap-y-4">
            {isDisabling && (
              <VStack className="gap-y-2">
                <Text className="text-primary-100 text-sm text-center">
                  {t("app.settings.offlineSettings.extendedOfflineDeleting", {
                    done: disableProgress?.done ?? 0,
                    total: disableProgress?.total ?? 0,
                  })}
                </Text>
                <Progress
                  value={
                    disableProgress && disableProgress.total > 0
                      ? Math.round(
                          (disableProgress.done / disableProgress.total) * 100,
                        )
                      : 0
                  }
                  className="bg-primary-600"
                >
                  <ProgressFilledTrack className="bg-emerald-500" />
                </Progress>
              </VStack>
            )}
            <AlertDialogFooter className="items-center justify-center">
              <FadeOutScaleDown
                onPress={isDisabling ? undefined : () => setDisableTarget(null)}
                className={`items-center justify-center py-3 px-8 border border-white rounded-full mr-4${
                  isDisabling ? " opacity-50" : ""
                }`}
              >
                <Text className="text-white font-bold text-lg">
                  {t("app.shared.cancel")}
                </Text>
              </FadeOutScaleDown>
              <FadeOutScaleDown
                onPress={isDisabling ? undefined : handleDisableConfirmPress}
                className="items-center justify-center py-3 px-8 border border-emerald-500 bg-emerald-500 rounded-full ml-4"
              >
                {isDisabling ? (
                  <Spinner color={primary800} />
                ) : (
                  <Text className="text-primary-800 font-bold text-lg">
                    {t("app.shared.delete")}
                  </Text>
                )}
              </FadeOutScaleDown>
            </AlertDialogFooter>
          </VStack>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsScreenScaffold>
  );
}
