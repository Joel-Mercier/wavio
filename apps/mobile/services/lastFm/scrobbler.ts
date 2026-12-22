import { queryClient } from "@/config/queryClient";
import {
  type BackgroundTimer,
  clearBackgroundTimer,
  setBackgroundTimeout,
} from "@/services/backgroundTimer";
import {
  isNetworkNoise,
  reportBreadcrumb,
  reportError,
} from "@/services/errorReporting";
import {
  loveTrack,
  MAX_SCROBBLES_PER_REQUEST,
  submitScrobbles,
  updateNowPlaying,
} from "@/services/lastFm/api";
import {
  isPermanentLastFmError,
  isSessionInvalid,
  lastFmErrorCode,
} from "@/services/lastFm/errors";
import {
  toNowPlayingParams,
  toQueuedScrobble,
  toScrobbleParams,
} from "@/services/lastFm/payload";
import type { LastFmParams } from "@/services/lastFm/signature";
import { getIsOnline, subscribeIsOnline } from "@/services/network";
import {
  canSubmitScrobbles,
  isHeldForWifi,
  subscribeUnmeteredArrival,
} from "@/services/scrobbling/network";
import {
  isLastFmConnected,
  isLastFmScrobblingEnabled,
  type QueuedLove,
  type QueuedScrobble,
  useLastFmBase,
} from "@/stores/lastFm";
import type { QueueTrack } from "@/stores/queue";

export {
  isSubmittableDuration,
  submissionThresholdSeconds,
} from "@/services/scrobbling/eligibility";

// Last.fm silently drops a scrobble whose timestamp is "too far in the past"
// (ignoredMessage code 3). The cutoff isn't in the docs, but ~14 days is the
// long-established figure, so anything older is discarded before it is sent
// rather than spending a request to be ignored. This has no ListenBrainz
// counterpart — that API accepts arbitrary backdating.
const MAX_SCROBBLE_AGE_SECONDS = 14 * 24 * 60 * 60;

// Only transient failures (service offline, rate limit, network) consume an
// attempt — a permanent error drops the batch immediately — so this cap has to
// outlast a real outage, not a blip. With the backoff below topping out at 30
// minutes it spans roughly two days of connected time. The store's own bounds
// are what keep the queues from growing forever.
export const MAX_ATTEMPTS = 100;
const BACKOFF_STEPS_MS = [30_000, 60_000, 120_000, 300_000, 900_000, 1_800_000];

let started = false;
let unsubscribeOnline: (() => void) | null = null;
let unsubscribeWifi: (() => void) | null = null;
let lastOnline = false;
let drainRequested = false;
let forcedDrainRequested = false;
let generation = 0;
let backoffTimer: BackgroundTimer | null = null;
let backoffLevel = 0;

const clearBackoffTimer = () => {
  if (backoffTimer) {
    clearBackgroundTimer(backoffTimer);
    backoffTimer = null;
  }
};

