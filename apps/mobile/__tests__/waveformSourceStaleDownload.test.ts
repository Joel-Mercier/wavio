// A download whose file is gone must not be handed to the decoder: the ENOENT
// would be cached as the track's waveform verdict. The stream branch is used
// instead, as for a track that was never downloaded.
const mockDownload = jest.fn();
const mockExistingFiles = new Set<string>();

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
      this.exists = args.length > 1 || mockExistingFiles.has(this.uri);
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

jest.mock("@/services/backend/streaming", () => ({
  analysisUrl: (id: string) => ({
    url: `https://music.example.com/rest/stream?id=${id}`,
    suffix: "mp3",
  }),
}));
jest.mock("@/services/network", () => ({ getConnectionType: () => "wifi" }));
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
  mockExistingFiles.clear();
  mockDownloaded.mockReset();
  mockDownloaded.mockReturnValue({ id: "t1", path: PATH });
});

describe("resolveAnalysisSource — downloaded file", () => {
  it("analyzes the downloaded file when it exists", async () => {
    mockExistingFiles.add(PATH);
    expect(await resolveAnalysisSource(track)).toEqual({
      uri: PATH,
      temporary: false,
      fingerprint: null,
    });
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it("falls through to the stream when the stored path no longer exists", async () => {
    expect(await resolveAnalysisSource(track)).toMatchObject({
      temporary: true,
    });
    expect(mockDownload).toHaveBeenCalledWith(
      "https://music.example.com/rest/stream?id=t1",
    );
  });

  it("streams a track that was never downloaded", async () => {
    mockDownloaded.mockReturnValue(null);
    expect(await resolveAnalysisSource(track)).toMatchObject({
      temporary: true,
    });
    expect(mockDownload).toHaveBeenCalled();
  });
});
