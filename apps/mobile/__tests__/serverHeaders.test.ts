// Same shape as __tests__/ssl-trust.test.ts: the native bridge is absent under
// jest, and Platform.OS is forced to "ios" so the loopback-proxy branch (the
// only platform-gated path the resolver depends on) runs.
jest.mock("expo", () => ({ requireOptionalNativeModule: () => null }));
jest.mock("react-native", () => ({ Platform: { OS: "ios" } }));

jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  return {
    storage: {
      set: (key: string, value: string) => {
        mem.set(key, value);
      },
      getString: (key: string) => mem.get(key) ?? null,
      remove: (key: string) => {
        mem.delete(key);
      },
    },
    zustandStorage: {
      setItem: (key: string, value: string) => {
        mem.set(key, value);
      },
      getItem: (key: string) => mem.get(key) ?? null,
      removeItem: (key: string) => {
        mem.delete(key);
      },
    },
  };
});

import { __setProxyInfoForTests } from "@/modules/ssl-trust";
import {
  __resetCustomHeadersCache,
  configuredHeaderNames,
  customHeaderHostMap,
  customHeadersForUrl,
  mergeCustomHeaders,
  requestHeadersForUrl,
  setImageCacheOwner,
  setSessionBearer,
  withServerHeaders,
} from "@/services/serverHeaders";
import { type Server, type ServerUser, useServersBase } from "@/stores/servers";
import { USER_AGENT } from "@/utils/userAgent";

const HEADERS = { "CF-Access-Client-Id": "id", "CF-Access-Client-Secret": "s" };
// What a native fetcher should send to a header-configured server: ours plus
// theirs. Without the agent Android's loaders fall back to `Dalvik/*`.
const WITH_AGENT = { "User-Agent": USER_AGENT, ...HEADERS };

const server = (over: Partial<Server> = {}): Server => ({
  id: "1",
  name: "Home",
  url: "https://music.example.com",
  current: true,
  type: "navidrome",
  headers: HEADERS,
  ...over,
});

const setServers = (servers: Server[], users: ServerUser[] = []) => {
  useServersBase.setState({ servers, users }, false);
  __resetCustomHeadersCache();
};

afterEach(() => {
  __setProxyInfoForTests(null);
  setServers([]);
});

describe("customHeadersForUrl", () => {
  it("matches a request URL against the server's host", () => {
    setServers([server()]);
    expect(
      customHeadersForUrl("https://music.example.com/rest/ping?f=json"),
    ).toEqual(HEADERS);
    expect(customHeadersForUrl("https://music.example.com/")).toEqual(HEADERS);
  });

  it("matches the fallback route too", () => {
    setServers([
      server({
        url: "http://192.168.1.10:4533",
        fallbackUrl: "https://music.example.com",
      }),
    ]);
    expect(customHeadersForUrl("http://192.168.1.10:4533/rest/ping")).toEqual(
      HEADERS,
    );
    expect(
      customHeadersForUrl("https://music.example.com/rest/stream?id=1"),
    ).toEqual(HEADERS);
  });

  it("ignores the port when matching, and unrelated hosts entirely", () => {
    setServers([server({ url: "https://music.example.com:8443" })]);
    expect(customHeadersForUrl("https://music.example.com/rest/ping")).toEqual(
      HEADERS,
    );
    expect(customHeadersForUrl("https://musicbrainz.org/ws/2")).toBeUndefined();
    expect(customHeadersForUrl("file:///data/cover.jpg")).toBeUndefined();
    expect(customHeadersForUrl(undefined)).toBeUndefined();
  });

  it("returns nothing for a server without headers or of type local", () => {
    setServers([
      server({ headers: undefined }),
      server({ id: "2", url: "local", type: "local", headers: HEADERS }),
    ]);
    expect(customHeadersForUrl("https://music.example.com/rest/ping")).toBe(
      undefined,
    );
    expect(customHeadersForUrl("local")).toBeUndefined();
  });

  it("resolves a URL already rewritten to the iOS loopback proxy", () => {
    setServers([server()]);
    __setProxyInfoForTests({
      port: 8123,
      upstreams: [{ baseUrl: "https://music.example.com", token: "tok" }],
    });
    expect(
      customHeadersForUrl("http://127.0.0.1:8123/tok/rest/stream?id=1"),
    ).toEqual(HEADERS);
    // An unknown token fronts no saved server.
    expect(
      customHeadersForUrl("http://127.0.0.1:8123/other/rest/stream?id=1"),
    ).toBeUndefined();
  });

  it("keeps a stable object identity until the servers store changes", () => {
    setServers([server()]);
    const first = customHeadersForUrl("https://music.example.com/a");
    const second = customHeadersForUrl("https://music.example.com/b");
    // Identity, not just equality: image sources are rebuilt on every list row,
    // and a fresh object each time would defeat the card memoization.
    expect(first).toBe(second);

    useServersBase.setState(
      { servers: [server({ headers: { "X-Api-Key": "k" } })] },
      false,
    );
    expect(customHeadersForUrl("https://music.example.com/a")).toEqual({
      "X-Api-Key": "k",
    });
  });
});

