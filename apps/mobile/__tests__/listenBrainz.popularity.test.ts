const mockMem = new Map<string, string>();
jest.mock("@/config/storage", () => ({
  getNoBackupStorage: () => ({
    set: (k: string, v: string) => mockMem.set(k, v),
    getString: (k: string) => mockMem.get(k),
    remove: (k: string) => mockMem.delete(k),
  }),
}));

const mockGet = jest.fn();
jest.mock("@/services/listenBrainz", () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => mockGet(...args) },
}));

jest.mock("@/services/backgroundTimer", () => ({
  backgroundSleep: () => Promise.resolve(),
}));

const mockReportError = jest.fn();
jest.mock("@/services/errorReporting", () => ({
  reportError: (...args: unknown[]) => mockReportError(...args),
}));

const mockLbState = {
  token: "user-token",
  userName: "someone" as string | null,
  baseUrl: "https://api.listenbrainz.org",
};
jest.mock("@/stores/listenBrainz", () => ({
  LISTENBRAINZ_DEFAULT_BASE_URL: "https://api.listenbrainz.org",
  useListenBrainzBase: { getState: () => mockLbState },
}));

import { AxiosError, AxiosHeaders } from "axios";
import {
  __resetPopularityStateForTests,
  forgetRejectedPopularityToken,
  getArtistTopRecordings,
  getRecordingCredits,
  popularityToken,
} from "@/services/listenBrainz/popularity";

const ARTIST = "a74b1b7f-71a5-4011-9441-d0b5e4122711";
const OTHER_ARTIST = "b7ffd2af-418f-4be2-bdd1-22f8b48613da";
const REC_1 = "9e2ad5bc-c6f9-40d2-a36f-3122ee2072a3";
const REC_2 = "9f9cf187-d6f9-437f-9d98-d59cdbd52757";

const topRecordingsBody = [
  { recording_mbid: REC_1, recording_name: "Karma Police" },
  { recording_mbid: REC_2, recording_name: "Paranoid Android" },
];

const ok = (data: unknown, headers: Record<string, string> = {}) => ({
  data,
  headers,
});

const httpError = (status: number, headers: Record<string, string> = {}) =>
  new AxiosError("failed", String(status), undefined, undefined, {
    status,
    statusText: "",
    data: {},
    headers,
    config: { headers: new AxiosHeaders() },
  });

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  mockMem.clear();
  mockGet.mockReset();
  mockReportError.mockReset();
  mockLbState.token = "user-token";
  mockLbState.userName = "someone";
  mockLbState.baseUrl = "https://api.listenbrainz.org";
  __resetPopularityStateForTests();
  jest.useRealTimers();
});

const fetchTop = () => getArtistTopRecordings(ARTIST, { allowFetch: true });

describe("popularityToken", () => {
  it("is the user's token on listenbrainz.org", () => {
    expect(popularityToken()).toBe("user-token");
  });

  it("is null when not connected", () => {
    mockLbState.userName = null;
    expect(popularityToken()).toBeNull();
  });

  it("never hands a self-hosted server's token to listenbrainz.org", () => {
    mockLbState.baseUrl = "https://lb.example.org";
    expect(popularityToken()).toBeNull();
  });

  it("tolerates a trailing slash on the official server", () => {
    mockLbState.baseUrl = "https://api.listenbrainz.org/";
    expect(popularityToken()).toBe("user-token");
  });
});

