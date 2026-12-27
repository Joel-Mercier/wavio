// Whether a downloaded track gives way to the stream.
jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  const make = () => ({
    setItem: (k: string, v: string) => mem.set(k, v),
    getItem: (k: string) => mem.get(k) ?? null,
    removeItem: (k: string) => mem.delete(k),
  });
  return {
    storage: {
      set: (k: string, v: string) => mem.set(k, v),
      getString: (k: string) => mem.get(k) ?? null,
      remove: (k: string) => mem.delete(k),
    },
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
    createThrottledScopedJSONStorage: () =>
      jest.requireActual("zustand/middleware").createJSONStorage(() => make()),
    flushPendingScopedWrites: () => {},
    getAuthScope: () => "scope",
  };
});

jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key, language: "en" },
  applyZodLocale: jest.fn(),
}));

const authState = { serverType: "navidrome" };
jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => authState, subscribe: jest.fn() },
  registerLogoutHandler: jest.fn(),
  currentAuthScope: () => "scope",
}));

const network = { unmetered: true, online: true, cellular: false };
jest.mock("@/services/network", () => ({
  getIsUnmeteredNetwork: () => network.unmetered,
  getIsEffectivelyOnline: () => network.online,
  getEffectiveMaxBitRate: (wifi: number | null, cellular: number | null) =>
    network.cellular ? (cellular ?? wifi) : wifi,
  getEffectiveStreamingFormat: (wifi: string, cellular: string) =>
    network.cellular && cellular !== "same" ? cellular : wifi,
}));

import {
  __resetDecodeFallbacks,
  noteDownloadFallback,
  noteStreamOverOffline,
  noteTranscodeRetried,
} from "@/services/playback/decodeFallback";
import {
  type DownloadQuality,
  type StreamSettings,
  shouldStreamOverDownload,
  streamBeatsDownload,
} from "@/services/playback/streamOverDownload";
import { useAppBase } from "@/stores/app";
import type { OfflineTrack } from "@/stores/offline";

const download = (over: Partial<DownloadQuality> = {}): DownloadQuality => ({
  fileSuffix: "opus",
  sourceSuffix: "flac",
  sourceBitRate: 900,
  ...over,
});

const original: StreamSettings = { format: "raw", maxBitRate: null };

describe("streamBeatsDownload", () => {
  it("streams the lossless original over a lossy copy", () => {
    expect(streamBeatsDownload(download(), original)).toBe(true);
    expect(
      streamBeatsDownload(
        download({ fileSuffix: "MP3", sourceSuffix: "WAV" }),
        original,
      ),
    ).toBe(true);
  });

  it("streams when the format setting names the source's own format", () => {
    expect(
      streamBeatsDownload(download(), { format: "flac", maxBitRate: null }),
    ).toBe(true);
  });

  it("keeps a lossless download", () => {
    expect(
      streamBeatsDownload(download({ fileSuffix: "flac" }), original),
    ).toBe(false);
  });

  it("keeps a lossy copy of a lossy source", () => {
    expect(
      streamBeatsDownload(
        download({
          fileSuffix: "opus",
          sourceSuffix: "mp3",
          sourceBitRate: 320,
        }),
        original,
      ),
    ).toBe(false);
  });

  it("keeps the download when its format or source is unknown", () => {
    expect(
      streamBeatsDownload(download({ fileSuffix: undefined }), original),
    ).toBe(false);
    // An m4a could be AAC or ALAC.
    expect(streamBeatsDownload(download({ fileSuffix: "m4a" }), original)).toBe(
      false,
    );
    expect(
      streamBeatsDownload(download({ sourceSuffix: "m4a" }), original),
    ).toBe(false);
    expect(
      streamBeatsDownload(download({ sourceSuffix: undefined }), original),
    ).toBe(false);
  });

  it.each(["opus", "mp3", "aac"] as const)(
    "keeps the download when Wi-Fi streams transcode to %s",
    (format) => {
      expect(
        streamBeatsDownload(download(), { format, maxBitRate: null }),
      ).toBe(false);
    },
  );

  it("keeps the download when another lossless format would be transcoded to", () => {
    expect(
      streamBeatsDownload(download({ sourceSuffix: "wav" }), {
        format: "flac",
        maxBitRate: null,
      }),
    ).toBe(false);
  });

  it("keeps the download when the Wi-Fi cap would downsample the source", () => {
    expect(
      streamBeatsDownload(download(), { format: "raw", maxBitRate: 320 }),
    ).toBe(false);
    expect(
      streamBeatsDownload(download(), { format: "flac", maxBitRate: 320 }),
    ).toBe(false);
    // Unknown source bitrate: the cap may bite.
    expect(
      streamBeatsDownload(download({ sourceBitRate: undefined }), {
        format: "raw",
        maxBitRate: 1411,
      }),
    ).toBe(false);
  });

  it("streams when the Wi-Fi cap is above the source's bitrate", () => {
    expect(
      streamBeatsDownload(download(), { format: "raw", maxBitRate: 1411 }),
    ).toBe(true);
  });
});