describe("mergeCustomHeaders", () => {
  it("lets the user's value win over ours", () => {
    setServers([server({ headers: { "User-Agent": "Mine/1.0" } })]);
    expect(
      mergeCustomHeaders("https://music.example.com/rest/stream", {
        "User-Agent": "Wavio/1.0",
        Range: "bytes=0-1",
      }),
    ).toEqual({ "User-Agent": "Mine/1.0", Range: "bytes=0-1" });
  });

  it("returns the base untouched when nothing applies", () => {
    setServers([server()]);
    const base = { "User-Agent": "Wavio/1.0" };
    expect(mergeCustomHeaders("https://elsewhere.example.com", base)).toBe(
      base,
    );
  });
});

describe("requestHeadersForUrl", () => {
  it("adds the app's agent to the server's configured headers", () => {
    setServers([server()]);
    expect(
      requestHeadersForUrl("https://music.example.com/rest/getCoverArt"),
    ).toEqual(WITH_AGENT);
  });

  it("still identifies the app on a server with no configured headers", () => {
    setServers([server({ headers: undefined })]);
    expect(requestHeadersForUrl("https://music.example.com/x")).toEqual({
      "User-Agent": USER_AGENT,
    });
    // And for a URL belonging to no saved server at all.
    expect(requestHeadersForUrl("https://lrclib.net/api/get")).toEqual({
      "User-Agent": USER_AGENT,
    });
    expect(requestHeadersForUrl(undefined)).toEqual({
      "User-Agent": USER_AGENT,
    });
  });

  it("lets the user override the agent", () => {
    setServers([server({ headers: { "User-Agent": "Custom/9" } })]);
    expect(requestHeadersForUrl("https://music.example.com/x")).toEqual({
      "User-Agent": "Custom/9",
    });
  });

  it("keeps a stable identity until the servers store changes", () => {
    setServers([server()]);
    const first = requestHeadersForUrl("https://music.example.com/a");
    expect(requestHeadersForUrl("https://music.example.com/b")).toBe(first);
    // The shared default is stable too, so unconfigured servers don't allocate.
    expect(requestHeadersForUrl("https://elsewhere.example.com/a")).toBe(
      requestHeadersForUrl("https://elsewhere.example.com/b"),
    );
  });
});

const keyOf = (uri: string) =>
  (withServerHeaders({ uri }) as { cacheKey?: string }).cacheKey;

const signIn = (over: Partial<Server> = {}, username = "joel") => {
  const saved = server(over);
  setServers([saved]);
  setImageCacheOwner({
    serverId: saved.id,
    username,
    url: saved.url,
    signedInAt: null,
  });
};

