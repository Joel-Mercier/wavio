jest.mock("@/modules/ssl-trust", () => ({
  resolveServerBase: (url: string) => url,
}));

jest.mock("@/services/jellyfin/deviceId", () => ({
  getDeviceId: () => "device",
}));

jest.mock("@/services/local/keys", () => ({
  parseLocalPodcastEpisodeId: () => null,
  parseLocalTrackId: () => null,
}));

const netState = { isCellular: false };
jest.mock("@/services/network", () => ({
  getEffectiveMaxBitRate: (
    maxBitRate: number | null,
    cellularMaxBitRate: number | null,
  ) => (netState.isCellular ? (cellularMaxBitRate ?? maxBitRate) : maxBitRate),
  getEffectiveStreamingFormat: (format: string, cellularFormat: string) =>
    netState.isCellular && cellularFormat !== "same" ? cellularFormat : format,
}));

const authState = { serverType: "jellyfin" };
jest.mock("@/stores/auth", () => ({
  useAuthBase: {
    getState: () => ({
      serverType: authState.serverType,
      url: "http://server",
      username: "u",
      subsonicSalt: "salt",
      subsonicToken: "tok",
      jellyfinAccessToken: "token",
      jellyfinUserId: "user",
    }),
  },
}));

const appState = {
  maxBitRate: null as number | null,
  cellularMaxBitRate: null as number | null,
  streamingFormat: "raw",
  cellularStreamingFormat: "same",
};
jest.mock("@/stores/app", () => ({
  useAppBase: { getState: () => appState },
}));

import { trackTranscodeInfo } from "@/services/backend/streaming";
import {
  downloadUrl,
  hlsStreamUrl,
  offlineStreamUrl,
  streamUrl,
  willDirectPlay,
} from "@/services/jellyfin/streaming";
import type { StreamFormat } from "@/stores/app";
import type { QueueTrack } from "@/stores/queue";

const track = (extra: Partial<QueueTrack>): QueueTrack =>
  ({ id: "1", url: "http://x", ...extra }) as QueueTrack;

const aacM4a = track({ suffix: "m4a", contentType: "audio/aac" });
const alacM4a = track({ suffix: "m4a", contentType: "audio/alac" });

describe("willDirectPlay", () => {
  const raw = "raw" as StreamFormat;

  it("direct-plays plain accept-list containers in raw mode", () => {
    expect(willDirectPlay(track({ suffix: "mp3" }), raw)).toBe(true);
    expect(willDirectPlay(track({ suffix: "FLAC" }), raw)).toBe(true);
    expect(willDirectPlay(track({ suffix: "ogg" }), raw)).toBe(true);
  });

  it("matches container|codec pairs on both parts", () => {
    expect(willDirectPlay(aacM4a, raw)).toBe(true);
    expect(willDirectPlay(alacM4a, raw)).toBe(true);
    expect(
      willDirectPlay(track({ suffix: "m4a", contentType: "audio/mp3" }), raw),
    ).toBe(false);
    // Unknown codec can't satisfy a paired entry.
    expect(willDirectPlay(track({ suffix: "m4a" }), raw)).toBe(false);
  });

  // Jellyfin matches entries against ffprobe's `mov,mp4,m4a,3gp,3g2,mj2` for any
  // MP4-family file, and lists a .m4b as `mov` (measured on 12.4).
  it("treats every MP4-family container like m4a", () => {
    const movAlac = track({ suffix: "mov", contentType: "audio/alac" });
    expect(willDirectPlay(movAlac, raw)).toBe(true);
    expect(
      willDirectPlay(track({ suffix: "mov", contentType: "audio/aac" }), raw),
    ).toBe(true);
    expect(
      willDirectPlay(track({ suffix: "m4b", contentType: "audio/alac" }), raw),
    ).toBe(true);
    expect(
      willDirectPlay(track({ suffix: "mov", contentType: "audio/mp3" }), raw),
    ).toBe(false);
    expect(willDirectPlay(movAlac, "aac")).toBe(false);
  });

  it("transcodes unlisted or unknown containers", () => {
    expect(willDirectPlay(track({ suffix: "wma" }), raw)).toBe(false);
    expect(willDirectPlay(track({}), raw)).toBe(false);
  });

  it("uses the narrowed accept-list of a concrete format", () => {
    expect(willDirectPlay(aacM4a, "aac")).toBe(true);
    expect(willDirectPlay(alacM4a, "aac")).toBe(false);
    expect(willDirectPlay(track({ suffix: "flac" }), "aac")).toBe(false);
    expect(willDirectPlay(track({ suffix: "ogg" }), "opus")).toBe(true);
  });
});

