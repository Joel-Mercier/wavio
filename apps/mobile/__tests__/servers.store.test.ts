import { getAuthScope, LOCAL_AUTH_SCOPE } from "@/config/authScope";
import { usePodcastPlayedBase } from "@/stores/podcastPlayed";
import {
  addServerFormSchema,
  editServerFormSchema,
  headerRecordToRows,
  headerRowsToRecord,
  serverFormSchema,
  serverUserSchema,
  useServersBase,
} from "@/stores/servers";
import { normalizeServerUrl } from "@/utils/serverUrl";

jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  return {
    storage: {
      set: (key: string, value: string) => {
        mem.set(key, value);
      },
      getString: (key: string) => {
        return mem.get(key) ?? null;
      },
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
    getNoBackupStorage: () => ({
      getAllKeys: () => [],
      remove: () => {},
    }),
  };
});

const reset = () => useServersBase.setState({ servers: [], users: [] }, false);

describe("servers store actions", () => {
  beforeEach(reset);

  it("addServer dedups by URL and returns existing", () => {
    const a = useServersBase.getState().addServer({
      name: "A",
      url: "https://x.example.com",
    });
    const b = useServersBase.getState().addServer({
      name: "B",
      url: "https://x.example.com",
    });
    expect(b.id).toBe(a.id);
    expect(useServersBase.getState().servers).toHaveLength(1);
  });

  it("first added server becomes current", () => {
    const a = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    expect(a.current).toBe(true);
    const b = useServersBase
      .getState()
      .addServer({ name: "B", url: "https://b.example.com" });
    expect(b.current).toBe(false);
  });

  it("setCurrentServer is exclusive", () => {
    const a = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    const b = useServersBase
      .getState()
      .addServer({ name: "B", url: "https://b.example.com" });
    useServersBase.getState().setCurrentServer(b.id);
    const servers = useServersBase.getState().servers;
    expect(servers.find((s) => s.id === a.id)?.current).toBe(false);
    expect(servers.find((s) => s.id === b.id)?.current).toBe(true);
  });

  it("addOrUpdateUser is idempotent on (serverId, username)", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u" });
    const users = useServersBase.getState().getUsersForServer(s.id);
    expect(users).toHaveLength(1);
    expect(users[0].username).toBe("u");
  });

  it("addOrUpdateUser stores a saved password and clears it when omitted", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u", password: "secret" });
    expect(useServersBase.getState().getUsersForServer(s.id)[0].password).toBe(
      "secret",
    );
    // Re-running without a password clears the previously saved one.
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u" });
    const users = useServersBase.getState().getUsersForServer(s.id);
    expect(users).toHaveLength(1);
    expect(users[0].password).toBeUndefined();
  });

  it("syncServerUsers preserves saved passwords for surviving users", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "keep", password: "pw" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "drop", password: "gone" });
    useServersBase.getState().syncServerUsers(s.id, ["keep", "new"]);
    const users = useServersBase.getState().getUsersForServer(s.id);
    expect(users.find((u) => u.username === "keep")?.password).toBe("pw");
    expect(users.find((u) => u.username === "new")?.password).toBeUndefined();
    expect(users.find((u) => u.username === "drop")).toBeUndefined();
  });

  it("remembers an API-key sign-in and forgets it on a password one", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    const { addOrUpdateUser } = useServersBase.getState();
    addOrUpdateUser({ serverId: s.id, username: "u", authMethod: "apiKey" });
    expect(useServersBase.getState().getUsersForServer(s.id)).toEqual([
      { serverId: s.id, username: "u", authMethod: "apiKey" },
    ]);
    addOrUpdateUser({ serverId: s.id, username: "u", password: "pw" });
    expect(useServersBase.getState().getUsersForServer(s.id)).toEqual([
      { serverId: s.id, username: "u", password: "pw" },
    ]);
  });

  it("syncServerUsers keeps how a surviving user signs in", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase.getState().addOrUpdateUser({
      serverId: s.id,
      username: "keep",
      password: "nds_key",
      authMethod: "apiKey",
    });
    useServersBase.getState().syncServerUsers(s.id, ["keep"]);
    expect(useServersBase.getState().getUsersForServer(s.id)).toEqual([
      {
        serverId: s.id,
        username: "keep",
        password: "nds_key",
        authMethod: "apiKey",
      },
    ]);
  });

  it("treats usernames differing in case as one user where the server does", () => {
    const s = useServersBase.getState().addServer({
      name: "N",
      url: "https://n.example.com",
      type: "navidrome",
    });
    const { addOrUpdateUser } = useServersBase.getState();
    addOrUpdateUser({ serverId: s.id, username: "joel", password: "old" });
    addOrUpdateUser({ serverId: s.id, username: "Joel", password: "new" });
    expect(useServersBase.getState().getUsersForServer(s.id)).toEqual([
      { serverId: s.id, username: "Joel", password: "new" },
    ]);
  });

  it("collapses spellings saved before case was folded", () => {
    const s = useServersBase.getState().addServer({
      name: "J",
      url: "https://j.example.com",
      type: "jellyfin",
    });
    useServersBase.setState((state) => ({
      users: [
        ...state.users,
        { serverId: s.id, username: "joel" },
        { serverId: s.id, username: "bob" },
        { serverId: s.id, username: "Joel" },
      ],
    }));
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "JOEL" });
    expect(
      useServersBase
        .getState()
        .getUsersForServer(s.id)
        .map((u) => u.username),
    ).toEqual(["JOEL", "bob"]);
  });

  it("keeps case-distinct users apart on a generic OpenSubsonic server", () => {
    const s = useServersBase.getState().addServer({
      name: "O",
      url: "https://o.example.com",
      type: "opensubsonic",
    });
    const { addOrUpdateUser } = useServersBase.getState();
    addOrUpdateUser({ serverId: s.id, username: "joel" });
    addOrUpdateUser({ serverId: s.id, username: "Joel" });
    expect(
      useServersBase
        .getState()
        .getUsersForServer(s.id)
        .map((u) => u.username),
    ).toEqual(["joel", "Joel"]);
  });

  it("syncServerUsers keeps the saved spelling and password across case", () => {
    const s = useServersBase.getState().addServer({
      name: "N",
      url: "https://n.example.com",
      type: "navidrome",
    });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "Joel", password: "pw" });
    useServersBase.getState().syncServerUsers(s.id, ["joel", "bench", "BENCH"]);
    expect(useServersBase.getState().getUsersForServer(s.id)).toEqual([
      { serverId: s.id, username: "Joel", password: "pw" },
      { serverId: s.id, username: "bench" },
    ]);
  });

  it("removeServer cascades to users", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u" });
    useServersBase.getState().removeServer(s.id);
    expect(useServersBase.getState().servers).toHaveLength(0);
    expect(useServersBase.getState().users).toHaveLength(0);
  });

  it("removeServer forgets every user's podcast played marks", () => {
    usePodcastPlayedBase.setState({ played: {} });
    const a = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    const b = useServersBase
      .getState()
      .addServer({ name: "B", url: "https://b.example.com" });
    const played = usePodcastPlayedBase.getState();
    played.markPlayed(getAuthScope(a.id, "u1"), "ep");
    // Signed in once but never saved to the users list.
    played.markPlayed(getAuthScope(a.id, "ghost"), "ep");
    played.markPlayed(getAuthScope(b.id, "u1"), "ep");
    played.markPlayed("taddy", "ep");
    useServersBase.getState().removeServer(a.id);
    expect(Object.keys(usePodcastPlayedBase.getState().played).sort()).toEqual(
      [getAuthScope(b.id, "u1"), "taddy"].sort(),
    );
  });

  it("removing the local library forgets its fixed scope's marks", () => {
    usePodcastPlayedBase.setState({ played: {} });
    const local = useServersBase
      .getState()
      .addServer({ name: "Local", url: "", type: "local" });
    usePodcastPlayedBase.getState().markPlayed(LOCAL_AUTH_SCOPE, "ep");
    usePodcastPlayedBase.getState().markPlayed("taddy", "ep");
    useServersBase.getState().removeServer(local.id);
    expect(Object.keys(usePodcastPlayedBase.getState().played)).toEqual([
      "taddy",
    ]);
  });

  it("removeUser only removes matching pair", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u1" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "u2" });
    useServersBase.getState().removeUser(s.id, "u1");
    const users = useServersBase.getState().getUsersForServer(s.id);
    expect(users.map((u) => u.username)).toEqual(["u2"]);
  });

  it("syncServerUsers replaces users for a server only", () => {
    const a = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    const b = useServersBase
      .getState()
      .addServer({ name: "B", url: "https://b.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: a.id, username: "old" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: b.id, username: "keep" });
    useServersBase.getState().syncServerUsers(a.id, ["x", "y", "y", " z "]);
    const aUsers = useServersBase
      .getState()
      .getUsersForServer(a.id)
      .map((u) => u.username);
    const bUsers = useServersBase
      .getState()
      .getUsersForServer(b.id)
      .map((u) => u.username);
    expect(aUsers).toEqual(["x", "y", "z"]);
    expect(bUsers).toEqual(["keep"]);
  });

  it("editServer preserves id and current", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase.getState().editServer(s.id, { name: "A2" });
    const updated = useServersBase.getState().getServerById(s.id);
    expect(updated?.name).toBe("A2");
    expect(updated?.url).toBe("https://a.example.com");
    expect(updated?.current).toBe(true);
  });

  it("addServer trims name and url", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "  A  ", url: "  https://a.example.com  " });
    expect(s.name).toBe("A");
    expect(s.url).toBe("https://a.example.com");
  });

  it("addServer caps the list at 24 entries", () => {
    for (let i = 0; i < 30; i++) {
      useServersBase
        .getState()
        .addServer({ name: `S${i}`, url: `https://s${i}.example.com` });
    }
    const servers = useServersBase.getState().servers;
    expect(servers).toHaveLength(24);
    // newest is at the head; oldest preserved entries are at the tail
    expect(servers[0].name).toBe("S29");
  });

  it("getServerByUrl finds by trimmed url", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    expect(
      useServersBase.getState().getServerByUrl("  https://a.example.com  ")?.id,
    ).toBe(s.id);
    expect(
      useServersBase.getState().getServerByUrl("https://nope.example.com"),
    ).toBeUndefined();
  });

  it("editServer trims url and is a no-op for unknown id", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .editServer(s.id, { url: "  https://a2.example.com  " });
    expect(useServersBase.getState().getServerById(s.id)?.url).toBe(
      "https://a2.example.com",
    );
    const before = useServersBase.getState().servers;
    useServersBase.getState().editServer("missing", { name: "X" });
    expect(useServersBase.getState().servers).toEqual(before);
  });

  it("removeServer does not promote a new current", () => {
    const a = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addServer({ name: "B", url: "https://b.example.com" });
    useServersBase.getState().removeServer(a.id);
    const servers = useServersBase.getState().servers;
    expect(servers.every((s) => !s.current)).toBe(true);
  });

  it("setCurrentServer with unknown id clears every current flag", () => {
    const a = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    expect(useServersBase.getState().getServerById(a.id)?.current).toBe(true);
    useServersBase.getState().setCurrentServer("missing");
    expect(useServersBase.getState().servers.every((s) => !s.current)).toBe(
      true,
    );
  });

  it("addOrUpdateUser trims username", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .addOrUpdateUser({ serverId: s.id, username: "  alice  " });
    const users = useServersBase.getState().getUsersForServer(s.id);
    expect(users).toEqual([{ serverId: s.id, username: "alice" }]);
  });

  it("syncServerUsers filters out empty/whitespace usernames", () => {
    const s = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    useServersBase
      .getState()
      .syncServerUsers(s.id, ["", "   ", "alice", "   "]);
    expect(
      useServersBase
        .getState()
        .getUsersForServer(s.id)
        .map((u) => u.username),
    ).toEqual(["alice"]);
  });
});

