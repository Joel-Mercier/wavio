// Progress for a book is reported through an Audiobookshelf playback session,
// which the server closes on its own (another session from this device, or 36 h
// idle). Listening must survive that and the server being out of reach.
const mockStart = jest.fn();
const mockSync = jest.fn();
const mockClose = jest.fn();
const mockSyncLocal = jest.fn();
const mockUpdateProgress = jest.fn();
let mockOnline = true;

jest.mock("@/services/audiobookshelf/sessions", () => ({
  MEDIA_PLAYER: "wavio",
  absDeviceInfo: () => ({
    deviceId: "d",
    clientName: "Wavio",
    clientVersion: "1",
  }),
  startPlaybackSession: (...args: unknown[]) => mockStart(...args),
  syncPlaybackSession: (...args: unknown[]) => mockSync(...args),
  closePlaybackSession: (...args: unknown[]) => mockClose(...args),
  syncLocalSessions: (...args: unknown[]) => mockSyncLocal(...args),
}));
jest.mock("@/services/audiobookshelf/library", () => ({
  updateMediaProgress: (...args: unknown[]) => mockUpdateProgress(...args),
}));
jest.mock("@/services/audiobookshelf/index", () => {
  class AudiobookshelfSessionExpiredError extends Error {}
  return {
    AudiobookshelfSessionExpiredError,
    absServerUrl: () => "http://abs",
  };
});
jest.mock("@/services/network", () => ({
  getIsOnline: () => mockOnline,
  getIsEffectivelyOnline: () => mockOnline,
  subscribeIsOnline: () => () => {},
  subscribeEffectiveOnline: () => () => {},
}));
const mockJfStart = jest.fn();
const mockJfProgress = jest.fn();
const mockJfStopped = jest.fn();
const mockJfSave = jest.fn();
const mockJfPlayed = jest.fn();
const mockJfUserData = jest.fn();
jest.mock("@/services/jellyfin/audiobooks", () => ({
  reportAudiobookStart: (...args: unknown[]) => mockJfStart(...args),
  reportAudiobookProgress: (...args: unknown[]) => mockJfProgress(...args),
  reportAudiobookStopped: (...args: unknown[]) => mockJfStopped(...args),
  saveAudiobookPosition: (...args: unknown[]) => mockJfSave(...args),
  setAudiobookPlayed: (...args: unknown[]) => mockJfPlayed(...args),
  getAudiobookUserData: (...args: unknown[]) => mockJfUserData(...args),
}));
jest.mock("@/services/jellyfin/streaming", () => ({
  staticAudioUrl: (id: string) => `http://jf/Audio/${id}/stream?static=true`,
}));
jest.mock("@/config/queryClient", () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));
jest.mock("@/services/errorReporting", () => {
  const isNetworkNoise = (e: unknown) =>
    Boolean((e as { isAxiosError?: boolean })?.isAxiosError) &&
    !(e as { response?: unknown }).response;
  return { reportError: jest.fn(), isNetworkNoise };
});
jest.mock("axios", () => ({
  __esModule: true,
  default: {
    isAxiosError: (e: unknown) =>
      Boolean((e as { isAxiosError?: boolean })?.isAxiosError),
  },
}));
jest.mock("@/config/storage", () => {
  const storage = () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  });
  return {
    createDynamicScopedStorage: storage,
    createThrottledScopedJSONStorage: storage,
  };
});
let mockServerType = "jellyfin";
jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => "scope",
  useAuthBase: { getState: () => ({ serverType: mockServerType }) },
}));

import {
  endAudiobookPlayback,
  getAudiobookResumePosition,
  indexPastAudiobook,
  markAudiobookTrackFinished,
  recordAudiobookProgress,
  requestAudiobookStart,
  resetAudiobookPlaybackRuntime,
  setAudiobookFinished,
  uploadPendingAudiobookSessions,
} from "@/services/audiobookPlayback";
import { useAudiobookProgressBase } from "@/stores/audiobookProgress";
import { useAudiobookshelfBase } from "@/stores/audiobookshelf";
import type { QueueTrack } from "@/stores/queue";

const flush = () => new Promise((resolve) => setImmediate(resolve));

const file = (ino: string, startOffset: number): QueueTrack => ({
  id: `abs:book:${ino}`,
  url: "",
  source: "audiobook",
  audiobookItemId: "book",
  audiobookIno: ino,
  audiobookFileIndex: startOffset === 0 ? 1 : 2,
  bookStartOffset: startOffset,
  bookDuration: 200,
  duration: 100,
});
const first = file("a", 0);
const second = file("b", 100);

