import { getCapabilities } from "@/services/backend/capabilities";
import {
  getEffectiveMaxBitRate,
  getEffectiveStreamingFormat,
  getIsEffectivelyOnline,
  getIsUnmeteredNetwork,
} from "@/services/network";
import { downloadedFileSuffix } from "@/services/offline/fileNaming";
import {
  hasDownloadFallback,
  hasTranscodeRetried,
  mustStreamOverOffline,
} from "@/services/playback/decodeFallback";
import { type StreamFormat, useAppBase } from "@/stores/app";
import { useAuthBase } from "@/stores/auth";
import type { OfflineTrack } from "@/stores/offline";

const LOSSLESS_SUFFIXES = new Set([
  "flac",
  "wav",
  "aif",
  "aiff",
  "alac",
  "ape",
  "wv",
]);

// m4a/mp4 left out: the container may hold AAC or ALAC.
const LOSSY_SUFFIXES = new Set(["mp3", "opus", "ogg", "oga", "aac", "wma"]);

export type DownloadQuality = {
  fileSuffix: string | undefined;
  /** What the server said the file was made from. */
  sourceSuffix: string | undefined;
  sourceBitRate: number | undefined;
};

/** The streaming settings of the network in use. */
export type StreamSettings = {
  format: StreamFormat;
  maxBitRate: number | null;
};

/**
 * Whether the download is a lossy copy of a lossless source that the stream
 * would deliver untouched. False if anything is unknown.
 */
export function streamBeatsDownload(
  download: DownloadQuality,
  stream: StreamSettings,
): boolean {
  const file = download.fileSuffix?.toLowerCase();
  const source = download.sourceSuffix?.toLowerCase();
  if (!file || !LOSSY_SUFFIXES.has(file)) return false;
  if (!source || !LOSSLESS_SUFFIXES.has(source)) return false;
  // The same reading as streamUrl: another format, or a cap the source
  // exceeds (or may exceed), makes the server transcode.
  if (stream.format !== "raw" && stream.format !== source) return false;
  const { sourceBitRate } = download;
  if (
    stream.maxBitRate != null &&
    (sourceBitRate == null || sourceBitRate > stream.maxBitRate)
  )
    return false;
  return true;
}

function downloadQuality(downloaded: OfflineTrack): DownloadQuality {
  // A picked-folder document URI says nothing about the container.
  const fileSuffix =
    downloaded.fileSuffix ??
    (downloaded.path.startsWith("content:")
      ? undefined
      : downloadedFileSuffix(downloaded));
  return {
    fileSuffix,
    sourceSuffix: downloaded.sourceSuffix,
    sourceBitRate: downloaded.sourceBitRate,
  };
}

/** Whether to stream this track although `downloaded` is on disk. */
export function shouldStreamOverDownload(
  trackId: string,
  downloaded: OfflineTrack,
): boolean {
  const app = useAppBase.getState();
  if (!app.streamOverLossyDownloads) return false;
  const { serverType } = useAuthBase.getState();
  if (!getCapabilities(serverType).streamOverLossyDownload) return false;
  // A stream that already failed, a source this device can't decode raw, or a
  // download that can't decode: the existing fallbacks own those tracks.
  if (
    hasDownloadFallback(trackId) ||
    hasTranscodeRetried(trackId) ||
    mustStreamOverOffline(trackId)
  )
    return false;
  if (!getIsEffectivelyOnline()) return false;
  if (getIsUnmeteredNetwork()) {
    return streamBeatsDownload(downloadQuality(downloaded), {
      format: app.streamingFormat,
      maxBitRate: app.maxBitRate,
    });
  }
  if (!app.streamOverLossyDownloadsOnMobileData) return false;
  return streamBeatsDownload(downloadQuality(downloaded), {
    format: getEffectiveStreamingFormat(
      app.streamingFormat,
      app.cellularStreamingFormat,
    ),
    maxBitRate: getEffectiveMaxBitRate(app.maxBitRate, app.cellularMaxBitRate),
  });
}
