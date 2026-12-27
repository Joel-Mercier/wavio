import { Directory, File, Paths } from "expo-file-system";
import { deleteAsync } from "expo-file-system/legacy";
import { flushPendingScopedWrites } from "@/config/storage";
import { offlineFileInfo } from "@/services/backend/streaming";
import {
  type BackgroundTimer,
  backgroundSleep,
  clearBackgroundTimer,
  setBackgroundTimeout,
} from "@/services/backgroundTimer";
import { isTlsTrustFailure, reportError } from "@/services/errorReporting";
import {
  getConnectionType,
  getIsEffectivelyOnline,
  subscribeConnectionType,
  subscribeEffectiveOnline,
} from "@/services/network";
import {
  artworkCacheService,
  cacheArtworkForTracks,
} from "@/services/offline/artworkCacheService";
import {
  autoDownloadKey,
  outranks,
  wantedLikedSongIds,
} from "@/services/offline/autoDownloadPlan";
import { trackIdsReferencedByCollections } from "@/services/offline/collections";
import {
  externalRootUri,
  forgetCachedDirectory,
  internalArtworkDirectory,
  internalScopedDirectory,
  isExternalDownloadLocation,
  pruneEmptyAlbumFolders,
  resolveTargetDirectory,
} from "@/services/offline/downloadDestination";
import { albumSegments, exportFileName } from "@/services/offline/fileNaming";
import { reconcileDownloads } from "@/services/offline/missingDownloads";
import { serverTags, withServerTags } from "@/services/offline/serverTags";
import { ensureFreshAccessToken } from "@/services/oidc/session";
import { requestHeadersForUrl } from "@/services/serverHeaders";
import { useAppBase } from "@/stores/app";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import { useLibrarySyncBase } from "@/stores/librarySync";
import useOffline, {
  type AutoDownloadOverride,
  type DownloadProgress,
  type OfflineSource,
  type OfflineTrack,
  type QueuedTrack,
} from "@/stores/offline";
import { isUnmeteredConnection } from "@/utils/connectionType";
import { logError } from "@/utils/log";
import type { Child } from "../openSubsonic/types";

// Bulk deletions loop over every downloaded track and delete files
// synchronously. On a large library that blocks the JS thread for seconds with
// no feedback, so callers get an optional progress callback and the loops yield
// to the event loop every DELETE_CHUNK tracks — letting a spinner/progress bar
// render while the work drains.
export type DeleteProgress = (done: number, total: number) => void;
export const DELETE_CHUNK = 25;
export const yieldToEventLoop = () => backgroundSleep(0);
// Removals drop the tracks from the store and persist that before deleting any
// file. The store is only written to disk every couple of seconds, so deleting
// first let a kill in that window keep entries whose files were gone: tracks
// the UI called downloaded that failed to play, even online. The other order
// can only strand a file with no entry, which "clear all" reclaims.
const REMOVE_CHUNK = 100;

// The synchronous File API does its I/O on the JS thread, which was most of a
// large removal's cost (issue #205); the legacy call runs on a native thread.
// Falls back to the sync path for anything the legacy module can't parse.
async function deleteDownloadedFile(path: string): Promise<void> {
  try {
    await deleteAsync(path, { idempotent: true });
  } catch {
    const file = new File(path);
    if (file.exists) file.delete();
  }
}

const MAX_CONCURRENT_DOWNLOADS = 3;

// Finished downloads are committed to the store together at most this often:
// each write copies the whole downloaded map, so one write per track made a
// large drain JS-bound (issue #205).
const LANDED_COMMIT_MS = 250;

// A track is retried this many times before being given up on. Connectivity
// state can't classify a failure on its own: NetInfo holds an OFFLINE_GRACE_MS
// window before committing to "offline", and downloads fail *instantly* with no
// network, so a drop produces a burst of failures while the app still believes
// it's online. Retrying rather than dequeuing means that window costs attempts,
// not tracks.
const MAX_TRACK_ATTEMPTS = 3;

// Consecutive failures (across any tracks) that trip the circuit breaker. The
// cascade itself is the signal something environmental is wrong: each failure
// re-enters processQueue, so without this the whole queue burns down at network
// speed. Draining stops and resumes on backoff or a connectivity recovery.
const FAILURE_CIRCUIT_BREAK = 3;

const QUEUE_RETRY_BACKOFF_STEPS_MS = [5_000, 15_000, 60_000, 300_000];

// Navidrome 0.62+ can cap concurrent transcodes (Transcoding.MaxConcurrent /
// MaxConcurrentPerUser) and answers the excess with 429 and `Retry-After: 5`.
// The native downloader doesn't surface the header, so its value is assumed. A
// 429 lowers the concurrency to what the server was serving, and each quiet
// THROTTLE_RECOVERY_MS raises it back by one.
const THROTTLE_RETRY_MS = 5_000;
const THROTTLE_RECOVERY_MS = 60_000;

// How long the queue stays parked after the device reports no free space.
// Without it, a full disk fails every remaining track in seconds and the whole
// queue lands in "failed" — a state the user can only recover by re-queuing
// everything. Parking instead keeps the queue intact so it drains on its own
// once space is freed.
const STORAGE_FULL_PAUSE_MS = 30 * 60 * 1000;

// How long the queue stays parked after a download fails the TLS handshake.
// Same reasoning as the storage park, and the same stakes: every track comes
// from the host whose certificate was rejected, so retrying dumps the whole
// queue into "failed" for the user to re-queue by hand. The real fix (trusting
// the certificate again) re-enters through login, whose scope change calls
// resume() and lifts the park — this window is only the fallback.
const TLS_UNTRUSTED_PAUSE_MS = 30 * 60 * 1000;

// Subsonic reports API errors as HTTP 200 with a JSON/XML envelope (and a
// misconfigured reverse proxy can 200 an HTML page), so a "successful" download
// can be an error body saved under the track's name — downloadFileAsync only
// rejects on non-2xx statuses. No real audio file is this small, so only files
// under this size are sniffed for a text body before being registered.
const SUSPICIOUS_DOWNLOAD_BYTES = 8192;

type Resolvers = { resolve: () => void; reject: (err: unknown) => void };

