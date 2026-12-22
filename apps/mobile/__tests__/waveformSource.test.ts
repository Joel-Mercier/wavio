const mockDownload = jest.fn();
const mockMissingFiles = new Set<string>();

jest.mock("expo-file-system", () => ({
  Paths: { cache: "/cache" },
  Directory: class {
    exists = true;
    create() {}
    delete() {}
  },
  File: class {
    uri: string;
    exists: boolean;
    size = 1024 * 1024;
    constructor(...args: unknown[]) {
      this.uri =
        args.length === 1 ? String(args[0]) : "/cache/waveform/copy.flac";
      this.exists = !mockMissingFiles.has(this.uri);
    }
    delete() {}
    async text() {
      return "";
    }
    static async downloadFileAsync(url: string, target: unknown) {
      mockDownload(url);
      return target;
    }
  },
}));

const mockAnalysisUrl = jest.fn();
jest.mock("@/services/backend/streaming", () => ({
  analysisUrl: (id: string) => mockAnalysisUrl(id),
}));
const mockConnectionType = jest.fn();
const mockOnline = jest.fn();
jest.mock("@/services/network", () => ({
  getConnectionType: () => mockConnectionType(),
  getIsEffectivelyOnline: () => mockOnline(),
}));
jest.mock("@/services/serverHeaders", () => ({
  requestHeadersForUrl: () => ({}),
}));
jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ url: "https://dav.example.com" }) },
}));
const mockDownloadedTrack = jest.fn();
jest.mock("@/stores/offline", () => ({
  __esModule: true,
  default: {
    getState: () => ({
      getDownloadedTrack: (id: string) => mockDownloadedTrack(id),
    }),
  },
}));
const mockReadable = jest.fn();
jest.mock("@/services/offline/downloadDestination", () => ({
  downloadedFileIsReadable: (path: string) => mockReadable(path),
}));

jest.mock("@/services/fileSource", () => ({
  activeFileSource: () => ({
    kind: "webdav",
    // Mirrors webdav.ts: the address it is handed still carries the `webdav:`
    // prefix, because that is what parseLocalTrackId decodes an id back to.
    playableUrl: (address: string) =>
      `https://dav.example.com${address.replace(/^webdav:/, "")}`,
  }),
}));

const mockQueryTrackById = jest.fn();
jest.mock("@/services/local/repository", () => ({
  queryTrackById: (id: string) => mockQueryTrackById(id),
}));

import { localTrackId } from "@/services/local/keys";
import {
  __resetDecodeFallbacks,
  noteStreamOverOffline,
} from "@/services/playback/decodeFallback";
import { resolveAnalysisSource } from "@/services/waveform/source";
import type { QueueTrack } from "@/stores/queue";

// 4 minutes at 40 KB/s of audio ≈ a 9.4 MB budget, comfortably over the 8 MB
// floor so the numbers below are the per-second rule and not the floor.
const DURATION = 240;
const OVER_BUDGET = 30 * 1024 * 1024;
const UNDER_BUDGET = 5 * 1024 * 1024;

const track = (over: Partial<QueueTrack> = {}): QueueTrack =>
  ({
    id: localTrackId("webdav:/Music/a.flac"),
    url: "",
    duration: DURATION,
    ...over,
  }) as QueueTrack;

beforeEach(() => {
  mockDownload.mockClear();
  mockMissingFiles.clear();
  mockQueryTrackById.mockReset();
  mockQueryTrackById.mockResolvedValue(null);
  mockAnalysisUrl.mockReset();
  mockAnalysisUrl.mockReturnValue(null);
  mockConnectionType.mockReset();
  mockConnectionType.mockReturnValue("wifi");
  mockOnline.mockReset();
  mockOnline.mockReturnValue(true);
  mockDownloadedTrack.mockReset();
  mockDownloadedTrack.mockReturnValue(null);
  mockReadable.mockReset();
  mockReadable.mockReturnValue(true);
  __resetDecodeFallbacks();
});

