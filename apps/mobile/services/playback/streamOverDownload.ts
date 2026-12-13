import {
  getIsEffectivelyOnline,
  getIsUnmeteredNetwork,
} from "@/services/network";
import { downloadedFileSuffix } from "@/services/offline/fileNaming";
import { hasDownloadFallback } from "@/services/playback/decodeFallback";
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

// Margin: artwork/tags inflate the measured bitrate, so equal copies never match exactly.
const BITRATE_MARGIN = 1.15;

type AudioKind = "lossless" | "lossy";

function audioKind(suffix: string | undefined): AudioKind | null {
  const lower = suffix?.toLowerCase();
  if (!lower) return null;
  if (LOSSLESS_SUFFIXES.has(lower)) return "lossless";
  if (LOSSY_SUFFIXES.has(lower)) return "lossy";
  return null;
}

export type DownloadQuality = {
  /** The container the saved file is. */
  fileSuffix: string | undefined;
  fileBytes: number;
  durationSeconds: number;
  /** What the server said the file was made from. */
  sourceSuffix: string | undefined;
  sourceBitRate: number | undefined;
};

export type StreamSettings = {
  /** The streaming format on the current (non-cellular) network. */
  format: StreamFormat;
  /** The bitrate cap on the current (non-cellular) network. */
  maxBitRate: number | null;
};

/** Whether `stream` would sound better than the download; false if anything is unknown. */
export function streamBeatsDownload(
  download: DownloadQuality,
  stream: StreamSettings,
): boolean {
  if (audioKind(download.fileSuffix) !== "lossy") return false;
  const sourceKind = audioKind(download.sourceSuffix);
  if (sourceKind == null) return false;

  const { sourceBitRate } = download;
  const { format, maxBitRate: cap } = stream;
  const capDownsamples =
    cap != null && (sourceBitRate == null || sourceBitRate > cap);

  // Keeps the source's quality unless re-encoded lossy or capped below it.
  if (sourceKind === "lossless") {
    const targetKind = format === "raw" ? "lossless" : audioKind(format);
    if (targetKind === "lossless" && !capDownsamples) return true;
  }

  // A format change with no cap lands on a server default we can't read.
  let streamBitRate: number | null = null;
  if (cap != null) {
    streamBitRate = sourceBitRate != null ? Math.min(sourceBitRate, cap) : cap;
  } else if (format === "raw" && sourceKind === "lossy") {
    streamBitRate = sourceBitRate ?? null;
  }

  const durationSeconds = download.durationSeconds;
  if (
    streamBitRate == null ||
    !(durationSeconds > 0) ||
    !(download.fileBytes > 0)
  )
    return false;
  const downloadBitRate = (download.fileBytes * 8) / durationSeconds / 1000;
  return streamBitRate >= downloadBitRate * BITRATE_MARGIN;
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
    fileBytes: downloaded.size,
    durationSeconds: downloaded.duration,
    sourceSuffix: downloaded.sourceSuffix,
    sourceBitRate: downloaded.sourceBitRate,
  };
}

/** Whether to stream this track although `downloaded` is on disk (unmetered Wi-Fi, Subsonic only). */
export function shouldStreamOverDownload(
  trackId: string,
  downloaded: OfflineTrack,
): boolean {
  const app = useAppBase.getState();
  if (!app.streamOverLossyDownloads) return false;
  if (hasDownloadFallback(trackId)) return false;
  if (!getIsUnmeteredNetwork() || !getIsEffectivelyOnline()) return false;
  const type = useAuthBase.getState().serverType;
  if (type !== "opensubsonic" && type !== "navidrome") return false;
  return streamBeatsDownload(downloadQuality(downloaded), {
    format: app.streamingFormat,
    maxBitRate: app.maxBitRate,
  });
}
