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

const network = { unmetered: true, online: true };
jest.mock("@/services/network", () => ({
  getIsUnmeteredNetwork: () => network.unmetered,
  getIsEffectivelyOnline: () => network.online,
}));

import {
  __resetDecodeFallbacks,
  noteDownloadFallback,
} from "@/services/playback/decodeFallback";
import {
  type DownloadQuality,
  type StreamSettings,
  shouldStreamOverDownload,
  streamBeatsDownload,
} from "@/services/playback/streamOverDownload";
import { useAppBase } from "@/stores/app";
import type { OfflineTrack } from "@/stores/offline";

const DURATION = 200;
// Bytes of a file at `kbps` for DURATION seconds.
const bytesAt = (kbps: number) => (kbps * 1000 * DURATION) / 8;

const download = (over: Partial<DownloadQuality> = {}): DownloadQuality => ({
  fileSuffix: "opus",
  fileBytes: bytesAt(128),
  durationSeconds: DURATION,
  sourceSuffix: "flac",
  sourceBitRate: 900,
  ...over,
});

const original: StreamSettings = { format: "raw", maxBitRate: null };

describe("streamBeatsDownload", () => {
  it("streams a lossless original over a lossy download", () => {
    expect(streamBeatsDownload(download(), original)).toBe(true);
    expect(
      streamBeatsDownload(download({ fileSuffix: "mp3" }), {
        format: "flac",
        maxBitRate: null,
      }),
    ).toBe(true);
  });

  it("keeps a lossless download", () => {
    expect(
      streamBeatsDownload(
        download({ fileSuffix: "flac", fileBytes: bytesAt(900) }),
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
      streamBeatsDownload(download({ sourceSuffix: undefined }), original),
    ).toBe(false);
  });

  it("streams when the Wi-Fi cap is well above the download's bitrate", () => {
    const mp3Source = download({ sourceSuffix: "mp3", sourceBitRate: 320 });
    expect(
      streamBeatsDownload(mp3Source, { format: "raw", maxBitRate: 320 }),
    ).toBe(true);
    // A cap above the source's own bitrate still delivers the source's.
    expect(
      streamBeatsDownload(mp3Source, { format: "raw", maxBitRate: 999 }),
    ).toBe(true);
  });

  it("keeps the download when the Wi-Fi cap is at or below it", () => {
    expect(
      streamBeatsDownload(download(), { format: "raw", maxBitRate: 128 }),
    ).toBe(false);
    expect(
      streamBeatsDownload(download(), { format: "raw", maxBitRate: 96 }),
    ).toBe(false);
  });

  it("treats a capped lossless source as a lossy stream at the cap", () => {
    expect(
      streamBeatsDownload(download(), { format: "flac", maxBitRate: 96 }),
    ).toBe(false);
    expect(
      streamBeatsDownload(download(), { format: "flac", maxBitRate: 320 }),
    ).toBe(true);
  });

  it("keeps an untouched lossy copy of a lossy source", () => {
    // 320 kbps mp3 saved as-is, with artwork pushing the measurement up a little.
    const same = download({
      fileSuffix: "mp3",
      fileBytes: bytesAt(332),
      sourceSuffix: "mp3",
      sourceBitRate: 320,
    });
    expect(streamBeatsDownload(same, original)).toBe(false);
  });

  it("does not guess a format-only lossy stream's bitrate", () => {
    expect(
      streamBeatsDownload(download(), { format: "opus", maxBitRate: null }),
    ).toBe(false);
  });

  it("keeps the download when its size or duration is unusable and the stream is lossy", () => {
    const mp3Source = { sourceSuffix: "mp3", sourceBitRate: 320 };
    const cap: StreamSettings = { format: "raw", maxBitRate: 320 };
    expect(
      streamBeatsDownload(download({ ...mp3Source, fileBytes: 0 }), cap),
    ).toBe(false);
    expect(
      streamBeatsDownload(download({ ...mp3Source, durationSeconds: 0 }), cap),
    ).toBe(false);
  });
});

const offlineTrack = (over: Partial<OfflineTrack> = {}): OfflineTrack =>
  ({
    id: "t1",
    title: "t1",
    duration: DURATION,
    path: "/data/t1.opus",
    size: bytesAt(128),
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
};

describe("shouldStreamOverDownload", () => {
  beforeEach(() => {
    authState.serverType = "navidrome";
    network.unmetered = true;
    network.online = true;
    __resetDecodeFallbacks();
    useAppBase.setState({
      streamOverLossyDownloads: true,
      streamingFormat: "raw",
      maxBitRate: null,
    });
  });

  // connection × download × setting. Streaming is expected only for a lossy
  // download on unmetered Wi-Fi with the setting on.
  const downloads: [string, Partial<OfflineTrack>, boolean][] = [
    ["lossy", {}, true],
    [
      "lossless",
      { fileSuffix: "flac", path: "/data/t1.flac", size: bytesAt(900) },
      false,
    ],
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

  it("uses the Wi-Fi settings, not the cellular ones", () => {
    useAppBase.setState({
      maxBitRate: 96,
      cellularMaxBitRate: 320,
      cellularStreamingFormat: "flac",
    });
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    useAppBase.setState({ maxBitRate: 320 });
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(true);
  });

  it("keeps the download after a stream failure sent the track back", () => {
    noteDownloadFallback("t1");
    expect(shouldStreamOverDownload("t1", offlineTrack())).toBe(false);
    expect(shouldStreamOverDownload("t2", offlineTrack())).toBe(true);
  });

  it("only applies to Subsonic-style servers", () => {
    authState.serverType = "jellyfin";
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
