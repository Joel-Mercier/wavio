import {
  feedKey,
  formatTimestamp,
  latestListeningActions,
  parseTimestamp,
  readUpdateUrls,
} from "@/services/gpodderSync/protocol";

describe("gPodder timestamps", () => {
  it("formats UTC with no zone designator, as AntennaPod does", () => {
    expect(formatTimestamp(Date.UTC(2026, 11, 7, 9, 5, 3, 999))).toBe(
      "2026-12-07T09:05:03",
    );
  });

  it("reads a zone-less timestamp as UTC", () => {
    expect(parseTimestamp("2026-12-07T09:05:03")).toBe(
      Date.UTC(2026, 11, 7, 9, 5, 3),
    );
  });

  it("honours an explicit zone", () => {
    expect(parseTimestamp("2026-12-07T10:05:03+01:00")).toBe(
      Date.UTC(2026, 11, 7, 9, 5, 3),
    );
    expect(parseTimestamp("2026-12-07T09:05:03Z")).toBe(
      Date.UTC(2026, 11, 7, 9, 5, 3),
    );
  });

  it("returns null for anything unparseable", () => {
    expect(parseTimestamp(undefined)).toBeNull();
    expect(parseTimestamp("")).toBeNull();
    expect(parseTimestamp("yesterday")).toBeNull();
  });
});

describe("feedKey", () => {
  it("ignores the scheme, the host's case and a trailing slash", () => {
    expect(feedKey("http://Example.com/feed/")).toBe(
      feedKey("https://example.com/feed"),
    );
  });

  it("keeps the path's case and the query", () => {
    expect(feedKey("https://example.com/Feed?x=1")).not.toBe(
      feedKey("https://example.com/feed?x=1"),
    );
  });
});

describe("latestListeningActions", () => {
  const base = {
    podcast: "https://example.com/feed",
    episode: "https://cdn.example.com/1.mp3",
  };

  it("keeps the newest play or new per episode, oldest first", () => {
    const actions = latestListeningActions([
      {
        ...base,
        action: "play",
        timestamp: "2026-01-01T00:00:10",
        position: 10,
      },
      {
        ...base,
        action: "PLAY",
        timestamp: "2026-01-01T00:00:30",
        position: 30,
      },
      {
        ...base,
        action: "play",
        timestamp: "2026-01-01T00:00:20",
        position: 20,
      },
      {
        podcast: base.podcast,
        episode: "https://cdn.example.com/2.mp3",
        action: "new",
        timestamp: "2026-01-01T00:00:05",
      },
    ]);
    expect(actions.map((a) => [a.episode, a.action, a.position])).toEqual([
      ["https://cdn.example.com/2.mp3", "new", undefined],
      ["https://cdn.example.com/1.mp3", "play", 30],
    ]);
  });

  it("drops download and delete actions and invalid entries", () => {
    expect(
      latestListeningActions([
        { ...base, action: "download" },
        { ...base, action: "delete" },
        { ...base, episode: "", action: "play" },
        { ...base, action: "flattr" },
      ]),
    ).toEqual([]);
  });

  it("treats a guid as the episode's identity, ignoring placeholder guids", () => {
    const actions = latestListeningActions([
      {
        ...base,
        guid: "g-1",
        action: "play",
        timestamp: "2026-01-01T00:00:10",
        position: 10,
      },
      {
        ...base,
        episode: "https://mirror.example.com/1.mp3",
        guid: "g-1",
        action: "play",
        timestamp: "2026-01-01T00:00:20",
        position: 20,
      },
      { ...base, guid: "null", action: "play", position: 5 },
    ]);
    expect(actions).toHaveLength(2);
    expect(actions.find((a) => a.guid === "g-1")?.position).toBe(20);
    expect(actions.find((a) => !a.guid)?.position).toBe(5);
  });

  it("reads string-typed numbers", () => {
    const [action] = latestListeningActions([
      { ...base, action: "play", position: "42" as unknown as number },
    ]);
    expect(action.position).toBe(42);
  });
});

describe("readUpdateUrls", () => {
  it("keeps only real rewrites to an http URL", () => {
    expect(
      readUpdateUrls([
        ["http://a/feed ", "http://a/feed"],
        ["http://b/feed", "http://b/feed"],
        ["http://c/feed", ""],
        "garbage",
      ]),
    ).toEqual([["http://a/feed ", "http://a/feed"]]);
  });
});
