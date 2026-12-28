import { resolveServerBase } from "@/modules/ssl-trust";
import { getDeviceId } from "@/services/jellyfin/deviceId";
import {
  getEffectiveMaxBitRate,
  getEffectiveStreamingFormat,
} from "@/services/network";
import { type StreamFormat, useAppBase } from "@/stores/app";
import { useAuthBase } from "@/stores/auth";
import type { QueueTrack } from "@/stores/queue";
import { normalizeServerUrl } from "@/utils/serverUrl";

const client = process.env.EXPO_PUBLIC_CLIENT_NAME || "Wavio";

// Codec the decode-error fallback transcodes to — mirrors the Subsonic path's
// FALLBACK_TRANSCODE_FORMAT (services/backend/streaming.ts).
const FALLBACK_TRANSCODE_FORMAT: StreamFormat = "opus";

// The permissive accept-list used in "raw" mode: every common container the app
// can direct-play, so the source streams untouched unless the bitrate cap forces
// a transcode. Also the accept-list JELLYFIN_DEFAULT_TRANSCODE_CODEC lands on.
// A `container|codec` pair (universal-endpoint syntax, as used by jellyfin-web)
// direct-plays only that codec: an MP4 file holds AAC or ALAC, both playable
// (iOS natively, Android through modules/alac-decoder), while anything else
// muxed in one still transcodes. `m4a` covers .m4b and .mp4 too (see
// MP4_CONTAINER_NAMES); an `m4b` entry would never match.
const RAW_CONTAINERS = "mp3,aac,m4a|aac,m4a|alac,flac,ogg,opus,wav";

// Codec a bitrate-forced transcode uses when the format is "raw". Kept in sync
// with utils/audioQuality.ts (rawTranscodeFormat) so the player's predicted
// output matches what the server actually produces.
export const JELLYFIN_DEFAULT_TRANSCODE_CODEC = "aac";

// Per streamingFormat: the codec/container to transcode to and the accept-list
// of containers to direct-play. A concrete format narrows the accept-list to
// itself so mismatched sources transcode while matching sources direct-play; the
// universal endpoint's MaxStreamingBitrate still caps either path.
function formatProfile(format: StreamFormat): {
  audioCodec: string;
  transcodingContainer: string;
  containers: string;
} {
  switch (format) {
    case "mp3":
      return {
        audioCodec: "mp3",
        transcodingContainer: "mp3",
        containers: "mp3",
      };
    case "opus":
      return {
        audioCodec: "opus",
        transcodingContainer: "ogg",
        containers: "opus,ogg",
      };
    case "flac":
      return {
        audioCodec: "flac",
        transcodingContainer: "flac",
        containers: "flac",
      };
    case "aac":
      return {
        audioCodec: "aac",
        transcodingContainer: "ts",
        containers: "aac,m4a|aac",
      };
    default:
      return {
        audioCodec: JELLYFIN_DEFAULT_TRANSCODE_CODEC,
        transcodingContainer: "ts",
        containers: RAW_CONTAINERS,
      };
  }
}

// The names Jellyfin matches an accept-list entry against for any MP4-family
// file (.m4a, .m4b, .mp4, .mov): ffprobe's `mov,mp4,m4a,3gp,3g2,mj2`. Its item
// listings shorten that to `m4a` for .m4a files and to `mov` for the rest, so a
// suffix of `mov` still matches an `m4a|alac` entry, and `m4b` never appears.
const MP4_CONTAINER_NAMES = ["mov", "mp4", "m4a", "3gp", "3g2", "mj2"];

function serverContainerNames(suffix: string): string[] {
  return suffix === "m4b" || MP4_CONTAINER_NAMES.includes(suffix)
    ? MP4_CONTAINER_NAMES
    : [suffix];
}

// Predicts whether the universal endpoint will direct-play this track under the
// given format: its container must appear in the profile's accept-list, and a
// `container|codec` entry additionally requires the codec to match. Mirrors the
// server's negotiation so the player knows whether the stream is natively
// seekable (direct play) or must be reloaded at a StartTimeTicks offset
// (transcode). An unknown container means the server would transcode.
export function willDirectPlay(
  track: QueueTrack,
  format: StreamFormat,
): boolean {
  const container = track.suffix?.toLowerCase();
  if (!container) return false;
  const containerNames = serverContainerNames(container);
  const codec =
    typeof track.contentType === "string"
      ? track.contentType.split("/").pop()?.toLowerCase()
      : undefined;
  return formatProfile(format)
    .containers.split(",")
    .some((entry) => {
      const [entryContainer, entryCodec] = entry.split("|");
      if (!containerNames.includes(entryContainer)) return false;
      return !entryCodec || entryCodec === codec;
    });
}

// Kodi reads everything after a raw `|` as its own request options, so it would
// ask for the stream without the rest of the query, ApiKey included.
const containerParam = (containers: string) =>
  `Container=${containers.replaceAll("|", "%7C")}`;

type StreamOptions = { forceTranscode?: boolean; timeOffset?: number };

// .NET ticks per second (1 tick = 100ns). Jellyfin expresses all offsets/
// durations in these, so seconds → ticks is × this.
const TICKS_PER_SECOND = 10_000_000;

