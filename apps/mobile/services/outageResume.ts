// Picking playback back up after the server (or the device's network) went away
// mid-track.
//
// The engine buffers a bounded amount of audio. When the connection stays down
// longer than that, the source errors and the engine drops to an error state at
// position 0; nothing used to retry it, and pressing play re-prepared the same
// dead source from the start. This module holds the bookkeeping: where the
// track was, whether it was playing, and when it is still worth resuming on
// its own. The player wires it to the engine and to the connectivity events.

// A listener who walked away should not have music start by itself much later
// (a phone left in a bag overnight). Past this the position is still restored
// when the user presses play, but playback does not start on its own.
export const OUTAGE_AUTO_RESUME_MAX_MS = 10 * 60 * 1000;

type Interruption = {
  trackId: string;
  position: number;
  wasPlaying: boolean;
  at: number;
  // The app saw the connection go down while this failure was on record, so
  // the outage, not the file, is what broke the stream.
  sawOutage: boolean;
};

const listeners = new Set<() => void>();
const changed = () => {
  for (const cb of listeners) cb();
};

/** Fires when a recovery becomes pending, is consumed, or is dropped. */
export function subscribeOutageResume(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Milliseconds left in which this outage is still worth resuming on its own, or
 * null when nothing is waiting (no failed stream, it was paused, or too old).
 * The server-recovery poll stays on for a backgrounded app while this is set:
 * without it, a stopped engine reads as "nobody is listening" and the app
 * never notices the server coming back until it is opened again.
 */
export function autoResumeRemainingMs(now = Date.now()): number | null {
  if (!interruption?.wasPlaying) return null;
  const left = OUTAGE_AUTO_RESUME_MAX_MS - (now - interruption.at);
  return left > 0 ? left : null;
}

let lastPosition: { trackId: string; seconds: number } | null = null;
let interruption: Interruption | null = null;
// When the outage that is being recovered from began. A recovery attempt that
// fails again (a server that is up but still erroring, or flapping) records a
// new interruption; it keeps this start so the cap counts the whole outage and a
// flapping connection cannot retry forever. Cleared once the track plays again.
let outageStart: { trackId: string; at: number } | null = null;

/** Last position the engine reported while the track was playing without error. */
export function notePosition(trackId: string, seconds: number): void {
  if (!(seconds >= 0)) return;
  lastPosition = { trackId, seconds };
  // Playing again: whatever outage there was is over.
  if (outageStart?.trackId === trackId) outageStart = null;
}

/** A fresh load: where an earlier listen of the track stopped no longer applies. */
export function forgetPosition(): void {
  lastPosition = null;
}

export function lastKnownPosition(trackId: string): number | null {
  return lastPosition?.trackId === trackId ? lastPosition.seconds : null;
}

/** A streamed track just failed; remember how to pick it back up. */
export function noteInterruption(
  trackId: string,
  wasPlaying: boolean,
  {
    offline = false,
    now = Date.now(),
  }: { offline?: boolean; now?: number } = {},
): void {
  // The same failure reports repeatedly on some engines: keep the first one,
  // whose `wasPlaying` and timestamp describe the actual drop.
  if (interruption?.trackId === trackId) {
    if (offline) interruption.sawOutage = true;
    return;
  }
  interruption = {
    trackId,
    position: lastKnownPosition(trackId) ?? 0,
    wasPlaying,
    at: outageStart?.trackId === trackId ? outageStart.at : now,
    sawOutage: offline,
  };
  changed();
}

export function noteConnectionLost(): void {
  if (interruption) interruption.sawOutage = true;
}

export function interruptionSawOutage(trackId: string): boolean {
  return interruption?.trackId === trackId && interruption.sawOutage;
}

/**
 * The user paused while the failed stream was on record: they no longer want it
 * to start by itself (the position is still restored when they press play).
 */
export function notePauseIntent(trackId: string): void {
  if (interruption?.trackId !== trackId) return;
  interruption.wasPlaying = false;
  changed();
}

/** The user (or a new load) took over: nothing to resume any more. */
export function clearInterruption(): void {
  if (!interruption) return;
  interruption = null;
  changed();
}

export function hasInterruption(trackId: string): boolean {
  return interruption?.trackId === trackId;
}

/**
 * Position to restore when the user presses play on the failed track, or null
 * when the track did not fail. Does not consume the record: the reload that
 * follows clears it through `clearInterruption`.
 */
export function manualResumePosition(trackId: string): number | null {
  return interruption?.trackId === trackId ? interruption.position : null;
}

/**
 * The engine is playing `trackId` at `engineSeconds` while a failed stream is on
 * record. A play that came from outside the app (lock screen, headset, Android
 * Auto) goes straight to the engine, which re-prepares the dead source from 0:
 * returns the position to carry on from instead, or null when the engine is
 * where the track stopped (a retry that kept the position, or a healthy play).
 */
export function restartedPosition(
  trackId: string,
  engineSeconds: number,
): number | null {
  if (interruption?.trackId !== trackId) return null;
  return engineSeconds < interruption.position - RESTART_SLACK_S
    ? interruption.position
    : null;
}

// Playing within this many seconds of the recorded stop counts as "kept its place".
const RESTART_SLACK_S = 5;

/**
 * Called once connectivity is back. Returns what to reload, and consumes the
 * record so one outage triggers at most one automatic attempt (a stream that
 * fails again is then left for the user rather than looping).
 */
export function takeAutoResume(
  currentTrackId: string | null,
  now = Date.now(),
): { position: number; sawOutage: boolean } | null {
  const pending = interruption;
  if (!pending || pending.trackId !== currentTrackId) return null;
  if (!pending.wasPlaying) return null;
  if (now - pending.at > OUTAGE_AUTO_RESUME_MAX_MS) return null;
  interruption = null;
  outageStart = { trackId: pending.trackId, at: pending.at };
  changed();
  return { position: pending.position, sawOutage: pending.sawOutage };
}

export function resetOutageResumeForTests(): void {
  lastPosition = null;
  interruption = null;
  outageStart = null;
}