describe("fallbackUrl", () => {
  it("stores a trimmed fallbackUrl on create", () => {
    const s = useServersBase.getState().addServer({
      name: "Home",
      url: "http://192.168.1.10:4533",
      type: "navidrome",
      fallbackUrl: "  https://music.example.com  ",
    });
    expect(s.fallbackUrl).toBe("https://music.example.com");
  });

  it("omits a blank or bare-protocol fallbackUrl", () => {
    const a = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      fallbackUrl: "",
    });
    expect(a.fallbackUrl).toBeUndefined();
    const b = useServersBase.getState().addServer({
      name: "B",
      url: "https://b.example.com",
      fallbackUrl: "https://",
    });
    expect(b.fallbackUrl).toBeUndefined();
    // `smb://` is a *valid* URL to `z.url()`, so an emptied SMB fallback only
    // reads as absent because the blank check matches any scheme.
    const c = useServersBase.getState().addServer({
      name: "C",
      url: "smb://nas.local/Music",
      type: "smb",
      fallbackUrl: "smb://",
    });
    expect(c.fallbackUrl).toBeUndefined();
  });

  it("updates and clears fallbackUrl via editServer", () => {
    const s = useServersBase.getState().addServer({
      name: "Home",
      url: "http://192.168.1.10:4533",
      fallbackUrl: "https://music.example.com",
    });
    useServersBase
      .getState()
      .editServer(s.id, { fallbackUrl: "https://other.example.com" });
    expect(useServersBase.getState().getServerById(s.id)?.fallbackUrl).toBe(
      "https://other.example.com",
    );
    // Clearing the field must actually remove it, not leave the old value.
    useServersBase.getState().editServer(s.id, { fallbackUrl: "https://" });
    expect(
      useServersBase.getState().getServerById(s.id)?.fallbackUrl,
    ).toBeUndefined();
  });

  it("leaves fallbackUrl alone when the patch omits it", () => {
    const s = useServersBase.getState().addServer({
      name: "Home",
      url: "http://192.168.1.10:4533",
      fallbackUrl: "https://music.example.com",
    });
    useServersBase.getState().editServer(s.id, { name: "Renamed" });
    expect(useServersBase.getState().getServerById(s.id)?.fallbackUrl).toBe(
      "https://music.example.com",
    );
  });

  it("adds a fallbackUrl to an existing row matched by url", () => {
    // addServer dedupes on url, so logging in again with a fallback filled in
    // must update the saved server rather than silently drop it.
    const first = useServersBase
      .getState()
      .addServer({ name: "Home", url: "http://192.168.1.10:4533" });
    const second = useServersBase.getState().addServer({
      name: "Home",
      url: "http://192.168.1.10:4533",
      fallbackUrl: "https://music.example.com",
    });
    expect(second.id).toBe(first.id);
    expect(useServersBase.getState().getServerById(first.id)?.fallbackUrl).toBe(
      "https://music.example.com",
    );
  });
});