// The transcode-negotiation query shared by streamUrl/hlsStreamUrl: maps the
// network's effective streaming format (the cellular pick on cellular, the Wi-Fi
// one otherwise) onto the universal endpoint's Container/AudioCodec/
// TranscodingContainer and passes the effective bitrate cap as both the
// direct-play ceiling (MaxStreamingBitrate) and the encode target (AudioBitRate).
// `timeOffset` (seconds) becomes StartTimeTicks so seeking within a transcoded
// stream re-requests it from that point (ffmpeg -ss) — the stream is served
// without a seekable length, so a native seekTo would just restart it.
function transcodeParams(opts?: StreamOptions): string {
  const {
    maxBitRate,
    cellularMaxBitRate,
    streamingFormat,
    cellularStreamingFormat,
  } = useAppBase.getState();
  const effective = getEffectiveMaxBitRate(maxBitRate, cellularMaxBitRate);
  const format = opts?.forceTranscode
    ? FALLBACK_TRANSCODE_FORMAT
    : getEffectiveStreamingFormat(streamingFormat, cellularStreamingFormat);
  const { audioCodec, transcodingContainer, containers } =
    formatProfile(format);
  const parts = [
    containerParam(containers),
    `AudioCodec=${audioCodec}`,
    `TranscodingContainer=${transcodingContainer}`,
  ];
  if (effective) {
    parts.push(`MaxStreamingBitrate=${effective * 1000}`);
    parts.push(`AudioBitRate=${effective * 1000}`);
  }
  if (opts?.timeOffset && opts.timeOffset > 0) {
    parts.push(
      `StartTimeTicks=${Math.round(opts.timeOffset * TICKS_PER_SECOND)}`,
    );
  }
  return parts.join("&");
}

function baseUrl(): string {
  return normalizeServerUrl(useAuthBase.getState().url);
}

function authParam(): string {
  const token = useAuthBase.getState().jellyfinAccessToken ?? "";
  return `ApiKey=${encodeURIComponent(token)}&DeviceId=${encodeURIComponent(
    getDeviceId(),
  )}&Client=${encodeURIComponent(client)}`;
}

export function streamUrl(id: string, opts?: StreamOptions): string {
  const userId = useAuthBase.getState().jellyfinUserId ?? "";
  // /Audio/{id}/universal handles direct play / transcode negotiation.
  // resolveServerBase reroutes trusted self-signed hosts through the iOS
  // loopback proxy so AVPlayer can stream them (no-op on Android / untrusted).
  return resolveServerBase(
    `${baseUrl()}/Audio/${id}/universal?UserId=${encodeURIComponent(
      userId,
    )}&${transcodeParams(opts)}&${authParam()}`,
  );
}

export function hlsStreamUrl(id: string, opts?: StreamOptions): string {
  return resolveServerBase(
    `${baseUrl()}/Audio/${id}/main.m3u8?${authParam()}&${transcodeParams(opts)}`,
  );
}

// The file exactly as stored, with byte ranges: what an audiobook plays from, so
// a seek stays a seek (a transcode can't) and chapter offsets stay exact.
export function staticAudioUrl(id: string): string {
  return resolveServerBase(
    `${baseUrl()}/Audio/${id}/stream?static=true&${authParam()}`,
  );
}

export function downloadUrl(id: string): string {
  return resolveServerBase(`${baseUrl()}/Items/${id}/Download?${authParam()}`);
}

// Universal-endpoint URL for offline downloads in a non-raw download format,
// driven by the dedicated download settings rather than the streaming ones.
// Unlike streamUrl's profiles, the container accept-list and the transcoding
// container always agree here (aac uses an ADTS `aac` container instead of the
// streaming path's `ts`), so the saved file's bytes match its extension whether
// the server direct-plays or transcodes — see offlineTranscodeSuffix.
export function offlineStreamUrl(
  id: string,
  format: StreamFormat,
  maxBitRate: number | null,
): string {
  const profile = formatProfile(format);
  // aac narrows both to ADTS: the streaming profile's `ts` transcode container
  // and `m4a|aac` direct-play entries would save bytes that don't match a .aac
  // extension.
  const containers = format === "aac" ? "aac" : profile.containers;
  const transcodingContainer =
    format === "aac" ? "aac" : profile.transcodingContainer;
  const parts = [
    containerParam(containers),
    `AudioCodec=${profile.audioCodec}`,
    `TranscodingContainer=${transcodingContainer}`,
  ];
  if (maxBitRate) {
    parts.push(`MaxStreamingBitrate=${maxBitRate * 1000}`);
    parts.push(`AudioBitRate=${maxBitRate * 1000}`);
  }
  const userId = useAuthBase.getState().jellyfinUserId ?? "";
  return resolveServerBase(
    `${baseUrl()}/Audio/${id}/universal?UserId=${encodeURIComponent(
      userId,
    )}&${parts.join("&")}&${authParam()}`,
  );
}

// Extension a Jellyfin offline transcode is saved under (opus lands in an ogg
// container).
export function offlineTranscodeSuffix(format: StreamFormat): string {
  return format === "opus" ? "ogg" : format;
}

export function artworkUrl(id?: string, size?: number): string {
  if (!id) return "";
  // Without an explicit quality Jellyfin re-encodes at a much higher default: a
  // 600px resize of a 1426px cover came back larger than the original.
  const sizeParam = size
    ? `?maxHeight=${size}&maxWidth=${size}&quality=90`
    : "";
  return `${baseUrl()}/Items/${id}/Images/Primary${sizeParam}`;
}