describe("withServerHeaders", () => {
  it("attaches headers to a matching image source", () => {
    signIn();
    expect(
      withServerHeaders({ uri: "https://music.example.com/rest/getCoverArt" }),
    ).toEqual({
      uri: "https://music.example.com/rest/getCoverArt",
      headers: WITH_AGENT,
      cacheKey: "1_joel/rest/getCoverArt",
    });
    expect(withServerHeaders("https://music.example.com/cover.jpg")).toEqual({
      uri: "https://music.example.com/cover.jpg",
      headers: WITH_AGENT,
      cacheKey: "1_joel/cover.jpg",
    });
  });

  it("identifies the app even on an unconfigured remote image", () => {
    // The whole point of this change: expo-image's native loader would
    // otherwise send `Dalvik/*` and get scored as a bot.
    setServers([]);
    expect(withServerHeaders("https://cdn.example.com/art.jpg")).toStrictEqual({
      uri: "https://cdn.example.com/art.jpg",
      headers: { "User-Agent": USER_AGENT },
    });
  });

  it("returns the same wrapper for a repeated URI", () => {
    // Re-wrapping on every render would hand expo-image a new source each time
    // a row re-renders and defeat the card memoization.
    setServers([server()]);
    const uri = "https://music.example.com/rest/getCoverArt?id=1";
    expect(withServerHeaders(uri)).toBe(withServerHeaders(uri));
    expect(withServerHeaders({ uri })).toBe(withServerHeaders({ uri }));
  });

  it("preserves extra source fields rather than reusing the wrapper", () => {
    signIn();
    const source = { uri: "https://music.example.com/x", width: 64 };
    expect(withServerHeaders(source)).toEqual({
      ...source,
      headers: WITH_AGENT,
      cacheKey: "1_joel/x",
    });
    const keyed = { ...source, cacheKey: "mine" };
    expect(withServerHeaders(keyed)).toEqual({
      ...keyed,
      headers: WITH_AGENT,
    });
  });

  it("caches a server's cover under a key that outlives the session", () => {
    signIn({ fallbackUrl: "http://10.0.0.2:4533" });
    const lan = keyOf(
      "http://10.0.0.2:4533/rest/getCoverArt?id=al-1_68e6&u=joel&t=a&s=b&size=300",
    );
    expect(lan).toBe("1_joel/rest/getCoverArt?id=al-1_68e6&size=300");
    expect(
      keyOf(
        "https://music.example.com/rest/getCoverArt?id=al-1_68e6&u=joel&t=c&s=d&size=300",
      ),
    ).toBe(lan);
  });

  it("scopes keys to the signed-in user", () => {
    const uri = "https://music.example.com/Items/abc/Images/Primary";
    signIn();
    expect(keyOf(uri)).toBe("1_joel/Items/abc/Images/Primary");
    setImageCacheOwner({
      serverId: "1",
      username: "kid",
      url: "https://music.example.com",
      signedInAt: null,
    });
    expect(keyOf(uri)).toBe("1_kid/Items/abc/Images/Primary");
  });

  it("only keys images of the signed-in server", () => {
    const uri = "https://music.example.com/rest/getCoverArt?id=al-1_68e6";
    setServers([server(), server({ id: "2" })]);
    setImageCacheOwner({
      serverId: "2",
      username: "joel",
      url: "https://music.example.com",
      signedInAt: null,
    });
    expect(keyOf(uri)).toBe("2_joel/rest/getCoverArt?id=al-1_68e6");
    setImageCacheOwner(null);
    expect(keyOf(uri)).toBeUndefined();
  });

  it("follows edits to the saved server's routes", () => {
    const uri = "http://10.0.0.2:4533/rest/getCoverArt?id=al-1_68e6";
    signIn();
    expect(keyOf(uri)).toBeUndefined();
    useServersBase.setState(
      { servers: [server({ fallbackUrl: "http://10.0.0.2:4533" })] },
      false,
    );
    expect(keyOf(uri)).toBe("1_joel/rest/getCoverArt?id=al-1_68e6");
  });

  it("leaves everything else identical", () => {
    setServers([server()]);
    const local = { uri: "file:///data/cover.jpg" };
    expect(withServerHeaders(local)).toBe(local);
    const preset = {
      uri: "https://music.example.com/x",
      headers: { A: "b" },
    };
    expect(withServerHeaders(preset)).toBe(preset);
    expect(withServerHeaders(42)).toBe(42);
    expect(withServerHeaders(undefined)).toBe(undefined);
    expect(withServerHeaders("file:///data/cover.jpg")).toBe(
      "file:///data/cover.jpg",
    );
    expect(withServerHeaders("data:image/png;base64,AAAA")).toBe(
      "data:image/png;base64,AAAA",
    );
    const bundled = [{ uri: "https://music.example.com/x" }];
    expect(withServerHeaders(bundled)).toBe(bundled);
  });
});

describe("configuredHeaderNames / customHeaderHostMap", () => {
  it("lists every configured name lowercased, for Sentry scrubbing", () => {
    setServers([
      server(),
      server({
        id: "2",
        url: "https://b.example.com",
        headers: { "X-Api-Key": "k" },
      }),
    ]);
    expect([...configuredHeaderNames()].sort()).toEqual([
      "cf-access-client-id",
      "cf-access-client-secret",
      "x-api-key",
    ]);
  });

  it("exposes the host map the widget mirrors natively", () => {
    setServers([
      server({
        url: "http://192.168.1.10:4533",
        fallbackUrl: "https://music.example.com",
      }),
    ]);
    expect(customHeaderHostMap()).toEqual({
      "192.168.1.10": HEADERS,
      "music.example.com": HEADERS,
    });
  });
});