describe("plainPasswordAuth", () => {
  it("omits the flag entirely when it is off", () => {
    // A saved server that never saw the toggle must stay byte-identical to what
    // earlier versions wrote: the field is optional and absent means "negotiate".
    const s = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      plainPasswordAuth: false,
    });
    expect("plainPasswordAuth" in s).toBe(false);
  });

  it("stores the flag when it is on", () => {
    const s = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      plainPasswordAuth: true,
    });
    expect(s.plainPasswordAuth).toBe(true);
  });

  it("updates a saved server when re-logging in with the flag toggled", () => {
    const created = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      plainPasswordAuth: true,
    });
    const again = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      plainPasswordAuth: false,
    });
    expect(again.id).toBe(created.id);
    expect(again.plainPasswordAuth).toBe(false);
  });

  it("leaves the flag alone when the caller doesn't mention it", () => {
    const created = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      plainPasswordAuth: true,
    });
    useServersBase.getState().editServer(created.id, { name: "B" });
    expect(
      useServersBase.getState().getServerById(created.id)?.plainPasswordAuth,
    ).toBe(true);
  });

  it("toggles the flag via editServer", () => {
    const created = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
    });
    useServersBase
      .getState()
      .editServer(created.id, { plainPasswordAuth: true });
    expect(
      useServersBase.getState().getServerById(created.id)?.plainPasswordAuth,
    ).toBe(true);
  });
});