describe("trackTranscodeInfo", () => {
  beforeEach(() => {
    authState.serverType = "jellyfin";
    appState.streamingFormat = "raw";
    appState.cellularStreamingFormat = "same";
    appState.maxBitRate = null;
    appState.cellularMaxBitRate = null;
    netState.isCellular = false;
  });

  it("predicts direct play of a raw-mode ALAC m4a on Jellyfin", () => {
    const info = trackTranscodeInfo(
      track({ suffix: "m4a", contentType: "audio/alac", bitRate: 640 }),
    );
    expect(info.active).toBe(false);
  });

  it("predicts the transcode of an ALAC m4a under format=aac on Jellyfin", () => {
    appState.streamingFormat = "aac";
    const info = trackTranscodeInfo(
      track({ suffix: "m4a", contentType: "audio/alac", bitRate: 640 }),
    );
    expect(info.active).toBe(true);
    expect(info.toLabel).toBe("AAC");
  });

  it("predicts direct play of a raw-mode AAC m4a on Jellyfin", () => {
    expect(trackTranscodeInfo(aacM4a).active).toBe(false);
  });

  it("predicts direct play of an m4a under format=aac on Jellyfin", () => {
    appState.streamingFormat = "aac";
    expect(trackTranscodeInfo(aacM4a).active).toBe(false);
  });

  it("still predicts a bitrate-capped transcode on Jellyfin direct-play containers", () => {
    appState.maxBitRate = 128;
    const info = trackTranscodeInfo(track({ suffix: "flac", bitRate: 1016 }));
    expect(info.active).toBe(true);
    expect(info.toLabel).toBe("AAC · 128 kbps");
  });

  it("keeps Subsonic semantics on Navidrome (raw m4a direct-plays)", () => {
    authState.serverType = "navidrome";
    expect(trackTranscodeInfo(alacM4a).active).toBe(false);
  });

  it("is inactive for the on-device library", () => {
    authState.serverType = "local";
    expect(trackTranscodeInfo(alacM4a).active).toBe(false);
  });

  it("predicts the cellular format's transcode on cellular", () => {
    appState.cellularStreamingFormat = "opus";
    netState.isCellular = true;
    const info = trackTranscodeInfo(aacM4a);
    expect(info.active).toBe(true);
    expect(info.toLabel).toBe("OPUS");
  });
});

describe("streamUrl negotiation params", () => {
  beforeEach(() => {
    authState.serverType = "jellyfin";
    appState.streamingFormat = "raw";
    appState.cellularStreamingFormat = "same";
    netState.isCellular = false;
  });

  it("negotiates the cellular format on cellular", () => {
    appState.cellularStreamingFormat = "opus";
    netState.isCellular = true;
    const url = streamUrl("1");
    expect(url).toContain("Container=opus,ogg");
    expect(url).toContain("AudioCodec=opus");
    expect(url).toContain("TranscodingContainer=ogg");
  });

  it("keeps the permissive raw accept-list on Wi-Fi", () => {
    appState.cellularStreamingFormat = "opus";
    expect(streamUrl("1")).toContain("AudioCodec=aac");
  });
});

// Kodi cuts a URL at a raw `|`, losing the rest of the query.
describe("the accept-list separator", () => {
  it.each([
    ["streamUrl", () => streamUrl("1")],
    ["hlsStreamUrl", () => hlsStreamUrl("1")],
    ["offlineStreamUrl", () => offlineStreamUrl("1", "raw", null)],
  ])("%s encodes it", (_name, build) => {
    authState.serverType = "jellyfin";
    appState.streamingFormat = "raw";
    expect(build()).toContain(
      "Container=mp3,aac,m4a%7Caac,m4a%7Calac,flac,ogg,opus,wav&",
    );
  });
});

// Jellyfin 12 turns `EnableLegacyAuthorization` off by default (PR #16992), and
// the legacy `api_key` query param is gated behind it. `ApiKey` is the ungated
// spelling and is read all the way back to 10.8, so these URLs must never
// regress to the lowercase form — every stream/download would 401.
describe("query-string auth", () => {
  beforeEach(() => {
    authState.serverType = "jellyfin";
  });

  it.each([
    ["streamUrl", () => streamUrl("1")],
    ["hlsStreamUrl", () => hlsStreamUrl("1")],
    ["downloadUrl", () => downloadUrl("1")],
    [
      "offlineStreamUrl",
      () => offlineStreamUrl("1", "raw" as StreamFormat, null),
    ],
  ])("%s authenticates with ApiKey, not api_key", (_name, build) => {
    const url = build();
    expect(url).toContain("ApiKey=token");
    expect(url).not.toContain("api_key=");
  });
});