describe("getArtistTopRecordings", () => {
  it("asks listenbrainz.org with the user's token and keeps the order", async () => {
    mockGet.mockResolvedValue(ok(topRecordingsBody));

    await expect(fetchTop()).resolves.toEqual([
      { mbid: REC_1, titleKey: "karma police" },
      { mbid: REC_2, titleKey: "paranoid android" },
    ]);
    expect(mockGet).toHaveBeenCalledWith(
      `/1/popularity/top-recordings-for-artist/${ARTIST}`,
      expect.objectContaining({
        baseURL: "https://api.listenbrainz.org",
        headers: expect.objectContaining({
          Authorization: "Token user-token",
        }),
      }),
    );
  });

  it("serves a fresh answer from the cache", async () => {
    mockGet.mockResolvedValue(ok(topRecordingsBody));
    await fetchTop();
    await fetchTop();

    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("shares one request between concurrent callers", async () => {
    mockGet.mockResolvedValue(ok(topRecordingsBody));
    await Promise.all([fetchTop(), fetchTop()]);

    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("refreshes after a week, and keeps the stale answer if that fails", async () => {
    jest.useFakeTimers({ now: Date.now() });
    mockGet.mockResolvedValueOnce(ok(topRecordingsBody));
    const first = await fetchTop();

    jest.setSystemTime(Date.now() + 8 * DAY);
    mockGet.mockRejectedValueOnce(httpError(503));

    await expect(fetchTop()).resolves.toEqual(first);
    expect(mockGet).toHaveBeenCalledTimes(2);
  });

  it("drops an answer older than a month", async () => {
    jest.useFakeTimers({ now: Date.now() });
    mockGet.mockResolvedValueOnce(ok(topRecordingsBody));
    await fetchTop();

    jest.setSystemTime(Date.now() + 31 * DAY);
    mockGet.mockRejectedValueOnce(httpError(503));

    await expect(fetchTop()).resolves.toBeNull();
  });

  it("reads only the cache when fetching isn't allowed", async () => {
    await expect(
      getArtistTopRecordings(ARTIST, { allowFetch: false }),
    ).resolves.toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("sends nothing without a usable token", async () => {
    mockLbState.baseUrl = "https://lb.example.org";

    await expect(fetchTop()).resolves.toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("rejects a malformed MBID without a request", async () => {
    await expect(
      getArtistTopRecordings("not-an-mbid", { allowFetch: true }),
    ).resolves.toBeNull();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("treats an HTML challenge page as a failure and pauses for an hour", async () => {
    mockGet.mockResolvedValue(ok("<!DOCTYPE html><title>Verifying</title>"));

    await expect(fetchTop()).resolves.toBeNull();
    expect(mockReportError).toHaveBeenCalledTimes(1);

    await expect(
      getArtistTopRecordings("b7ffd2af-418f-4be2-bdd1-22f8b48613da", {
        allowFetch: true,
      }),
    ).resolves.toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("stops calling until the rate-limit window resets after a 429", async () => {
    jest.useFakeTimers({ now: Date.now() });
    mockGet.mockRejectedValueOnce(
      httpError(429, { "x-ratelimit-reset-in": "30" }),
    );
    await expect(fetchTop()).resolves.toBeNull();

    await expect(fetchTop()).resolves.toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);

    jest.setSystemTime(Date.now() + 31_000);
    mockGet.mockResolvedValueOnce(ok(topRecordingsBody));
    await expect(fetchTop()).resolves.toHaveLength(2);
    expect(mockReportError).not.toHaveBeenCalled();
  });

  it("waits out an exhausted window before the next call", async () => {
    jest.useFakeTimers({ now: Date.now() });
    mockGet.mockResolvedValueOnce(
      ok(topRecordingsBody, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset-in": "10",
      }),
    );
    await fetchTop();

    await expect(
      getArtistTopRecordings("b7ffd2af-418f-4be2-bdd1-22f8b48613da", {
        allowFetch: true,
      }),
    ).resolves.toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("doesn't back off an artist whose request was held by the window", async () => {
    jest.useFakeTimers({ now: Date.now() });
    const other = OTHER_ARTIST;
    let release: (value: unknown) => void = () => {};
    mockGet.mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const first = fetchTop();
    const queued = getArtistTopRecordings(other, { allowFetch: true });
    await Promise.resolve();
    release(
      ok(topRecordingsBody, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset-in": "5",
      }),
    );
    await first;
    await expect(queued).resolves.toBeNull();

    jest.setSystemTime(Date.now() + 6000);
    mockGet.mockResolvedValueOnce(ok(topRecordingsBody));
    await expect(
      getArtistTopRecordings(other, { allowFetch: true }),
    ).resolves.toHaveLength(2);
  });

  it("stops using a token the server rejected", async () => {
    mockGet.mockRejectedValueOnce(httpError(401));

    await expect(fetchTop()).resolves.toBeNull();
    expect(popularityToken()).toBeNull();
    expect(mockReportError).not.toHaveBeenCalled();
  });

  it("tries a rejected token again once settings validate it", async () => {
    mockGet.mockRejectedValueOnce(httpError(401));
    await fetchTop();
    expect(popularityToken()).toBeNull();

    forgetRejectedPopularityToken();
    expect(popularityToken()).not.toBeNull();
  });

  it("pauses on an edge 403 without dropping the token", async () => {
    jest.useFakeTimers({ now: Date.now() });
    mockGet.mockRejectedValueOnce(httpError(403));

    await expect(fetchTop()).resolves.toBeNull();
    expect(popularityToken()).not.toBeNull();
    expect(mockReportError).toHaveBeenCalledTimes(1);

    jest.setSystemTime(Date.now() + 30 * 60 * 1000);
    await expect(
      getArtistTopRecordings(OTHER_ARTIST, { allowFetch: true }),
    ).resolves.toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("caches a 400 as an empty ranking", async () => {
    mockGet.mockRejectedValueOnce(httpError(400));

    await expect(fetchTop()).resolves.toEqual([]);
    await expect(fetchTop()).resolves.toEqual([]);
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("backs off an artist after a network failure without reporting it", async () => {
    mockGet.mockRejectedValueOnce(new AxiosError("Network Error"));

    await expect(fetchTop()).resolves.toBeNull();
    await expect(fetchTop()).resolves.toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockReportError).not.toHaveBeenCalled();
  });

  it("keeps the top 250 recordings only", async () => {
    const many = Array.from({ length: 400 }, (_, i) => ({
      recording_mbid: `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`,
      recording_name: `Song ${i}`,
    }));
    mockGet.mockResolvedValue(ok(many));

    await expect(fetchTop()).resolves.toHaveLength(250);
  });
});

describe("getRecordingCredits", () => {
  const body = {
    [REC_1]: {
      artist: {
        artists: [{ artist_mbid: ARTIST, name: "Radiohead", join_phrase: "" }],
      },
    },
  };

  it("maps each recording to its credited artists, and caches them", async () => {
    mockGet.mockResolvedValue(ok(body));

    const credits = await getRecordingCredits([REC_1, REC_2]);

    expect(credits.get(REC_1)).toEqual([{ mbid: ARTIST, name: "Radiohead" }]);
    expect(credits.get(REC_2)).toEqual([]);
    expect(mockGet).toHaveBeenCalledWith(
      "/1/metadata/recording/",
      expect.objectContaining({
        params: { recording_mbids: `${REC_1},${REC_2}`, inc: "artist" },
      }),
    );

    await getRecordingCredits([REC_1, REC_2]);
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it("leaves malformed MBIDs out of the request", async () => {
    mockGet.mockResolvedValue(ok(body));

    await getRecordingCredits(["nope", REC_1]);

    expect(mockGet).toHaveBeenCalledWith(
      "/1/metadata/recording/",
      expect.objectContaining({
        params: { recording_mbids: REC_1, inc: "artist" },
      }),
    );
  });

  it("returns what it has when the request fails", async () => {
    mockGet.mockRejectedValue(httpError(503));

    await expect(getRecordingCredits([REC_1])).resolves.toEqual(new Map());
  });
});
