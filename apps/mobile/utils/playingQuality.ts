import { trackTranscodeInfo } from "@/services/backend/streaming";
import { downloadedFileSuffix } from "@/services/offline/fileNaming";
import type { LoadedSource } from "@/services/playback/loadedSource";
import type { OfflineTrack } from "@/stores/offline";
import type { QueueTrack } from "@/stores/queue";
import {
  formatAudioQuality,
  type LocalFileTranscodeInfo,
  localFileTranscodeInfo,
} from "@/utils/audioQuality";

export interface PlayingQuality {
  label: string | null;
  transcode: LocalFileTranscodeInfo;
}

const NO_TRANSCODE: LocalFileTranscodeInfo = {
  active: false,
  fromLabel: null,
  toLabel: null,
  comparable: true,
};

// The quality line for the loaded track; with nothing loaded yet, a download is assumed.
export function playingQuality({
  track,
  loaded,
  downloaded,
  cacheEntry,
  isRemote,
}: {
  track: QueueTrack | null;
  loaded: LoadedSource | null;
  downloaded: OfflineTrack | null;
  cacheEntry: { suffix: string | undefined; bytes: number } | null;
  isRemote: boolean;
}): PlayingQuality {
  const streaming = loaded?.trackId === track?.id && loaded?.kind === "stream";
  // The queue entry of a downloaded track may describe the saved file, so a
  // stream of it is described by the recorded source.
  const described =
    streaming && downloaded && track
      ? {
          ...track,
          suffix: downloaded.sourceSuffix ?? track.suffix,
          bitRate: downloaded.sourceBitRate ?? track.bitRate,
          samplingRate: downloaded.sourceSamplingRate ?? track.samplingRate,
        }
      : track;
  const label = formatAudioQuality(described);

  if (!isRemote) return { label, transcode: NO_TRANSCODE };

  if (streaming) {
    // The loaded URL decides whether the server transcodes; the prediction only
    // supplies the labels for it.
    const predicted = loaded.transcoded
      ? trackTranscodeInfo(described)
      : NO_TRANSCODE;
    return { label, transcode: { ...predicted, comparable: true } };
  }

  // Downloads before cache, mirroring resolveTrackUrl's own precedence.
  const onDisk = downloaded
    ? {
        file: {
          suffix: downloadedFileSuffix(downloaded),
          bytes: downloaded.size,
        },
        source: {
          suffix: downloaded.sourceSuffix,
          bitRate: downloaded.sourceBitRate,
          samplingRate: downloaded.sourceSamplingRate,
        },
      }
    : cacheEntry
      ? { file: cacheEntry, source: undefined }
      : null;
  return {
    label,
    transcode: onDisk
      ? localFileTranscodeInfo(track, onDisk.file, onDisk.source)
      : { ...trackTranscodeInfo(track), comparable: true },
  };
}
