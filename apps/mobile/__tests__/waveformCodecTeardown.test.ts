import fs from "node:fs";
import path from "node:path";

// Source guard for modules/audio-waveform. The decoder's callbacks read buffers
// that belong to the codec, so the codec must never be stopped or released
// while one is mid-read: that crashed the app (SIGSEGV on the
// `wavio-waveform-codec` thread) when a cancel or deadline landed during a drain.
// The behavioural test is the JVM DecodeSessionTest (run with
// `./gradlew :audio-waveform:testDebugUnitTest` in apps/mobile/android); this
// guard runs in jest/CI and fails if teardown is routed around it.

const dir = path.join(
  __dirname,
  "..",
  "modules",
  "audio-waveform",
  "android",
  "src",
  "main",
  "java",
  "expo",
  "modules",
  "audiowaveform",
);
const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8");

describe("waveform codec teardown", () => {
  it("only DecodeSession.stopAndRelease stops or releases the codec", () => {
    const extractor = read("PeakExtractor.kt");
    expect(extractor).not.toMatch(/codec\.(stop|release)\(\)/);
    expect(extractor).toMatch(/session\.stopAndRelease\(codec\)/);
  });

  it("holds the session lock in every callback and in teardown", () => {
    const session = read("DecodeSession.kt");
    // Input callback, output drain and teardown: renaming a helper must not break this.
    expect(
      session.match(/synchronized\(lock\)/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(3);
    // stop/release come after the lock is taken, in that order.
    const body = session.slice(session.indexOf("fun stopAndRelease"));
    expect(body.indexOf("closed = true")).toBeGreaterThan(-1);
    expect(body.indexOf("closed = true")).toBeLessThan(
      body.indexOf("codec.stop()"),
    );
    expect(body.indexOf("codec.stop()")).toBeLessThan(
      body.indexOf("codec.release()"),
    );
  });
});
