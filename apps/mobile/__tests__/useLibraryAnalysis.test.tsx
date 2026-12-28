import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TestRenderer, { act } from "react-test-renderer";

let mockScope = "scope";
const mockRequest = jest.fn();

jest.mock("expo-router", () => {
  const { createContext, useContext } = require("react");
  const Focus = createContext(true);
  return { Focus, useIsFocused: () => useContext(Focus) };
});
jest.mock("@/config/storage", () => ({
  createDynamicScopedStorage: () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  }),
}));
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => mockScope }));
jest.mock("@/services/audioMuse", () => ({
  audioMuseRequest: (...args: unknown[]) => mockRequest(...args),
}));

import { useLibraryAnalysis } from "@/hooks/audioMuse/useLibraryAnalysis";
import { useAudioMuseBase } from "@/stores/audioMuse";

const { Focus } = jest.requireMock("expo-router");

const URL = "http://muse.local";
const httpError = (status: number) =>
  Object.assign(new Error(`HTTP ${status}`), {
    isAxiosError: true,
    response: { status },
  });
const networkError = () =>
  Object.assign(new Error("Network Error"), { isAxiosError: true });
const active = (id: string, type = "main_analysis") => ({
  task_id: id,
  task_type: type,
  progress: 40,
  details: { status_message: "Albums 2/5" },
});
const models = (count: number) => ({
  models: {
    musicnn: { enabled: true, local: { count } },
    clap: { enabled: true, local: { count } },
    "neural-fingerprint": { enabled: true, local: { count } },
  },
});

let routes: Record<string, unknown>;
const requests = (path: string) =>
  mockRequest.mock.calls.filter(([requested]) => requested === path).length;
const polls = () => requests("/api/active_tasks");

const onEnded = jest.fn();
let latest: ReturnType<typeof useLibraryAnalysis>;
let client: QueryClient;
let renderer: TestRenderer.ReactTestRenderer;

function Probe() {
  latest = useLibraryAnalysis({ onEnded });
  return null;
}

const tree = (focused: boolean[]) => (
  <QueryClientProvider client={client}>
    {focused.map((value, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: fixed list of screens
      <Focus.Provider key={index} value={value}>
        <Probe />
      </Focus.Provider>
    ))}
  </QueryClientProvider>
);
const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const mount = async (...focused: boolean[]) => {
  await act(async () => {
    renderer = TestRenderer.create(tree(focused.length ? focused : [true]));
  });
  await advance(0);
};
const setFocused = async (...focused: boolean[]) => {
  await act(async () => renderer.update(tree(focused)));
  await advance(0);
};
const store = () => useAudioMuseBase.getState();

beforeEach(() => {
  jest.useFakeTimers();
  mockScope = "scope";
  onEnded.mockReset();
  mockRequest.mockReset();
  routes = {
    "/api/active_tasks": {},
    "/api/version": { app_version: "v3.8.4" },
    "/api/models": models(138),
  };
  mockRequest.mockImplementation(async (path: string) => {
    const route = routes[path];
    const response = typeof route === "function" ? await route() : route;
    if (response instanceof Error) throw response;
    if (response === undefined) throw httpError(404);
    return response;
  });
  store().__reset();
  useAudioMuseBase.setState({
    serverUrl: URL,
    isConnected: true,
    analyzedTrackCount: 0,
    clapIndexedCount: 0,
    clapEnabled: true,
    lyricsEnabled: true,
    serverVersion: "v3.8.4",
  });
  client = new QueryClient();
});

afterEach(async () => {
  await act(async () => renderer.unmount());
  client.clear();
  jest.useRealTimers();
});

describe("polling", () => {
  it("stays quiet while nothing is running", async () => {
    await mount();
    await advance(60_000);

    expect(polls()).toBe(1);
    expect(latest.progress).toBeNull();
  });

  it("follows a running analysis only while the screen is in view", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount();
    expect(latest.progress).toMatchObject({ percent: 40 });
    expect(store().analysisTaskId).toBe("a");

    await advance(5000);
    expect(polls()).toBe(2);

    await setFocused(false);
    await advance(60_000);
    expect(polls()).toBe(2);

    await setFocused(true);
    expect(polls()).toBe(3);
  });

  it("stops, and says why, once the token is rejected", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount();
    routes["/api/active_tasks"] = httpError(401);
    await advance(5000);
    const afterRejection = polls();
    await advance(60_000);

    expect(polls()).toBe(afterRejection);
    expect(latest.pollError).toBe("unauthorized");
  });

  it("keeps trying an unreachable server", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount();
    routes["/api/active_tasks"] = networkError();
    await advance(20_000);
    expect(latest.pollError).toBe("unreachable");

    routes["/api/active_tasks"] = active("a");
    await advance(10_000);
    expect(latest.pollError).toBeNull();
  });
});