const notFound = () =>
  Object.assign(new Error("404"), {
    isAxiosError: true,
    response: { status: 404 },
  });
const offline = () =>
  Object.assign(new Error("Network Error"), { isAxiosError: true });

beforeEach(() => {
  jest.useRealTimers();
  mockOnline = true;
  for (const mock of [
    mockStart,
    mockSync,
    mockClose,
    mockSyncLocal,
    mockUpdateProgress,
    mockJfStart,
    mockJfProgress,
    mockJfStopped,
    mockJfSave,
    mockJfPlayed,
    mockJfUserData,
  ])
    mock.mockReset();
  mockServerType = "jellyfin";
  mockStart
    .mockResolvedValueOnce({ id: "s1" })
    .mockResolvedValueOnce({ id: "s2" });
  mockSync.mockResolvedValue(undefined);
  mockClose.mockResolvedValue(undefined);
  mockSyncLocal.mockResolvedValue(undefined);
  mockUpdateProgress.mockResolvedValue(undefined);
  resetAudiobookPlaybackRuntime();
  useAudiobookProgressBase.getState().__reset();
  useAudiobookshelfBase.getState().__reset();
  useAudiobookshelfBase.getState().setSession({
    serverUrl: "http://abs",
    username: "root",
    userId: "u",
    accessToken: "t",
    refreshToken: "r",
    serverVersion: "2.37.2",
    canDownload: true,
    canDelete: true,
  });
});

describe("session sync", () => {
  it("opens a session and reports book time, not file time", async () => {
    recordAudiobookProgress(second, 30, { playing: false, force: true });
    await flush();
    expect(mockStart).toHaveBeenCalledWith("book");
    expect(mockSync).toHaveBeenCalledWith(
      "s1",
      expect.objectContaining({ currentTime: 130, duration: 200 }),
    );
  });

  it("re-opens a session the server closed and syncs again", async () => {
    mockSync.mockRejectedValueOnce(notFound());
    recordAudiobookProgress(first, 40, { playing: false, force: true });
    await flush();
    await flush();
    expect(mockStart).toHaveBeenCalledTimes(2);
    expect(mockSync).toHaveBeenLastCalledWith(
      "s2",
      expect.objectContaining({ currentTime: 40 }),
    );
  });

  it("keeps listening done offline as a local session and uploads it later", async () => {
    mockOnline = false;
    recordAudiobookProgress(first, 10, { playing: true });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    recordAudiobookProgress(first, 11, { playing: true, force: true });
    await flush();
    const [pending] = useAudiobookProgressBase.getState().pendingSessions;
    expect(pending).toMatchObject({
      libraryItemId: "book",
      currentTime: 11,
      timeListening: 1,
    });
    expect(mockSync).not.toHaveBeenCalled();

    endAudiobookPlayback();
    await flush();
    mockOnline = true;
    await uploadPendingAudiobookSessions();
    expect(mockSyncLocal).toHaveBeenCalledWith([
      expect.objectContaining({ id: pending.id }),
    ]);
    expect(useAudiobookProgressBase.getState().pendingSessions).toEqual([]);
  });

  it("treats an unreachable server like being offline", async () => {
    mockStart.mockReset().mockRejectedValue(offline());
    recordAudiobookProgress(first, 5, { playing: true });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    recordAudiobookProgress(first, 6, { playing: true, force: true });
    await flush();
    expect(useAudiobookProgressBase.getState().pendingSessions).toHaveLength(1);
  });

  it("closes the session when playback leaves the book", async () => {
    recordAudiobookProgress(first, 5, { playing: false, force: true });
    await flush();
    endAudiobookPlayback();
    await flush();
    await flush();
    expect(mockClose).toHaveBeenCalledWith("s1");
  });
});

