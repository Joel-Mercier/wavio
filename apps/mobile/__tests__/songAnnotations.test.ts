import { QueryClient } from "@tanstack/react-query";
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useLiveSong } from "@/hooks/useLiveSong";
import type { Child } from "@/services/openSubsonic/types";
import { annotateSong } from "@/services/songAnnotations";

const song = (id: string, extra: object = {}) =>
  ({ id, title: `Song ${id}`, isDir: false, ...extra }) as Child;
const liked = "2026-01-01T00:00:00.000Z" as unknown as Date;

let queryClient: QueryClient;
beforeEach(() => {
  queryClient = new QueryClient();
});
afterEach(() => queryClient.clear());

describe("annotateSong", () => {
  it.each([
    [
      "songs:infinite",
      { pages: [{ songs: { song: [song("a"), song("b")] } }] },
    ],
    ["artistSongs:infinite", { pages: [{ songs: [song("b"), song("a")] }] }],
    ["mix", { tracks: [song("a")], featuredArtists: ["X"] }],
    ["topSongs", [song("a")]],
    ["song", { song: song("a") }],
    ["musicDirectory", { directory: { id: "d", child: [song("a")] } }],
    ["album", { album: { id: "x", title: "X", song: [song("a")] } }],
  ])("reaches the songs of a %s query", (key, data) => {
    queryClient.setQueryData([key, "p"], data);
    annotateSong(queryClient, "a", { starred: liked });
    const text = JSON.stringify(queryClient.getQueryData([key, "p"]));
    expect(text).toContain(JSON.stringify(song("a", { starred: liked })));
    expect(text.match(/starred/g)).toHaveLength(1);
  });

  it("reaches tracks matched for a ListenBrainz playlist", () => {
    const external = { key: "k", title: "Song a", artist: "X" };
    queryClient.setQueryData(
      ["listenbrainz", "resolve", "m", null],
      [{ state: "matched", external, track: song("a"), confidence: 1 }],
    );
    annotateSong(queryClient, "a", { userRating: 4 });
    expect(
      queryClient.getQueryData(["listenbrainz", "resolve", "m", null]),
    ).toEqual([
      {
        state: "matched",
        external,
        track: song("a", { userRating: 4 }),
        confidence: 1,
      },
    ]);
  });

  it("keeps untouched rows and queries by reference", () => {
    const rows = [song("a"), song("b")];
    const other = { tracks: [song("b")] };
    queryClient.setQueryData(["topSongs", "x"], rows);
    queryClient.setQueryData(["mix", "y"], other);
    annotateSong(queryClient, "a", { starred: liked });
    expect(queryClient.getQueryData<Child[]>(["topSongs", "x"])?.[1]).toBe(
      rows[1],
    );
    expect(queryClient.getQueryData(["mix", "y"])).toBe(other);
  });

  it("does not make a stale or invalidated list look fresh", async () => {
    queryClient.setQueryData(["topSongs"], [song("a")], { updatedAt: 1000 });
    await queryClient.invalidateQueries({ queryKey: ["topSongs"] });
    annotateSong(queryClient, "a", { starred: liked });
    expect(queryClient.getQueryState(["topSongs"])).toMatchObject({
      data: [song("a", { starred: liked })],
      dataUpdatedAt: 1000,
      isInvalidated: true,
    });
  });
});

describe("useLiveSong", () => {
  it("follows likes and ratings of the song it holds, and only that one", () => {
    const probe = {} as { live: ReturnType<typeof useLiveSong> };
    function Probe() {
      probe.live = useLiveSong();
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(React.createElement(Probe));
    });
    act(() => probe.live[1](song("a")));
    act(() => annotateSong(queryClient, "b", { starred: liked }));
    expect(probe.live[0]).toEqual(song("a"));
    act(() => annotateSong(queryClient, "a", { starred: liked }));
    act(() => annotateSong(queryClient, "a", { userRating: 3 }));
    expect(probe.live[0]).toEqual(song("a", { starred: liked, userRating: 3 }));
    act(() => annotateSong(queryClient, "a", { starred: undefined }));
    expect(probe.live[0]?.starred).toBeUndefined();
    act(() => renderer.unmount());
  });
});