// Thrown when a download can't proceed because there's no active server — the
// user logged out or switched servers mid-download. A self-inflicted
// cancellation, not a bug: the item stays queued to resume on the next login and
// is kept out of Sentry (errorReporting.isExpectedNoise matches this by name).
class DownloadCancelledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadCancelledError";
  }
}

// Thrown when an in-flight auto download finishes after extended offline mode
// was disabled: the file is discarded instead of registered. Unlike
// DownloadCancelledError it must NOT stay queued (processQueue would retry it
// in a loop against the guard), so executeDownload's failure branch handles it
// — errorReporting.isExpectedNoise matches this by name to keep it out of
// Sentry.
class AutoDownloadDiscardedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AutoDownloadDiscardedError";
  }
}

// A download can fail for a dozen unrelated reasons, and the native downloader
// folds them all into one "downloadFileAsync has been rejected" message — which
// used to land in Sentry as a single bucket where a bad URL was indistinguishable
// from a full disk. Name the cause so each real one gets its own Issue (and so
// the environmental ones can be told apart without parsing the message twice).
type DownloadFailureKind =
  | "disk-full"
  | "network"
  | "not-found"
  | "permission"
  | "bad-url"
  | "missing-file"
  | "server-error"
  | "tls"
  | "throttled"
  | "unknown";

function downloadFailureKind(error: unknown): DownloadFailureKind {
  if (error && typeof error === "object" && !(error instanceof Error)) {
    const code = (error as { code?: number }).code;
    if (code === 70) return "not-found";
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/ENOSPC|No space left on device|disk is full/i.test(message)) {
    return "disk-full";
  }
  // Before the generic socket test below: a rejected handshake is not transient
  // connectivity, it's a certificate the device won't trust. Only a fresh sign-in
  // can re-trust it, so it gets its own kind, message and queue park.
  if (isTlsTrustFailure(error)) return "tls";
  if (/response has status:? 429\b/.test(message)) return "throttled";
  // Kept in lockstep with NATIVE_ENVIRONMENT_RE in services/errorReporting.ts.
  // An HTTP/2 `StreamResetException: stream was reset` is the same connectivity
  // class as a reset connection, phrased differently by okhttp.
  if (
    /SocketTimeoutException|SocketException|UnknownHostException|ConnectException|StreamResetException|stream was reset|Connection reset|connection abort/i.test(
      message,
    )
  ) {
    return "network";
  }
  if (/permission/i.test(message)) return "permission";
  if (/URI is not absolute|Unsupported URI|Invalid URL/i.test(message)) {
    return "bad-url";
  }
  if (/FileNotFoundException|file does not exist/i.test(message)) {
    return "missing-file";
  }
  if (/server returned an error response/i.test(message)) return "server-error";
  return "unknown";
}

export class OfflineDownloadService {
  private static instance: OfflineDownloadService;
  private activeIds: Set<string> = new Set();
  // Downloads on disk but not yet committed (see LANDED_COMMIT_MS). They count
  // as in flight until then, so the drain never picks them up again.
  private landed: Map<string, { track: OfflineTrack; scope: string }> =
    new Map();
  private landedTimer: BackgroundTimer | null = null;
  // Tracks already dropped from the store whose files are still being deleted.
  // They count as in flight, so a save racing the removal can't download a
  // file the removal then deletes.
  private deleting: Set<string> = new Set();
  // Set while clearAllDownloads deletes files the store already forgot: a
  // download started meanwhile would land in a directory about to be removed.
  private clearing = false;
  private resolvers: Map<string, Resolvers> = new Map();
  // Bumped by clearAllDownloads so in-flight downloads from before the clear
  // discard their result instead of re-registering into the wiped store.
  private generation = 0;
  // Failed attempts per queued track, so a track is retried across transient
  // failures instead of being dropped on the first one. Cleared on success.
  private attempts: Map<string, number> = new Map();
  private consecutiveFailures = 0;
  private retryTimer: BackgroundTimer | null = null;
  // Set when a download failed for lack of storage; the queue stays parked
  // until then instead of failing every remaining track against a full disk.
  private storageFullUntil = 0;
  // Same, for a server certificate the device won't trust.
  private tlsBlockedUntil = 0;
  private concurrencyCap = MAX_CONCURRENT_DOWNLOADS;
  private capChangedAt = 0;
  private throttledUntil = 0;
  private throttleTimer: BackgroundTimer | null = null;
  private removingCollections: Set<string> = new Set();
  private removingListeners: Set<() => void> = new Set();

  private constructor() {
    subscribeConnectionType((type) => {
      if (isUnmeteredConnection(type)) this.resumeAfterFailures();
    });
    // Connectivity alone isn't enough: a cellular→offline→cellular round trip
    // never reports an unmetered type, and a server that stops answering while
    // the device stays online doesn't change the connection type at all. Both
    // leave a queue that only the effective-online signal can restart.
    subscribeEffectiveOnline(() => {
      if (getIsEffectivelyOnline()) this.resumeAfterFailures();
    });
  }

  // Connectivity came back: the reason the breaker tripped is gone, so drop the
  // backoff and drain now rather than making the user wait out a timer that was
  // sized for an unknown fault.
  private resumeAfterFailures(): void {
    if (this.retryTimer) {
      clearBackgroundTimer(this.retryTimer);
      this.retryTimer = null;
    }
    this.consecutiveFailures = 0;
    this.processQueue();
  }

  private parkedUntil(): number {
    return Math.max(this.storageFullUntil, this.tlsBlockedUntil);
  }

  // A park has no other wake-up: freeing space or trusting a certificate changes
  // no signal the service listens to, and every drain kicked from
  // executeDownload's finally just re-parks. Without this timer the queue stays
  // paused until the app restarts (or the user happens to switch networks).
  private scheduleParkRetry(): void {
    if (this.retryTimer) return;
    const delay = Math.max(0, this.parkedUntil() - Date.now());
    this.retryTimer = setBackgroundTimeout(() => {
      this.retryTimer = null;
      this.storageFullUntil = 0;
      this.tlsBlockedUntil = 0;
      // The park *was* the backoff, so the cascade that caused it shouldn't
      // also escalate the circuit breaker's next delay.
      this.consecutiveFailures = 0;
      this.processQueue();
    }, delay);
  }

  private scheduleThrottleRetry(): void {
    if (this.throttleTimer) return;
    this.throttleTimer = setBackgroundTimeout(
      () => {
        this.throttleTimer = null;
        this.processQueue();
      },
      Math.max(0, this.throttledUntil - Date.now()),
    );
  }