describe("custom headers", () => {
  beforeEach(reset);

  it("stores headers on create and omits an empty map", () => {
    const withHeaders = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      headers: { "CF-Access-Client-Id": "id" },
    });
    expect(withHeaders.headers).toEqual({ "CF-Access-Client-Id": "id" });
    const without = useServersBase.getState().addServer({
      name: "B",
      url: "https://b.example.com",
      headers: {},
    });
    expect(without.headers).toBeUndefined();
  });

  it("updates and clears headers via editServer", () => {
    const s = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      headers: { "X-Api-Key": "one" },
    });
    useServersBase
      .getState()
      .editServer(s.id, { headers: { "X-Api-Key": "two" } });
    expect(useServersBase.getState().getServerById(s.id)?.headers).toEqual({
      "X-Api-Key": "two",
    });
    // An empty map is how the edit form says "the user removed every row".
    useServersBase.getState().editServer(s.id, { headers: {} });
    expect(
      useServersBase.getState().getServerById(s.id)?.headers,
    ).toBeUndefined();
  });

  it("leaves headers alone when the patch omits them", () => {
    const s = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      headers: { "X-Api-Key": "one" },
    });
    useServersBase.getState().editServer(s.id, { name: "Renamed" });
    expect(useServersBase.getState().getServerById(s.id)?.headers).toEqual({
      "X-Api-Key": "one",
    });
  });

  it("adds headers to an existing row matched by url", () => {
    const first = useServersBase
      .getState()
      .addServer({ name: "Home", url: "https://a.example.com" });
    const second = useServersBase.getState().addServer({
      name: "Home",
      url: "https://a.example.com",
      headers: { "X-Api-Key": "one" },
    });
    expect(second.id).toBe(first.id);
    expect(useServersBase.getState().getServerById(first.id)?.headers).toEqual({
      "X-Api-Key": "one",
    });
  });

  it("round-trips rows through the form helpers", () => {
    expect(
      headerRowsToRecord([
        { key: " X-Api-Key ", value: " one " },
        { key: "", value: "ignored" },
      ]),
    ).toEqual({ "X-Api-Key": "one" });
    expect(headerRowsToRecord([{ key: "", value: "" }])).toBeUndefined();
    expect(headerRowsToRecord(undefined)).toBeUndefined();
    expect(headerRecordToRows({ "X-Api-Key": "one" })).toEqual([
      { key: "X-Api-Key", value: "one" },
    ]);
    expect(headerRecordToRows(undefined)).toEqual([]);
  });

  it("keeps the last of two rows sharing a name", () => {
    expect(
      headerRowsToRecord([
        { key: "X-Api-Key", value: "one" },
        { key: "X-Api-Key", value: "two" },
      ]),
    ).toEqual({ "X-Api-Key": "two" });
  });
});