// Fetching a network share's original bytes to draw 1024 bars is the one place
// the waveform can cost real bandwidth: the share serves the file itself, so
// there is no 64 kbps transcode to ask for. These pin the screen that keeps a
// lossless library from being pulled across the LAN in full and discarded.
describe("resolveAnalysisSource — network share byte budget", () => {
  it("refuses an oversized track from the queue item's own size", async () => {
    expect(await resolveAnalysisSource(track({ size: OVER_BUDGET }))).toBe(
      "unsupported",
    );
    expect(mockDownload).not.toHaveBeenCalled();
    // Already known — no reason to ask the index.
    expect(mockQueryTrackById).not.toHaveBeenCalled();
  });

  it("falls back to the index when the queue item carries no size", async () => {
    mockQueryTrackById.mockResolvedValue({ size: OVER_BUDGET });
    expect(await resolveAnalysisSource(track())).toBe("unsupported");
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("fetches a track that fits", async () => {
    const resolved = await resolveAnalysisSource(track({ size: UNDER_BUDGET }));
    expect(resolved).toMatchObject({ temporary: true });
    expect(mockDownload).toHaveBeenCalledWith(
      "https://dav.example.com/Music/a.flac",
    );
  });

  it("still fetches when neither the queue nor the index knows the size", async () => {
    // The index is an optimisation here; downloadAnalysisCopy's post-download
    // check remains the backstop, so an unknown size must not refuse a waveform.
    await resolveAnalysisSource(track());
    expect(mockDownload).toHaveBeenCalled();
  });

  it("still fetches when the index read throws", async () => {
    mockQueryTrackById.mockRejectedValue(new Error("db closed"));
    await resolveAnalysisSource(track());
    expect(mockDownload).toHaveBeenCalled();
  });
});

// A download record can outlive its file. Decoding the stale path would cache
// the track as undecodable, so the stream is analyzed instead, as for a track
// that was never downloaded.
describe("resolveAnalysisSource — downloaded track", () => {
  const STREAM = "https://music.example.com/rest/stream?id=t1";
  const FILE_PATH = "file:///data/user/0/app/files/offline/t1.opus";
  const SAF_PATH =
    "content://com.android.externalstorage.documents/tree/primary%3AMusic/document/primary%3AMusic%2Ft1.opus";
  const streamed = { id: "t1", url: "", duration: DURATION } as QueueTrack;

  beforeEach(() => {
    mockAnalysisUrl.mockReturnValue({ url: STREAM, suffix: "mp3" });
  });

  it("analyzes the downloaded file in place when it exists", async () => {
    mockDownloadedTrack.mockReturnValue({ id: "t1", path: FILE_PATH });
    expect(await resolveAnalysisSource(streamed)).toEqual({
      uri: FILE_PATH,
      temporary: false,
      fingerprint: null,
    });
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("streams when the downloaded file is gone", async () => {
    mockDownloadedTrack.mockReturnValue({ id: "t1", path: FILE_PATH });
    mockMissingFiles.add(FILE_PATH);
    expect(await resolveAnalysisSource(streamed)).toMatchObject({
      temporary: true,
    });
    expect(mockDownload).toHaveBeenCalledWith(STREAM);
  });

  it("asks the shared readability probe about a download-folder path", async () => {
    mockDownloadedTrack.mockReturnValue({ id: "t1", path: SAF_PATH });
    expect(await resolveAnalysisSource(streamed)).toMatchObject({
      uri: SAF_PATH,
      temporary: false,
    });
    mockReadable.mockReturnValue(false);
    expect(await resolveAnalysisSource(streamed)).toMatchObject({
      temporary: true,
    });
    expect(mockReadable).toHaveBeenCalledWith(SAF_PATH);
    expect(mockDownload).toHaveBeenCalledWith(STREAM);
  });

  it("streams a download the player already failed to decode", async () => {
    mockDownloadedTrack.mockReturnValue({ id: "t1", path: FILE_PATH });
    noteStreamOverOffline("t1");
    expect(await resolveAnalysisSource(streamed)).toMatchObject({
      temporary: true,
    });
    expect(mockDownload).toHaveBeenCalledWith(STREAM);
  });

  it("defers the stream while the server can't be reached", async () => {
    mockDownloadedTrack.mockReturnValue({ id: "t1", path: FILE_PATH });
    noteStreamOverOffline("t1");
    mockOnline.mockReturnValue(false);
    expect(await resolveAnalysisSource(streamed)).toBe("unavailable");
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("defers rather than fails a missing download on cellular", async () => {
    mockDownloadedTrack.mockReturnValue({ id: "t1", path: FILE_PATH });
    mockMissingFiles.add(FILE_PATH);
    mockConnectionType.mockReturnValue("cellular");
    expect(await resolveAnalysisSource(streamed)).toBe("metered");
    expect(mockDownload).not.toHaveBeenCalled();
  });
});