  private resetThrottle(): void {
    this.concurrencyCap = MAX_CONCURRENT_DOWNLOADS;
    this.capChangedAt = 0;
    this.throttledUntil = 0;
    if (this.throttleTimer) {
      clearBackgroundTimer(this.throttleTimer);
      this.throttleTimer = null;
    }
  }

  private scheduleQueueRetry(): void {
    if (this.retryTimer) return;
    const step = Math.min(
      this.consecutiveFailures - FAILURE_CIRCUIT_BREAK,
      QUEUE_RETRY_BACKOFF_STEPS_MS.length - 1,
    );
    const delay = QUEUE_RETRY_BACKOFF_STEPS_MS[Math.max(0, step)];
    this.retryTimer = setBackgroundTimeout(() => {
      this.retryTimer = null;
      this.processQueue();
    }, delay);
  }

  static getInstance(): OfflineDownloadService {
    if (!OfflineDownloadService.instance) {
      OfflineDownloadService.instance = new OfflineDownloadService();
    }
    return OfflineDownloadService.instance;
  }

  async downloadTrack(
    track: Child,
    opts?: { source?: OfflineSource },
  ): Promise<void> {
    return this.downloadTracks([track], opts);
  }

  // Everything here is O(1) store writes however many tracks come in: each
  // write re-serializes the persisted store, and doing two per track made a
  // 5000-track save freeze the JS thread for minutes before the first byte
  // (issue #205). The returned promise resolves once every track has landed and
  // rejects if one of them fails.
  async downloadTracks(
    tracks: Child[],
    opts?: { source?: OfflineSource },
  ): Promise<void> {
    const source = opts?.source ?? "user";
    if (source === "user") this.clearSongExclusions(tracks);
    // Ahead of the already-downloaded short-circuit: a track already on disk
    // from an earlier save may still be missing its cover, and a saved track
    // without one is a fallback icon in the player and on the lock screen
    // offline.
    cacheArtworkForTracks(tracks);
    const queued = this.stageTracks(tracks, source);
    const promises = queued.map((track) => this.attachResolver(track.id));
    this.processQueue();
    await Promise.all(promises);
  }

  // Bulk enqueue for the library sync and the automatic downloads.
  // Fire-and-forget (no per-track resolvers); failures land in
  // downloadProgress like any other download.
  enqueueTracks(tracks: Child[], source: OfflineSource): void {
    this.stageTracks(tracks, source);
    this.processQueue();
  }

  // Queues whatever isn't on disk yet and returns the tracks now waiting in the
  // queue, in one write each for the queue, the progress map and the tracks
  // already on disk (source promotions, missing tags). A higher-ranked owner
  // takes over what a lower one fetched or queued (an explicit save of an
  // automatic download, an automatic download of something the library sync
  // holds), so it survives the lower one letting go.
  private stageTracks(tracks: Child[], source: OfflineSource): Child[] {
    const offlineStore = useOffline.getState();
    const queuedById = new Map(
      offlineStore.downloadQueue.map((t) => [t.id, t] as const),
    );
    const seen = new Set<string>();
    const updatedDownloads: OfflineTrack[] = [];
    const promotedQueued: string[] = [];
    const additions: QueuedTrack[] = [];
    const pending: DownloadProgress[] = [];
    const queued: Child[] = [];

    for (const track of tracks) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      const downloaded = offlineStore.downloadedTracks[track.id];
      if (downloaded) {
        const tagged = withServerTags(downloaded, track);
        if (outranks(source, downloaded.source)) {
          updatedDownloads.push({ ...tagged, source });
        } else if (tagged !== downloaded) {
          updatedDownloads.push(tagged);
        }
        continue;
      }
      queued.push(track);
      const inQueue = queuedById.get(track.id);
      if (inQueue) {
        if (outranks(source, inQueue.offlineSource)) {
          promotedQueued.push(track.id);
        }
        if (this.isInFlight(track.id) || this.resolvers.has(track.id)) {
          continue;
        }
      } else {
        additions.push({ ...track, offlineSource: source });
      }
      pending.push({ trackId: track.id, status: "pending", progress: 0 });
    }