const scheduleBackoff = () => {
  if (backoffTimer) return;
  const delay =
    BACKOFF_STEPS_MS[Math.min(backoffLevel, BACKOFF_STEPS_MS.length - 1)];
  backoffLevel++;
  backoffTimer = setBackgroundTimeout(() => {
    backoffTimer = null;
    void drainLastFmQueue();
  }, delay);
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Records a finished play. Never submits inline: the queue is the single path to
 * Last.fm, so a play behaves identically whether the device is online or not,
 * and the timestamp is pinned to when the track actually started.
 */
export function enqueueScrobble(track: QueueTrack, startedAt: number): void {
  if (!isLastFmScrobblingEnabled()) return;
  const queued = toQueuedScrobble(track, Math.floor(startedAt / 1000));
  if (!queued) return;
  useLastFmBase.getState().enqueueScrobble(queued);
  void drainLastFmQueue();
}

/**
 * Tells Last.fm what is playing right now. Ephemeral by design — never queued,
 * because a "scrobbling now" that arrives after the song ended is worse than
 * nothing.
 */
export function submitNowPlaying(track: QueueTrack): void {
  if (!isLastFmScrobblingEnabled()) return;
  const { submitNowPlaying, submitOnWifiOnly } = useLastFmBase.getState();
  if (!submitNowPlaying) return;
  if (!canSubmitScrobbles(submitOnWifiOnly)) return;
  const queued = toQueuedScrobble(track, 0);
  if (!queued) return;
  void updateNowPlaying(toNowPlayingParams(queued)).catch((error) => {
    if (isNetworkNoise(error)) return;
    noteSessionInvalid(error);
    reportError(error, {
      area: "api",
      api: "lastfm",
      endpoint: "track.updateNowPlaying",
      status: lastFmErrorCode(error),
      // A revoked session is the user's to fix in settings, not a bug — the
      // screen surfaces it as an integration needing to be reconnected.
      unauthorizedIsExpected: true,
    });
  });
}

/**
 * Records a love/unlove. Queued like a scrobble so it survives being offline,
 * and gated on the opt-in toggle rather than on `scrobblingEnabled`: loving is a
 * write to the user's account that they asked for separately.
 */
export function enqueueLove(
  artist: string,
  track: string,
  loved: boolean,
): void {
  if (!isLastFmConnected()) return;
  if (!useLastFmBase.getState().syncLoves) return;
  const trimmedArtist = artist.trim();
  const trimmedTrack = track.trim();
  if (!trimmedArtist || !trimmedTrack) return;
  useLastFmBase
    .getState()
    .enqueueLove({ artist: trimmedArtist, track: trimmedTrack, loved });
  void drainLastFmQueue();
}

// A revoked session key can never be retried into working, so the store flips
// into its re-auth state and every submission gate closes until the user signs
// in again. The queues are deliberately left alone: those plays were earned, and
// they drain once a new session key arrives.
const noteSessionInvalid = (error: unknown) => {
  if (isSessionInvalid(error)) {
    useLastFmBase.getState().setSessionInvalid(true);
  }
};

/**
 * The loved-track reads are cached for fifteen minutes because loves move only
 * when someone taps a heart — but that tap is exactly what just happened, so the
 * settings screen has to be told rather than left showing a count from before
 * the love landed (which is also what greys out the import).
 */
const invalidateLovedTracks = () => {
  void queryClient.invalidateQueries({ queryKey: ["lastfm", "lovedTracks"] });
};

const reportSubmissionFailure = (
  error: unknown,
  endpoint: string,
  extra: Record<string, unknown>,
) => {
  reportError(error, {
    area: "api",
    api: "lastfm",
    endpoint,
    status: lastFmErrorCode(error),
    unauthorizedIsExpected: true,
    extra,
  });
};

/**
 * Drops queued scrobbles Last.fm would refuse on age alone, and returns whatever
 * is still submittable. Run at drain time rather than at enqueue time: a play
 * queued on a device that stayed offline for three weeks was perfectly valid
 * when it was recorded.
 */
const dropStaleScrobbles = (): QueuedScrobble[] => {
  const cutoff = nowSeconds() - MAX_SCROBBLE_AGE_SECONDS;
  const queue = useLastFmBase.getState().queue;
  const stale = queue.filter((item) => item.timestamp < cutoff);
  if (stale.length > 0) {
    useLastFmBase.getState().removeScrobbles(stale.map((item) => item.id));
  }
  return queue.filter((item) => item.timestamp >= cutoff);
};

const scrobbleBatchParams = (batch: QueuedScrobble[]): LastFmParams => {
  // A single scrobble may drop the `[i]` suffix entirely, and doing so keeps the
  // request (and its signature) closest to what the docs show.
  if (batch.length === 1) return toScrobbleParams(batch[0], null);
  return batch.reduce<LastFmParams>(
    (params, item, index) =>
      Object.assign(params, toScrobbleParams(item, index)),
    {},
  );
};

async function submitScrobbleBatch(batch: QueuedScrobble[]): Promise<void> {
  const outcome = await submitScrobbles(scrobbleBatchParams(batch));
  if (outcome.ignored > 0) {
    // Filtering is a `status: "ok"` outcome, not a failure: the artist or track
    // is on Last.fm's ignore list, the timestamp is out of range, or the daily
    // cap is hit. Nothing here is retryable, so the batch is still removed — a
    // breadcrumb rather than an error report, so that "my play never showed up"
    // is answerable from a later Sentry event without being noise on its own.
    reportBreadcrumb("lastfm", "scrobbles ignored", {
      ignored: outcome.ignored,
      accepted: outcome.accepted,
      batchSize: batch.length,
      codes: outcome.ignoredCodes,
    });
  }
}

async function drainScrobbles(
  gen: number,
  holdForWifi: boolean,
): Promise<boolean> {
  while (canSubmitScrobbles(holdForWifi)) {
    if (gen !== generation) return false;
    // Cached scrobbles must reach Last.fm before newer ones, so the queue is
    // always drained from the front.
    const batch = dropStaleScrobbles().slice(0, MAX_SCROBBLES_PER_REQUEST);
    if (batch.length === 0) return true;
    const ids = batch.map((item) => item.id);
    try {
      await submitScrobbleBatch(batch);
      if (gen !== generation) return false;
      useLastFmBase.getState().removeScrobbles(ids);
      backoffLevel = 0;
    } catch (error) {
      if (gen !== generation) return false;
      if (isNetworkNoise(error) || !getIsOnline()) return false;
      noteSessionInvalid(error);
      const permanent = isPermanentLastFmError(error);
      const exhausted = batch[0].retryCount + 1 >= MAX_ATTEMPTS;
      if (permanent || exhausted) {
        useLastFmBase.getState().removeScrobbles(ids);
        reportSubmissionFailure(error, "track.scrobble", {
          scrobbleCount: batch.length,
          permanent,
        });
      } else {
        useLastFmBase.getState().bumpScrobbleRetry(ids);
      }
      return false;
    }
  }
  return false;
}

async function drainLoves(gen: number, holdForWifi: boolean): Promise<boolean> {
  let accepted = false;
  while (canSubmitScrobbles(holdForWifi)) {
    if (gen !== generation) return false;
    // track.love has no batch form, so these go one at a time.
    const next: QueuedLove | undefined = useLastFmBase.getState().loveQueue[0];
    if (!next) {
      if (accepted) invalidateLovedTracks();
      return true;
    }
    try {
      await loveTrack(next.artist, next.track, next.loved);
      if (gen !== generation) return false;
      useLastFmBase.getState().removeLoves([next.id]);
      accepted = true;
      backoffLevel = 0;
    } catch (error) {
      if (gen !== generation) return false;
      if (isNetworkNoise(error) || !getIsOnline()) return false;
      noteSessionInvalid(error);
      const permanent = isPermanentLastFmError(error);
      const exhausted = next.retryCount + 1 >= MAX_ATTEMPTS;
      if (permanent || exhausted) {
        useLastFmBase.getState().removeLoves([next.id]);
        reportSubmissionFailure(error, "track.love", { permanent });
      } else {
        useLastFmBase.getState().bumpLoveRetry([next.id]);
      }
      if (accepted) invalidateLovedTracks();
      return false;
    }
  }
  if (accepted) invalidateLovedTracks();
  return false;
}

const holdsForWifi = (ignoreWifiOnly: boolean) =>
  !ignoreWifiOnly && useLastFmBase.getState().submitOnWifiOnly;

let activeDrain: Promise<void> | null = null;

export function drainLastFmQueue({
  ignoreWifiOnly = false,
}: {
  ignoreWifiOnly?: boolean;
} = {}): Promise<void> {
  if (activeDrain) {
    drainRequested = true;
    if (ignoreWifiOnly) forcedDrainRequested = true;
    return activeDrain;
  }
  activeDrain = runDrains(ignoreWifiOnly);
  return activeDrain;
}

// A drain requested mid-flight re-runs before the caller's promise settles, and
// regardless of the generation: it is usually the incoming scope's init() after
// a server switch (which bumps the generation), and dropping it would leave
// that scope's plays waiting for the next one.
async function runDrains(ignoreWifiOnly: boolean): Promise<void> {
  let next = ignoreWifiOnly;
  try {
    for (;;) {
      await drainPass(next);
      if (!drainRequested) return;
      next = forcedDrainRequested;
      drainRequested = false;
      forcedDrainRequested = false;
    }
  } finally {
    activeDrain = null;
  }
}

async function drainPass(ignoreWifiOnly: boolean): Promise<void> {
  // Gated on the connection alone, not on the scrobbling toggle: plays already
  // in the queue were earned while it was on, and turning it off must stop new
  // ones being recorded (see enqueueScrobble), not strand the pending ones. A
  // revoked session, though, means nothing can be accepted until the user signs
  // in again — so hold rather than burn attempts.
  if (!isLastFmConnected()) return;
  if (useLastFmBase.getState().sessionInvalid) return;
  const gen = generation;
  clearBackoffTimer();
  const scrobblesDrained = await drainScrobbles(
    gen,
    holdsForWifi(ignoreWifiOnly),
  );
  if (gen !== generation) return;
  // Loves only after the scrobbles: a stuck love must not block playback
  // history, which is the part a user notices missing.
  if (scrobblesDrained) await drainLoves(gen, holdsForWifi(ignoreWifiOnly));
  if (drainRequested || gen !== generation) return;
  if (isHeldForWifi(holdsForWifi(false))) return;
  const { queue, loveQueue } = useLastFmBase.getState();
  if (queue.length > 0 || loveQueue.length > 0) scheduleBackoff();
}

/**
 * Call once after the Last.fm store has hydrated for the active scope. Drains
 * whatever the last session left behind, then on every offline→online
 * transition.
 */
export function initLastFmScrobbler(): void {
  if (started) return;
  started = true;
  lastOnline = getIsOnline();
  unsubscribeOnline = subscribeIsOnline(() => {
    const online = getIsOnline();
    if (online && !lastOnline) void drainLastFmQueue();
    lastOnline = online;
  });
  unsubscribeWifi = subscribeUnmeteredArrival(() => {
    if (useLastFmBase.getState().submitOnWifiOnly) void drainLastFmQueue();
  });
  if (lastOnline) void drainLastFmQueue();
}

export function stopLastFmScrobbler(): void {
  unsubscribeOnline?.();
  unsubscribeOnline = null;
  unsubscribeWifi?.();
  unsubscribeWifi = null;
  clearBackoffTimer();
  backoffLevel = 0;
  generation++;
  drainRequested = false;
  forcedDrainRequested = false;
  started = false;
}

export function resetLastFmScrobbler(): void {
  stopLastFmScrobbler();
}
