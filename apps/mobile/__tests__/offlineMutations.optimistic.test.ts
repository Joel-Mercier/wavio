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
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => ({ queue: [], updateTrack: () => {} }) },
}));

import { QueryClient } from "@tanstack/react-query";
import { applyOptimistic } from "@/services/offlineMutations/optimistic";
import useOffline from "@/stores/offline";

describe("liking a downloaded song offline", () => {
  it("adds it to the favorites even when no cached listing has it", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["starred2"], { starred2: { song: [] } });
    useOffline.setState({
      downloadedTracks: {
        a: {
          id: "a",
          title: "Alpha",
          duration: 1,
          path: "/doc/a.mp3",
          size: 1,
          downloadedAt: "2026-01-01T00:00:00.000Z",
        },
      },
    });

    applyOptimistic(queryClient, {
      type: "star",
      target: { kind: "song", id: "a" },
      starred: true,
    });

    const data = queryClient.getQueryData<{
      starred2: { song: { id: string; starred?: string }[] };
    }>(["starred2"]);
    expect(data?.starred2.song).toEqual([
      expect.objectContaining({ id: "a", starred: expect.any(String) }),
    ]);
    queryClient.clear();
  });
});