describe("server schemas", () => {
  it("serverFormSchema accepts valid input and rejects bad url", () => {
    expect(
      serverFormSchema.safeParse({
        name: "A",
        url: "https://a.example.com",
        type: "navidrome",
      }).success,
    ).toBe(true);
    expect(
      serverFormSchema.safeParse({
        name: "A",
        url: "not-a-url",
        type: "navidrome",
      }).success,
    ).toBe(false);
    expect(
      serverFormSchema.safeParse({
        name: "   ",
        url: "https://a.example.com",
        type: "navidrome",
      }).success,
    ).toBe(false);
  });

  const addForm = (over: Record<string, unknown> = {}) => ({
    name: "A",
    url: "https://a.example.com",
    type: "navidrome",
    paths: [],
    libraryPath: "",
    mtlsAlias: "",
    fallbackUrl: "",
    headers: [],
    plainPasswordAuth: false,
    sso: false,
    oidcIssuer: "",
    oidcClientId: "",
    ...over,
  });

  it("validates a typed SSO issuer only while single sign-on is on", () => {
    const bad = { oidcIssuer: "auth.example.com" };
    expect(addServerFormSchema.safeParse(addForm(bad)).success).toBe(true);
    expect(
      addServerFormSchema.safeParse(addForm({ ...bad, sso: true })).success,
    ).toBe(false);
    expect(
      editServerFormSchema.safeParse(addForm({ ...bad, sso: true })).success,
    ).toBe(false);
    expect(
      addServerFormSchema.safeParse(
        addForm({ sso: true, oidcIssuer: "https://auth.example.com/realms/x" }),
      ).success,
    ).toBe(true);
  });

  it("accepts a blank fallbackUrl", () => {
    expect(addServerFormSchema.safeParse(addForm()).success).toBe(true);
  });

  it("treats a bare protocol as blank rather than an invalid url", () => {
    // UrlInputField always re-prepends the protocol, so a field the user typed
    // into and then cleared reads "https://" — non-empty, and not a valid URL.
    // Rejecting it would block submit on an optional field with no explanation.
    expect(
      addServerFormSchema.safeParse(addForm({ fallbackUrl: "https://" }))
        .success,
    ).toBe(true);
    expect(
      addServerFormSchema.safeParse(addForm({ fallbackUrl: "http://" }))
        .success,
    ).toBe(true);
  });

  it("accepts a valid fallbackUrl", () => {
    expect(
      addServerFormSchema.safeParse(
        addForm({ fallbackUrl: "https://music.example.com" }),
      ).success,
    ).toBe(true);
  });

  it("rejects a malformed fallbackUrl at its own field path", () => {
    const result = addServerFormSchema.safeParse(
      addForm({ fallbackUrl: "https://not a url" }),
    );
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["fallbackUrl"]);
  });

  it("ignores fallbackUrl for local libraries", () => {
    expect(
      addServerFormSchema.safeParse(
        addForm({ type: "local", name: "", url: "", fallbackUrl: "garbage" }),
      ).success,
    ).toBe(true);
  });

  it("editServerFormSchema validates fallbackUrl the same way", () => {
    expect(
      editServerFormSchema.safeParse(addForm({ fallbackUrl: "https://" }))
        .success,
    ).toBe(true);
    expect(
      editServerFormSchema.safeParse(addForm({ fallbackUrl: "nope" })).success,
    ).toBe(false);
  });

  it("accepts a trailing empty header row", () => {
    expect(
      addServerFormSchema.safeParse(
        addForm({ headers: [{ key: "", value: "" }] }),
      ).success,
    ).toBe(true);
  });

  it("rejects a header value carrying a CRLF", () => {
    expect(
      addServerFormSchema.safeParse(
        addForm({
          headers: [{ key: "CF-Access-Client-Id", value: "abc\r\nX-Evil: 1" }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a non-token header name and a reserved one", () => {
    expect(
      addServerFormSchema.safeParse(
        addForm({ headers: [{ key: "Bad Name", value: "x" }] }),
      ).success,
    ).toBe(false);
    expect(
      addServerFormSchema.safeParse(
        addForm({ headers: [{ key: "Content-Type", value: "text/plain" }] }),
      ).success,
    ).toBe(false);
  });

  it("rejects duplicate header names regardless of case", () => {
    expect(
      addServerFormSchema.safeParse(
        addForm({
          headers: [
            { key: "X-Api-Key", value: "a" },
            { key: "x-api-key", value: "b" },
          ],
        }),
      ).success,
    ).toBe(false);
  });

  it("editServerFormSchema validates headers the same way", () => {
    expect(
      editServerFormSchema.safeParse(
        addForm({ headers: [{ key: "X-Api-Key", value: "a" }] }),
      ).success,
    ).toBe(true);
    expect(
      editServerFormSchema.safeParse(
        addForm({ headers: [{ key: "Host", value: "a" }] }),
      ).success,
    ).toBe(false);
  });

  it("serverUserSchema requires non-empty fields", () => {
    expect(
      serverUserSchema.safeParse({ serverId: "abc", username: "alice" })
        .success,
    ).toBe(true);
    expect(
      serverUserSchema.safeParse({ serverId: "", username: "alice" }).success,
    ).toBe(false);
    expect(
      serverUserSchema.safeParse({ serverId: "abc", username: "   " }).success,
    ).toBe(false);
  });
});

describe("oidc server config", () => {
  beforeEach(reset);

  it("editServer sets, normalizes and clears single sign-on", () => {
    const created = useServersBase
      .getState()
      .addServer({ name: "A", url: "https://a.example.com" });
    const edit = (oidc: { issuer?: string; clientId?: string } | null) =>
      useServersBase.getState().editServer(created.id, { oidc });
    const current = () =>
      useServersBase.getState().getServerById(created.id)?.oidc;

    edit({ issuer: "  ", clientId: " custom " });
    expect(current()).toEqual({ clientId: "custom" });
    edit(null);
    expect(current()).toBeUndefined();
  });

  it("leaves single sign-on alone when an edit doesn't touch it", () => {
    const created = useServersBase.getState().addServer({
      name: "A",
      url: "https://a.example.com",
      oidc: {},
    });
    useServersBase.getState().editServer(created.id, { name: "B" });
    expect(useServersBase.getState().getServerById(created.id)?.oidc).toEqual(
      {},
    );
  });
});

describe("server url normalization (#277)", () => {
  beforeEach(reset);

  it("strips trailing slashes but keeps the base path", () => {
    expect(normalizeServerUrl(" http://music.example.com:4533/ ")).toBe(
      "http://music.example.com:4533",
    );
    expect(normalizeServerUrl("https://example.com/music//")).toBe(
      "https://example.com/music",
    );
    expect(normalizeServerUrl("smb://nas/Music/")).toBe("smb://nas/Music");
    expect(normalizeServerUrl("https://x.example.com")).toBe(
      "https://x.example.com",
    );
    expect(normalizeServerUrl("https://")).toBe("https://");
    expect(normalizeServerUrl("local")).toBe("local");
  });

  it("stores added and edited urls without a trailing slash", () => {
    const store = useServersBase.getState();
    const a = store.addServer({
      name: "A",
      url: "http://music.example.com:4533/",
      fallbackUrl: "https://music.example.com/",
    });
    expect(a.url).toBe("http://music.example.com:4533");
    expect(a.fallbackUrl).toBe("https://music.example.com");
    expect(
      store.addServer({ name: "A", url: "http://music.example.com:4533" }).id,
    ).toBe(a.id);
    store.editServer(a.id, { url: "http://10.0.0.2:4533/" });
    expect(store.getServerById(a.id)?.url).toBe("http://10.0.0.2:4533");
    expect(store.getServerByUrl("http://10.0.0.2:4533/")?.id).toBe(a.id);
  });

  it("migrates saved servers with a trailing slash", () => {
    const migrated = useServersBase.persist.getOptions().migrate?.(
      {
        servers: [
          {
            id: "s1",
            url: "http://music.example.com:4533/",
            fallbackUrl: "https://music.example.com/",
            type: "navidrome",
          },
        ],
        users: [],
      },
      2,
    ) as { servers: { url: string; fallbackUrl?: string }[] };
    expect(migrated.servers[0].url).toBe("http://music.example.com:4533");
    expect(migrated.servers[0].fallbackUrl).toBe("https://music.example.com");
  });

  it("leaves two rows that differ only by the slash as saved", () => {
    const migrated = useServersBase.persist.getOptions().migrate?.(
      {
        servers: [
          { id: "a", url: "http://x.example.com:4533", type: "navidrome" },
          { id: "b", url: "http://x.example.com:4533/", type: "navidrome" },
        ],
        users: [],
      },
      2,
    ) as { servers: { url: string }[] };
    expect(migrated.servers.map((s) => s.url)).toEqual([
      "http://x.example.com:4533",
      "http://x.example.com:4533/",
    ]);
  });
});