describe("resume", () => {
  it("resumes the file holding the saved position and starts the others at 0", () => {
    recordAudiobookProgress(second, 30, { playing: false });
    expect(getAudiobookResumePosition(second)).toBe(30);
    expect(getAudiobookResumePosition(first)).toBeNull();
  });

  it("lets a chapter jump outrank the saved position, once", () => {
    recordAudiobookProgress(second, 30, { playing: false });
    requestAudiobookStart(second.id, 75);
    expect(getAudiobookResumePosition(second)).toBe(75);
    expect(getAudiobookResumePosition(second)).toBe(30);
  });

  it("only finishing the last file finishes the book", async () => {
    markAudiobookTrackFinished(first);
    expect(mockUpdateProgress).not.toHaveBeenCalled();
    markAudiobookTrackFinished(second);
    await flush();
    expect(mockUpdateProgress).toHaveBeenCalledWith("book", {
      isFinished: true,
    });
    expect(useAudiobookProgressBase.getState().positions.book).toMatchObject({
      isFinished: true,
    });
    expect(getAudiobookResumePosition(second)).toBeNull();
  });

  it("keeps a finished book finished while the engine parks and the queue moves on", async () => {
    recordAudiobookProgress(second, 100, { playing: false });
    markAudiobookTrackFinished(second);
    await flush();
    recordAudiobookProgress(second, 0, { playing: false, force: true });
    endAudiobookPlayback();
    await flush();
    await flush();
    expect(useAudiobookProgressBase.getState().positions.book).toMatchObject({
      isFinished: true,
    });
    expect(getAudiobookResumePosition(second)).toBeNull();
    expect(mockSync).toHaveBeenLastCalledWith(
      "s1",
      expect.objectContaining({ currentTime: 200 }),
    );
  });

  it("unmarks a finished book once it plays again", async () => {
    markAudiobookTrackFinished(second);
    await flush();
    recordAudiobookProgress(second, 20, { playing: true, force: true });
    expect(useAudiobookProgressBase.getState().positions.book).toMatchObject({
      currentTime: 120,
      isFinished: false,
    });
  });
});

describe("sign-out", () => {
  it("keeps unsynced listening locally and closes the session without waiting", async () => {
    recordAudiobookProgress(first, 10, { playing: true });
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    let finishSync: () => void = () => {};
    mockSync.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishSync = resolve)),
    );
    recordAudiobookProgress(first, 11, { playing: true, force: true });
    await flush();

    resetAudiobookPlaybackRuntime();
    expect(mockClose).toHaveBeenCalledWith("s1", undefined, {
      serverUrl: "http://abs",
      accessToken: "t",
    });
    expect(useAudiobookProgressBase.getState().positions.book).toMatchObject({
      currentTime: 11,
    });

    finishSync();
    await flush();
    expect(useAudiobookProgressBase.getState().pendingSessions).toEqual([
      expect.objectContaining({ libraryItemId: "book", timeListening: 1 }),
    ]);
  });
});

