const mockCapture = jest.fn();
const mockSetTag = jest.fn();
const mockSetContext = jest.fn();
const mockSetFingerprint = jest.fn();
const mockAddBreadcrumb = jest.fn();

jest.mock("@sentry/react-native", () => ({
  captureException: (...args: unknown[]) => mockCapture(...args),
  withScope: (cb: (scope: unknown) => void) =>
    cb({
      setTag: mockSetTag,
      setContext: mockSetContext,
      setFingerprint: mockSetFingerprint,
    }),
  addBreadcrumb: (...args: unknown[]) => mockAddBreadcrumb(...args),
}));

const mockNet = { online: true, reachable: true };
jest.mock("@/services/network", () => ({
  getIsOnline: () => mockNet.online,
  getServerReachable: () => mockNet.reachable,
}));

import axios from "axios";
import { reportError } from "@/services/errorReporting";
import { logError } from "@/utils/log";

const realDev = (global as { __DEV__?: boolean }).__DEV__;

beforeEach(() => {
  jest.clearAllMocks();
  mockNet.online = true;
  mockNet.reachable = true;
  // reportError logs to the console in dev; force the production path so we can
  // assert on captureException.
  (global as { __DEV__?: boolean }).__DEV__ = false;
});

afterAll(() => {
  (global as { __DEV__?: boolean }).__DEV__ = realDev;
});

