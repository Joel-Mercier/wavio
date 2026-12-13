// A decode nobody is waiting for any more is cancelled in native code rather
// than left to run to its deadline. Cancelling says nothing about the track, so
// it must never be cached as a failure, and a track wanted again mid-cancel
// must still end up decoded.

type Deferred = {
  resolve: (value: { peaks: number[]; durationMs: number }) => void;
  reject: (error: unknown) => void;
};

const mockDecodes: { requestId: string; deferred: Deferred }[] = [];
const mockCancelExtraction = jest.fn();
const mockWriteWaveform = jest.fn(async (..._args: unknown[]) => {});
const mockWriteWaveformFailure = jest.fn(async (..._args: unknown[]) => {});
const mockReportError = jest.fn();
const mockQueue: { id: string; duration: number }[] = [];

jest.mock("react-native", () => ({
  AppState: { currentState: "active", addEventListener: () => ({}) },
}));
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  subscribePlaybackState: () => () => {},
}));
jest.mock("@/modules/audio-waveform", () => ({
  isAudioWaveformAvailable: () => true,
  isPermanentWaveformError: () => false,
  isCancelledWaveformError: (e: { code?: string } | null) =>
    e?.code === "ERR_WAVEFORM_CANCELLED",
  extractPeaks: (
    _uri: string,
    _buckets: number,
    _max: number,
    requestId: string,
  ) =>
    new Promise((resolve, reject) => {
      mockDecodes.push({ requestId, deferred: { resolve, reject } });
    }),
  cancelExtraction: (requestId: string) => {
    mockCancelExtraction(requestId);
    const decode = mockDecodes.find((d) => d.requestId === requestId);
    decode?.deferred.reject({ code: "ERR_WAVEFORM_CANCELLED" });
  },
}));
jest.mock("@/services/errorReporting", () => ({
  reportError: (...args: unknown[]) => mockReportError(...args),
}));
jest.mock("@/services/waveform/cache", () => ({
  WAVEFORM_BUCKETS: 1024,
  readWaveform: async () => "pending",
  writeWaveform: (...args: unknown[]) => mockWriteWaveform(...args),
  writeWaveformFailure: (...args: unknown[]) =>
    mockWriteWaveformFailure(...args),
  pruneWaveforms: async () => {},
}));
jest.mock("@/services/waveform/source", () => ({
  analysisFingerprint: () => null,
  resolveAnalysisSource: async () => ({
    uri: "/cache/waveform/a.mp3",
    temporary: false,
    fingerprint: null,
  }),
  releaseAnalysisSource: () => {},
  clearAnalysisScratch: () => {},
}));
jest.mock("@/stores/app", () => ({
  useAppBase: {
    getState: () => ({ waveformSeekbarEnabled: true }),
    subscribe: () => () => {},
  },
}));
jest.mock("@/stores/auth", () => ({
  useAuthBase: { subscribe: () => () => {} },
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => ({ queue: mockQueue }) },
}));
jest.mock("@/utils/trackSource", () => ({ isSpokenWordTrack: () => false }));

import type { QueueTrack } from "@/stores/queue";

type Service = typeof import("@/services/waveform");

const track = (id: string) => ({ id, duration: 200 }) as unknown as QueueTrack;

async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

async function untilDecodeStarts(count: number) {
  for (let i = 0; i < 20 && mockDecodes.length < count; i++) {
    await flush();
    jest.advanceTimersByTime(2000);
  }
  expect(mockDecodes).toHaveLength(count);
}

describe("waveform decode cancellation", () => {
  let service: Service;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetModules();
    mockDecodes.length = 0;
    mockQueue.length = 0;
    mockQueue.push({ id: "a", duration: 200 }, { id: "b", duration: 200 });
    jest.clearAllMocks();
    service = require("@/services/waveform");
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("cancels the native decode once nothing shows the track", async () => {
    const release = service.requestWaveform(track("a"));
    await untilDecodeStarts(1);

    release();
    await flush();

    expect(mockCancelExtraction).toHaveBeenCalledWith(mockDecodes[0].requestId);
    expect(mockWriteWaveformFailure).not.toHaveBeenCalled();
    expect(mockReportError).not.toHaveBeenCalled();
    expect(service.getWaveformEntry("a").status).toBe("idle");
  });

  it("keeps a decode another subscriber still shows", async () => {
    const first = service.requestWaveform(track("a"));
    service.requestWaveform(track("a"));
    await untilDecodeStarts(1);

    first();
    await flush();

    expect(mockCancelExtraction).not.toHaveBeenCalled();
  });

  it("decodes again when the track is wanted back while cancelling", async () => {
    const release = service.requestWaveform(track("a"));
    await untilDecodeStarts(1);

    release();
    service.requestWaveform(track("a"));
    await untilDecodeStarts(2);

    mockDecodes[1].deferred.resolve({ peaks: [1, 2, 3], durationMs: 200_000 });
    await flush();

    expect(mockWriteWaveformFailure).not.toHaveBeenCalled();
    expect(service.getWaveformEntry("a").status).toBe("ready");
  });

  it("cancels the running decode when work is abandoned", async () => {
    service.requestWaveform(track("a"));
    await untilDecodeStarts(1);

    service.cancelWaveformWork();
    await flush();

    expect(mockCancelExtraction).toHaveBeenCalledWith(mockDecodes[0].requestId);
    expect(mockWriteWaveformFailure).not.toHaveBeenCalled();
  });

  it("still caches a timeout as a failure", async () => {
    service.requestWaveform(track("a"));
    await untilDecodeStarts(1);

    mockDecodes[0].deferred.reject({ code: "ERR_WAVEFORM_TIMEOUT" });
    await flush();

    expect(mockWriteWaveformFailure).toHaveBeenCalledWith("a", null, false);
    expect(service.getWaveformEntry("a").status).toBe("unavailable");
  });
});