// A share's Basic password is the one header here that must never travel wider
// than the server it belongs to, and a NAS hosting both a share and a music
// server is the ordinary deployment — hence the origin, not the host, as key.
describe("network-share credentials", () => {
  const share = server({
    id: "dav",
    type: "webdav",
    url: "https://nas.local/dav/music",
    headers: undefined,
  });
  const saved: ServerUser[] = [
    { serverId: "dav", username: "joel", password: "pw" },
  ];
  const BASIC = `Basic ${btoa("joel:pw")}`;

  it("sends Basic auth to the share", () => {
    setServers([share], saved);
    expect(requestHeadersForUrl("https://nas.local/dav/music/a.flac")).toEqual({
      "User-Agent": USER_AGENT,
      Authorization: BASIC,
    });
    expect(
      mergeCustomHeaders("https://nas.local/dav/music/a.flac", {}),
    ).toEqual({ Authorization: BASIC });
  });

  it("treats the scheme's default port and an explicit one as one origin", () => {
    setServers([share], saved);
    expect(
      requestHeadersForUrl("https://nas.local:443/dav/music/a.flac")
        .Authorization,
    ).toBe(BASIC);
  });

  it("does not leak it to another server on the same host", () => {
    setServers(
      [share, server({ id: "nd", url: "http://nas.local:4533" })],
      saved,
    );
    const other = requestHeadersForUrl(
      "http://nas.local:4533/rest/getCoverArt",
    );
    expect(other.Authorization).toBeUndefined();
    // The *user's* headers are host-wide and still apply there.
    expect(other).toEqual(WITH_AGENT);
    expect(mergeCustomHeaders("http://nas.local:4533/rest/ping", {})).toEqual(
      HEADERS,
    );
  });
});

// The SSO access token reaches every transport the same way a share's Basic
// header does — origin-keyed, both routes — and the same way never reaches the
// "what did the user configure" accessors.
describe("single-sign-on bearer", () => {
  const sso = server({
    id: "sso",
    url: "https://music.example.com",
    fallbackUrl: "http://192.168.1.10:4533",
    headers: undefined,
  });

  afterEach(() => setSessionBearer(null));

  it("sends the access token on both routes", () => {
    setServers([sso]);
    setSessionBearer({ serverId: "sso", accessToken: "at-1" });
    expect(
      requestHeadersForUrl("https://music.example.com/rest/stream?id=1"),
    ).toEqual({ "User-Agent": USER_AGENT, Authorization: "Bearer at-1" });
    expect(
      requestHeadersForUrl("http://192.168.1.10:4533/rest/getCoverArt")
        .Authorization,
    ).toBe("Bearer at-1");
    expect(
      mergeCustomHeaders("https://music.example.com/rest/stream", {}),
    ).toEqual({ Authorization: "Bearer at-1" });
  });

  it("picks up a refreshed token", () => {
    setServers([sso]);
    setSessionBearer({ serverId: "sso", accessToken: "at-1" });
    const url = "https://music.example.com/rest/ping";
    expect(requestHeadersForUrl(url).Authorization).toBe("Bearer at-1");
    setSessionBearer({ serverId: "sso", accessToken: "at-2" });
    expect(requestHeadersForUrl(url).Authorization).toBe("Bearer at-2");
  });

  it("stays out of the user-configured header map and the widget mirror", () => {
    setServers([sso]);
    setSessionBearer({ serverId: "sso", accessToken: "at-1" });
    expect(customHeadersForUrl("https://music.example.com/x")).toBeUndefined();
    expect(customHeaderHostMap()).toEqual({});
    expect(configuredHeaderNames().has("authorization")).toBe(true);
  });

  it("lets a header the user configured win", () => {
    setServers([
      server({ id: "sso", headers: { Authorization: "Bearer static" } }),
    ]);
    setSessionBearer({ serverId: "sso", accessToken: "at-1" });
    expect(
      requestHeadersForUrl("https://music.example.com/x").Authorization,
    ).toBe("Bearer static");
  });
});
