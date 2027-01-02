import i18n from "@/config/i18n";
import {
  getPlaybackSnapshot,
  subscribePlaybackState,
} from "@/hooks/player/playbackSnapshot";
import { loadImageColors } from "@/hooks/useImageColors";
import { artworkIdentity } from "@/services/artworkMirror";
import {
  type BackgroundTimer,
  backgroundSleep,
  clearBackgroundTimer,
  setBackgroundInterval,
} from "@/services/backgroundTimer";
import { ensureArtworkCached } from "@/services/lockScreenArtwork";
import { activeRemoteTarget } from "@/services/playback/remoteTarget";
import {
  configurePlayback,
  pause,
  play,
  seekTo,
  skipNext,
  skipPrevious,
} from "@/services/player";
import {
  applyStartupLocale,
  hydratePlaybackStores,
} from "@/services/startupHydration";
import { WearBridge } from "@/services/wear/bridge";
import {
  type CommandPayload,
  PHONE_TAP_TTL_MS,
  type PhoneTap,
  PROTOCOL_VERSION,
  QUEUE_WINDOW_AHEAD,
  QUEUE_WINDOW_BEHIND,
  type QueueEntry,
  type StatePayload,
} from "@/services/wear/protocol";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import useQueue from "@/stores/queue";
import useRadioNowPlaying, {
  withLiveRadioSong,
} from "@/stores/radioNowPlaying";
import { queueTrackArtwork } from "@/utils/artwork";
import { playerTint } from "@/utils/artworkTint";
import { tappedQueueIndex } from "@/utils/tappedQueueIndex";

// Mirrors playback to the Wear OS companion and applies the commands it sends
// back. The phone stays the single source of truth; the watch neither streams,
// authenticates, nor talks to any backend.
//
// This deliberately lives outside React, for the same reason
// services/carAuto/session.ts does: a React component's lifetime is the mounted
// surface, not the process. Android Auto boots the JS runtime with no Activity,
// so a component would never run while the car plays — and swiping the app away
// with music still going would unmount it. Both leave the watch showing its
// retained DataItems: the wrong track, with buttons that look live. Started from
// index.js so it covers every JS boot, headless or not.
//
// A tap on the watch starts the app when it is closed — see WearCommands.kt.
//
// Everything here is gated on a watch actually being reachable, so users
// without one pay nothing beyond one capability query at startup.

// 2Hz, the ceiling we allow ourselves. It only ticks while the watch says its
// screen is on — see `subscribedUntil`.
const PROGRESS_INTERVAL_MS = 500;

// A subscription is a lease, not a switch: the watch re-asserts it on a
// heartbeat and it expires on its own. `unsubscribe` can never arrive (the app
// is swiped away or crashes mid-send) and the watch keeps advertising its
// capability as long as it is installed, so an un-expiring subscription would
// leave the phone ticking at 2Hz forever — the exact cost this is meant to
// avoid. Generous enough to survive two missed heartbeats.
const SUBSCRIBE_TTL_MS = 45_000;

// Sent by the watch app itself rather than by a tap.
const WATCH_HOUSEKEEPING = new Set<CommandPayload["action"]>([
  "hello",
  "subscribe",
  "unsubscribe",
]);

const STARTS_PLAYBACK = new Set<CommandPayload["action"]>([
  "play",
  "next",
  "previous",
  "seekToIndex",
]);

// How long a start is given before checking that Android let it through.
const START_CHECK_MS = 1_000;

// Android 15 won't let a watch tap start the music when Wavio isn't already
// holding the player open — see WearTapToPlay.kt. Asked only when nothing plays:
// the check itself could interrupt the player.
const isPlaybackRefused = () =>
  !getPlaybackSnapshot().playing &&
  !activeRemoteTarget() &&
  useQueue.getState().getCurrent() != null &&
  !WearBridge.canStartPlayback();

// Pairs with WearLog on the native side: a headless session has no UI to report
// from, so logcat is the only way to tell "did nothing" apart from "chose to do
// nothing".
const log = (message: string, error?: unknown) => {
  if (!__DEV__) return;
  if (error !== undefined) console.log(`[wear] ${message}`, error);
  else console.log(`[wear] ${message}`);
};

// The watch has no route to the user's server, so covers travel to it as bytes.
// The lock-screen mirror already holds the playing track's cover, fetched with
// the server's headers and certificate trust.
const currentCover = (): { url: string; key: string } | null => {
  const current = useQueue.getState().getCurrent();
  const url = current ? queueTrackArtwork(current) : undefined;
  return url ? { url, key: artworkIdentity(url) } : null;
};

