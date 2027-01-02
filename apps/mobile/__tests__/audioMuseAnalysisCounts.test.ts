const mockRequest = jest.fn();

jest.mock("@/config/storage", () => ({
  createDynamicScopedStorage: () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  }),
}));
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => "scope" }));
jest.mock("@/services/audioMuse", () => ({
  audioMuseRequest: (...args: unknown[]) => mockRequest(...args),
}));

import { refreshAnalysisCounts } from "@/services/audioMuse/analysisCounts";
import { useAudioMuseBase } from "@/stores/audioMuse";

const store = () => useAudioMuseBase.getState();
const respond = (models: unknown, summary: unknown = {}) =>
  mockRequest.mockImplementation(async (path: string) =>
    path === "/api/models" ? models : summary,
  );
const coverage = (count: number | null) => ({
  models: { musicnn: { local: { count }, global: { count: 5000 } } },
});

beforeEach(() => {
  mockRequest.mockReset();
  store().__reset();
  useAudioMuseBase.setState({
    serverUrl: "http://muse.local",
    isConnected: true,
  });
});

it("follows the selected media server, including down to a real zero", async () => {
  useAudioMuseBase.setState({ analyzedTrackCount: 5000 });
  respond(coverage(0));
  await refreshAnalysisCounts();

  expect(store().analyzedTrackCount).toBe(0);
});

it("falls back to the snapshot of a server without model counts", async () => {
  useAudioMuseBase.setState({ analyzedTrackCount: 0 });
  respond(null, { content: { total_songs: 96, clap_indexed: 90 } });
  await refreshAnalysisCounts();

  expect(store()).toMatchObject({
    analyzedTrackCount: 96,
    clapIndexedCount: 90,
  });
});

it("drops an answer about a media server that is no longer selected", async () => {
  respond(coverage(138));
  const pending = refreshAnalysisCounts();
  store().setServerId("other");
  await pending;

  expect(store().analyzedTrackCount).toBeNull();
});