describe("reportError classifier", () => {
  it("suppresses an API failure while the device is offline", () => {
    mockNet.online = false;
    reportError(new Error("boom"), { area: "api", backend: "subsonic" });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a connection-level axios error (no response)", () => {
    const error = new axios.AxiosError("Network Error");
    reportError(error, { area: "api", backend: "subsonic" });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a backend failure when the server is unreachable", () => {
    mockNet.reachable = false;
    const error = new axios.AxiosError("Request failed");
    error.response = { status: 500 } as never;
    reportError(error, { area: "api", backend: "subsonic" });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a query's Subsonic code 40, which the auth layer owns", () => {
    // services/auth/credentialFailure.ts sees the same response, corroborates it
    // with the server and reports the verdict. A second Issue from the query
    // would say less and arrive for every wrong password too.
    reportError(
      { code: 40, message: "Wrong username or password" },
      { area: "api", backend: "subsonic", endpoint: "genres" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("still reports the auth layer's own corroborated code 40", () => {
    reportError(
      {
        code: 40,
        message: "Subsonic error 40 on a session the server still accepts",
      },
      { area: "auth", backend: "subsonic", endpoint: "/rest/getGenres" },
    );
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("suppresses a 404 when notFoundIsExpected", () => {
    const error = new axios.AxiosError("Not Found");
    error.response = { status: 404 } as never;
    reportError(error, {
      area: "api",
      api: "lrclib",
      notFoundIsExpected: true,
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a 409 only when conflictIsExpected", () => {
    const conflict = () => {
      const error = new axios.AxiosError("Conflict");
      error.response = { status: 409 } as never;
      return error;
    };
    reportError(conflict(), {
      area: "api",
      api: "audiomuse",
      conflictIsExpected: true,
    });
    expect(mockCapture).not.toHaveBeenCalled();

    reportError(conflict(), { area: "api", api: "audiomuse" });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("suppresses a 400 only when badRequestIsExpected", () => {
    const badRequest = () => {
      const error = new axios.AxiosError("Bad Request");
      error.response = { status: 400 } as never;
      return error;
    };
    reportError(badRequest(), {
      area: "api",
      api: "audiomuse",
      badRequestIsExpected: true,
    });
    expect(mockCapture).not.toHaveBeenCalled();

    reportError(badRequest(), { area: "api", api: "audiomuse" });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("suppresses a 501 (server doesn't implement the endpoint)", () => {
    const error = new axios.AxiosError("Not Implemented");
    error.response = { status: 501 } as never;
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "/rest/getShares",
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a Cloudflare 530 (origin unreachable) even while the server still reads as reachable", () => {
    const error = new axios.AxiosError("Request failed with status code 530");
    error.response = { status: 530 } as never;
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "/rest/getAlbumList2",
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it.each([502, 503, 504, 521, 524])(
    "suppresses a gateway/upstream %s (edge up, origin unreachable)",
    (status) => {
      const error = new axios.AxiosError(
        `Request failed with status ${status}`,
      );
      error.response = { status } as never;
      reportError(error, {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getAlbumList2",
      });
      expect(mockCapture).not.toHaveBeenCalled();
    },
  );

  it("still reports a plain 500 (origin itself erroring, not a gateway)", () => {
    const error = new axios.AxiosError("Request failed with status 500");
    error.response = { status: 500 } as never;
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "/rest/getAlbumList2",
    });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("suppresses a React Query 'Missing queryFn' lifecycle artifact", () => {
    reportError(
      new Error(
        `Missing queryFn: '["albumList2",{"size":12,"type":"recent"}]'`,
      ),
      { area: "api", backend: "subsonic", endpoint: "albumList2" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a Subsonic code-0 'Method not supported' (server doesn't implement it)", () => {
    reportError(
      { code: 0, message: "Method not supported: getNowPlaying" },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getNowPlaying",
        status: 0,
      },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a Subsonic code -1 'Invalid or empty response' (proxy returned non-JSON)", () => {
    reportError(
      { code: -1, message: "Invalid or empty response from server" },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getAlbumList2",
        status: -1,
      },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a Subsonic 'not authorized' (code 50) denial", () => {
    reportError(
      { code: 50, message: "user not authorized" },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/createShare",
        status: 50,
      },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a Subsonic 'data not found' (code 70) when notFoundIsExpected", () => {
    reportError(
      { code: 70, message: "Library not found or empty" },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getArtists",
        status: 70,
        notFoundIsExpected: true,
      },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a Navidrome plugin timeout (code 0 'context deadline exceeded')", () => {
    reportError(
      {
        code: 0,
        message:
          'Internal Server Error: plugin call failed: AudioMuse-AI HTTP request failed: Get "http://192.168.3.203:8000/api/similar_tracks": context deadline exceeded',
      },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getSimilarSongs2",
        status: 0,
      },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it.each([
    'Internal Server Error: plugin call failed: AudioMuse-AI HTTP request failed: Get "http://127.0.0.1:8129/api/similar_tracks": connection refused',
    "Internal Server Error: mpv error: property unavailable",
  ])("suppresses a server-side subsystem failure (%s)", (message) => {
    reportError(
      { code: 0, message },
      { area: "api", backend: "subsonic", endpoint: "/rest/x", status: 0 },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a full device (ENOSPC) reported from the native downloader", () => {
    reportError(
      new Error(
        "Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: java.io.IOException: write failed: ENOSPC (No space left on device)",
      ),
      { area: "storage", endpoint: "download:disk-full" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a full device reported from sqlite", () => {
    reportError(
      new Error(
        "Call to function 'NativeDatabase.execAsync' has been rejected.\n→ Caused by: database or disk is full",
      ),
      { area: "api", backend: "subsonic", endpoint: "podcasts" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a native socket failure (the non-axios half of network noise)", () => {
    reportError(
      new Error(
        "Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: java.net.SocketTimeoutException: timeout",
      ),
      { area: "storage", endpoint: "download:network" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses an untrusted server certificate (user-correctable, not a bug)", () => {
    reportError(
      new Error(
        "Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: javax.net.ssl.SSLHandshakeException: java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.",
      ),
      { area: "storage", endpoint: "download:tls" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("still reports a handshake failure with no certificate cause (cipher/protocol mismatch)", () => {
    reportError(
      new Error(
        "Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: javax.net.ssl.SSLHandshakeException: Connection closed by peer",
      ),
      { area: "storage", endpoint: "download:unknown" },
    );
    expect(mockCapture).toHaveBeenCalled();
  });

  it("still reports a handshake failure outside the downloader", () => {
    reportError(
      new Error(
        "javax.net.ssl.SSLHandshakeException: java.security.cert.CertPathValidatorException: Trust anchor for certification path not found.",
      ),
      { area: "player", endpoint: "stream" },
    );
    expect(mockCapture).toHaveBeenCalled();
  });

  it("still reports a download failure the app itself caused", () => {
    reportError(
      new Error(
        "Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: java.lang.IllegalArgumentException: URI is not absolute",
      ),
      { area: "storage", endpoint: "download:bad-url" },
    );
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("suppresses a rejected credential typed into the login form", () => {
    const error = new Error("Wrong username or password.");
    error.name = "InvalidCredentialsError";
    reportError(error, { area: "auth", endpoint: "navidrome login" });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a backend 401 (an expired session, not a bug)", () => {
    const error = new axios.AxiosError("Request failed");
    error.response = { status: 401 } as never;
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "mostPlayedSongs",
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  // Subsonic signals permission denial as code 50 and Jellyfin doesn't 403 a
  // normal browse, so a 403 means something (a proxy, a WAF) sits in front of
  // the server and the whole app renders empty — worth surfacing.
  it("still reports a backend 403", () => {
    const error = new axios.AxiosError("Forbidden");
    error.response = { status: 403 } as never;
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "mostPlayedSongs",
    });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("still reports a 403 from an external API", () => {
    const error = new axios.AxiosError("Forbidden");
    error.response = { status: 403 } as never;
    reportError(error, { area: "api", api: "lidarr", endpoint: "/album" });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("still reports a non-timeout Subsonic code-0 internal error", () => {
    reportError(
      { code: 0, message: "Internal Server Error" },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getSimilarSongs2",
        status: 0,
      },
    );
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("suppresses a by-design LocalUnsupportedError", () => {
    const error = new Error("The local library doesn't support this operation");
    error.name = "LocalUnsupportedError";
    reportError(error, { area: "api", backend: "local", endpoint: "getUser" });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a by-design JellyfinUnsupportedError", () => {
    const error = new Error("Jellyfin does not support jukebox");
    error.name = "JellyfinUnsupportedError";
    reportError(error, {
      area: "api",
      backend: "jellyfin",
      endpoint: "jukebox",
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses an InvalidFeedError (user pasted a non-RSS URL)", () => {
    const error = new Error("Not a valid RSS podcast feed");
    error.name = "InvalidFeedError";
    reportError(error, {
      area: "local-library",
      backend: "local",
      endpoint: "podcasts/create",
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("still reports a local-library failure while offline (no network needed)", () => {
    mockNet.online = false;
    reportError(new Error("scan failed"), { area: "local-library" });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("normalizes a Subsonic envelope error and tags/fingerprints it", () => {
    reportError(
      { code: 70, message: "Data not found" },
      {
        area: "api",
        backend: "subsonic",
        endpoint: "/rest/getAlbum",
        status: 70,
      },
    );
    expect(mockCapture).toHaveBeenCalledTimes(1);
    const reported = mockCapture.mock.calls[0][0] as Error;
    expect(reported).toBeInstanceOf(Error);
    expect(reported.name).toBe("SubsonicError(70)");
    expect(reported.message).toBe("Data not found");
    expect(mockSetTag).toHaveBeenCalledWith("area", "api");
    expect(mockSetTag).toHaveBeenCalledWith("backend", "subsonic");
    expect(mockSetTag).toHaveBeenCalledWith("status", "70");
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "api",
      "subsonic",
      "/rest/getAlbum",
    ]);
  });

  // 37 Sentry Issues in one morning, one per Jellyfin track a user opened,
  // because the item GUID went into the fingerprint verbatim.
  it("normalizes record ids out of the fingerprint endpoint", () => {
    const error = new axios.AxiosError("Not Found");
    error.response = { status: 404 } as never;
    reportError(error, {
      area: "api",
      backend: "jellyfin",
      endpoint: "/Audio/f8dc4a37c9e2401bb1f0f5b03a7e9c11/Lyrics",
    });
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "api",
      "jellyfin",
      "/Audio/{id}/Lyrics",
    ]);
  });

  it.each([
    [
      "/Users/41f32c3c-5f9e-4b2a-9c31-8d7e6a5b4c3d/Items/Latest",
      "/Users/{id}/Items/Latest",
    ],
    ["/artist/93/albums", "/artist/{id}/albums"],
    ["/nd/playlist/uuKbYRHaz1gfCRhpIsXzcC", "/nd/playlist/{id}"],
    ["/api/get?track_name=Dopesmoker&duration=3809", "/api/get"],
  ])("normalizes %s", (endpoint, expected) => {
    reportError(new Error("boom"), { area: "api", api: "lrclib", endpoint });
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "api",
      "lrclib",
      expected,
    ]);
  });

  // The other half of the trade: over-eager normalization would merge endpoints
  // that must stay apart. The raw value still ships on contexts.request either
  // way, so grouping is the only thing at stake.
  it.each([
    "/rest/getOpenSubsonicExtensions",
    "/rest/getSimilarSongs2",
    "/Audio/{id}/Lyrics",
  ])("leaves the real endpoint %s alone", (endpoint) => {
    reportError(new Error("boom"), {
      area: "api",
      backend: "subsonic",
      endpoint,
    });
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "api",
      "subsonic",
      endpoint,
    ]);
  });

  it("keeps a non-path endpoint label as-is", () => {
    reportError(new Error("boom"), {
      area: "auth",
      endpoint: "navidrome login",
    });
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "auth",
      "navidrome login",
    ]);
  });

  it("suppresses an HTTP/2 stream reset from the native downloader", () => {
    reportError(
      new Error(
        "Call to function 'FileSystem.downloadFileAsync' has been rejected. → Caused by: okhttp3.internal.http2.StreamResetException: stream was reset: CANCEL",
      ),
      { area: "storage" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it.each([
    "Unsupported request: getnowplaying",
    "getPodcasts is not implemented",
  ])("suppresses a code-0 '%s' envelope", (message) => {
    reportError(
      { code: 0, message },
      { area: "api", backend: "subsonic", endpoint: "/rest/getNowPlaying" },
    );
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a 403 on a call that validates a user-entered API key", () => {
    const error = new axios.AxiosError("Forbidden");
    error.response = { status: 403 } as never;
    reportError(error, {
      area: "api",
      api: "soulsync",
      endpoint: "/system/status",
      unauthorizedIsExpected: true,
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("reports a given error object only once (dedupe)", () => {
    const error = new Error("once");
    reportError(error, { area: "player" });
    reportError(error, { area: "player" });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it("does not re-report an expected failure when it later reaches a context-poor reporter", () => {
    const error = { code: 50, message: "User is not authorized" };
    // Service chokepoint: full context → classified as expected (code 50) and
    // suppressed, but marked on first sight.
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "/rest/startScan",
      status: 50,
    });
    // React Query cache safety net: only a query key, no status → can no longer
    // tell it was expected, but the first-sight mark makes it skip rather than
    // re-capture the noise.
    reportError(error, {
      area: "api",
      backend: "subsonic",
      endpoint: "startScan",
    });
    expect(mockCapture).not.toHaveBeenCalled();
  });
});

describe("logError", () => {
  it("reports through reportError with an area:ui tag", () => {
    logError("Failed to load screen", new Error("boom"));
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(mockSetTag).toHaveBeenCalledWith("area", "ui");
    const reported = mockCapture.mock.calls[0][0] as Error;
    expect(reported.message).toBe("boom");
  });

  it("coerces a bare non-Error object into a real Error (no '[object Object]')", () => {
    logError({ some: "state", nested: { code: 1 } });
    expect(mockCapture).toHaveBeenCalledTimes(1);
    const reported = mockCapture.mock.calls[0][0] as Error;
    expect(reported).toBeInstanceOf(Error);
    expect(reported.message).not.toContain("[object Object]");
    expect(reported.message).toContain("some");
  });

  // Without a label every plain Error logged anywhere in the UI shared one
  // fingerprint (["ui", "", "Error"]) and one unreadable Issue.
  it("fingerprints on the call-site label", () => {
    logError("Error saving album for offline:", new Error("boom"));
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "ui",
      "Error saving album for offline",
    ]);
  });

  it("strips an interpolated id out of the label", () => {
    logError("Error removing track uuKbYRHaz1gfCRhpIsXzcC:", new Error("boom"));
    expect(mockSetFingerprint).toHaveBeenCalledWith([
      "ui",
      "Error removing track {}",
    ]);
  });

  it("suppresses a gateway 5xx passed to logError", () => {
    const error = new axios.AxiosError("Request failed with status 503");
    error.response = { status: 503 } as never;
    logError("mutation failed:", error);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it("suppresses a 501 axios error passed to logError (the tagless-dup case)", () => {
    const error = new axios.AxiosError("Not Implemented");
    error.response = { status: 501 } as never;
    logError(error);
    expect(mockCapture).not.toHaveBeenCalled();
  });
});
