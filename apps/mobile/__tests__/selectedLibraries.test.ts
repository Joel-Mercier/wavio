const mockSongIdsInMusicFolders = jest.fn();
const mockReportError = jest.fn();
let mockScoping = true;
let mockSelection: string[] | undefined;

jest.mock("@/services/backend/browsing", () => ({
  songIdsInMusicFolders: (...args: unknown[]) =>
    mockSongIdsInMusicFolders(...args),
}));
jest.mock("@/services/errorReporting", () => ({
  reportError: (...args: unknown[]) => mockReportError(...args),
}));
jest.mock("@/services/libraryContext", () => ({
  currentLibraryCapabilities: () => ({ musicFolderScoping: mockScoping }),
  currentLibrarySearchContext: () => ({ musicFolderIds: mockSelection }),
}));

import {
  selectedMusicFolderIds,
  songsInSelectedLibraries,
  withinSelectedLibraries,
} from "@/services/selectedLibraries";

const songs = (...ids: string[]) => ids.map((id) => ({ id }));

beforeEach(() => {
  mockScoping = true;
  mockSelection = undefined;
  mockReportError.mockReset();
  mockSongIdsInMusicFolders
    .mockReset()
    .mockImplementation(async (ids: string[]) =>
      ids.filter((id) => !id.startsWith("xmas")),
    );
});

describe("selectedMusicFolderIds", () => {
  it("is the scope's selection", () => {
    mockSelection = ["1"];
    expect(selectedMusicFolderIds()).toEqual(["1"]);
  });

  it("is undefined for all libraries, an empty pick or a backend without folders", () => {
    expect(selectedMusicFolderIds()).toBeUndefined();
    mockSelection = [];
    expect(selectedMusicFolderIds()).toBeUndefined();
    mockSelection = ["1"];
    mockScoping = false;
    expect(selectedMusicFolderIds()).toBeUndefined();
  });
});

describe("withinSelectedLibraries", () => {
  it("keeps the selected libraries' songs, in order", async () => {
    await expect(
      withinSelectedLibraries(songs("a", "xmas-1", "b"), ["1"]),
    ).resolves.toEqual(songs("a", "b"));
    expect(mockSongIdsInMusicFolders).toHaveBeenCalledWith(
      ["a", "xmas-1", "b"],
      ["1"],
    );
  });

  it("asks nothing without a selection or folder scoping", async () => {
    const all = songs("a", "xmas-1");
    await expect(withinSelectedLibraries(all, undefined)).resolves.toBe(all);
    mockScoping = false;
    await expect(withinSelectedLibraries(all, ["1"])).resolves.toBe(all);
    expect(mockSongIdsInMusicFolders).not.toHaveBeenCalled();
  });

  it("keeps everything when the backend can't tell where a song lives", async () => {
    mockSongIdsInMusicFolders.mockResolvedValue(null);
    const all = songs("a", "xmas-1");
    await expect(withinSelectedLibraries(all, ["1"])).resolves.toBe(all);
  });

  it("keeps nothing when the check fails, and reports it", async () => {
    mockSongIdsInMusicFolders.mockRejectedValue(new Error("500"));
    await expect(
      withinSelectedLibraries(songs("a", "b"), ["1"]),
    ).resolves.toEqual([]);
    expect(mockReportError).toHaveBeenCalledTimes(1);
  });

  it("throws from the strict check instead of resolving empty", async () => {
    mockSongIdsInMusicFolders.mockRejectedValue(new Error("500"));
    await expect(
      songsInSelectedLibraries(songs("a", "b"), ["1"]),
    ).rejects.toThrow("500");
    expect(mockReportError).not.toHaveBeenCalled();
  });

  it("starts no more batches once cancelled", async () => {
    const controller = new AbortController();
    mockSongIdsInMusicFolders.mockImplementation(async (ids: string[]) => {
      controller.abort();
      return ids;
    });
    const many = Array.from({ length: 400 }, (_, i) => ({ id: `s${i}` }));
    await expect(
      songsInSelectedLibraries(many, ["1"], { signal: controller.signal }),
    ).rejects.toThrow("Aborted");
    expect(mockSongIdsInMusicFolders.mock.calls.length).toBeLessThan(8);
  });

  it("never has more than three checks in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    mockSongIdsInMusicFolders.mockImplementation(async (ids: string[]) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));
      inFlight--;
      return ids;
    });
    const many = Array.from({ length: 400 }, (_, i) => ({ id: `s${i}` }));
    await expect(withinSelectedLibraries(many, ["1"])).resolves.toHaveLength(
      400,
    );
    expect(peak).toBe(3);
  });

  it("checks each id once, in batches small enough for a request line", async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: `s${i}` }));
    await withinSelectedLibraries([...many, { id: "s0" }], ["1"]);
    const batches = mockSongIdsInMusicFolders.mock.calls.map(
      ([ids]) => ids.length,
    );
    expect(batches).toEqual([50, 50, 20]);
  });
});