const offlineTrack = (over: Partial<OfflineTrack> = {}): OfflineTrack =>
  ({
    id: "t1",
    title: "t1",
    duration: 200,
    path: "/data/t1.opus",
    size: 3_200_000,
    downloadedAt: "2026-12-01T00:00:00Z",
    fileSuffix: "opus",
    sourceSuffix: "flac",
    sourceBitRate: 900,
    ...over,
  }) as OfflineTrack;

type Connection = "wifi unmetered" | "wifi metered" | "cellular" | "offline";
const applyConnection = (connection: Connection) => {
  network.unmetered = connection === "wifi unmetered";
  network.online = connection !== "offline";
  network.cellular = connection === "cellular";
};

describe("shouldStreamOverDownload", () => {
  beforeEach(() => {
    authState.serverType = "navidrome";
    network.unmetered = true;
    network.online = true;
    network.cellular = false;
    __resetDecodeFallbacks();
    useAppBase.setState({
      streamOverLossyDownloads: true,
      streamOverLossyDownloadsOnMobileData: false,
      streamingFormat: "raw",
      maxBitRate: null,
      cellularStreamingFormat: "same",
      cellularMaxBitRate: null,
    });
  });

  // connection × download × setting. Streaming is expected only for a lossy
  // download on unmetered Wi-Fi with the setting on.
  const downloads: [string, Partial<OfflineTrack>, boolean][] = [
    ["lossy", {}, true],
    ["lossless", { fileSuffix: "flac", path: "/data/t1.flac" }, false],
    [
      "unknown format",
      { fileSuffix: undefined, path: "content://tree/doc/primary%3At1" },
      false,
    ],
  ];
  const connections: [Connection, boolean][] = [
    ["wifi unmetered", true],
    ["wifi metered", false],
    ["cellular", false],
    ["offline", false],
  ];

  describe.each(connections)("%s", (connection, connectionAllows) => {
    describe.each(downloads)("%s download", (_name, over, downloadAllows) => {
      it.each([
        [true, connectionAllows && downloadAllows],
        [false, false],
      ])("setting %s -> streams: %s", (setting, expected) => {
        applyConnection(connection);
        useAppBase.setState({ streamOverLossyDownloads: setting });
        expect(shouldStreamOverDownload("t1", offlineTrack(over))).toBe(
          expected,
        );
      });
    });
  });

  it("reads the Wi-Fi quality settings, not the cellular ones", () => {
    useAppBase.setState({
      maxBitRate: 320,
      cellularMaxBitRate: null,
      cellularStreamingFormat: "raw",
    });
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    useAppBase.setState({
      maxBitRate: null,
      streamingFormat: "opus",
    });
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    useAppBase.setState({
      streamingFormat: "raw",
      cellularStreamingFormat: "opus",
      cellularMaxBitRate: 96,
    });
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(true);
  });

  describe("with mobile data allowed", () => {
    beforeEach(() => {
      useAppBase.setState({ streamOverLossyDownloadsOnMobileData: true });
    });

    it.each<[Connection, boolean]>([
      ["wifi unmetered", true],
      ["wifi metered", true],
      ["cellular", true],
      ["offline", false],
    ])("%s -> streams: %s", (connection, expected) => {
      applyConnection(connection);
      expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(expected);
    });

    it("needs the main setting on too", () => {
      applyConnection("cellular");
      useAppBase.setState({ streamOverLossyDownloads: false });
      expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    });

    it("reads the mobile data quality settings on cellular", () => {
      applyConnection("cellular");
      useAppBase.setState({ cellularStreamingFormat: "opus" });
      expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
      useAppBase.setState({
        cellularStreamingFormat: "same",
        cellularMaxBitRate: 320,
      });
      expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
      useAppBase.setState({ cellularMaxBitRate: null });
      expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(true);
    });
  });

  it("keeps the download after a stream failure sent the track back", () => {
    noteDownloadFallback("t1");
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    expect(shouldStreamOverDownload("t2", offlineTrack())).toBe(true);
  });

  it("leaves tracks the decode fallbacks own alone", () => {
    noteTranscodeRetried("t1");
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    noteStreamOverOffline("t2");
    expect(shouldStreamOverDownload("t2", offlineTrack())).toBe(false);
  });

  it("only applies where the backend has the capability", () => {
    authState.serverType = "jellyfin";
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    authState.serverType = "webdav";
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    authState.serverType = "opensubsonic";
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(true);
  });

  it("falls back to the path's extension for a download without fileSuffix", () => {
    expect(
      shouldStreamOverDownload(
        "t1",
        offlineTrack({ fileSuffix: undefined, path: "/data/t1.opus" }),
      ),
    ).toBe(true);
  });
});