describe("Jellyfin books", () => {
  const book: QueueTrack = {
    id: "abs:jf:x:x",
    url: "",
    source: "audiobook",
    audiobookItemId: "jf:x",
    audiobookIno: "x",
    audiobookFileIndex: 1,
    bookStartOffset: 0,
    bookDuration: 600,
    duration: 600,
  };

  it("reports playback and then writes the exact position", async () => {
    recordAudiobookProgress(book, 42, { playing: true, force: true });
    await flush();
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockJfStart).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: "x", positionSeconds: 42 }),
    );
    const { playSessionId } = mockJfStart.mock.calls[0][0];
    expect(mockJfProgress).toHaveBeenCalledWith({
      itemId: "x",
      playSessionId,
      positionSeconds: 42,
      isPaused: false,
    });
    expect(mockJfSave).toHaveBeenCalledWith(
      "x",
      expect.objectContaining({ positionSeconds: 42, played: false }),
    );

    endAudiobookPlayback();
    await flush();
    expect(mockJfStopped).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: "x", playSessionId }),
    );
    expect(mockJfSave).toHaveBeenCalledTimes(2);
  });

  it("keeps an offline position and sends it once the server answers", async () => {
    mockOnline = false;
    recordAudiobookProgress(book, 300, { playing: false, force: true });
    await flush();
    expect(mockJfStart).not.toHaveBeenCalled();
    expect(useAudiobookProgressBase.getState().pendingPositions).toEqual([
      "jf:x",
    ]);

    resetAudiobookPlaybackRuntime();
    mockOnline = true;
    mockJfUserData.mockResolvedValue({
      LastPlayedDate: new Date(Date.now() - 60_000).toISOString(),
    });
    await uploadPendingAudiobookSessions();
    expect(mockJfSave).toHaveBeenCalledWith(
      "x",
      expect.objectContaining({ positionSeconds: 300, played: false }),
    );
    expect(useAudiobookProgressBase.getState().pendingPositions).toEqual([]);
  });

  it("leaves a position listened to elsewhere since alone", async () => {
    mockOnline = false;
    recordAudiobookProgress(book, 300, { playing: false, force: true });
    await flush();
    resetAudiobookPlaybackRuntime();
    mockOnline = true;
    mockJfUserData.mockResolvedValue({
      LastPlayedDate: new Date(Date.now() + 60_000).toISOString(),
    });
    await uploadPendingAudiobookSessions();
    expect(mockJfSave).not.toHaveBeenCalled();
    expect(useAudiobookProgressBase.getState().pendingPositions).toEqual([]);
  });

  it("doesn't let a book the server refuses hold up the others", async () => {
    const other = {
      ...book,
      id: "abs:jf:y:y",
      audiobookItemId: "jf:y",
      audiobookIno: "y",
    };
    mockOnline = false;
    recordAudiobookProgress(book, 300, { playing: false, force: true });
    await flush();
    recordAudiobookProgress(other, 200, { playing: false, force: true });
    await flush();
    resetAudiobookPlaybackRuntime();
    mockOnline = true;
    mockJfUserData.mockImplementation(async (id: string) => {
      if (id === "x")
        throw Object.assign(new Error("404"), {
          isAxiosError: true,
          response: { status: 404 },
        });
      return {};
    });
    await uploadPendingAudiobookSessions();
    expect(mockJfSave).toHaveBeenCalledWith(
      "y",
      expect.objectContaining({ positionSeconds: 200 }),
    );
    expect(useAudiobookProgressBase.getState().pendingPositions).toEqual([]);
  });

  it("keeps an offline un-finish and sends it later", async () => {
    mockJfPlayed.mockRejectedValueOnce(offline());
    await setAudiobookFinished("jf:x", false);
    expect(useAudiobookProgressBase.getState().positions["jf:x"]).toEqual(
      expect.objectContaining({ currentTime: 0, isFinished: false }),
    );
    expect(useAudiobookProgressBase.getState().pendingPositions).toEqual([
      "jf:x",
    ]);
    mockJfUserData.mockResolvedValue({});
    await uploadPendingAudiobookSessions();
    expect(mockJfSave).toHaveBeenCalledWith(
      "x",
      expect.objectContaining({ positionSeconds: 0, played: false }),
    );
  });

  it("sends the loaded book's offline position while it is paused, not while it plays", async () => {
    mockOnline = false;
    recordAudiobookProgress(book, 120, { playing: true, force: true });
    await flush();
    mockOnline = true;
    mockJfUserData.mockResolvedValue({});
    await uploadPendingAudiobookSessions();
    expect(mockJfUserData).not.toHaveBeenCalled();

    mockOnline = false;
    recordAudiobookProgress(book, 130, { playing: false, force: true });
    await flush();
    mockOnline = true;
    await uploadPendingAudiobookSessions();
    expect(mockJfSave).toHaveBeenCalledWith(
      "x",
      expect.objectContaining({ positionSeconds: 130, played: false }),
    );
    expect(useAudiobookProgressBase.getState().pendingPositions).toEqual([]);
  });

  it("ends the open server session before changing the book's played state", async () => {
    recordAudiobookProgress(book, 42, { playing: false, force: true });
    await flush();
    mockJfPlayed.mockResolvedValue(undefined);
    await setAudiobookFinished("jf:x", true);
    expect(mockJfStopped).toHaveBeenCalledTimes(1);
    expect(mockJfStopped.mock.invocationCallOrder[0]).toBeLessThan(
      mockJfPlayed.mock.invocationCallOrder[0],
    );
    expect(mockJfSave).toHaveBeenLastCalledWith(
      "x",
      expect.objectContaining({ positionSeconds: 42, played: false }),
    );
  });

  it("marks the book played when its file ends", async () => {
    mockJfPlayed.mockResolvedValue(undefined);
    markAudiobookTrackFinished(book);
    await flush();
    expect(mockJfPlayed).toHaveBeenCalledWith("x", true);
    expect(mockUpdateProgress).not.toHaveBeenCalled();
  });
});

describe("indexPastAudiobook", () => {
  const song = { id: "song", url: "" } as QueueTrack;

  it("skips the rest of the book's files", () => {
    expect(indexPastAudiobook([first, second, song], 0, "off")).toBe(2);
  });

  it("wraps on repeat-all and stops otherwise", () => {
    expect(indexPastAudiobook([song, first, second], 1, "off")).toBe(-1);
    expect(indexPastAudiobook([song, first, second], 1, "all")).toBe(0);
    expect(indexPastAudiobook([first, second], 0, "all")).toBe(-1);
  });
});