    offlineStore.addDownloadedTracks(updatedDownloads);
    offlineStore.setQueuedTracksSource(promotedQueued, source);
    offlineStore.addManyToDownloadQueue(additions);
    offlineStore.setManyDownloadProgress(pending);
    return queued;
  }

  private attachResolver(trackId: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const original = this.resolvers.get(trackId);
      this.resolvers.set(trackId, {
        resolve: () => {
          original?.resolve();
          resolve();
        },
        reject: (err) => {
          original?.reject(err);
          reject(err);
        },
      });
    });
  }

  // Drops queued auto downloads — all of them when extended offline mode is
  // disabled, or only `onlyIds` when the library sync reconciles server-side
  // deletions. Tracks already in flight are left to finish (they can't be
  // cancelled) — their queue entry still carries source "auto", so a later
  // disable or resync sweeps them.
  removeQueuedAutoDownloads(onlyIds?: ReadonlySet<string>): void {
    const offlineStore = useOffline.getState();
    const removedIds = offlineStore.downloadQueue
      .filter(
        (queued) =>
          queued.offlineSource === "auto" &&
          !this.isInFlight(queued.id) &&
          (!onlyIds || onlyIds.has(queued.id)),
      )
      .map((queued) => queued.id);
    offlineStore.removeManyFromDownloadQueue(removedIds);
    for (const trackId of removedIds) {
      this.attempts.delete(trackId);
      const resolvers = this.resolvers.get(trackId);
      this.resolvers.delete(trackId);
      resolvers?.reject(
        new DownloadCancelledError("Extended offline mode disabled"),
      );
    }
  }

  // Drains the queue persisted by a previous session and reconciles stale
  // progress. Must be called *after* the offline store has rehydrated (the
  // store is scoped and uses skipHydration), so the app layout drives it on
  // every scope hydration — a constructor call would run at module-eval time
  // against an empty queue and leave interrupted downloads stranded.
  resume(): void {
    const offlineStore = useOffline.getState();
    // Fresh session or incoming scope: don't inherit the previous queue's
    // failure history, and never start out tripped.
    this.attempts.clear();
    this.consecutiveFailures = 0;
    this.storageFullUntil = 0;
    this.tlsBlockedUntil = 0;
    this.resetThrottle();
    if (this.retryTimer) {
      clearBackgroundTimer(this.retryTimer);
      this.retryTimer = null;
    }

    offlineStore.removeManyDownloadedTracks(
      reconcileDownloads(offlineStore.downloadedTracks, currentAuthScope(), {
        thorough: false,
      }).missing,
    );

    const sized: OfflineTrack[] = [];
    for (const track of offlineStore.getDownloadedTracksList()) {
      if (track.size > 0) continue;
      try {
        const file = new File(track.path);
        if (file.exists && file.size > 0) {
          sized.push({ ...track, size: file.size });
        }
      } catch (error) {
        logError(
          `Download Manager: Error backfilling size for ${track.id}:`,
          error,
        );
      }
    }
    offlineStore.addDownloadedTracks(sized);

    // Any progress entry stuck in "downloading" or "pending" from a killed
    // session is stale: nothing is actually downloading it. Mark as failed
    // unless the track is still in the queue (in which case we'll resume it).
    // Entries for tracks already on disk are dropped too: earlier builds kept a
    // "completed" entry per download, which grew the store by one per track.
    const queuedIds = new Set(offlineStore.downloadQueue.map((t) => t.id));
    const interrupted: DownloadProgress[] = [];
    const settled: string[] = [];
    for (const [id, progress] of Object.entries(
      offlineStore.downloadProgress,
    )) {
      if (id in offlineStore.downloadedTracks && !queuedIds.has(id)) {
        settled.push(id);
      } else if (
        (progress.status === "downloading" || progress.status === "pending") &&
        !queuedIds.has(id)
      ) {
        interrupted.push({
          trackId: id,
          status: "failed",
          progress: 0,
          error: "Interrupted",
        });
      }
    }
    offlineStore.setManyDownloadProgress(interrupted);
    offlineStore.removeManyDownloadProgress(settled);

    this.processQueue();
  }

  private processQueue(): void {
    const offlineStore = useOffline.getState();
    const { downloadsWifiOnly } = useAppBase.getState();

    // No active server (logged out / mid server-switch): don't drain the queue.
    // Leave items pending so they resume after the next login, and avoid a
    // busy-retry loop that would otherwise throw per item against no server.
    const { url: authUrl, username } = useAuthBase.getState();
    if (!authUrl || !username) return;

    // Offline (no network, or the server stopped answering): leave the queue
    // untouched. Draining it now would fail every item against a dead network
    // in seconds, and executeDownload's permanent-failure branch would dequeue
    // the lot. subscribeEffectiveOnline above restarts it on recovery.
    if (!getIsEffectivelyOnline()) return;

    // Resumed by clearAllDownloads once its deletes are done.
    if (this.clearing) return;

    // The circuit breaker owns the next attempt — it must not be stepped around
    // by a drain kicked from executeDownload's finally.
    if (this.retryTimer) return;

    if (downloadsWifiOnly && !isUnmeteredConnection(getConnectionType())) {
      this.pauseQueued();
      return;
    }

    // The device had no space left on the last attempt, or the server's
    // certificate was rejected. Nothing will change by trying again right away,
    // so hold the queue (paused, not failed) until the window elapses.
    if (Date.now() < this.parkedUntil()) {
      this.pauseQueued();
      this.scheduleParkRetry();
      return;
    }

    if (Date.now() < this.throttledUntil) {
      this.scheduleThrottleRetry();
      return;
    }

    while (this.activeIds.size < this.concurrencyCap) {
      const next = offlineStore.downloadQueue.find(
        (t) => !this.isInFlight(t.id),
      );
      if (!next) return;
      this.activeIds.add(next.id);
      void this.executeDownload(next);
    }
  }

  private isInFlight(trackId: string): boolean {
    return (
      this.activeIds.has(trackId) ||
      this.landed.has(trackId) ||
      this.deleting.has(trackId)
    );
  }

  private land(track: OfflineTrack): void {
    this.landed.set(track.id, { track, scope: currentAuthScope() });
    this.landedTimer ??= setBackgroundTimeout(
      () => this.commitLanded(),
      LANDED_COMMIT_MS,
    );
  }

  // Also called ahead of anything that deletes downloads, so a track that just
  // landed is on the store's books before the removal looks for it. A batch
  // that straddled a server switch keeps only the active scope's tracks; the
  // others are still queued in their own scope and download again there.
  commitLanded(): void {
    if (this.landedTimer) {
      clearBackgroundTimer(this.landedTimer);
      this.landedTimer = null;
    }
    if (this.landed.size === 0) return;
    const scope = currentAuthScope();
    const batch = [...this.landed.values()];
    this.landed.clear();
    useOffline
      .getState()
      .completeDownloads(
        batch.filter((entry) => entry.scope === scope).map((e) => e.track),
      );
    for (const entry of batch) {
      const resolvers = this.resolvers.get(entry.track.id);
      this.resolvers.delete(entry.track.id);
      if (entry.scope === scope) resolvers?.resolve();
      else resolvers?.reject(new DownloadCancelledError("Server switched"));
    }
  }

  // Marks every queued item the drain isn't currently working on as paused, so
  // the UI reflects "waiting on something" rather than a stalled download.
  private pauseQueued(): void {
    const offlineStore = useOffline.getState();
    const paused: DownloadProgress[] = [];
    for (const track of offlineStore.downloadQueue) {
      if (this.isInFlight(track.id)) continue;
      const progress = offlineStore.downloadProgress[track.id];
      if (progress?.status !== "paused") {
        paused.push({
          trackId: track.id,
          status: "paused",
          progress: progress?.progress ?? 0,
        });
      }
    }
    offlineStore.setManyDownloadProgress(paused);
  }

  private async executeDownload(track: Child): Promise<void> {
    const offlineStore = useOffline.getState();
    const generation = this.generation;
    const storageParkAtStart = this.storageFullUntil;
    const tlsParkAtStart = this.tlsBlockedUntil;

    try {
      this.land(await this.writeTrackToDisk(track, generation));
      this.attempts.delete(track.id);
      this.consecutiveFailures = 0;
      if (
        this.concurrencyCap < MAX_CONCURRENT_DOWNLOADS &&
        Date.now() - this.capChangedAt >= THROTTLE_RECOVERY_MS
      ) {
        this.concurrencyCap++;
        this.capChangedAt = Date.now();
      }
      // A file landed, so there is space again — unless one of the downloads
      // running alongside this one hit ENOSPC while it wrote. This one started
      // before that park, so a small file squeezing onto an almost-full disk
      // says nothing about the disk *now*: leave the park standing rather than
      // draining the rest of the queue into it.
      if (this.storageFullUntil === storageParkAtStart) {
        this.storageFullUntil = 0;
      }
      // A completed handshake is proof the certificate is trusted again, under
      // the same caveat: a park set while this one was in flight stands.
      if (this.tlsBlockedUntil === tlsParkAtStart) {
        this.tlsBlockedUntil = 0;
      }
    } catch (error) {
      const kind = downloadFailureKind(error);
      const attempts = (this.attempts.get(track.id) ?? 0) + 1;
      this.attempts.set(track.id, attempts);
      // The server is busy, not broken: this track is fine and the circuit
      // breaker would only stack its own backoff on top of the server's.
      if (kind === "throttled") {
        this.attempts.set(track.id, attempts - 1);
        // Still counted in activeIds, so the others are what the server serves.
        this.concurrencyCap = Math.max(1, this.activeIds.size - 1);
        this.capChangedAt = Date.now();
        this.throttledUntil = Date.now() + THROTTLE_RETRY_MS;
      } else {
        this.consecutiveFailures++;
      }
      // A full device says nothing about *this* track and won't empty itself
      // between attempts — retrying would burn the track's attempts and then
      // every other queued track's, turning the whole queue into failures the
      // user has to re-queue by hand. Refund the attempt and park the queue
      // (processQueue) so it resumes on its own once there's space.
      if (kind === "disk-full") {
        this.attempts.set(track.id, attempts - 1);
        this.storageFullUntil = Date.now() + STORAGE_FULL_PAUSE_MS;
      }
      // An untrusted certificate isn't this track's fault either: it fails the
      // handshake for every track on the host until the user trusts it, so the
      // same refund-and-park applies rather than burning down the queue.
      if (kind === "tls") {
        this.attempts.set(track.id, attempts - 1);
        this.tlsBlockedUntil = Date.now() + TLS_UNTRUSTED_PAUSE_MS;
      }
      const retryable =
        kind === "disk-full" ||
        kind === "tls" ||
        kind === "throttled" ||
        error instanceof DownloadCancelledError ||
        !getIsEffectivelyOnline() ||
        attempts < MAX_TRACK_ATTEMPTS;
      if (retryable) {
        // Logged out / switched servers, connectivity dropped under it, the
        // device ran out of space, the certificate isn't trusted, or a failure
        // we haven't yet seen enough of to call permanent. Keep the item
        // queued so it resumes (next login, connectivity recovery, or backoff),
        // reflect that it's waiting, and don't report it. Dequeuing here is what
        // let a 2.5s connectivity blip burn down the whole queue: every failure
        // re-enters processQueue, and with no network they fail instantly.
        offlineStore.failDownload(
          { trackId: track.id, status: "pending", progress: 0 },
          false,
        );
      } else if (generation === this.generation) {
        this.attempts.delete(track.id);
        offlineStore.failDownload(
          {
            trackId: track.id,
            status: "failed",
            progress: 0,
            error: error instanceof Error ? error.message : "Unknown error",
          },
          true,
        );
        // `endpoint` is the failure cause, not a URL: it's what reportError
        // fingerprints on, so a bad stream URL, a missing offline directory and
        // a denied permission each get their own Issue instead of sharing one
        // opaque "downloadFileAsync rejected" bucket. Environmental causes
        // (disk-full, sockets, a track the server no longer has) and an
        // untrusted server certificate are dropped by the classifier —
        // isNativeEnvironmentFailure / isTlsTrustFailure / notFoundIsExpected.
        reportError(error, {
          area: "storage",
          endpoint: `download:${kind}`,
          status:
            kind === "not-found"
              ? ((error as { code?: number })?.code ?? undefined)
              : undefined,
          notFoundIsExpected: true,
          extra: { trackId: track.id, attempts, kind },
        });
      }
      // Read at settlement, not at start: a save that joined while this was in
      // flight chained its resolver on after the download began.
      this.resolvers.get(track.id)?.reject(error);
      this.resolvers.delete(track.id);
    } finally {
      this.activeIds.delete(track.id);
      if (this.consecutiveFailures >= FAILURE_CIRCUIT_BREAK) {
        this.scheduleQueueRetry();
      } else {
        this.processQueue();
      }
    }
  }

  private async writeTrackToDisk(
    track: Child,
    generation: number,
  ): Promise<OfflineTrack> {
    const offlineStore = useOffline.getState();

    // Every reader treats "pending" like "downloading", so the write is only
    // owed when the entry says something else (failed, paused, missing).
    const status = offlineStore.downloadProgress[track.id]?.status;
    if (status !== "pending" && status !== "downloading") {
      offlineStore.setDownloadProgress(track.id, {
        trackId: track.id,
        status: "downloading",
        progress: 0,
      });
    }

    const { url: authUrl, username } = useAuthBase.getState();
    if (!authUrl || !username) {
      throw new DownloadCancelledError("No active server");
    }
    const { url, suffix } = offlineFileInfo(track);
    // Both read once and carried through the move below: the setting can be
    // changed and the server switched while these bytes are in flight, and
    // resolving the destination again afterwards would drop a file staged under
    // its export name into the id-named app-private directory, or file it under
    // the scope that happens to be active by then.
    const externalRoot = externalRootUri();
    const external = externalRoot !== null;
    const scope = currentAuthScope();

    // `File.downloadFileAsync` resolves its destination through `javaFile`,
    // which throws for a `content://` URI, so a download bound for a user-picked
    // SAF folder lands in app storage first and is moved across afterwards.
    // Staging also means the validations below run before anything appears in
    // someone's music directory.
    //
    // The staged file already carries its *final* name, because moving into a
    // directory makes SAF name the new document after the source. Each track
    // stages in its own subdirectory so two concurrent downloads that sanitize
    // to the same title can't collide.
    const stagingDir = external
      ? new Directory(
          Paths.cache,
          "offline-staging",
          track.id.replace(/[^a-zA-Z0-9_-]/g, "_"),
        )
      : internalScopedDirectory();
    stagingDir.create({ idempotent: true, intermediates: true });

    const stagedName = external
      ? exportFileName(track, suffix)
      : `${track.id}.${suffix}`;

    // Every abort below has to take the staging directory with it: it's a
    // per-track subdirectory of the cache that nothing else ever revisits, so
    // dropping only the file would leak an empty directory per aborted download.
    const discardStaged = (file: File) => {
      try {
        file.delete();
      } catch {}
      if (!external) return;
      try {
        if (stagingDir.exists) stagingDir.delete();
      } catch {}
    };

    // A queue of downloads outlives a short-lived SSO token; the header below
    // is read synchronously, so make it current first.
    await ensureFreshAccessToken();
    let downloadResult = await File.downloadFileAsync(
      url,
      new File(stagingDir, stagedName),
      {
        idempotent: true,
        headers: requestHeadersForUrl(url),
      },
    );

    if (!downloadResult.exists) {
      discardStaged(downloadResult);
      throw new Error("Download failed - file does not exist");
    }

    if ((downloadResult.size ?? 0) < SUSPICIOUS_DOWNLOAD_BYTES) {
      // The read itself can throw (an unreadable staged file is exactly the kind
      // of thing that produces a suspicious size), and that path owes the
      // staging directory just as much as a rejected body does.
      let head: string;
      try {
        head = (await downloadResult.text()).trimStart();
      } catch (error) {
        discardStaged(downloadResult);
        throw error;
      }
      if (head.startsWith("{") || head.startsWith("<")) {
        discardStaged(downloadResult);
        throw new Error("Download failed - server returned an error response");
      }
    }

    if (generation !== this.generation) {
      discardStaged(downloadResult);
      throw new Error("Downloads cleared");
    }

    // Re-read the queue entry: a user save can promote an in-flight auto
    // download (setQueuedTracksSource), which replaces the queued object this
    // method holds a stale reference to.
    const source =
      useOffline.getState().downloadQueue.find((t) => t.id === track.id)
        ?.offlineSource ?? "user";

    // Extended offline mode was disabled while this auto download was in
    // flight (removeQueuedAutoDownloads can't cancel active ids): registering
    // it now would orphan a file the disable sweep already ran past.
    if (
      source === "auto" &&
      !useLibrarySyncBase.getState().extendedOfflineModeEnabled
    ) {
      discardStaged(downloadResult);
      throw new AutoDownloadDiscardedError("Extended offline mode disabled");
    }

    // Read before the move: the size is what the staging file weighs, and the
    // move itself is a stream copy across providers, not a rename.
    const downloadedSize = downloadResult.size || track.size || 0;

    if (external) {
      const staged = downloadResult;
      try {
        // Moved into the *directory*, never onto a path built with
        // `new File(dir, name)`: SAF URIs can't be path-joined, and letting the
        // provider name the document means `move` rewrites `staged.uri` to
        // wherever it actually landed, so the path we persist is the real one.
        //
        // `overwrite` is required rather than a convenience: expo-file-system
        // checks the destination directory for a document of the same name
        // itself and throws DestinationAlreadyExists before SAF is ever asked,
        // so without it re-downloading a track fails every attempt and feeds the
        // circuit breaker. The destination is scoped per (server, user), so a
        // collision is this session's own earlier copy of the same recording
        // (same artist, album, number and title) — never another server's file,
        // and never one of the user's own that happened to be in the folder
        // already. Replacing it is what re-downloading should mean.
        await staged.move(
          await resolveTargetDirectory(track, externalRoot, scope),
          { overwrite: true },
        );
      } catch (error) {
        // A cached folder URI only goes bad because the folder went away
        // underneath us; keeping it would make every retry fail identically.
        forgetCachedDirectory(track, externalRoot, scope);
        try {
          if (staged.exists) staged.delete();
        } catch {}
        throw error;
      } finally {
        try {
          if (stagingDir.exists) stagingDir.delete();
        } catch {}
      }
      downloadResult = staged;
    }

    return {
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      albumId: track.albumId,
      duration: track.duration || 0,
      coverArt: track.coverArt,
      path: downloadResult.uri,
      size: downloadedSize,
      downloadedAt: new Date().toISOString(),
      source,
      track: track.track,
      discNumber: track.discNumber,
      albumArtist: track.displayAlbumArtist,
      year: track.year,
      genre: track.genre?.trim() || track.genres?.[0]?.name,
      sortName: track.sortName,
      ...serverTags(track),
      sourceSuffix: track.suffix,
      sourceBitRate: track.bitRate,
      sourceSamplingRate: track.samplingRate,
      fileSuffix: suffix,
    };
  }

  // An explicit hand download of a song the user had removed from the
  // automatic downloads is them wanting it back.
  private clearSongExclusions(tracks: Child[]): void {
    const { autoDownloadOverrides, updateAutoDownloadOverrides } =
      useOffline.getState();
    const updates: Record<string, null> = {};
    for (const track of tracks) {
      const key = autoDownloadKey("song", track.id);
      if (key in autoDownloadOverrides) updates[key] = null;
    }
    if (Object.keys(updates).length > 0) updateAutoDownloadOverrides(updates);
  }

  // Single-track removal, from the UI. A song an automatic download still wants
  // is excluded too, or the next sync would download it straight back.
  removeDownloadedTrack(trackId: string): void {
    const offlineStore = useOffline.getState();
    const track = offlineStore.getDownloadedTrack(trackId);
    if (!track) return;
    if (
      track.source === "rule" ||
      wantedLikedSongIds(offlineStore).has(trackId)
    ) {
      const override: AutoDownloadOverride = {
        mode: "exclude",
        kind: "song",
        name: track.title,
      };
      offlineStore.updateAutoDownloadOverrides({
        [autoDownloadKey("song", trackId)]: override,
      });
    }

    offlineStore.removeManyDownloadedTracks([trackId]);
    flushPendingScopedWrites();
    try {
      const file = new File(track.path);
      if (file.exists) {
        file.delete();
      }
      // Fire-and-forget: an orphaned empty folder is cosmetic, and failing the
      // removal over one would leave the store and disk disagreeing.
      void pruneEmptyAlbumFolders(track).catch(() => {});
    } catch (error) {
      useOffline.getState().addDownloadedTracks([track]);
      logError(`Error removing track ${trackId}:`, error);
      throw error;
    }
  }

  // Deletes the given tracks on behalf of `collectionId`, keeping any that
  // another saved collection still references so dropping one playlist doesn't
  // delete songs shared with another. Used both when a collection goes away
  // entirely and when its membership shrinks (a smart playlist re-evaluated
  // server-side, an edited playlist).
  async removeTracksNotReferencedElsewhere(
    collectionId: string,
    trackIds: string[],
  ): Promise<void> {
    const scope = currentAuthScope();
    const tracks = this.forgetTracksOnlyIn(collectionId, trackIds);
    flushPendingScopedWrites();
    await this.deleteTrackFiles(tracks, scope);
  }

  async removeDownloadedTracks(
    trackIds: string[],
    onProgress?: DeleteProgress,
  ): Promise<void> {
    const scope = currentAuthScope();
    const tracks = this.forgetDownloadedTracks(trackIds);
    flushPendingScopedWrites();
    await this.deleteTrackFiles(tracks, scope, onProgress);
  }

  private forgetTracksOnlyIn(
    collectionId: string,
    trackIds: string[],
  ): OfflineTrack[] {
    const state = useOffline.getState();
    const referencedElsewhere = trackIdsReferencedByCollections(
      Object.values(state.downloadedCollections).filter(
        (collection) => collection.id !== collectionId,
      ),
    );
    const likedSongs = wantedLikedSongIds(state);
    const orphaned = trackIds.filter(
      (id) => !referencedElsewhere.has(id) && !likedSongs.has(id),
    );
    // Before the deletes, so the queue stops fetching what is being removed.
    this.cancelQueuedDownloads(orphaned);
    return this.forgetDownloadedTracks(orphaned);
  }

  private forgetDownloadedTracks(trackIds: string[]): OfflineTrack[] {
    this.commitLanded();
    const { downloadedTracks } = useOffline.getState();
    const tracks = trackIds
      .map((trackId) => downloadedTracks[trackId])
      .filter((track): track is OfflineTrack => !!track);
    useOffline.getState().removeManyDownloadedTracks(tracks.map((t) => t.id));
    for (const track of tracks) this.deleting.add(track.id);
    return tracks;
  }

  // A file that couldn't be deleted is still on disk, so its entry comes back —
  // unless the scope changed meanwhile, where it belongs to a store that is no
  // longer loaded.
  private async deleteTrackFiles(
    tracks: OfflineTrack[],
    scope: string,
    onProgress?: DeleteProgress,
  ): Promise<void> {
    const external = isExternalDownloadLocation();
    const removedTracks: OfflineTrack[] = [];
    const total = tracks.length;
    onProgress?.(0, total);
    try {
      for (let start = 0; start < total; start += REMOVE_CHUNK) {
        const slice = tracks.slice(start, start + REMOVE_CHUNK);
        const outcomes = await Promise.allSettled(
          slice.map((track) => deleteDownloadedFile(track.path)),
        );
        const kept: OfflineTrack[] = [];
        outcomes.forEach((outcome, i) => {
          const track = slice[i];
          if (outcome.status === "rejected") {
            logError(`Error removing track ${track.id}:`, outcome.reason);
            kept.push(track);
            return;
          }
          if (external) removedTracks.push(track);
        });
        if (kept.length > 0 && currentAuthScope() === scope) {
          useOffline.getState().addDownloadedTracks(kept);
        }
        onProgress?.(Math.min(start + REMOVE_CHUNK, total), total);
        await yieldToEventLoop();
      }
    } finally {
      for (const track of tracks) this.deleting.delete(track.id);
      const removed = new Set(tracks.map((track) => track.id));
      if (useOffline.getState().downloadQueue.some((t) => removed.has(t.id))) {
        this.processQueue();
      }
    }
    await this.pruneAlbumFolders(removedTracks, scope);
  }

  // One pass per album, not per track: each pass costs two ContentResolver
  // listings against a tree that may be the user's whole music library, and
  // `pruneEmptyAlbumFolders` never suspends, so the loop has to yield by hand.
  private async pruneAlbumFolders(
    tracks: OfflineTrack[],
    scope: string,
  ): Promise<void> {
    const pruned = new Set<string>();
    for (const track of tracks) {
      const album = albumSegments(track).join("/");
      if (pruned.has(album)) continue;
      pruned.add(album);
      try {
        await pruneEmptyAlbumFolders(track, scope);
      } catch {}
      if (pruned.size % DELETE_CHUNK === 0) {
        await yieldToEventLoop();
      }
    }
  }

  // Drops queued downloads that nothing wants any more (an automatic download
  // released mid-queue); in-flight ones finish and are released afterwards.
  cancelQueuedTracks(trackIds: string[]): void {
    this.cancelQueuedDownloads(trackIds);
  }

  // Deleting the files isn't enough when the collection shrinks mid-download:
  // a track still waiting in the queue has nothing on disk for
  // `removeDownloadedTrack` to delete (it returns early), so it would finish
  // downloading afterwards and land in `downloadedTracks` with no collection
  // referencing it — an orphan only "clear all downloads" ever removes.
  // Tracks already in flight are left to finish, the same way
  // `removeQueuedAutoDownloads` does: they can't be cancelled.
  private cancelQueuedDownloads(trackIds: string[]): void {
    const offlineStore = useOffline.getState();
    const queued = new Set(offlineStore.downloadQueue.map((t) => t.id));
    const cancellable = trackIds.filter(
      (trackId) => queued.has(trackId) && !this.isInFlight(trackId),
    );
    if (cancellable.length === 0) return;

    offlineStore.removeManyFromDownloadQueue(cancellable);
    for (const trackId of cancellable) {
      this.attempts.delete(trackId);
      const resolvers = this.resolvers.get(trackId);
      this.resolvers.delete(trackId);
      resolvers?.reject(
        new DownloadCancelledError("Track left the saved collection"),
      );
    }
  }

  // Removes a saved collection (playlist/album) and its tracks, but keeps any
  // track still referenced by another saved collection so removing one playlist
  // doesn't delete songs shared with another.
  //
  // The collection leaves the store together with its tracks, persisted before
  // any file is deleted, so a kill mid-removal can't strand tracks that no
  // collection owns (see REMOVE_CHUNK). `isRemovingCollection` holds while the
  // files go, so the UI can show it and refuse a re-save racing the deletes.
  async removeCollection(
    collectionId: string,
    trackIds: string[],
  ): Promise<void> {
    if (this.removingCollections.has(collectionId)) return;
    this.setRemovingCollection(collectionId, true);
    try {
      const scope = currentAuthScope();
      const tracks = this.forgetTracksOnlyIn(collectionId, trackIds);
      useOffline.getState().removeDownloadedCollection(collectionId);
      flushPendingScopedWrites();
      await this.deleteTrackFiles(tracks, scope);
      // Covers the removed collection was the last reference to go with it.
      // Deliberately not done per single-track removal: the prune walks the
      // whole cache against every collection, so the collection-level and
      // extended-offline-disable prunes are where it earns its cost.
      artworkCacheService.pruneOrphaned();
    } finally {
      this.setRemovingCollection(collectionId, false);
    }
  }

  isRemovingCollection(collectionId: string): boolean {
    return this.removingCollections.has(collectionId);
  }

  subscribeRemovingCollections = (listener: () => void): (() => void) => {
    this.removingListeners.add(listener);
    return () => {
      this.removingListeners.delete(listener);
    };
  };

  private setRemovingCollection(collectionId: string, removing: boolean) {
    if (removing) this.removingCollections.add(collectionId);
    else this.removingCollections.delete(collectionId);
    for (const listener of this.removingListeners) listener();
  }

  // Clears downloads for the currently active server only. The offline store
  // is scoped per (server, user), so this only touches the current scope's
  // state — but we also need to wipe the per-scope file directory.
  async clearAllDownloads(onProgress?: DeleteProgress): Promise<void> {
    this.commitLanded();
    const offlineStore = useOffline.getState();
    const tracks = offlineStore.getDownloadedTracksList();
    const { serverId, username } = useAuthBase.getState();
    // No signed-in scope means no directory to clear; guard on the scope's
    // identity fields rather than letting currentAuthScope() return a degenerate
    // "_" bucket and deleting the wrong directory.
    const scope = serverId && username ? currentAuthScope() : null;
    const external = isExternalDownloadLocation();

    this.clearing = true;
    try {
      // Everything is forgotten, and that persisted, before any file goes (see
      // REMOVE_CHUNK): a kill mid-clear can then only strand files, which the
      // next clear reclaims, never keep entries whose files are gone.
      artworkCacheService.reset();
      this.generation++;
      this.activeIds.clear();
      this.dropLanded();
      this.attempts.clear();
      this.consecutiveFailures = 0;
      if (this.retryTimer) {
        clearBackgroundTimer(this.retryTimer);
        this.retryTimer = null;
      }
      for (const { reject } of this.resolvers.values()) {
        reject(new Error("Downloads cleared"));
      }
      this.resolvers.clear();
      offlineStore.clearAllDownloads();
      flushPendingScopedWrites();

      const total = tracks.length;
      onProgress?.(0, total);
      let done = 0;
      for (const track of tracks) {
        try {
          const file = new File(track.path);
          if (file.exists) {
            file.delete();
          }
        } catch (error) {
          logError(
            `Download Manager: Error deleting file for track ${track.id}:`,
            error,
          );
        }
        done++;
        if (done % DELETE_CHUNK === 0) {
          onProgress?.(done, total);
          await yieldToEventLoop();
        }
      }
      onProgress?.(total, total);

      // Only ever recursively delete a directory the app owns. With an external
      // download location the "root" is a folder the user picked — quite
      // possibly their whole music library — so there the per-track deletes
      // above are the entire story, and we just tidy up the folders they
      // emptied.
      if (external) {
        // Cached covers are app-private wherever the tracks went, and the store
        // wipe above dropped the index that makes them reachable — skipping them
        // here would strand the bytes with nothing left able to name them.
        if (scope) {
          const artworkDir = internalArtworkDirectory(scope);
          if (artworkDir.exists) artworkDir.delete();
        }
        // Needs the scope for the same reason the artwork sweep above does: it
        // names the branch of the picked folder this session owns, and without
        // one there is no branch we may delete from.
        if (scope) await this.pruneAlbumFolders(tracks, scope);
      } else if (scope) {
        const scopedDir = internalScopedDirectory(scope);
        if (scopedDir.exists) scopedDir.delete();
      }

      // A cover fetched while the files went would re-register an entry
      // pointing at a directory that no longer exists.
      artworkCacheService.reset();
    } catch (error) {
      logError("Download Manager: Error clearing downloads:", error);
      throw error;
    } finally {
      this.clearing = false;
      this.processQueue();
    }
  }

  // Makes every download currently writing to disk throw away its file instead
  // of registering it. Used by the canonical-id migration, whose in-flight
  // downloads carry ids the server has renumbered: registering one would leave
  // an orphan entry under an id no collection references. The queue entries
  // themselves are left alone, so the drain retries them once remapped.
  discardInFlightDownloads(): void {
    this.dropLanded();
    if (this.activeIds.size === 0) return;
    this.generation++;
    this.attempts.clear();
  }

  private dropLanded(): void {
    if (this.landedTimer) {
      clearBackgroundTimer(this.landedTimer);
      this.landedTimer = null;
    }
    this.landed.clear();
  }

  getDownloadProgress(trackId: string): DownloadProgress | null {
    const offlineStore = useOffline.getState();
    return offlineStore.downloadProgress[trackId] || null;
  }

  // Whether a download is transferring right now. Read by the prefetch cache,
  // which is speculative and must yield the connection to a download the user
  // actually asked for (services/trackCache/prefetcher.ts).
  //
  // Deliberately in-flight only, not "queue is non-empty": a queue parked by
  // downloadsWifiOnly on cellular is competing for nothing, and treating it as
  // busy would switch the prefetch cache off for exactly the drive it exists
  // for. While a queue really is draining, its three concurrent transfers keep
  // this true often enough to hold prefetch back anyway.
  hasActiveWork(): boolean {
    return this.activeIds.size > 0;
  }

  isTrackDownloading(trackId: string): boolean {
    const progress = this.getDownloadProgress(trackId);
    return progress?.status === "downloading" || progress?.status === "pending";
  }
}

export const offlineDownloadService = OfflineDownloadService.getInstance();
