jest.mock("@/config/storage", () => {
  const { createJSONStorage } = jest.requireActual("zustand/middleware");
  const make = () => ({
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  return {
    zustandStorage: make(),
    createDynamicScopedStorage: () => make(),
    createThrottledScopedJSONStorage: () => createJSONStorage(make),
  };
});
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => "scope" }));
jest.mock("@/stores/playlists", () => ({
  __esModule: true,
  default: { getState: () => ({}) },
}));
const mockUpdateTrack = jest.fn();
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => ({ queue: [], updateTrack: mockUpdateTrack }) },
}));
jest.mock("@/services/backend/mediaAnnotation", () => ({
  star: jest.fn(async () => ({})),
  unstar: jest.fn(async () => ({})),
  setRating: jest.fn(async () => ({})),
}));
jest.mock("@/services/network", () => ({ getIsEffectivelyOnline: () => true }));
jest.mock("@/services/lastFm/scrobbler", () => ({ enqueueLove: () => {} }));
jest.mock("@/services/offline/autoDownloadTrigger", () => ({
  requestAutoDownloadSync: () => {},
}));
jest.mock("@/services/reviewPrompt", () => ({ maybeRequestReview: () => {} }));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { setStarred, useSetRating } from "@/hooks/backend/useMediaAnnotation";
import { useWithLikedState } from "@/hooks/useWithLikedState";
import type { Child } from "@/services/openSubsonic/types";

jest.mock("@/hooks/backend/useLists", () => ({
  useStarred2: () => ({
    data: {
      starred2: { song: [{ id: "a", starred: "2026-01-01", userRating: 5 }] },
    },
  }),
}));

const song = (id: string) => ({ id, title: id, isDir: false }) as Child;
let queryClient: QueryClient;
let renderer: TestRenderer.ReactTestRenderer;
const render = (Probe: () => null) =>
  act(() => {
    renderer = TestRenderer.create(
      React.createElement(
        QueryClientProvider,
        { client: queryClient },
        React.createElement(Probe),
      ),
    );
  });
const allTracks = () =>
  queryClient.getQueryData<{ pages: { songs: { song: Child[] } }[] }>([
    "songs:infinite",
  ])?.pages[0].songs.song;

beforeEach(() => {
  queryClient = new QueryClient();
  queryClient.setQueryData(["songs:infinite"], {
    pages: [{ songs: { song: [song("a"), song("b")] } }],
  });
  queryClient.setQueryData(["starred2"], { starred2: { song: [] } });
});
afterEach(() => {
  act(() => renderer?.unmount());
  queryClient.clear();
});

it("shows a like made online in a list that is not refetched", async () => {
  await setStarred(queryClient, { id: "a" }, true);
  expect(allTracks()?.map(({ starred }) => !!starred)).toEqual([true, false]);
  expect(
    queryClient.getQueryData<{ starred2: { song: Child[] } }>(["starred2"])
      ?.starred2.song,
  ).toEqual([expect.objectContaining({ id: "a", title: "a" })]);
  await setStarred(queryClient, { id: "a" }, false);
  expect(allTracks()?.map(({ starred }) => !!starred)).toEqual([false, false]);
});

it("shows a rating made online there too, and in the queue", async () => {
  const probe = {} as { rate: ReturnType<typeof useSetRating> };
  render(() => {
    probe.rate = useSetRating();
    return null;
  });
  await act(async () => {
    await probe.rate.mutateAsync({ id: "a", rating: 4 });
  });
  expect(allTracks()?.map(({ userRating }) => userRating)).toEqual([
    4,
    undefined,
  ]);
  expect(mockUpdateTrack).toHaveBeenCalledWith("a", { userRating: 4 });
});

it("gives history rows their like and rating from the favorites", () => {
  const history = [song("a"), song("b")];
  let rows: Child[] = [];
  render(() => {
    rows = useWithLikedState(history);
    return null;
  });
  expect(rows[0]).toMatchObject({ starred: "2026-01-01", userRating: 5 });
  expect(rows[1]).toBe(history[1]);
});