describe("the end of a scan", () => {
  it("is reported once and refreshes the counts", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount();
    routes["/api/active_tasks"] = {};
    routes["/api/status/a"] = { state: "SUCCESS" };
    await advance(5000);
    await advance(60_000);

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onEnded).toHaveBeenCalledWith("succeeded");
    expect(latest.progress).toBeNull();
    expect(store()).toMatchObject({
      analysisTaskId: null,
      analyzedTrackCount: 138,
      clapIndexedCount: 138,
    });
  });

  it("is reported once when the screen is open in several tabs", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount(true, false);
    routes["/api/active_tasks"] = {};
    routes["/api/status/a"] = { state: "SUCCESS" };
    await advance(5000);
    await advance(1000);

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(requests("/api/models")).toBe(1);
  });

  it("is picked up when it happened while the screen was closed", async () => {
    useAudioMuseBase.setState({ analysisTaskId: "a" });
    routes["/api/status/a"] = { state: "SUCCESS" };
    await mount();

    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(store().analyzedTrackCount).toBe(138);
  });

  it("refreshes the counts even if another scan is already running", async () => {
    useAudioMuseBase.setState({ analysisTaskId: "a" });
    routes["/api/active_tasks"] = active("b");
    await mount();

    expect(store()).toMatchObject({
      analysisTaskId: "b",
      analyzedTrackCount: 138,
    });
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("leaves the features alone when the counts can't be fetched", async () => {
    useAudioMuseBase.setState({
      analysisTaskId: "a",
      analyzedTrackCount: 90,
      clapIndexedCount: 90,
    });
    routes = { "/api/active_tasks": {}, "/api/status/a": { state: "SUCCESS" } };
    routes["/api/models"] = networkError();
    routes["/api/dashboard/summary"] = networkError();
    await mount();

    expect(onEnded).toHaveBeenCalledWith("succeeded");
    expect(store()).toMatchObject({
      clapEnabled: true,
      lyricsEnabled: true,
      serverVersion: "v3.8.4",
      analyzedTrackCount: 90,
      clapIndexedCount: 90,
    });
  });

  it("does not trust the zeroes of a snapshot that lags the scan", async () => {
    useAudioMuseBase.setState({ analysisTaskId: "a", serverVersion: null });
    routes = {
      "/api/active_tasks": {},
      "/api/status/a": { state: "SUCCESS" },
      "/api/dashboard/summary": {
        content: { total_songs: 0, clap_indexed: 0 },
      },
    };
    await mount();

    expect(store()).toMatchObject({
      analyzedTrackCount: null,
      clapIndexedCount: null,
    });
  });
});

describe("start", () => {
  it("shows the analysis at once and follows it", async () => {
    await mount();
    routes["/api/analysis/start"] = () => {
      routes["/api/active_tasks"] = active("a");
      return { task_id: "a" };
    };
    await act(async () => {
      await expect(latest.start()).resolves.toBe("started");
    });
    await advance(0);

    expect(latest.progress).toMatchObject({ taskId: "a", percent: 40 });
    expect(store().analysisTaskId).toBe("a");
  });

  it("follows the scan already running when the server is busy", async () => {
    await mount();
    routes["/api/analysis/start"] = httpError(409);
    routes["/api/active_tasks"] = active("other");
    await act(async () => {
      await expect(latest.start()).resolves.toBe("busy");
    });
    await advance(0);

    expect(latest.progress).toMatchObject({ taskId: "other" });
  });

  it("finds a scan that was queued although the request timed out", async () => {
    await mount();
    routes["/api/analysis/start"] = networkError();
    routes["/api/active_tasks"] = active("a");
    await act(async () => {
      await expect(latest.start()).rejects.toThrow("Network Error");
    });
    await advance(0);

    expect(latest.progress).toMatchObject({ taskId: "a" });
  });

  it.each([
    ["the connection was removed", () => store().clearConfig()],
    [
      "the account was switched",
      () => {
        mockScope = "other";
      },
    ],
  ])("doesn't record the task once %s", async (_label, change) => {
    await mount();
    let answer: (value: unknown) => void = () => {};
    routes["/api/analysis/start"] = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await act(async () => {
      const pending = latest.start();
      change();
      answer({ task_id: "a" });
      await pending;
    });

    expect(store().analysisTaskId).toBeNull();
  });
});

describe("cancel", () => {
  it("stops the scan without also reporting it as ended", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount();
    routes["/api/cancel/a"] = () => {
      routes["/api/active_tasks"] = {};
      routes["/api/status/a"] = { state: "REVOKED" };
      return {};
    };
    await act(async () => {
      await expect(latest.cancel()).resolves.toBe(true);
    });
    await advance(0);

    expect(latest.progress).toBeNull();
    expect(store().analysisTaskId).toBeNull();
    expect(onEnded).not.toHaveBeenCalled();
  });

  // Cancelling wipes whatever AudioMuse runs, not just the task it names.
  it("leaves other tasks alone when the scan is already over", async () => {
    routes["/api/active_tasks"] = active("a");
    await mount();
    routes["/api/active_tasks"] = active("c", "main_clustering");
    routes["/api/status/a"] = { state: "SUCCESS" };
    routes["/api/cancel/a"] = {};
    await act(async () => {
      await latest.cancel();
    });
    await advance(0);

    expect(requests("/api/cancel/a")).toBe(0);
    expect(onEnded).toHaveBeenCalledWith("succeeded");
  });
});

it("forgets the followed task when the AudioMuse server changes", async () => {
  await mount();
  store().setConfig({ serverUrl: URL, apiToken: "new" });
  store().setAnalysisTaskId("a");
  store().setConfig({ serverUrl: URL, apiToken: "newer" });
  expect(store().analysisTaskId).toBe("a");

  store().setConfig({ serverUrl: "http://other.local", apiToken: "T" });
  expect(store().analysisTaskId).toBeNull();
});
