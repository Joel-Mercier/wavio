// With "stream over download" active, the waveform is analyzed from the
// stream and falls back to the downloaded file if that fetch fails.
const mockDownload = jest.fn();
let mockDownloadFails = false;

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
      this.uri = args.length === 1 ? String(args[0]) : "/cache/waveform/a.mp3";
      this.exists = args.length > 1;
    }
    delete() {}
    async text() {
      return "";
    }
    static async downloadFileAsync(url: string, target: unknown) {
      mockDownload(url);
      if (mockDownloadFails) throw new Error("stream failed");
      return target;
    }
  },
}));

jest.mock("@/services/backend/streaming", () => ({
  analysisUrl: (id: string) => ({
    url: `https://music.example.com/rest/stream?id=${id}`,
    suffix: "mp3",
  }),
}));
jest.mock("@/services/network", () => ({ getConnectionType: () => "wifi" }));
const mockStreamsOverDownload = jest.fn();
jest.mock("@/services/playback/streamOverDownload", () => ({
  shouldStreamOverDownload: (...args: unknown[]) =>
    mockStreamsOverDownload(...args),
}));
jest.mock("@/services/serverHeaders", () => ({
  requestHeadersForUrl: () => ({}),
}));
jest.mock("@/services/fileSource", () => ({ activeFileSource: jest.fn() }));
jest.mock("@/services/local/repository", () => ({ queryTrackById: jest.fn() }));
jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ url: "https://music.example.com" }) },
}));

const mockDownloaded = jest.fn();
jest.mock("@/stores/offline", () => ({
  __esModule: true,
  default: { getState: () => ({ getDownloadedTrack: mockDownloaded }) },
}));

import { resolveAnalysisSource } from "@/services/waveform/source";
import type { QueueTrack } from "@/stores/queue";

const track = { id: "t1", url: "", duration: 200 } as QueueTrack;
const PATH = "file:///data/user/0/app/files/t1.opus";

beforeEach(() => {
  mockDownload.mockClear();
  mockDownloadFails = false;
  mockDownloaded.mockReset();
  mockDownloaded.mockReturnValue({ id: "t1", path: PATH });
  mockStreamsOverDownload.mockReset();
  mockStreamsOverDownload.mockReturnValue(false);
});

describe("resolveAnalysisSource — playback streams over the download", () => {
  const downloadedFile = { uri: PATH, temporary: false, fingerprint: null };

  beforeEach(() => {
    mockStreamsOverDownload.mockReturnValue(true);
  });

  it("analyzes the stream instead of the existing file", async () => {
    expect(await resolveAnalysisSource(track)).toMatchObject({
      temporary: true,
    });
    expect(mockDownload).toHaveBeenCalled();
  });

  it("uses the file when the stream copy cannot be fetched", async () => {
    mockDownloadFails = true;
    expect(await resolveAnalysisSource(track)).toEqual(downloadedFile);
  });

  it("keeps using the file when playback does not stream", async () => {
    mockStreamsOverDownload.mockReturnValue(false);
    expect(await resolveAnalysisSource(track)).toEqual(downloadedFile);
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("still fails a plain stream track whose copy cannot be fetched", async () => {
    mockDownloaded.mockReturnValue(null);
    mockDownloadFails = true;
    await expect(resolveAnalysisSource(track)).rejects.toThrow("stream failed");
  });
});
