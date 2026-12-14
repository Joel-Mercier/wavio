// The quality line follows what the engine loaded, not the queue entry or download record.
jest.mock("@/services/backend/streaming", () => ({
  trackTranscodeInfo: () => ({
    active: true,
    fromLabel: "FLAC · 900 kbps",
    toLabel: "MP3 · 192 kbps",
  }),
}));

import type { OfflineTrack } from "@/stores/offline";
import type { QueueTrack } from "@/stores/queue";
import { playingQuality } from "@/utils/playingQuality";

// The queue entry of a downloaded track describes the saved file.
const track = {
  id: "t1",
  title: "t1",
  suffix: "opus",
  bitRate: 115,
  duration: 200,
} as unknown as QueueTrack;

const download = {
  id: "t1",
  path: "/data/t1.opus",
  size: (115 * 1000 * 200) / 8,
  fileSuffix: "opus",
  sourceSuffix: "flac",
  sourceBitRate: 409,
} as OfflineTrack;

const base = { track, downloaded: download, cacheEntry: null, isRemote: true };
const loaded = (kind: "stream" | "disk", transcoded = false) => ({
  trackId: "t1",
  kind,
  transcoded,
  overDownload: kind === "stream",
});

describe("playingQuality", () => {
  it("streamed raw: the original, no arrow", () => {
    const q = playingQuality({ ...base, loaded: loaded("stream") });
    expect(q.label).toBe("FLAC · 409 kbps");
    expect(q.transcode.active).toBe(false);
    expect(q.transcode.comparable).toBe(true);
  });

  it("streamed with a server transcode: the transcode target", () => {
    const q = playingQuality({ ...base, loaded: loaded("stream", true) });
    expect(q.label).toBe("FLAC · 409 kbps");
    expect(q.transcode).toMatchObject({
      active: true,
      fromLabel: "FLAC · 900 kbps",
      toLabel: "MP3 · 192 kbps",
    });
  });

  it("the download: the download's codec", () => {
    const q = playingQuality({ ...base, loaded: loaded("disk") });
    expect(q.transcode.active).toBe(true);
    expect(q.transcode.fromLabel).toMatch(/FLAC/);
    expect(q.transcode.toLabel).toMatch(/OPUS/);
  });

  it("the download after a stream failure reads as the download", () => {
    // The player reloads the file and records it as the loaded source.
    const q = playingQuality({ ...base, loaded: loaded("disk") });
    expect(q.transcode.toLabel).toMatch(/OPUS/);
  });

  it("another track's loaded source does not apply", () => {
    const q = playingQuality({
      ...base,
      loaded: {
        trackId: "other",
        kind: "stream",
        transcoded: false,
        overDownload: true,
      },
    });
    expect(q.transcode.toLabel).toMatch(/OPUS/);
  });

  it("a local library never shows a transcode", () => {
    const q = playingQuality({
      ...base,
      loaded: loaded("stream"),
      isRemote: false,
    });
    expect(q.transcode.active).toBe(false);
  });
});