// Read from the mirrored file, so it costs no second download and works for
// servers the extractor can't reach by itself (self-signed certificates).
const coverTint = async (fileUri: string): Promise<string | null> => {
  const colors = await loadImageColors(fileUri).catch(() => null);
  return colors ? playerTint(colors) : null;
};

const coverFile = async (url: string): Promise<string | null> =>
  url.startsWith("file://") ? url : ((await ensureArtworkCached(url)) ?? null);

let started = false;

export function startWearSession() {
  if (started) return;
  started = true;
  void boot();
}

async function boot() {
  try {
    await wire();
  } catch (e) {
    log("session wiring threw", e);
  }
}

async function wire() {
  if (!WearBridge.available) return;

  // A headless boot renders nothing under app/, so the queue still holds its
  // defaults (its persistence is hand-rolled and scoped). Publishing before it
  // is restored would overwrite the watch's retained state — which is all it has
  // to show — with an empty queue and no track. Memoized, so the car session's
  // call and this one are the same work. A watch tap can be what booted JS, so
  // the audio mode has to be in place before a parked "play" runs too.
  await Promise.allSettled([
    Promise.resolve().then(() => applyStartupLocale()),
    hydratePlaybackStores(),
    configurePlayback(),
  ]);

  // A reachable watch running Wavio. Until this is true nothing is published.
  let hasWatch = false;
  // Epoch after which the watch's now-playing screen is assumed off. Gates the
  // progress ticker so a wrist-down watch costs zero traffic.
  let subscribedUntil = 0;
  let progressTimer: BackgroundTimer | null = null;

  let lastTrackId: string | null = null;
  let lastArtworkKey: string | null = null;
  let lastQueueSig: string | null = null;
  let lastStateSig: string | null = null;
  // What the last tap still needs from the user. Kept here rather than sent once,
  // because a cold boot republishes the state right after answering the tap.
  let phoneTap: { kind: PhoneTap; until: number } | null = null;
  // Bumped on a scope change so an artwork download started for the previous
  // server can't publish once it resolves.
  let publishEpoch = 0;

  const buildState = ({ withTrack = true } = {}): StatePayload => {
    const snap = getPlaybackSnapshot();
    const q = useQueue.getState();
    const signedOut = !useAuthBase.getState().isAuthenticated;
    const playing = withTrack && !signedOut ? q.getCurrent() : null;
    const current = playing && withLiveRadioSong(playing);
    const durationMs = Math.round(
      (snap.duration || current?.duration || 0) * 1000,
    );
    return {
      v: PROTOCOL_VERSION,
      track: current
        ? {
            id: current.id,
            // Coerce empty strings (local files with no tags) to undefined so
            // the watch renders its own placeholder rather than a blank line.
            title: current.title || undefined,
            artist: current.artist || undefined,
            album: current.album || undefined,
            durationMs,
          }
        : null,
      artworkKey: current ? (currentCover()?.key ?? null) : null,
      isPlaying: current != null && snap.playing,
      positionMs: current ? Math.round((snap.currentTime ?? 0) * 1000) : 0,
      sentAtEpochMs: Date.now(),
      shuffle: q.shuffle,
      repeatMode: q.repeatMode,
      canSeek: durationMs > 0,
      phoneTap:
        phoneTap && Date.now() < phoneTap.until ? phoneTap.kind : undefined,
      signedOut: signedOut || undefined,
      locale: i18n.language,
    };
  };

  const pushState = (force = false) => {
    if (!hasWatch) return;
    const state = buildState();
    void pushArtwork(force);
    // sentAtEpochMs and positionMs move on every call; they are not part of
    // the signature or a paused phone would rewrite the item forever.
    const sig = [
      state.track?.id ?? "",
      state.track?.title ?? "",
      state.track?.artist ?? "",
      state.isPlaying,
      state.shuffle,
      state.repeatMode,
      state.canSeek,
      state.track?.durationMs ?? 0,
      state.artworkKey ?? "",
      state.phoneTap ?? "",
      state.signedOut ?? "",
      state.locale,
    ].join("|");
    if (!force && sig === lastStateSig) return;
    lastStateSig = sig;
    WearBridge.putState(state);
  };

  const pushArtwork = async (force = false) => {
    if (!hasWatch) return;
    const cover = currentCover();
    const key = cover?.key ?? null;
    if (!force && key === lastArtworkKey) return;
    lastArtworkKey = key;
    const epoch = publishEpoch;
    const fileUri = cover ? await coverFile(cover.url) : null;
    const tint = fileUri ? await coverTint(fileUri) : null;
    if (epoch !== publishEpoch) return;
    // A track change during the download makes this cover stale; the newer
    // push already ran and must win.
    if ((currentCover()?.key ?? null) !== key) return;
    // Left unclaimed, so the next push tries a cover that failed to load again.
    if (key && !fileUri) lastArtworkKey = null;
    // A coverless track publishes an empty item rather than leaving the
    // previous one in place: the artwork item is what the watch tracks its
    // loaded cover by, so a stale one both keeps the wrong bitmap eligible and
    // suppresses the re-put when that same cover comes back on a later track.
    WearBridge.putArtwork({ key, fileUri, tint });
  };

  const pushQueue = (force = false) => {
    if (!hasWatch) return;
    const q = useQueue.getState();
    const currentIndex = q.currentIndex ?? -1;
    // Only a window travels: a DataItem caps at 100KB and nobody scrolls 1000
    // rows on a watch.
    const anchor = Math.max(currentIndex, 0);
    const baseIndex = Math.max(0, anchor - QUEUE_WINDOW_BEHIND);
    const tracks: QueueEntry[] = q.queue
      .slice(baseIndex, anchor + QUEUE_WINDOW_AHEAD + 1)
      .map((track) => ({
        id: track.id,
        title: track.title || undefined,
        artist: track.artist || undefined,
      }));
    const sig = `${baseIndex}:${currentIndex}:${q.queue.length}:${tracks
      .map((t) => t.id)
      .join("|")}`;
    if (!force && sig === lastQueueSig) return;
    lastQueueSig = sig;
    WearBridge.putQueue({
      v: PROTOCOL_VERSION,
      sig,
      baseIndex,
      currentIndex,
      total: q.queue.length,
      tracks,
    });
  };

  const pushProgress = () => {
    if (!hasWatch) return;
    if (Date.now() >= subscribedUntil) {
      // The lease ran out: the watch stopped renewing without its
      // `unsubscribe` ever arriving.
      stopProgressTimer();
      return;
    }
    const snap = getPlaybackSnapshot();
    WearBridge.sendProgress({
      v: PROTOCOL_VERSION,
      positionMs: Math.round((snap.currentTime ?? 0) * 1000),
      sentAtEpochMs: Date.now(),
      isPlaying: snap.playing,
      buffering: snap.buffering,
    });
  };

  const stopProgressTimer = () => {
    clearBackgroundTimer(progressTimer);
    progressTimer = null;
  };

  const syncProgressTimer = () => {
    const wanted = hasWatch && Date.now() < subscribedUntil;
    if (wanted && !progressTimer) {
      progressTimer = setBackgroundInterval(pushProgress, PROGRESS_INTERVAL_MS);
    } else if (!wanted) {
      stopProgressTimer();
    }
  };

  /** Republish everything, ignoring the dedup signatures. */
  const resync = () => {
    lastTrackId = useQueue.getState().getCurrent()?.id ?? null;
    pushState(true);
    pushQueue(true);
  };

  // === discovery ===

  void WearBridge.getConnectedNodes().then((nodes) => {
    hasWatch = nodes.length > 0;
    if (hasWatch) resync();
    syncProgressTimer();
  });

  WearBridge.onConnection((connected) => {
    hasWatch = connected;
    if (!connected) {
      subscribedUntil = 0;
      stopProgressTimer();
      return;
    }
    // A watch that just came back missed everything published while it was
    // away, and a freshly installed one has nothing at all.
    resync();
    syncProgressTimer();
  });

  // === outbound ===

  useQueue.subscribe((state, prev) => {
    const curId =
      state.currentIndex != null ? state.queue[state.currentIndex]?.id : null;
    if (curId !== lastTrackId) {
      lastTrackId = curId ?? null;
      pushState();
    }
    if (
      state.queue !== prev.queue ||
      state.currentIndex !== prev.currentIndex
    ) {
      pushQueue();
    }
    if (
      state.shuffle !== prev.shuffle ||
      state.repeatMode !== prev.repeatMode
    ) {
      pushState();
    }
  });

  useRadioNowPlaying.subscribe(() => pushState());

  let wasPlaying = getPlaybackSnapshot().playing;
  subscribePlaybackState(() => {
    const { playing } = getPlaybackSnapshot();
    if (playing && !wasPlaying && hasWatch) {
      phoneTap = null;
      WearBridge.dismissPhoneTap();
    }
    wasPlaying = playing;
    pushState();
  });

  i18n.on("languageChanged", () => pushState());

  // The local library keeps its scope when signed out, hence both.
  const currentSession = () =>
    `${useAuthBase.getState().isAuthenticated}|${currentAuthScope()}`;
  let lastSession = currentSession();
  useAuthBase.subscribe(() => {
    const session = currentSession();
    if (session === lastSession) return;
    lastSession = session;
    // Covers and metadata from the previous server must not linger on the
    // watch — same isolation rule the rest of the persisted state follows.
    publishEpoch += 1;
    WearBridge.clearState();
    if (phoneTap) WearBridge.dismissPhoneTap();
    phoneTap = null;
    lastTrackId = null;
    lastArtworkKey = null;
    lastQueueSig = null;
    lastStateSig = null;
    // Without the track and the queue: this fires synchronously from the auth
    // store's set(), while the scoped stores are reset later from the
    // (app)/_layout effect. Sending them now would re-send the *outgoing*
    // server's, undoing the clear above. That reset — and the rehydrate that
    // follows it — moves the queue, which the subscription above turns into a
    // push of the incoming scope's state, unless both queues are empty.
    if (hasWatch) WearBridge.putState(buildState({ withTrack: false }));
  });

  // === inbound ===

  const askForPhoneTap = (command: CommandPayload) => {
    const asked = WearBridge.askForPhoneTap(command, {
      channel: i18n.t("app.wear.tapToPlay.channel"),
      title: i18n.t("app.wear.tapToPlay.title"),
      text: i18n.t("app.wear.tapToPlay.text"),
      action: i18n.t("app.wear.tapToPlay.action"),
      starting: i18n.t("app.wear.tapToPlay.starting"),
    });
    phoneTap = {
      kind: asked ? "notification" : "app",
      until: Date.now() + PHONE_TAP_TTL_MS,
    };
    pushState(true);
  };

  let lastTap = 0;

  // The check before a start can be told yes while the player is about to be told
  // no (see bootSettleMs in WearTapToPlay.kt), so what counts is the outcome.
  const checkStarted = async (tap: number) => {
    await backgroundSleep(START_CHECK_MS);
    if (tap !== lastTap || !isPlaybackRefused()) return;
    askForPhoneTap({ v: PROTOCOL_VERSION, action: "play" });
  };

  const handleCommand = (command: CommandPayload, tapped: boolean) => {
    // Whatever the capability lookup said, a watch is there.
    hasWatch = true;
    const startsPlayback = STARTS_PLAYBACK.has(command.action);
    if (!WATCH_HOUSEKEEPING.has(command.action)) {
      lastTap += 1;
      phoneTap = null;
    }
    if (startsPlayback && !tapped && isPlaybackRefused()) {
      // Held back whole, not run without sound: a refused start would leave the
      // player's service without the right to resume later.
      askForPhoneTap(command);
      return;
    }
    switch (command.action) {
      case "play":
        play();
        break;
      case "pause":
        pause();
        break;
      case "next":
        skipNext();
        if (tapped) play();
        break;
      case "previous":
        skipPrevious();
        if (tapped) play();
        break;
      case "seek":
        seekTo(command.value / 1000);
        break;
      case "seekToIndex": {
        const q = useQueue.getState();
        const index = tappedQueueIndex(
          q.queue,
          Math.round(command.value),
          command.id,
        );
        if (index != null) {
          q.setCurrentIndex(index);
          play();
        }
        break;
      }
      case "shuffle":
        useQueue.getState().setShuffle(command.value);
        break;
      case "repeat":
        useQueue.getState().setRepeatMode(command.value);
        break;
      case "subscribe": {
        // Also arrives as a heartbeat while the screen stays on, so only a
        // genuine off→on transition republishes; a renewal costs nothing.
        const renewal = Date.now() < subscribedUntil;
        subscribedUntil = Date.now() + SUBSCRIBE_TTL_MS;
        // The watch just opened its player; give it the truth immediately
        // rather than making it wait for the next change.
        if (!renewal) resync();
        syncProgressTimer();
        break;
      }
      case "unsubscribe":
        subscribedUntil = 0;
        stopProgressTimer();
        break;
      case "hello":
        resync();
        syncProgressTimer();
        break;
    }
    // Acknowledges every tap, even one that changes nothing: the watch shows it
    // as pending until it hears back.
    if (!WATCH_HOUSEKEEPING.has(command.action)) pushState(true);
    if (startsPlayback) void checkStarted(lastTap);
  };

  WearBridge.onCommand(handleCommand);
  WearBridge.notifyReady();
}
