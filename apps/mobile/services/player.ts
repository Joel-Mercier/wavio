import { onlineManager } from "@tanstack/react-query";
import {
  type AudioPlayer,
  type AudioStatus,
  createAudioPlayer,
  setAudioModeAsync,
} from "expo-audio";
import { File } from "expo-file-system";
import { Platform } from "react-native";
import { queryClient } from "@/config/queryClient";
import { setStarred } from "@/hooks/backend/useMediaAnnotation";
import { isRemoteArtwork } from "@/services/artworkMirror";
import {
  audiobookChapterEndAt,
  audiobookPlaybackUrl,
  bookTimeOf,
  endAudiobookPlayback,
  getAudiobookPosition,
  getAudiobookResumePosition,
  getAudiobookSnapshot,
  indexPastAudiobook,
  isAudiobookTrack,
  markAudiobookTrackFinished,
  recordAudiobookProgress,
  requestAudiobookStart,
  resetAudiobookPlaybackRuntime,
} from "@/services/audiobookPlayback";
import { isJellyfinAudiobookId } from "@/services/audiobooks/ids";
import { isAudiobookServerReachable } from "@/services/audiobooks/index";
import { refreshAccessToken as refreshAudiobookshelfToken } from "@/services/audiobookshelf/index";
import { audiobookTrackId } from "@/services/audiobookshelf/keys";
import { getCapabilities } from "@/services/backend/capabilities";
import { isIndexBacked } from "@/services/backend/dispatch";
import { scrobble } from "@/services/backend/mediaAnnotation";
import { isNetworkShareType } from "@/services/backend/serverTraits";
import { streamUrl, trackTranscodeInfo } from "@/services/backend/streaming";
import { fetchEndlessExtension } from "@/services/endlessRadio";
import {
  isNetworkNoise,
  reportBreadcrumb,
  reportError,
} from "@/services/errorReporting";
import {
  enqueueScrobble as enqueueLastFmScrobble,
  submitNowPlaying as submitNowPlayingToLastFm,
} from "@/services/lastFm/scrobbler";
import {
  enqueueListen,
  isSubmittableDuration,
  submissionThresholdSeconds,
  submitNowPlaying as submitNowPlayingToListenBrainz,
} from "@/services/listenBrainz/scrobbler";
import {
  cachedArtworkUri,
  clearArtworkCache,
  ensureArtworkCached,
  lockScreenPlaceholderUri,
} from "@/services/lockScreenArtwork";
import {
  getConnectionType,
  getIsEffectivelyOnline,
  getIsOnline,
  getServerReachable,
  probeServer,
  subscribeConnectionType,
  subscribeEffectiveOnline,
  subscribeRouteSwap,
  subscribeUnmeteredNetwork,
  USER_AGENT,
} from "@/services/network";
import { downloadedFileIsReadable } from "@/services/offline/downloadDestination";
import { enqueueOfflineMutation } from "@/services/offlineMutations/enqueue";
import { drainOfflineMutations } from "@/services/offlineMutations/replay";
import {
  activeOidcKey,
  recoverFromUnauthorized,
} from "@/services/oidc/session";
import type {
  AlbumID3,
  AlbumList2,
  Child,
} from "@/services/openSubsonic/types";
import {
  clearInterruption,
  forgetPosition,
  hasInterruption,
  interruptionSawOutage,
  lastKnownPosition,
  manualResumePosition,
  noteConnectionLost,
  noteInterruption,
  notePauseIntent,
  notePosition,
  restartedPosition,
  takeAutoResume,
} from "@/services/outageResume";
import {
  clearTranscodeRetried,
  hasTranscodeRetried,
  mustStreamOverOffline,
  noteDownloadFallback,
  noteStreamOverOffline,
  noteTranscodeRetried,
} from "@/services/playback/decodeFallback";
import useLoadedSource, {
  type LoadedSource,
  setLoadedSource,
} from "@/services/playback/loadedSource";
import {
  onRemoteQueueTail,
  onRemoteTrackEnd,
  type QueueTailContinuation,
} from "@/services/playback/remoteAdvance";
// Not through targets.ts: that imports cast/upnp/jukebox, which import this
// file, so at boot its exports are still undefined when the subscription
// below runs. remoteTarget.ts imports nothing.
import {
  type RemoteTarget,
  subscribeRemoteChange,
} from "@/services/playback/remoteTarget";
import { shouldStreamOverDownload } from "@/services/playback/streamOverDownload";
import { activeRemoteTarget } from "@/services/playback/targets";
import {
  notePlaybackRateChanged,
  playbackReportEnabled,
  reportPaused,
  reportProgress,
  reportStarting,
  reportStopped,
} from "@/services/playbackReport";
import { invalidatePlayCountQueries } from "@/services/playCountQueries";
import { stopPlayQueueSync } from "@/services/playQueueSync";
import {
  clearPodcastProgress,
  flushPodcastProgress,
  getPodcastResumePosition,
  isPodcastTrack,
  markPodcastTrackFinished,
  recordPodcastProgress,
  resetPodcastProgressRuntime,
} from "@/services/podcastProgress";
import { maybeMixBetween } from "@/services/queueStyle/mixBetween";
import {
  armResume,
  armResumeAt,
  clearResumePosition,
  getResumePosition,
  loadResumePositions,
  noteFreshStart,
  notePlaybackTrack,
  recordResumePosition,
  settleResume,
} from "@/services/resumePositions";
import { maybeRequestReview, noteCountedPlay } from "@/services/reviewPrompt";
import { isActiveServerUrl, rewriteQueueRoutes } from "@/services/routeSwap";
import {
  authHeadersForUrl,
  customHeadersForUrl,
  mergeCustomHeaders,
} from "@/services/serverHeaders";
import {
  checkSleepTimerExpiry,
  consumeSleepEndOfChapter,
  consumeSleepEndOfTrack,
  registerSleepTimerExpiryHandler,
  useSleepTimer,
} from "@/services/sleepTimer";
import {
  cachedTrackUri,
  evictTracks,
  touchCachedTrack,
} from "@/services/trackCache";
import useActivity from "@/stores/activity";
import {
  clampPodcastPlaybackRate,
  type MediaControlButton,
  useAppBase,
} from "@/stores/app";
import { registerLogoutHandler, useAuthBase } from "@/stores/auth";
import { hiddenReasonNow, withoutHiddenFromStart } from "@/stores/hiddenTracks";
import useOffline from "@/stores/offline";
import usePlaybackNotice from "@/stores/playbackNotice";
import usePlayHistory from "@/stores/playHistory";
import usePlaylists from "@/stores/playlists";
import useQueue, {
  nextRepeatMode,
  type QueueSource,
  type QueueTrack,
  resolveSourceShuffle,
} from "@/stores/queue";
import useRadioNowPlaying, {
  withLiveRadioSong,
} from "@/stores/radioNowPlaying";
import { queueTrackArtwork } from "@/utils/artwork";
import {
  locateInBook,
  nextChapterStart,
  previousChapterStart,
} from "@/utils/audiobookTimeline";
import { canFinishTrack } from "@/utils/playbackEnd";
import { parseRadioStreamTitle } from "@/utils/radioStreamTitle";
import { computeReplayGainFactor } from "@/utils/replayGain";
import { isLibraryTrack, isSpokenWordTrack } from "@/utils/trackSource";

// Native engine calls (pause/seek/lock-screen/…) can throw while the
// underlying player is mid-teardown or the media isn't loaded yet; those
// failures are expected and safe to ignore, but surface them in dev so real
// regressions aren't silent.
function logSwallowed(label: string, error: unknown) {
  if (__DEV__) console.warn(`[player] ${label}`, error);
}

// A single ExoPlayer/AVPlayer instance drives all playback. Track changes load
// the next source onto this same player from the `didJustFinish` handler.
const player = createAudioPlayer(null, { updateInterval: 250 });
let loadedTrackId: string | null = null;

// Sleep-timer fade-out: rather than cut playback dead when the minutes timer
// expires, ramp the volume to zero over this window, then pause. Driven by the
// native playback-status ticks (which keep firing during background playback),
// so it works with the screen off. `sleepFadeUntil` is the ramp's end timestamp
// and `sleepFadeFromVolume` the volume to fade from / restore afterwards.
const SLEEP_FADE_MS = 8000;
let sleepFadeUntil: number | null = null;
let sleepFadeFromVolume = 1;

function cancelSleepFade() {
  if (sleepFadeUntil == null) return;
  sleepFadeUntil = null;
  player.volume = sleepFadeFromVolume;
}

let isLoading = false;
let playbackInitialized = false;
// Endless playback extends the queue with similar tracks when it runs dry.
// `endlessFetchInFlight` guards a single in-flight fetch. `endlessTried` is the
// seed already fetched for and the queue it was fetched against, so the prefetch
// fires once per tail (the status listener ticks ~4×/s). Any queue write since
// (a new queue, the tracks it appended being removed, a hide) makes it worth
// another fetch: what comes back depends on what is already queued. The tail
// track always gets a try of its own, so a fetch that came back empty earlier
// (the similarity tiers turn a dropped connection into an empty list) can't end
// playback there.
// `trackRadioSeedId` holds back the prefetch while track radio fills the queue
// behind its seed, which would otherwise queue the same similar tracks twice.
// `endlessResume` is set when the tail track finished mid-fetch, so the in-flight
// extension must advance onto the first appended track and start it rather than
// just append, on this device or on whichever remote output finished it.
let endlessFetchInFlight = false;
let endlessTried: {
  seedId: string;
  queue: QueueTrack[];
  index: number | null;
  empty: boolean;
  failed: boolean;
} | null = null;
let trackRadioSeedId: string | null = null;
let endlessResume:
  | (QueueTailContinuation & {
      trackId: string;
      index: number;
      target: RemoteTarget | null;
    })
  | null = null;

// A resume seek can't be applied the instant a source is replaced — expo-audio
// may not have the media ready, and the bookmark map may still be loading. We
// arm the target here and (re)apply it from the status listener once the player
// reports the track is ready, clearing it after the first application.
let pendingResumeId: string | null = null;
let pendingResumeAt = 0;
// Where the user seeked to between the launch and the first play. That play
// loads the restored track afresh, from its saved position otherwise.
let pickedStart: { id: string; at: number } | null = null;
// The track the engine last reported playing, so its position is known. Cleared
// on every load: a pause reported after a skip or a server switch carries the
// outgoing source's position, which must not be saved against the new track.
let positionTrackId: string | null = null;

export function getActivePlayer(): AudioPlayer {
  return player;
}

let nowPlayingScrobbledId: string | null = null;
let submittedScrobbleId: string | null = null;
// playbackReport path only: the track id whose early classic scrobble is in
// flight, landed, or queued for replay. Used to set ignoreScrobble on the final
// "stopped" report so the server doesn't double-count. Set when the scrobble is
// *sent*, not when it resolves: a request can take up to the axios timeout to
// settle, and a track that ends before then would otherwise be counted on
// "stopped" and again when the queued scrobble is replayed. Cleared only if the
// server answered and refused, so that play falls back to the stopped-count.
let earlyScrobbledId: string | null = null;
let scrobbleStartedAt: number | null = null;
// A remote play already under way when this run picked it up, so its start lies
// before the first time this run saw it.
let adoptedPlay: { id: string; startedAt: number } | null = null;
// ListenBrainz and Last.fm each get their own "already submitted this track"
// marker rather than sharing `submittedScrobbleId`: they are enabled
// independently, and a single marker would let whichever ran first suppress the
// other for the rest of the track.
let listenBrainzSubmittedId: string | null = null;
let lastFmSubmittedId: string | null = null;
// Tracks the last observed playing flag so the status listener can detect the
// play→pause edge for playbackReport's "paused" report.
let wasPlaying = false;
// The last playback error string reported, so a non-null `status.error` that
// repeats across status ticks is only sent to Sentry once.
let lastReportedPlaybackError: string | null = null;
// Tracks skipped because this device can't decode them and no transcode was left
// to try. Cleared once anything plays, so a queue made only of such tracks (or a
// repeat-all loop over one) stops instead of cycling through them forever.
const unsupportedSkippedIds = new Set<string>();
// When each track last got a token-refresh retry (single sign-on), so a proxy
// that keeps refusing fresh tokens can't loop reload → error → reload.
const tokenRetriedAt = new Map<string, number>();
const TOKEN_RETRY_WINDOW_MS = 60_000;

function isScrobblable(track: QueueTrack): boolean {
  return !isSpokenWordTrack(track);
}

function reportNowPlaying(track: QueueTrack) {
  if (nowPlayingScrobbledId === track.id) return;
  nowPlayingScrobbledId = track.id;
  scrobbleStartedAt =
    adoptedPlay?.id === track.id ? adoptedPlay.startedAt : Date.now();
  adoptedPlay = null;
  // Log every track the user actually starts playing to the Activity feed,
  // decoupled from the scrobble-count gate below so short/skipped plays (and the
  // very first track after navigating to a list) still register.
  if (isScrobblable(track) && !track.isRadio) {
    useActivity.getState().recordPlay(track, useQueue.getState().source);
  }
  if (!isScrobblable(track)) return;
  // Independent of the server's now-playing: ListenBrainz and Last.fm have their
  // own, and a user may be scrobbling there while the server does nothing. Each
  // is a no-op unless that integration is connected and enabled.
  submitNowPlayingToListenBrainz(track);
  submitNowPlayingToLastFm(track);
  // On playbackReport-capable servers the server scrobbles from our state
  // reports, so we emit "starting" instead of the classic now-playing scrobble.
  if (playbackReportEnabled()) {
    reportStarting(track.id, getPlaybackRateFor(track));
  } else {
    scrobble(track.id, { submission: false }).catch(() => {});
  }
}

// Optimistically move a track's album to the front of every cached "recent"
// album list (the Home carousel and the home-screen widget's strip both read
// these). Called at the moment the play is counted — not at track start — so a
// quick skip never populates the sections. Reuses the album's existing cache
// entry when present so we don't drop metadata, else synthesises a minimal one
// from the queue track. The setQueriesData write fires the query-cache
// subscription in services/widget.ts, so the widget updates in the same tick.
function hoistAlbumToRecent(track: QueueTrack) {
  const albumId = typeof track.albumId === "string" ? track.albumId : null;
  if (!albumId) return;
  queryClient.setQueriesData<{ albumList2?: AlbumList2 }>(
    {
      predicate: (query) => {
        const [name, params] = query.queryKey as [
          string,
          { type?: string } | undefined,
        ];
        return name === "albumList2" && params?.type === "recent";
      },
    },
    (old) => {
      const existing = old?.albumList2?.album;
      if (!existing) return old;
      if (existing[0]?.id === albumId) return old;
      const prev = existing.find((a) => a.id === albumId);
      const hoisted: AlbumID3 = prev
        ? { ...prev, played: new Date() }
        : {
            id: albumId,
            name: typeof track.album === "string" ? track.album : "",
            coverArt:
              typeof track.coverArt === "string" ? track.coverArt : undefined,
            artist: typeof track.artist === "string" ? track.artist : undefined,
            artistId:
              typeof track.artistId === "string" ? track.artistId : undefined,
            created: new Date(),
            duration: 0,
            songCount: 0,
            played: new Date(),
          };
      return {
        ...old,
        albumList2: {
          ...old?.albumList2,
          album: [hoisted, ...existing.filter((a) => a.id !== albumId)],
        },
      };
    },
  );
}

// Optimistically bump the played track's playCount in the cached "most played
// tracks" lists and re-sort, so the Home carousel reorders in the same tick the
// server does (a track tied on play count visibly moves up without a refetch).
// A track not already in the cached list is left to the invalidation refetch in
// scheduleRecentlyPlayedRefresh to pull in.
function bumpMostPlayedTracks(trackId: string) {
  const bump = (song: Child[]): Child[] | null => {
    if (!song.some((s) => s.id === trackId)) return null;
    return song
      .map((s) =>
        s.id === trackId ? { ...s, playCount: (s.playCount ?? 0) + 1 } : s,
      )
      .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0));
  };

  queryClient.setQueriesData<{ songs?: { song?: Child[] } }>(
    { predicate: (query) => query.queryKey[0] === "mostPlayedSongs" },
    (old) => {
      const bumped = old?.songs?.song && bump(old.songs.song);
      if (!bumped) return old;
      return { ...old, songs: { ...old?.songs, song: bumped } };
    },
  );

  queryClient.setQueriesData<{
    pages: { songs?: { song?: Child[] } }[];
    pageParams: unknown[];
  }>(
    { predicate: (query) => query.queryKey[0] === "mostPlayedSongs:infinite" },
    (old) => {
      if (!old) return old;
      let changed = false;
      const pages = old.pages.map((page) => {
        const bumped = page?.songs?.song && bump(page.songs.song);
        if (!bumped) return page;
        changed = true;
        return { ...page, songs: { ...page.songs, song: bumped } };
      });
      return changed ? { ...old, pages } : old;
    },
  );
}

// The single "this play is now counted" side effect, called from each site that
// submits a scrobble. Both the Home carousels and the Queue screen's Recently
// played tab must reflect a play at the same moment the server does — and never
// on a quick skip.
function notePlayCounted(track: QueueTrack) {
  hoistAlbumToRecent(track);
  bumpMostPlayedTracks(track.id);
  usePlayHistory.getState().recordPlay(track);
  noteCountedPlay();
}

type ServerScrobbleOutcome = "landed" | "queued" | "refused";

// Sends the counted play to the server, or parks it in the offline queue when
// the server can't be reached so it is replayed with its original `time` once
// it can. A scrobble failure is invisible to the user, so unlike a star the
// queue is the only way the play survives — hence a request that dies on the
// wire is queued too, not just one attempted while known-offline. A server
// that answered and refused is not queued: replaying it would only be refused
// again.
//
// An index-backed library (local, SMB, WebDAV) records the play in the
// on-device SQLite index, which never needs the share to be reachable — so it
// is written straight away rather than parked, or the local "recent"/"frequent"
// lists would lag for the whole stretch the share is out of reach.
async function submitServerScrobble(
  id: string,
  time: number,
  positionSeconds: number,
): Promise<ServerScrobbleOutcome> {
  const park = (): ServerScrobbleOutcome => {
    enqueueOfflineMutation(queryClient, {
      type: "scrobble",
      id,
      time,
      positionSeconds,
    });
    return "queued";
  };
  const needsServer = !isIndexBacked();
  if (needsServer && !getIsEffectivelyOnline()) return park();
  try {
    await scrobble(id, { submission: true, time, positionSeconds });
    return "landed";
  } catch (error) {
    if (!needsServer || !isNetworkNoise(error)) return "refused";
    const outcome = park();
    // The replay loop only wakes on an offline→online edge; an item queued while
    // nominally online would otherwise wait for the next one.
    void drainOfflineMutations();
    return outcome;
  }
}

// Every counted play — the server scrobble, ListenBrainz and Last.fm — waits
// for half the track or four minutes. The server forwards a counted play to its
// own linked scrobblers straight away (issue #222), so counting it any earlier
// would scrobble skipped tracks there.
//
// Jellyfin's scrobbler plugins re-check the reported position against the
// server's own runtime, which the engine's duration and the whole-second
// metadata duration can both undershoot slightly. Landing exactly on the
// halfway mark would then read as 49.99% and be dropped.
const THRESHOLD_MARGIN_SECONDS = 1;

function reachedSubmissionThreshold(position: number, duration: number) {
  return (
    isSubmittableDuration(duration) &&
    position >= submissionThresholdSeconds(duration) + THRESHOLD_MARGIN_SECONDS
  );
}

// Queued rather than sent, so it survives being offline.
function maybeSubmitListen(
  current: QueueTrack,
  position: number,
  duration: number,
) {
  if (!reachedSubmissionThreshold(position, duration)) return;
  const startedAt = scrobbleStartedAt ?? Date.now();
  if (listenBrainzSubmittedId !== current.id) {
    listenBrainzSubmittedId = current.id;
    enqueueListen(current, startedAt);
  }
  if (lastFmSubmittedId !== current.id) {
    lastFmSubmittedId = current.id;
    enqueueLastFmScrobble(current, startedAt);
  }
}

function maybeSubmitScrobble(
  playing: boolean,
  position: number,
  reportedDuration: number,
) {
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  if (!isScrobblable(current)) return;
  // The longer of the engine's and the server's idea of the length, so a play is
  // never counted before the server would agree half of it was heard. A
  // transcoded or chunked stream of unknown length reports 0, which simply
  // loses to the metadata.
  const duration = Math.max(reportedDuration || 0, current.duration || 0);

  // Before the playbackReport branch below, which returns early: ListenBrainz
  // submission is independent of how the *server* counts a play, so it must run
  // on both paths.
  if (playing) maybeSubmitListen(current, position, duration);

  if (playbackReportEnabled()) {
    // Progress reports keep the server's now-playing session alive. Only while
    // actually playing, so a paused tick doesn't flip the server back to playing.
    if (playing) reportProgress(position * 1000);
    // The server would otherwise only count the play on "stopped" (i.e. at track
    // end, and never if the app dies first), so count it ourselves with a classic
    // scrobble once the threshold is reached. resetScrobbleState() then finalises
    // the track with ignoreScrobble so the server doesn't count it a second time.
    if (
      playing &&
      submittedScrobbleId !== current.id &&
      reachedSubmissionThreshold(position, duration)
    ) {
      const id = current.id;
      submittedScrobbleId = id;
      earlyScrobbledId = id;
      notePlayCounted(current);
      // A queued play is ours to count too: it reaches the server on replay, so
      // the final "stopped" must still carry ignoreScrobble or connectivity
      // returning mid-track would count it twice. The current-track guard keeps
      // a late refusal from clearing the marker of whatever plays next.
      void submitServerScrobble(
        id,
        scrobbleStartedAt ?? Date.now(),
        position,
      ).then((outcome) => {
        if (outcome === "refused") {
          if (nowPlayingScrobbledId === id) earlyScrobbledId = null;
          return;
        }
        if (outcome === "landed") scheduleRecentlyPlayedRefresh();
      });
    }
    return;
  }

  if (submittedScrobbleId === current.id) return;
  if (!reachedSubmissionThreshold(position, duration)) return;
  submittedScrobbleId = current.id;
  notePlayCounted(current);
  void submitServerScrobble(
    current.id,
    scrobbleStartedAt ?? Date.now(),
    position,
  ).then((outcome) => {
    if (outcome === "landed") scheduleRecentlyPlayedRefresh();
  });
}

function resetScrobbleState() {
  // If our early count for this track (playbackReport path) was sent and not
  // refused, tell the server to ignore the scrobble on "stopped" so the play
  // isn't counted twice.
  const countedThisTrackEarly =
    earlyScrobbledId != null && earlyScrobbledId === nowPlayingScrobbledId;
  // When we didn't count early, a finished playbackReport track may have been
  // counted by the server's own stopped-threshold (short tracks, or a refused
  // early scrobble) — refresh to reconcile. If we already counted early we
  // hoisted + refreshed back then, so skip the redundant refetch here.
  if (
    playbackReportEnabled() &&
    nowPlayingScrobbledId &&
    !countedThisTrackEarly
  ) {
    scheduleRecentlyPlayedRefresh();
  }
  // Finalise the outgoing track for the playbackReport path before clearing
  // local state. No-op when no track is being reported or the extension is off.
  reportStopped(countedThisTrackEarly);
  nowPlayingScrobbledId = null;
  submittedScrobbleId = null;
  earlyScrobbledId = null;
  scrobbleStartedAt = null;
  adoptedPlay = null;
  listenBrainzSubmittedId = null;
  lastFmSubmittedId = null;
}

// A jukebox or renderer plays on while the app is dead, so the run before this
// one may have counted the current play already. Past the threshold there is no telling,
// and counting it again would scrobble it twice: leave it counted.
export function adoptRemotePlayInProgress(positionSeconds: number) {
  const current = useQueue.getState().getCurrent();
  if (!current || nowPlayingScrobbledId === current.id) return;
  adoptedPlay = {
    id: current.id,
    startedAt: Date.now() - positionSeconds * 1000,
  };
  if (!reachedSubmissionThreshold(positionSeconds, current.duration ?? 0)) {
    return;
  }
  submittedScrobbleId = current.id;
  earlyScrobbledId = current.id;
  listenBrainzSubmittedId = current.id;
  lastFmSubmittedId = current.id;
}

// A track that played to its end counts even if it never crossed the threshold
// while playing: a stream of unknown length has nothing to halve, so how long
// it played *is* its duration. maybeSubmitListen's own id guard makes a second
// call a no-op.
function countFinishedPlay(track: QueueTrack, played: number) {
  if (!isScrobblable(track)) return;
  if (!playbackReportEnabled() && submittedScrobbleId !== track.id) {
    submittedScrobbleId = track.id;
    notePlayCounted(track);
    void submitServerScrobble(
      track.id,
      scrobbleStartedAt ?? Date.now(),
      played,
    ).then((outcome) => {
      if (outcome === "landed") scheduleRecentlyPlayedRefresh();
    });
  }
  maybeSubmitListen(track, played, played);
}

// A renderer or Cast receiver fetches the stream itself, which no server counts
// as a play (issue #237), and the local engine is parked meanwhile, so its ticks
// say nothing. Drive the same announce/count pipeline from the target's state.
// The jukebox too (issue #323): no server forwards a jukebox play to its
// scrobblers, and Navidrome and gonic don't even count it. Airsonic does count
// it, so there a jukebox play adds two to the play count, as with DSub.
subscribeRemoteChange(() => {
  const remote = activeRemoteTarget();
  if (!remote) return;
  // The receiver reads the stream itself, so nothing here hears its songs.
  useRadioNowPlaying.getState().setSong(null);
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  const { playing, buffering, currentTime, duration } = remote.readSnapshot();
  if (isAudiobookTrack(current) && !buffering) {
    recordAudiobookProgress(current, currentTime, { playing });
    if (
      playing &&
      consumeSleepEndOfChapter(
        current.audiobookItemId,
        bookTimeOf(current, currentTime),
        audiobookChapterEndAt,
      )
    ) {
      pause();
      return;
    }
  }
  if (!playing) {
    if (wasPlaying && !buffering) reportPaused(currentTime * 1000);
    wasPlaying = false;
    // A play is only counted while it plays. A stopped renderer still reports
    // the position it ended at, and once the track end has reset the state
    // that would read as a fresh play already past its threshold.
    return;
  }
  reportNowPlaying(current);
  wasPlaying = true;
  maybeSubmitScrobble(true, currentTime, duration);
  maybePrefetchEndless(currentTime, duration);
  maybeMixBetween(currentTime);
});

onRemoteTrackEnd((track) => {
  // The receiver's end is the only finish signal for an episode whose feed
  // declared no duration: the outgoing-progress flush can't hit the end guard.
  if (isPodcastTrack(track)) markPodcastTrackFinished(track);
  markAudiobookTrackFinished(track);
  countFinishedPlay(
    track,
    track.duration || activeRemoteTarget()?.getCurrentTime() || 0,
  );
  // Repeat-one reloads the same track without a queue move, so nothing else
  // would start the next play over.
  resetScrobbleState();
});

// A counted play reorders the server-side "recent"/"frequent" lists, so nudge
// React Query to refetch them — reconciling the optimistic track bump in
// bumpMostPlayedTracks with server truth (new entrants, exact counts). Debounced
// so a burst of skips coalesces into one refetch; the refetch drives the
// widget's cache subscription in services/widget.ts.
let recentlyPlayedRefreshTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleRecentlyPlayedRefresh() {
  if (recentlyPlayedRefreshTimer) return;
  recentlyPlayedRefreshTimer = setTimeout(() => {
    recentlyPlayedRefreshTimer = null;
    void invalidatePlayCountQueries(queryClient);
  }, 1_500);
}

function getReplayGainFactor(track: QueueTrack): number {
  const { replayGainMode, replayGainPreampDb } = useAppBase.getState();
  return computeReplayGainFactor(track, replayGainMode, replayGainPreampDb);
}

// Seek amounts for the podcast transport controls. Asymmetric on purpose: back
// is for catching a missed sentence, forward is for skipping an ad break.
export const PODCAST_SEEK_BACKWARD_SECONDS = 15;
export const PODCAST_SEEK_FORWARD_SECONDS = 30;

// Speed only applies to spoken word — a music track always plays at 1×, so a
// rate left over from a podcast never bleeds into the next album.
export function getPlaybackRateFor(track: QueueTrack | null): number {
  if (!isSpokenWordTrack(track)) return 1;
  return clampPodcastPlaybackRate(useAppBase.getState().podcastPlaybackRate);
}

// Must run after every player.replace(): the rate is a property of the engine,
// not of the source, but AVPlayer resets it when the item changes.
// `shouldCorrectPitch` keeps a sped-up voice from sounding like a chipmunk; it
// is the native default on both platforms but is set explicitly so a future
// default flip can't silently change how podcasts sound.
function applyPlaybackRate(track: QueueTrack | null) {
  try {
    player.shouldCorrectPitch = true;
    player.setPlaybackRate(getPlaybackRateFor(track));
  } catch (error) {
    logSwallowed("applyPlaybackRate", error);
  }
}

// Every media server can be asked for the fallback transcode: Subsonic/Navidrome
// through `format=`, Jellyfin through a forced opus profile on the universal
// endpoint (services/jellyfin/streaming.ts). Index-backed libraries play the
// file itself, so a retry there would just reload the same bytes.
function canTranscodeFallback(): boolean {
  return isServerTranscodeBackend();
}

// Distinguish a device codec/decoder failure (recoverable by transcoding) from
// a transient stream/network blip (which transcoding wouldn't fix).
function isDecodeError(message: string): boolean {
  return /mediacodec|decoder|decode/i.test(message);
}

// media3 puts only the failure *category* in PlaybackException.message —
// "Source error", "Unexpected runtime error", "Renderer error" — and keeps the
// real cause in a chain expo-audio doesn't forward. Only the renderer variant
// happens to name the codec, so isDecodeError above recognises a small minority
// of what a server transcode could actually fix: an unparseable container and a
// decoder that dies during init both arrive as one of these bare strings.
// Sentry bears that out — every reported failure so far carries
// `isDecodeError: false`, including ones whose bytes probe back as healthy audio
// (206, audio/flac) and ones the server answered with an empty body.
// So retry those too. It costs one request, `hasTranscodeRetried` caps it at one
// per track, and the track has already failed to play — there is nothing left to
// protect.
const ENGINE_GENERIC_FAILURE_RE =
  /source error|unexpected runtime error|renderer error/i;

// Raised by the expo-audio patch when the device has no decoder for the source's
// audio at all. media3 itself stays silent in that case: it skips the track,
// plays nothing, and reports no error.
function isUnsupportedFormatError(message: string): boolean {
  return /^unsupported audio format/i.test(message);
}

function canRetryAsTranscode(message: string): boolean {
  return (
    isDecodeError(message) ||
    isUnsupportedFormatError(message) ||
    ENGINE_GENERIC_FAILURE_RE.test(message)
  );
}

// Backends that stream a server-side transcode without a seekable length.
// Subsonic/Navidrome (format=/maxBitRate on /stream) and Jellyfin (the universal
// endpoint's AudioCodec/MaxStreamingBitrate); a seek within such a stream must
// reload it at an offset (Subsonic `timeOffset` / Jellyfin `StartTimeTicks`).
// Local files play off disk and are natively seekable.
function isServerTranscodeBackend(): boolean {
  const type = useAuthBase.getState().serverType;
  return type === "opensubsonic" || type === "navidrome" || type === "jellyfin";
}

// Whether loading this track *now* would give a server-transcoded stream, which
// is served without a seekable length so ExoPlayer can't seek within it (a
// seekTo just restarts it). Such a stream must instead be reloaded at an offset.
// False for anything played off a local URL (downloaded, radio, podcast) or the
// on-device library. True when the decode-error fallback forced a transcode, or
// the streaming settings predict one for this track.
// A prediction, so it only answers for a track that isn't loaded yet — once one
// is loaded, `isTranscodedStream` reports what its URL actually asked for.
function predictTranscodedStream(track: QueueTrack): boolean {
  if (track.isRadio || isSpokenWordTrack(track)) return false;
  if (!isServerTranscodeBackend()) return false;
  const downloaded = useOffline.getState().getDownloadedTrack(track.id);
  // The rule only ever streams the untouched original.
  if (downloaded && shouldStreamOverDownload(track.id, downloaded))
    return false;
  if (downloaded && !mustStreamOverOffline(track.id)) return false;
  // A prefetched copy plays off disk exactly like a download does, so it is
  // natively seekable and no `timeOffset` reload applies.
  if (!mustStreamOverOffline(track.id) && cachedTrackUri(track.id) != null)
    return false;
  if (hasTranscodeRetried(track.id)) return true;
  return trackTranscodeInfo(track).active;
}

// What the currently loaded stream actually is, recorded when its URL was built.
// The prediction depends on the network in use (the cellular streaming format
// and bitrate cap apply only on cellular), so re-deriving it later answers for
// the network the *seek* happens on, not the one the stream was loaded on:
// walking from cellular onto Wi-Fi mid-track would otherwise make a transcoded
// stream look seekable and a scrub restart it from the beginning.
let loadedTranscode: { trackId: string; active: boolean } | null = null;

// Whether the source now loaded in the engine is a server-transcoded stream.
// Falls back to the prediction for a track that isn't loaded yet (the resume
// decision in loadTrack, which runs before the URL exists).
function isTranscodedStream(track: QueueTrack): boolean {
  if (loadedTranscode?.trackId === track.id) return loadedTranscode.active;
  return predictTranscodedStream(track);
}

// Seconds a transcoded stream was requested to start at (Subsonic `timeOffset`).
// The reloaded stream's own clock restarts near 0, so this base is added back to
// every position read to recover the true track position. Reset to 0 on every
// normal (offset-free) load; set when a transcoded seek/resume reloads the URL.
let streamStartOffset = 0;

export function getStreamStartOffset(): number {
  return streamStartOffset;
}

function effectivePosition(raw: number): number {
  return raw + streamStartOffset;
}

// The OS media controls read the engine's own clock, which restarts near 0 on a
// stream reloaded at an offset, and take a stream served without a length for a
// live one. Tell them where a transcoded stream starts (null for any other
// source) so they show track time and hand their seeks back as `remoteSeek`.
// Must run right before the replace, so the new source's first update uses it.
function syncSessionStreamOffset(offsetSeconds: number | null) {
  try {
    player.setLockScreenStreamOffset(
      offsetSeconds == null ? null : Math.round(offsetSeconds * 1000),
    );
  } catch (error) {
    logSwallowed("syncSessionStreamOffset", error);
  }
}

// Resolve the freshest source for a track. Queue entries can become stale —
// a track enqueued before it was downloaded still holds its streamUrl, and
// vice versa. Always re-check the offline registry at load time. `timeOffset`
// starts a transcoded stream partway in (seek/resume) and only applies to the
// streamed branch — local/radio/podcast URLs are seekable and ignore it.
// expo-audio routes http(s) sources through an OkHttp data source, which sends
// `okhttp/*` as its User-Agent unless told otherwise — the signature Cloudflare
// scores as a bot. Identify the app the same way the API clients do. Ignored
// for offline/file sources, which never reach the network stack.
// The `Authorization` the loaded source was created with. ExoPlayer keeps it for
// every range request of the track, so under single sign-on it goes stale while
// the rest of the app moves on to refreshed tokens — see retryAfterTokenRefresh.
let loadedSourceAuthorization: string | undefined;

// The server route the loaded source streams from, or null when it isn't on the
// active server (a file, a radio stream, a third-party enclosure).
let loadedSourceRoute: string | null = null;

// `playing` as of the last status from a live source. A failed engine reports
// not playing whatever the user asked for, while a buffering one reports what
// they asked for, so this is what a recovery should restore.
let playingBeforeError = false;

function audioSource(uri: string) {
  const headers = mergeCustomHeaders(uri, { "User-Agent": USER_AGENT });
  loadedSourceAuthorization = headers.Authorization;
  loadedSourceRoute = isActiveServerUrl(uri)
    ? useAuthBase.getState().url
    : null;
  return { uri, headers };
}

// `transcoded` says whether the URL just built asks the server for a transcode,
// which is what makes the stream unseekable — recorded by the caller so a later
// seek doesn't have to re-derive it against a network that may have changed.
function resolveTrackUrl(
  track: QueueTrack,
  timeOffset?: number,
  // Ignore the stream-over-download rule: the engine already holds the file.
  opts?: { keepDownload?: boolean },
): {
  url: string;
  isOffline: boolean;
  transcoded: boolean;
  // A playable download exists, but the stream was chosen over it (see
  // shouldStreamOverDownload).
  streamedOverDownload: boolean;
} {
  // Internet radio streams its own absolute URL — there's no Subsonic
  // /stream?id endpoint for it, and it's never an offline download.
  if (track.isRadio && track.url)
    return {
      url: track.url,
      isOffline: false,
      transcoded: false,
      streamedOverDownload: false,
    };
  if (isAudiobookTrack(track)) {
    const resolved = audiobookPlaybackUrl(track);
    return {
      url: resolved?.url ?? "",
      isOffline: resolved?.isOffline ?? false,
      transcoded: false,
      streamedOverDownload: false,
    };
  }
  const downloaded = useOffline.getState().getDownloadedTrack(track.id);
  const downloadPlayable =
    downloaded != null &&
    !mustStreamOverOffline(track.id) &&
    downloadedFileIsReadable(downloaded.path);
  // A lossy copy of a lossless track gives way to the original on unmetered
  // Wi-Fi (and on mobile data when allowed). Skip the prefetch cache too: its copy may have been fetched on
  // cellular settings.
  const streamOverDownload =
    !opts?.keepDownload &&
    downloaded != null &&
    downloadPlayable &&
    shouldStreamOverDownload(track.id, downloaded);
  if (downloaded && downloadPlayable && !streamOverDownload)
    return {
      url: downloaded.path,
      isOffline: true,
      transcoded: false,
      streamedOverDownload: false,
    };
  // Then the prefetch cache (issue #163). Strictly after downloads: a download is
  // user-owned and permanent, a cache entry is speculative and evictable, so the
  // two never compete for the same track.
  if (!streamOverDownload && !mustStreamOverOffline(track.id)) {
    const cached = cachedTrackUri(track.id);
    if (cached) {
      touchCachedTrack(track.id);
      return {
        url: cached,
        isOffline: true,
        transcoded: false,
        streamedOverDownload: false,
      };
    }
  }
  if (track.source === "podcast" && track.url)
    return {
      url: track.url,
      isOffline: false,
      transcoded: false,
      streamedOverDownload: false,
    };
  return {
    url: streamUrl(track.id, {
      forceTranscode: hasTranscodeRetried(track.id),
      timeOffset,
    }),
    isOffline: false,
    transcoded: predictTranscodedStream(track),
    streamedOverDownload: streamOverDownload,
  };
}

function isPlayableNow(track: QueueTrack): boolean {
  if (isAudiobookTrack(track)) {
    if (audiobookPlaybackUrl(track)?.isOffline) return true;
    return isAudiobookServerReachable(track.audiobookItemId);
  }
  // Both on-disk answers are conditional on the same thing resolveTrackUrl
  // checks: a copy this device already failed to decode is not a copy that can
  // play, and claiming otherwise strands the skip-to-playable scan on a track
  // whose only remaining source is a server it may not be able to reach.
  const playsOffDisk = !mustStreamOverOffline(track.id);
  const downloaded = useOffline.getState().getDownloadedTrack(track.id);
  if (playsOffDisk && downloaded && downloadedFileIsReadable(downloaded.path))
    return true;
  // A prefetched copy is on disk right now, which is the whole point of the
  // cache: driving into a dead zone keeps playing instead of stalling, and the
  // skip-to-playable scans below route around whatever wasn't cached in time.
  if (playsOffDisk && cachedTrackUri(track.id) != null) return true;
  // Radio streams and third-party podcast enclosures play from an absolute URL
  // on another host (see resolveTrackUrl), so they only need the *device* online
  // — an unreachable server, which is the other half of what makes onlineManager
  // report offline, doesn't stop them. Server-hosted podcast episodes bake the
  // server's own stream URL, so they stay on the server-reachability check.
  const playsOffServer =
    (track.isRadio || track.source === "podcast") &&
    !!track.url &&
    !isActiveServerUrl(track.url);
  if (playsOffServer) return getIsOnline();
  return onlineManager.isOnline();
}

// Resolve a requested start index onto a track that can actually play right
// now. loadAndPlay only ever walks *forward* (wrapping only under repeat-all),
// so starting on an unplayable track whose only playable siblings sit behind it
// would strand the player — scan forward first, then fall back to the earlier
// ones. Returns null when nothing in the list can play.
function resolvePlayableStartIndex(
  tracks: QueueTrack[],
  startIndex: number,
): number | null {
  const from = Math.min(Math.max(startIndex, 0), tracks.length);
  for (let i = from; i < tracks.length; i += 1) {
    if (isPlayableNow(tracks[i])) return i;
  }
  for (let i = 0; i < from; i += 1) {
    if (isPlayableNow(tracks[i])) return i;
  }
  return null;
}

// Walk forward from a starting queue index to find the next track that is
// playable right now (always true online; offline this means downloaded).
// Respects repeat-all wrap. Returns null when nothing in the queue can play.
function findNextPlayableIndex(startIndex: number): number | null {
  const s = useQueue.getState();
  if (s.queue.length === 0) return null;
  const len = s.queue.length;
  const wrap = s.repeatMode === "all";
  let i = startIndex;
  let scanned = 0;
  while (scanned < len) {
    if (i < 0 || i >= len) {
      if (!wrap) return null;
      i = (i + len) % len;
    }
    if (isPlayableNow(s.queue[i])) return i;
    i += 1;
    scanned += 1;
  }
  return null;
}

// Whether the player currently owns the OS lock-screen / media-notification
// controls. Lets applyLockScreen pick the cheap metadata-only update over a
// full (re)activation once the controls are already up.
let lockScreenActive = false;
// The track the controls are currently showing. Distinct from loadedTrackId
// because a remote target (jukebox, UPnP renderer) drives the controls while
// nothing is loaded on the local engine at all.
let lockScreenTrackId: string | null = null;
// The artwork they carry, so a text-only refresh doesn't look it up again.
let lockScreenArtwork: string | undefined;
// The upcoming track whose cover warmNextLockScreenArtwork last mirrored.
let warmedNextTrackId: string | null = null;

// Empty/undefined fields must be passed as undefined, not "": the native
// expo-audio Metadata record parses `artworkUrl` into a java.net.URL, and a ""
// (returned for local tracks without cover art) throws MalformedURLException and
// rejects the whole call.
function toLockScreenMetadata(track: QueueTrack, artworkUrl?: string) {
  const shown = withLiveRadioSong(track);
  return {
    title: shown.title || undefined,
    artist: shown.artist || undefined,
    albumTitle: shown.album || undefined,
    artworkUrl: artworkUrl || undefined,
    // Seconds → ms. Gives the media notification an authoritative duration so it
    // doesn't rely on the player's live content duration (which is unknown for
    // transcoded streams served without a length).
    durationMs:
      track.duration && track.duration > 0
        ? Math.round(track.duration * 1000)
        : undefined,
  };
}

// Mirror the cover locally and hand the OS controls the file, replacing whatever
// artwork the initial metadata carried. See services/lockScreenArtwork.ts for
// why the native fetch can't be authenticated. A cover the mirror can't get is
// one the native fetch couldn't show either, so it gets the placeholder.
async function upgradeLockScreenArtwork(
  p: AudioPlayer,
  track: QueueTrack,
  remoteUrl: string,
  shownArtwork: string | undefined,
) {
  const local =
    (await ensureArtworkCached(remoteUrl)) ?? lockScreenPlaceholderUri();
  // The download outlived the track it was for, or the controls were torn down
  // while it ran — either way this metadata is no longer the current one.
  if (
    !local ||
    local === shownArtwork ||
    lockScreenTrackId !== track.id ||
    !lockScreenActive
  ) {
    return;
  }
  try {
    p.updateLockScreenMetadata(toLockScreenMetadata(track, local));
    lockScreenArtwork = local;
  } catch (error) {
    logSwallowed("upgradeLockScreenArtwork", error);
  }
}

function nativeCanFetchArtwork(url: string): boolean {
  return (
    getIsEffectivelyOnline() &&
    !customHeadersForUrl(url) &&
    !authHeadersForUrl(url)
  );
}

function applyLockScreen(p: AudioPlayer, track: QueueTrack) {
  lockScreenTrackId = track.id;
  const artwork = queueTrackArtwork(track);
  const remoteArtwork = isRemoteArtwork(artwork) ? artwork : undefined;
  const localArtwork = artwork && /^file:/i.test(artwork) ? artwork : undefined;
  const cached = cachedArtworkUri(remoteArtwork, { verify: true });
  // Prefer the mirrored file. Failing that, pass the remote URL only when it
  // would actually load: the bare native fetch carries no headers or bearer
  // token, and can't reach a server we can't. Anything else (no cover, or one
  // the native URL parser rejects) gets the placeholder.
  const initialArtwork =
    cached ??
    localArtwork ??
    (remoteArtwork && nativeCanFetchArtwork(remoteArtwork)
      ? remoteArtwork
      : lockScreenPlaceholderUri());
  lockScreenArtwork = initialArtwork;
  const metadata = toLockScreenMetadata(track, initialArtwork);
  // try/catch keeps a rejected metadata update from aborting playback.
  try {
    if (lockScreenActive) {
      // The player already owns the controls — refresh metadata in place.
      // setActiveForLockScreen would tear down and rebuild the native
      // MediaSession (notification flicker / vanish on every track change);
      // updateLockScreenMetadata does not.
      p.updateLockScreenMetadata(metadata);
    } else {
      p.setActiveForLockScreen(true, metadata, {
        showSeekBackward: true,
        showSeekForward: true,
        showSkipPrevious: true,
        showSkipNext: true,
      });
      lockScreenActive = true;
    }
  } catch (error) {
    logSwallowed("applyLockScreen", error);
  }
  // Fire-and-forget: the controls are already up with text, and the artwork
  // lands a moment later. Skipped when the cover is already mirrored (the
  // metadata above carries it) or isn't a remote URL to begin with.
  if (remoteArtwork && !cached) {
    void upgradeLockScreenArtwork(p, track, remoteArtwork, initialArtwork);
  }
  warmedNextTrackId = null;
  warmNextLockScreenArtwork();
}

// A local cover is decoded in the same session update as the title, a remote
// one only in a later update. Some car launchers read the session once per
// track and never see that later update (#305), so the upcoming cover is
// mirrored ahead of the track change, and again whenever a queue edit
// changes which track is next.
function warmNextLockScreenArtwork() {
  const { currentIndex, queue } = useQueue.getState();
  if (currentIndex == null) return;
  const nextIndex = findNextPlayableIndex(currentIndex + 1);
  const next =
    nextIndex == null || nextIndex === currentIndex ? null : queue[nextIndex];
  if (!next || next.id === warmedNextTrackId) return;
  warmedNextTrackId = next.id;
  void ensureArtworkCached(queueTrackArtwork(next));
}

function clearLockScreen(p: AudioPlayer) {
  try {
    p.clearLockScreenControls();
  } catch (error) {
    logSwallowed("clearLockScreenControls", error);
  }
  lockScreenActive = false;
  lockScreenTrackId = null;
}

type MediaButton = NonNullable<Parameters<AudioPlayer["setMediaButtons"]>[0]>;

const REPEAT_MEDIA_BUTTONS = {
  off: "repeatOff",
  all: "repeatAll",
  one: "repeatOne",
} as const;

// The favorite the notification button asked for, shown until the star lands
// in the queue so the heart flips on tap rather than after the round trip.
let pendingFavorite: { id: string; starred: boolean } | null = null;
let pushedMediaButtons: string | null = null;

// The same heart for controls that draw their own (the Android Auto player):
// null when the current track can't be favorited.
let currentFavorite: boolean | null = null;
const favoriteListeners = new Set<(favorite: boolean | null) => void>();

export function getCurrentFavorite(): boolean | null {
  return currentFavorite;
}

export function subscribeCurrentFavorite(
  listener: (favorite: boolean | null) => void,
): () => void {
  favoriteListeners.add(listener);
  return () => {
    favoriteListeners.delete(listener);
  };
}

function publishCurrentFavorite(track: QueueTrack | null) {
  const heart = isLibraryTrack(track) ? isTrackFavorite(track) : null;
  if (heart === currentFavorite) return;
  currentFavorite = heart;
  for (const listener of favoriteListeners) listener(heart);
}

function isTrackFavorite(track: QueueTrack): boolean {
  return pendingFavorite?.id === track.id
    ? pendingFavorite.starred
    : !!track.starred;
}

function nativeMediaButton(
  button: MediaControlButton | null,
  track: QueueTrack | null,
): MediaButton | null {
  if (button === "seekBackward" || button === "seekForward") return button;
  if (!button || !isLibraryTrack(track)) return null;
  const queue = useQueue.getState();
  switch (button) {
    case "favorite":
      return isTrackFavorite(track) ? "favoriteOn" : "favoriteOff";
    case "shuffle":
      return queue.shuffle ? "shuffleOn" : "shuffleOff";
    case "repeat":
      return REPEAT_MEDIA_BUTTONS[queue.repeatMode];
  }
}

function syncMediaButtons() {
  const track = useQueue.getState().getCurrent();
  publishCurrentFavorite(track);
  const { mediaControlsLeft, mediaControlsRight } = useAppBase.getState();
  const left = nativeMediaButton(mediaControlsLeft, track);
  const right = nativeMediaButton(mediaControlsRight, track);
  const key = `${left}|${right}`;
  if (key === pushedMediaButtons) return;
  try {
    player.setMediaButtons(left, right);
    pushedMediaButtons = key;
  } catch (error) {
    logSwallowed("setMediaButtons", error);
  }
}

// The OS session reports these to other apps and accessories instead of the
// engine's own modes: the engine only ever holds the current track, so a car
// that set its repeat mode there looped that track forever (issue #232).
let pushedQueueModes: string | null = null;

function syncQueueModes() {
  const queue = useQueue.getState();
  const repeatMode = isLibraryTrack(queue.getCurrent())
    ? queue.repeatMode
    : null;
  const key = `${repeatMode}|${queue.shuffle}`;
  if (key === pushedQueueModes) return;
  try {
    player.setQueueModes(repeatMode, queue.shuffle);
    pushedQueueModes = key;
  } catch (error) {
    logSwallowed("setQueueModes", error);
  }
}

export async function toggleCurrentTrackFavorite() {
  const track = useQueue.getState().getCurrent();
  if (!isLibraryTrack(track) || pendingFavorite?.id === track.id) return;
  const starred = !track.starred;
  pendingFavorite = { id: track.id, starred };
  syncMediaButtons();
  try {
    await setStarred(queryClient, { id: track.id, song: track }, starred);
  } catch (error) {
    logSwallowed("toggleCurrentTrackFavorite", error);
  } finally {
    pendingFavorite = null;
    syncMediaButtons();
  }
}

// Put a track on the OS controls without loading anything locally. The only
// caller is the remote-playback mirror: a jukebox or renderer owns the audio, so
// loadTrack (the local path into applyLockScreen) never runs and the controls
// would otherwise keep showing whatever was playing before the handover.
export function pushLockScreenMetadata(track: QueueTrack | null) {
  if (!track) {
    clearLockScreen(player);
    return;
  }
  if (lockScreenTrackId === track.id && lockScreenActive) return;
  applyLockScreen(player, track);
}

function loadTrack(track: QueueTrack | null, autoplay: boolean) {
  const picked =
    autoplay && pickedStart?.id === track?.id ? pickedStart?.at : null;
  pickedStart = null;
  positionTrackId = null;
  forgetPosition();
  clearInterruption();
  useRadioNowPlaying.getState().setSong(null);
  if (!track) {
    player.pause();
    clearLockScreen(player);
    loadedTrackId = null;
    loadedTranscode = null;
    setLoadedSource(null);
    syncSessionStreamOffset(null);
    return;
  }
  isLoading = true;
  // Nothing is loaded for this track until the URL below is built, so the resume
  // decision falls back to the prediction rather than an earlier load's record.
  loadedTranscode = null;
  setLoadedSource(null);
  // A transcoded stream can't be seeked once loaded, so a saved bookmark is
  // baked into the URL as a Subsonic `timeOffset` (the stream starts there) and
  // the seek arming below is skipped. A seekable source keeps the arm-and-seek
  // resume path.
  // Podcasts resume from their own store on every play, not just for the launch
  // track — see services/podcastProgress.ts for why they can't use bookmarks.
  const resumeAt =
    picked ??
    (isAudiobookTrack(track)
      ? getAudiobookResumePosition(track)
      : isPodcastTrack(track)
        ? getPodcastResumePosition(track)
        : getResumePosition(track));
  // Only a play starts a track over: a silent load at 0 is no listening.
  if (!resumeAt && autoplay) noteFreshStart(track.id);
  const transcodeResume =
    resumeAt != null && resumeAt > 0 && isTranscodedStream(track);
  streamStartOffset = transcodeResume ? resumeAt : 0;
  const { url, isOffline, transcoded, streamedOverDownload } = resolveTrackUrl(
    track,
    transcodeResume ? resumeAt : undefined,
  );
  loadedTranscode = { trackId: track.id, active: transcoded };
  setLoadedSource({
    trackId: track.id,
    kind: isOffline ? "disk" : "stream",
    transcoded,
    overDownload: streamedOverDownload,
  });
  reportBreadcrumb("player", "load", {
    trackId: track.id,
    source: track.source,
    isOffline,
    isRadio: track.isRadio ?? false,
  });
  syncSessionStreamOffset(transcoded ? streamStartOffset : null);
  player.replace(audioSource(url));
  player.volume = getReplayGainFactor(track);
  applyPlaybackRate(track);
  applyLockScreen(player, track);
  // Moving the active track off the launch track disarms resume so returning
  // to it later starts at 0 rather than its stale bookmark.
  notePlaybackTrack(track.id);
  // Resume long tracks from their saved bookmark position. Arm the seek so the
  // status listener re-applies it once the media is ready, and try an
  // immediate best-effort seek too.
  if (resumeAt != null && !transcodeResume) {
    pendingResumeId = track.id;
    pendingResumeAt = resumeAt;
    try {
      player.seekTo(resumeAt);
    } catch (error) {
      logSwallowed("resume seek on load", error);
    }
  } else {
    pendingResumeId = null;
  }
  if (autoplay) {
    player.play();
    reportNowPlaying(track);
    playbackInitialized = true;
  }
  loadedTrackId = track.id;
  isLoading = false;
}

function loadAndPlay(
  track: QueueTrack | null,
  options: { continuingPlay?: boolean } = {},
) {
  if (!options.continuingPlay || track?.id !== nowPlayingScrobbledId) {
    resetScrobbleState();
  }
  if (track && !isPlayableNow(track)) {
    // Offline and this track isn't downloaded — hop forward to one that is.
    // Setting currentIndex re-fires the queue subscription which lands us
    // back here with the playable track.
    const q = useQueue.getState();
    const start = q.currentIndex != null ? q.currentIndex + 1 : 0;
    const nextIdx = findNextPlayableIndex(start);
    if (nextIdx != null) {
      q.setCurrentIndex(nextIdx);
      return;
    }
    // Nothing playable in the queue right now.
    player.pause();
    clearLockScreen(player);
    useRadioNowPlaying.getState().setSong(null);
    loadedTrackId = null;
    return;
  }
  loadTrack(track, true);
}

// Seconds before a track's end at which we start fetching the endless-playback
// extension, so the appended tracks are queued before playback runs dry and the
// end-of-track advance stays seamless instead of stalling on a network call.
const ENDLESS_PREFETCH_LEAD_SECONDS = 20;

// True when the queue is parked on its final track with no repeat — the point
// at which endless playback must extend it to keep going. Shuffle permutes the
// queue in place rather than traversing it endlessly, so it ends here too.
function atEndlessQueueTail(): boolean {
  return endlessTracksAhead() === 0;
}

function endlessTracksAhead(): number | null {
  const q = useQueue.getState();
  if (q.repeatMode !== "off" || q.currentIndex == null) return null;
  return Math.max(0, q.queue.length - 1 - q.currentIndex);
}

// With the prefetch cache on, endless playback keeps as many tracks queued
// ahead as the cache holds, so it always has something to fill (issue #324).
function endlessLookahead(): number {
  const { trackCacheEnabled, trackCacheCount, trackCacheOnCellular } =
    useAppBase.getState();
  if (!trackCacheEnabled || !getIsEffectivelyOnline()) return 0;
  if (!trackCacheOnCellular && getConnectionType() === "cellular") return 0;
  if (!getCapabilities(useAuthBase.getState().serverType).offlineDownload) {
    return 0;
  }
  return trackCacheCount;
}

// Keeps the finished track loaded so the player still shows it. Pausing comes
// first: the engine keeps playing after a seek on an ended track.
function stopAtQueueEnd() {
  try {
    player.pause();
    // Go through seekTo (not player.seekTo) so a transcoded stream is
    // reloaded at offset 0 and its streamStartOffset is cleared; a raw
    // seek would land at the start of the offset segment, leaving the
    // position stuck at the last seek point instead of the beginning.
    seekTo(0);
  } catch (error) {
    logSwallowed("stop at queue end", error);
  }
}

// Fetch similar tracks for `seed` and append them to the queue. Guarded to a
// single in-flight fetch. When the tail track finished while a fetch was still
// running (`endlessResume`), this also advances onto the first appended track
// and starts playback; otherwise the fresh tracks just sit at the end and the
// normal end-of-track advance picks them up gaplessly.
function extendEndlessQueue(seed: QueueTrack) {
  if (endlessFetchInFlight) return;
  endlessFetchInFlight = true;
  const tried = {
    seedId: seed.id,
    queue: useQueue.getState().queue,
    index: useQueue.getState().currentIndex,
    empty: false,
    failed: false,
  };
  endlessTried = tried;
  fetchEndlessExtension(seed)
    .then((fetched) => {
      const resume = takeEndlessResume();
      const { queue } = useQueue.getState();
      // A new queue, or another extension, took over the tail meanwhile.
      if (queue[queue.length - 1]?.id !== seed.id) {
        if (resume && !atEndlessQueueTail()) advanceEndlessResume(resume);
        else resume?.stop();
        return;
      }
      const queuedIds = new Set(queue.map((t) => t.id));
      const tracks = fetched.filter((track) => !queuedIds.has(track.id));
      const extended =
        tracks.length > 0 && useQueue.getState().enqueueEnd(tracks) > 0;
      if (!extended) {
        tried.empty = true;
        resume?.stop();
        return;
      }
      if (resume) advanceEndlessResume(resume);
    })
    .catch((error) => {
      reportError(error, {
        area: "player",
        endpoint: "endlessRadio",
        extra: { seedId: seed.id, source: seed.source },
      });
      tried.failed = true;
      takeEndlessResume()?.stop();
    })
    .finally(() => {
      endlessFetchInFlight = false;
      endlessResume = null;
    });
}

function advanceEndlessResume(resume: NonNullable<typeof endlessResume>) {
  resume.advance();
  // The queue subscription loads the new track on the id change; only
  // load explicitly when the id didn't change (so it never fired).
  const c = useQueue.getState().getCurrent();
  if (c && c.id === resume.trackId) resume.reload(c);
}

// The listener may have moved on while the extension loaded: another track,
// Play or a seek on the finished one, or another output.
function takeEndlessResume() {
  const resume = endlessResume;
  endlessResume = null;
  if (!resume) return null;
  const queue = useQueue.getState();
  const untouched =
    queue.currentIndex === resume.index &&
    queue.getCurrent()?.id === resume.trackId &&
    activeRemoteTarget() === resume.target;
  return untouched ? resume : null;
}

// Ahead of the tail, a seed that came back empty stays tried while it is still
// the last track, even as `removePlayed` rewrites the queue on every advance.
function triedEndlessSeed(seed: QueueTrack): boolean {
  const tried = endlessTried;
  if (tried?.seedId !== seed.id) return false;
  const { queue, currentIndex } = useQueue.getState();
  const sameQueue = tried.queue === queue;
  if (atEndlessQueueTail() || tried.failed) {
    return sameQueue && tried.index === currentIndex;
  }
  return sameQueue || tried.empty;
}

// Play while more tracks load cancels the advance. On this device the engine
// still sits at the end of the finished track, where play alone does nothing.
function cancelLocalEndlessWait(): boolean {
  const local = endlessResume != null && endlessResume.target == null;
  endlessResume = null;
  return local;
}

function restartFinishedTrack(track: QueueTrack) {
  if (reloadIdleEngine(track, 0)) return;
  seekTo(0);
  player.play();
}

// Extends from the queue's last track, so each batch follows on from the one
// before it. That is the current track at the tail.
function maybePrefetchEndless(position: number, duration: number) {
  if (!useAppBase.getState().endlessPlaybackEnabled || endlessFetchInFlight) {
    return;
  }
  const { queue } = useQueue.getState();
  const current = useQueue.getState().getCurrent();
  const seed = queue[queue.length - 1];
  if (!current || !seed || current.id === trackRadioSeedId) return;
  if ([current, seed].some((t) => t.isRadio || isSpokenWordTrack(t))) return;
  const ahead = endlessTracksAhead();
  if (ahead == null) return;
  const nearTailEnd =
    ahead === 0 &&
    duration > 0 &&
    duration - position <= ENDLESS_PREFETCH_LEAD_SECONDS;
  if (!nearTailEnd && ahead >= endlessLookahead()) return;
  if (!triedEndlessSeed(seed)) extendEndlessQueue(seed);
}

// A fetch for this tail against this same queue that already came back empty
// means there is nothing to continue with: a hit would have changed the queue.
function continueEndlessAtTail(continuation: QueueTailContinuation): boolean {
  if (!atEndlessQueueTail()) return false;
  const { currentIndex } = useQueue.getState();
  const seed = useQueue.getState().getCurrent();
  if (
    !seed ||
    currentIndex == null ||
    !useAppBase.getState().endlessPlaybackEnabled ||
    isSpokenWordTrack(seed)
  ) {
    return false;
  }
  if (triedEndlessSeed(seed) && !endlessFetchInFlight) return false;
  endlessResume = {
    ...continuation,
    trackId: seed.id,
    index: currentIndex,
    target: activeRemoteTarget(),
  };
  extendEndlessQueue(seed);
  return true;
}

onRemoteQueueTail(continueEndlessAtTail);

// A streamed source failed. Tell a genuine bad stream from a transient
// connectivity drop: if the device is offline the loss is environmental;
// otherwise probe the server and treat it as a real failure only when the server
// answers. The probe also accelerates the unreachable-server detection in
// services/network.ts when the server really is gone.
async function confirmServerReachable(): Promise<boolean> {
  if (!getIsOnline()) return false;
  await probeServer();
  return getServerReachable();
}

// How long the post-mortem probe below may take. It runs after playback already
// failed, so it must not linger — a missing answer is itself a data point.
const SOURCE_PROBE_TIMEOUT_MS = 5000;

// Post-mortem on a source expo-audio refused to play. The engine only ever says
// "Source error", which collapses several unrelated causes into one Issue; these
// fields separate them:
// - a stream: the HTTP status and content type the URL actually serves. A 4xx,
//   or a 200 that isn't audio (an error page, or the cover art some servers hand
//   back), is a very different bug from audio the device can't decode.
// - a downloaded file: whether it still exists and how big it is, which tells a
//   pruned/truncated download from a decode failure.
// Never throws: whatever it can't determine is simply absent from the event.
async function describeFailedSource(resolved: {
  url: string;
  isOffline: boolean;
}): Promise<Record<string, unknown>> {
  if (resolved.isOffline) {
    try {
      const file = new File(resolved.url);
      return { fileExists: file.exists, fileSize: file.exists ? file.size : 0 };
    } catch (error) {
      return { fileProbeError: String(error) };
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_PROBE_TIMEOUT_MS);
  try {
    // Ranged so a server that honours it sends two bytes rather than a track;
    // the body is never read and the request is aborted as soon as the headers
    // land, so a server that ignores Range doesn't stream a whole file either.
    const response = await fetch(resolved.url, {
      headers: mergeCustomHeaders(resolved.url, {
        "User-Agent": USER_AGENT,
        Range: "bytes=0-1",
      }),
      signal: controller.signal,
    });
    return {
      probeStatus: response.status,
      probeContentType: response.headers.get("content-type"),
      probeContentLength: response.headers.get("content-length"),
    };
  } catch (error) {
    return { probeError: error instanceof Error ? error.message : "unknown" };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

// Pick a track back up where it failed, on a source rebuilt with the current
// headers.
function reloadInPlace(track: QueueTrack, seconds: number) {
  reloadAt(track, seconds);
  player.play();
}

// ExoPlayer and AVPlayer keep the headers a source was created with for every
// range request of the track, so under single sign-on a seek or re-buffer after
// the access token expired is refused by the proxy — surfacing as the same bare
// "Source error" as everything else.
//
// When the token has rotated since the source was built, that's the explanation:
// reload in place with the current one. Probing the URL would not tell — it
// goes out with the *current* token and succeeds, which on device sent this
// case down the generic retry and restarted the track from 0. Only with an
// unchanged token is the URL asked: a 401 then means the token itself is
// refused, worth a forced refresh. Anything else goes back through the normal
// failure handling.
async function retryAfterTokenRefresh(
  track: QueueTrack,
  url: string,
  position: number,
  status: AudioStatus,
) {
  const rotated =
    loadedSourceAuthorization !== mergeCustomHeaders(url, {}).Authorization;
  const refreshed =
    rotated ||
    ((await describeFailedSource({ url, isOffline: false })).probeStatus ===
      401 &&
      (await recoverFromUnauthorized()));
  if (useQueue.getState().getCurrent()?.id !== track.id) return;
  lastReportedPlaybackError = null;
  if (refreshed) {
    reportBreadcrumb("player", "token-refresh-reload", { trackId: track.id });
    reloadInPlace(track, position);
    return;
  }
  handlePlaybackStatus(status);
}

// An Audiobookshelf access token expires (12 h by default) while the engine
// keeps the header it loaded the file with for every later range request.
async function retryAudiobookAfterTokenRefresh(
  track: QueueTrack,
  position: number,
  status: AudioStatus,
) {
  let refreshed = false;
  try {
    await refreshAudiobookshelfToken();
    refreshed = true;
  } catch {}
  if (useQueue.getState().getCurrent()?.id !== track.id) return;
  lastReportedPlaybackError = null;
  if (refreshed) {
    reportBreadcrumb("player", "abs-token-refresh-reload", {
      trackId: track.id,
    });
    reloadInPlace(track, position);
    return;
  }
  handlePlaybackStatus(status);
}

function canRetryAfterTokenRefresh(trackId: string): boolean {
  const last = tokenRetriedAt.get(trackId);
  if (last && Date.now() - last < TOKEN_RETRY_WINDOW_MS) return false;
  tokenRetriedAt.set(trackId, Date.now());
  return true;
}

function handlePlaybackStatus(status: AudioStatus) {
  if ((status.error || status.didJustFinish) && !activeRemoteTarget()) {
    useRadioNowPlaying.getState().setSong(null);
  }
  if (!status.error && status.playbackState !== "idle") {
    playingBeforeError = status.playing;
    if (status.playing) {
      const playingNow = useQueue.getState().getCurrent();
      // Not while a failed stream is on record: an engine restarting the dead
      // source reports about 0, which must not replace where it really stopped.
      if (
        playingNow &&
        loadedTrackId === playingNow.id &&
        !hasInterruption(playingNow.id)
      ) {
        notePosition(playingNow.id, effectivePosition(status.currentTime ?? 0));
      }
    }
  }
  // A genuine engine-level playback failure (decode error, dead stream URL,
  // unreadable offline file). expo-audio clears `error` on a fresh load /
  // successful resume, so dedupe on the message to report each failure once.
  if (status.error && status.error !== lastReportedPlaybackError) {
    lastReportedPlaybackError = status.error;
    const current = useQueue.getState().getCurrent();
    const loaded = current ? loadedSourceOf(current) : null;
    // The rule may have changed its mind since the load (Wi-Fi joined or lost);
    // what failed is what the engine holds.
    const resolved = current
      ? resolveTrackUrl(current, undefined, {
          keepDownload: loaded?.kind === "disk",
        })
      : null;
    const needsNetwork = resolved ? !resolved.isOffline : true;
    // A streamed track that died mid-play (typically the server went away for
    // longer than the engine's buffer): remember where it stopped so playback
    // can be picked up again when the connection returns, or on a manual play.
    // A generic "Source error" first goes through the transcode retry below,
    // which reloads the track (and forgets), so this runs again after it.
    const failure = status.error;
    const noteDropped = () => {
      if (
        current &&
        needsNetwork &&
        !current.isRadio &&
        !isAudiobookTrack(current) &&
        !isDecodeError(failure) &&
        !isUnsupportedFormatError(failure)
      ) {
        noteInterruption(current.id, playingBeforeError, {
          offline: !getIsEffectivelyOnline(),
        });
      }
    };
    noteDropped();
    if (
      current &&
      resolved &&
      !resolved.isOffline &&
      loadedSourceRoute &&
      loadedSourceRoute !== useAuthBase.getState().url
    ) {
      reportBreadcrumb("player", "stale-route-reload", { trackId: current.id });
      reloadAt(current, effectivePosition(player.currentTime ?? 0));
      if (playingBeforeError) player.play();
      return;
    }
    if (
      current &&
      resolved &&
      !resolved.isOffline &&
      isAudiobookTrack(current) &&
      !isJellyfinAudiobookId(current.audiobookItemId) &&
      canRetryAfterTokenRefresh(current.id)
    ) {
      void retryAudiobookAfterTokenRefresh(
        current,
        player.currentTime ?? 0,
        status,
      );
      return;
    }
    if (
      current &&
      resolved &&
      !resolved.isOffline &&
      !current.isRadio &&
      !isAudiobookTrack(current) &&
      activeOidcKey() &&
      canRetryAfterTokenRefresh(current.id)
    ) {
      void retryAfterTokenRefresh(
        current,
        resolved.url,
        effectivePosition(player.currentTime ?? 0),
        status,
      );
      return;
    }
    // The stream was only preferred over a download: carry on from the file.
    if (current && loaded?.overDownload) {
      noteDownloadFallback(current.id);
      lastReportedPlaybackError = null;
      reportBreadcrumb("player", "download-fallback", {
        trackId: current.id,
        error: status.error,
      });
      reloadAt(current, getCurrentTime());
      if (playingBeforeError) player.play();
      return;
    }
    // A device that can't decode the source (a codec it advertises but fails to
    // decode, or one it has no decoder for) — re-arm this track to stream
    // through a server transcode and reload it once, before treating it as a
    // failure. A downloaded file can hit the same wall: when the device is
    // online it too can recover by streaming the transcode over the disk file,
    // so allow the fallback for an offline source as long as we still have
    // network to reach the server.
    const canRecoverOfflineViaStream =
      !!resolved?.isOffline && getIsOnline() && getServerReachable();
    // The bad bytes were a prefetched copy (offline source, but no download owns
    // this id). Unlike a download — which the user asked for and we must not
    // delete under them — a cache entry is ours to throw away, and leaving it
    // would keep isPlayableNow promising a file that cannot decode. Dropping it
    // also lets the prefetcher fetch a fresh one.
    const unsupportedFormat = isUnsupportedFormatError(status.error);
    if (
      current &&
      resolved?.isOffline &&
      (isDecodeError(status.error) || unsupportedFormat) &&
      !useOffline.getState().isTrackDownloaded(current.id)
    ) {
      evictTracks([current.id]);
    }
    if (
      current &&
      resolved &&
      (!resolved.isOffline || canRecoverOfflineViaStream) &&
      !current.isRadio &&
      !isSpokenWordTrack(current) &&
      canRetryAsTranscode(status.error) &&
      canTranscodeFallback() &&
      !hasTranscodeRetried(current.id)
    ) {
      noteTranscodeRetried(current.id);
      if (resolved.isOffline) noteStreamOverOffline(current.id);
      // This failure was handled, not reported. Release the dedupe key so the
      // retry's failure — which usually carries the very same message — still
      // reports. Without this the fallback would silently swallow the whole
      // signal, and `hasTranscodeRetried` already guarantees the next one falls
      // through to the report path rather than looping.
      lastReportedPlaybackError = null;
      // A track that broke mid-play carries on from where it stopped instead
      // of starting over (issue #353).
      const stoppedAt =
        positionTrackId === current.id ? lastKnownPosition(current.id) : null;
      reportBreadcrumb("player", "transcode-fallback", {
        trackId: current.id,
        error: status.error,
        wasOffline: resolved.isOffline,
        stoppedAt,
      });
      if (stoppedAt) {
        reloadAt(current, stoppedAt);
        if (playingBeforeError) player.play();
      } else {
        loadTrack(current, true);
      }
      noteDropped();
      return;
    }
    // Past the transcode fallback above, this track is not going to play.
    //
    // For a media server that's usually self-evident — the offline banner is
    // already up, or the next track starts. For a network file share it isn't:
    // the library is indexed on this device, so it browses perfectly while the
    // share itself is gone, and playback just silently stops on a track the UI
    // still shows as present. Say so.
    //
    // A format this device can't decode is different: the engine would otherwise
    // sit on a track that never makes a sound (a local file, or a server whose
    // transcode was already tried). Name it and move on to the next one.
    if (current && !current.isRadio && unsupportedFormat) {
      usePlaybackNotice.getState().raise("PLAYBACK_FORMAT_UNSUPPORTED", {
        track: current.title ?? "",
      });
      if (!unsupportedSkippedIds.has(current.id)) {
        unsupportedSkippedIds.add(current.id);
        skipNext();
      }
    } else if (
      !current?.isRadio &&
      isNetworkShareType(useAuthBase.getState().serverType)
    ) {
      usePlaybackNotice.getState().raise("PLAYBACK_SOURCE_UNAVAILABLE");
    }
    // `source` is a category discriminator, not the URL — group on what the
    // load actually was so offline-file bugs split from transient streams.
    const kind = resolved
      ? resolved.isOffline
        ? "offline-file"
        : current?.isRadio
          ? "radio"
          : "stream"
      : "unknown";
    const errorMessage = status.error;
    const playbackState = status.playbackState;
    const report = async () => {
      // The engine says "Source error" and nothing else — it can't say whether
      // the bytes never arrived, arrived as an error page, or arrived as audio
      // it couldn't decode. Ask the source itself what it is before reporting.
      const diagnostics = resolved
        ? await describeFailedSource(resolved)
        : undefined;
      reportError(new Error(errorMessage), {
        area: "player",
        endpoint: kind,
        extra: {
          trackId: current?.id,
          kind,
          isOffline: resolved?.isOffline ?? null,
          isRadio: current?.isRadio ?? false,
          source: current?.source,
          playbackState,
          // Codec + transcode context so distinct causes of "Source error" split
          // apart: a decode failure (bad/unsupported codec) that the transcode
          // fallback already retried and still failed, vs a non-decode/stream
          // failure. `suffix`/`contentType` name the format that wouldn't play.
          suffix: current?.suffix ?? null,
          contentType: current?.contentType ?? null,
          isDecodeError: isDecodeError(errorMessage),
          transcodeRetried: current ? hasTranscodeRetried(current.id) : false,
          ...diagnostics,
        },
      });
    };
    // Three sources, three verdicts. An internet radio station that stopped
    // serving its stream is a property of the Radio Browser directory (which is
    // full of dead entries), not of this app — every user of that station sees
    // it and no client change fixes it, so it stays a breadcrumb. Offline-file
    // failures (corrupt/missing download) need no network and are always real.
    // A streamed source throws the same engine "Source error" when the server
    // merely blips mid-track as when the stream is genuinely bad — and
    // effective-online lags a real drop by ~24s, so trusting it here
    // over-reports transient losses the offline UI already covers. Confirm the
    // server actually answers before blaming the engine.
    if (kind === "radio") {
      reportBreadcrumb("player", "radio-source-error", {
        trackId: current?.id,
        error: errorMessage,
      });
    } else if (!needsNetwork) {
      void report();
    } else {
      void confirmServerReachable().then((reachable) => {
        if (reachable) void report();
      });
    }
  } else if (!status.error) {
    lastReportedPlaybackError = null;
  }
  // Apply an armed resume seek as soon as the media reports a known duration
  // (i.e. it's loaded enough to seek). Only while still at the start, so a
  // user scrub isn't clobbered, and only once per arming.
  if (pendingResumeId && status.duration > 0) {
    const cur = useQueue.getState().getCurrent();
    if (cur?.id === pendingResumeId && loadedTrackId === pendingResumeId) {
      const target = pendingResumeAt;
      pendingResumeId = null;
      if (Math.abs((status.currentTime ?? 0) - target) > 1.5) {
        try {
          player.seekTo(target);
        } catch (error) {
          logSwallowed("armed resume seek", error);
        }
      }
    } else if (cur?.id !== pendingResumeId) {
      // Track changed out from under us — drop the stale arming.
      pendingResumeId = null;
    }
  }
  // A play from the lock screen, a headset or Android Auto reaches the engine
  // directly, bypassing play() above: on a stream that died it starts the dead
  // source over from 0. Put it back where it stopped. Only once audio actually
  // flows: while buffering, `playing` reports the intent to play, so a fallback
  // load that is still connecting would read as a restart and loop on a server
  // that is still down.
  if (
    status.playing &&
    !status.isBuffering &&
    !status.error &&
    !activeRemoteTarget()
  ) {
    const playingNow = useQueue.getState().getCurrent();
    if (playingNow && loadedTrackId === playingNow.id) {
      const at = restartedPosition(
        playingNow.id,
        effectivePosition(status.currentTime ?? 0),
      );
      if (at != null) resumeInterrupted(playingNow, at);
      else clearInterruption();
    }
  }
  if (status.playing) {
    unsupportedSkippedIds.clear();
    // Advance an in-progress sleep fade off the native tick (works backgrounded).
    // Ramp volume toward zero; once the window elapses, restore the volume for
    // the next play and pause.
    if (sleepFadeUntil != null) {
      const remaining = sleepFadeUntil - Date.now();
      if (remaining <= 0) {
        sleepFadeUntil = null;
        const restore = sleepFadeFromVolume;
        pause();
        player.volume = restore;
        return;
      }
      player.volume = sleepFadeFromVolume * (remaining / SLEEP_FADE_MS);
      return;
    }
    // Backstop for the sleep timer's own background timer, which falls back to
    // a throttled JS timer on iOS. The registered handler starts the fade-out
    // (or arms end-of-track); skip the rest of this tick.
    if (checkSleepTimerExpiry()) return;
    const cur = useQueue.getState().getCurrent();
    if (cur) {
      positionTrackId = cur.id;
      reportNowPlaying(cur);
      if (isAudiobookTrack(cur)) {
        recordAudiobookProgress(cur, status.currentTime ?? 0, {
          playing: true,
        });
        if (
          consumeSleepEndOfChapter(
            cur.audiobookItemId,
            bookTimeOf(cur, status.currentTime ?? 0),
            audiobookChapterEndAt,
          )
        ) {
          pause();
          return;
        }
      } else if (isPodcastTrack(cur)) {
        // status.duration is what makes a feed that declares no duration work.
        recordPodcastProgress(cur, effectivePosition(status.currentTime ?? 0), {
          duration: status.duration,
        });
      } else if (pendingResumeId !== cur.id) {
        settleResume(cur.id);
        recordResumePosition(cur, effectivePosition(status.currentTime ?? 0));
      }
    }
  } else if (
    wasPlaying &&
    !status.didJustFinish &&
    !isLoading &&
    !activeRemoteTarget()
  ) {
    // Playback paused (UI, lock-screen or OS control). Report it for the
    // playbackReport path; no-op when the extension is off.
    reportPaused(effectivePosition(status.currentTime ?? 0) * 1000);
    const paused = useQueue.getState().getCurrent();
    if (isAudiobookTrack(paused)) {
      recordAudiobookProgress(paused, status.currentTime ?? 0, {
        playing: false,
        force: true,
      });
    } else if (
      isPodcastTrack(paused) &&
      paused?.id === positionTrackId &&
      pendingResumeId !== paused.id
    ) {
      recordPodcastProgress(
        paused,
        effectivePosition(status.currentTime ?? 0),
        {
          duration: status.duration,
          force: true,
        },
      );
    } else if (
      paused &&
      paused.id === positionTrackId &&
      pendingResumeId !== paused.id &&
      !isPodcastTrack(paused)
    ) {
      recordResumePosition(paused, effectivePosition(status.currentTime ?? 0), {
        force: true,
      });
    }
  }
  // The engine parked for a handover says nothing about the play, which the
  // remote target reports from here on.
  if (!activeRemoteTarget()) {
    wasPlaying = status.playing;
    maybeSubmitScrobble(
      status.playing,
      effectivePosition(status.currentTime ?? 0),
      status.duration,
    );
  }

  if (status.playing) {
    maybePrefetchEndless(status.currentTime ?? 0, status.duration);
    if (!activeRemoteTarget()) {
      maybeMixBetween(effectivePosition(status.currentTime ?? 0));
    }
  }

  // The local engine is parked while a remote target plays; whatever it says
  // about finishing is about a track it was paused on, not the queue.
  if (status.didJustFinish && !isLoading && !activeRemoteTarget()) {
    const previousId = useQueue.getState().getCurrent()?.id ?? null;
    const previous = useQueue.getState().getCurrent();
    // Fully played — drop any resume bookmark so it doesn't reopen at the end.
    clearResumePosition(previousId);
    if (previous && isAudiobookTrack(previous)) {
      recordAudiobookProgress(previous, previous.duration ?? 0, {
        playing: false,
      });
      markAudiobookTrackFinished(previous);
    } else if (previous && isPodcastTrack(previous)) {
      markPodcastTrackFinished(previous, status.duration);
    } else {
      clearPodcastProgress(previousId);
    }
    // The queue advance below re-fires the queue subscription, whose skip-flush
    // would otherwise re-create the entry we just cleared. Only matters when the
    // episode has no known duration (with one, the flush hits the end guard and
    // clears anyway) — but that is exactly the RSS-feed case.
    finishedPodcastId = previousId;
    const played =
      effectivePosition(status.currentTime ?? 0) || previous?.duration || 0;
    if (previous) countFinishedPlay(previous, played);
    const chapterEndedWithFile =
      isAudiobookTrack(previous) &&
      consumeSleepEndOfChapter(
        previous.audiobookItemId,
        bookTimeOf(previous, previous.duration ?? 0),
        audiobookChapterEndAt,
      );
    if (consumeSleepEndOfTrack() || chapterEndedWithFile) {
      parkAfterSleepTrackEnd(previousId);
      return;
    }
    // End of queue with no repeat: keep the current track loaded so the
    // player UI keeps its title/artist/cover, just stop playback, unless
    // endless playback carries on from it.
    if (atEndlessQueueTail()) {
      const continued = continueEndlessAtTail({
        advance: () => useQueue.getState().next(),
        reload: loadAndPlay,
        stop: stopAtQueueEnd,
      });
      if (!continued) {
        stopAtQueueEnd();
        void maybeRequestReview();
      }
      return;
    }
    // Default path: advance queue and load on the player.
    useQueue.getState().next();
    const c = useQueue.getState().getCurrent();
    if (!c) {
      player.pause();
      clearLockScreen(player);
      return;
    }
    if (c.id === previousId) {
      loadAndPlay(c);
    }
  }
}

// The sleep timer stopped playback at a track end. Load whatever would have
// played next without starting it, so the next play picks up from there instead
// of replaying (and re-scrobbling) the finished track parked at its end.
function parkAfterSleepTrackEnd(finishedId: string | null) {
  try {
    player.pause();
    if (!atEndlessQueueTail() && useQueue.getState().repeatMode !== "one") {
      suppressAutoplayOnce = true;
      playbackInitialized = false;
      useQueue.getState().next();
      if (useQueue.getState().getCurrent()?.id !== finishedId) return;
      suppressAutoplayOnce = false;
    }
    seekTo(0);
  } catch (error) {
    logSwallowed("park after sleep track end", error);
  }
}

// iOS reports the URL percent-encoded.
function isSameUrl(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    return decodeURI(a) === decodeURI(b);
  } catch {
    return false;
  }
}

const remoteListeners: ReturnType<AudioPlayer["addListener"]>[] = [];
const statusListeners: ReturnType<AudioPlayer["addListener"]>[] = [];

remoteListeners.push(
  player.addListener("remotePrevious", () => {
    skipPrevious();
  }),
);
remoteListeners.push(
  player.addListener("remoteNext", () => {
    skipNext();
  }),
);
// Only emitted while a remote target owns playback — locally the OS controls
// act on the engine directly and never reach JS. Routed through the same
// remote-aware transport the rest of the app uses.
remoteListeners.push(
  player.addListener("remotePlay", () => {
    play();
  }),
);
remoteListeners.push(
  player.addListener("remotePause", () => {
    pause();
  }),
);
remoteListeners.push(
  player.addListener("remoteSeek", (positionMs: number) => {
    seekTo(positionMs / 1000);
  }),
);
// The hardware volume keys while a remote target owns playback: the session
// reports the remote's volume, so the OS adjusts that rather than this device's
// media stream (see lockScreenMirror).
remoteListeners.push(
  player.addListener("remoteVolume", (volume: number) => {
    activeRemoteTarget()?.setVolume?.(volume);
  }),
);
remoteListeners.push(
  player.addListener("remoteFavorite", () => {
    void toggleCurrentTrackFavorite();
  }),
);
remoteListeners.push(
  player.addListener("remoteShuffle", () => {
    const queue = useQueue.getState();
    queue.setShuffle(!queue.shuffle);
  }),
);
remoteListeners.push(
  player.addListener("remoteRepeat", () => {
    const queue = useQueue.getState();
    queue.setRepeatMode(nextRepeatMode(queue.repeatMode));
  }),
);
remoteListeners.push(
  player.addListener("remoteSetRepeatMode", (repeatMode) => {
    useQueue.getState().setRepeatMode(repeatMode);
  }),
);
remoteListeners.push(
  player.addListener("remoteSetShuffle", (enabled) => {
    useQueue.getState().setShuffle(enabled);
  }),
);
statusListeners.push(
  player.addListener("playbackStatusUpdate", handlePlaybackStatus),
);
statusListeners.push(
  player.addListener("streamTitle", ({ title, artist, url }) => {
    const current = useQueue.getState().getCurrent();
    if (!current?.isRadio || activeRemoteTarget()) return;
    // An event from the station just left can land after the next one loaded.
    if (url && !isSameUrl(url, current.url)) return;
    const song = parseRadioStreamTitle(title, {
      artist,
      stationName: current.title,
    });
    useRadioNowPlaying
      .getState()
      .setSong(song && { ...song, stationId: current.id });
  }),
);

const radioSongUnsub = useRadioNowPlaying.subscribe(() => {
  const current = useQueue.getState().getCurrent();
  if (
    current?.isRadio &&
    lockScreenActive &&
    lockScreenTrackId === current.id
  ) {
    try {
      player.updateLockScreenMetadata(
        toLockScreenMetadata(current, lockScreenArtwork),
      );
    } catch (error) {
      logSwallowed("radio song on lock screen", error);
    }
  }
});

const appUnsub = useAppBase.subscribe((state, prev) => {
  const cur = useQueue.getState().getCurrent();
  if (
    state.mediaControlsLeft !== prev.mediaControlsLeft ||
    state.mediaControlsRight !== prev.mediaControlsRight
  ) {
    syncMediaButtons();
  }
  if (
    state.replayGainMode !== prev.replayGainMode ||
    state.replayGainPreampDb !== prev.replayGainPreampDb
  ) {
    if (cur) player.volume = getReplayGainFactor(cur);
  }
  // Applied live rather than at the next load so the speed sheet audibly
  // changes the episode that is playing behind it.
  if (state.podcastPlaybackRate !== prev.podcastPlaybackRate) {
    applyPlaybackRate(cur);
    if (playbackReportEnabled()) {
      notePlaybackRateChanged(getPlaybackRateFor(cur));
    }
  }
});

let lastTrackId: string | null = null;
// The outgoing track itself, not just its id: flushing a podcast position on a
// skip needs its duration and source discriminator too.
let lastTrack: QueueTrack | null = null;
// Set by the didJustFinish handler so the queue advance it triggers doesn't
// re-record the episode it just cleared.
let finishedPodcastId: string | null = null;
let hasHydrated = false;
// When restoring a queue saved on the server, we want the same "load but don't
// auto-play" behaviour as cold-start hydration. This flag tells the next queue
// subscription firing to load silently.
let suppressAutoplayOnce = false;
syncMediaButtons();
syncQueueModes();
const queueUnsub = useQueue.subscribe((state) => {
  syncMediaButtons();
  syncQueueModes();
  if (lockScreenActive) warmNextLockScreenArtwork();
  const current =
    state.currentIndex != null ? state.queue[state.currentIndex] : null;
  const id = current?.id ?? null;
  if (id !== lastTrackId) {
    const outgoing = lastTrack;
    if (outgoing && isAudiobookTrack(outgoing)) {
      const remote = activeRemoteTarget();
      if (outgoing.id !== finishedPodcastId) {
        recordAudiobookProgress(
          outgoing,
          remote ? remote.getCurrentTime() : (player.currentTime ?? 0),
          { playing: false },
        );
      }
      if (current?.audiobookItemId !== outgoing.audiobookItemId) {
        endAudiobookPlayback();
        carrySleepEndOfChapter(outgoing.audiobookItemId, current);
      }
    }
    if (
      outgoing &&
      outgoing.id !== finishedPodcastId &&
      isPodcastTrack(outgoing)
    ) {
      // The engine still holds the outgoing episode's position — player.replace
      // happens further down this same callback. A skip is the only way to leave
      // an episode without reaching didJustFinish, so without this it loses up
      // to a full throttle window.
      // While a remote target plays, the engine's own position is where it was
      // paused before the handover; the target knows where the episode got to.
      const remote = activeRemoteTarget();
      recordPodcastProgress(
        outgoing,
        remote
          ? remote.getCurrentTime()
          : effectivePosition(player.currentTime ?? 0),
        {
          duration: remote ? outgoing.duration : player.duration,
          force: true,
        },
      );
    }
    finishedPodcastId = null;
    lastTrackId = id;
    lastTrack = current;
    if (suppressAutoplayOnce) {
      suppressAutoplayOnce = false;
      resetScrobbleState();
      loadTrack(current, false);
      return;
    }
    // A remote target owns playback elsewhere; the local player just tracks
    // metadata so the UI stays in sync.
    if (activeRemoteTarget()) {
      resetScrobbleState();
      return;
    }
    if (!hasHydrated) {
      // Persist rehydration emits a state change before onFinishHydration
      // fires; load the restored track silently so reopening the app does
      // not auto-resume playback. It is the launch track, so armed first: this
      // load is the one that has to start it at its saved position.
      resetScrobbleState();
      armResume(id);
      loadTrack(current, false);
      return;
    }
    loadAndPlay(current);
  }
});

if (
  typeof module !== "undefined" &&
  (module as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot
) {
  (
    module as unknown as { hot: { dispose: (cb: () => void) => void } }
  ).hot.dispose(() => {
    try {
      queueUnsub();
    } catch {}
    try {
      appUnsub();
    } catch {}
    try {
      radioSongUnsub();
    } catch {}
    for (const sub of statusListeners) {
      try {
        sub?.remove?.();
      } catch {}
    }
    for (const sub of remoteListeners) {
      try {
        sub?.remove?.();
      } catch {}
    }
    try {
      player.pause();
    } catch {}
    try {
      player.remove();
    } catch {}
  });
}

function hydratePlayerFromQueue() {
  const current = useQueue.getState().getCurrent();
  lastTrackId = current?.id ?? null;
  lastTrack = current;
  // The restored current track is the only one eligible to resume from its saved
  // position; arm before loading so the resume read below honours it.
  armResume(current?.id ?? null);
  if (current && loadedTrackId !== current.id) {
    loadTrack(current, false);
  }
  hasHydrated = true;
  // Bookmarks load asynchronously, so the loadTrack above usually runs before
  // the resume map is populated. Once it lands, arm the resume seek for the
  // restored (and not-yet-played) track so reopening the app lands at the saved
  // position instead of the start. A position saved on the device was already
  // applied by that loadTrack, offset into the URL for a transcoded stream,
  // where seeking to it again would land twice as far in.
  if (current && !playbackInitialized && getResumePosition(current) == null) {
    void loadResumePositions().then(() => {
      if (loadedTrackId !== current.id) return;
      if (playbackInitialized || player.playing) return;
      const resumeAt = getResumePosition(current);
      if (resumeAt == null) return;
      pendingResumeId = current.id;
      pendingResumeAt = resumeAt;
      try {
        player.seekTo(resumeAt);
      } catch (error) {
        logSwallowed("resume seek on hydrate", error);
      }
    });
  }
}

if (useQueue.persist.hasHydrated()) {
  hydratePlayerFromQueue();
} else {
  useQueue.persist.onFinishHydration(() => {
    hydratePlayerFromQueue();
  });
}

// Re-arm cold-start hydration semantics when the active (server, user) scope
// changes. The queue store is reset and re-hydrated for the new scope within
// the same JS session, so without this the persisted-queue restore would look
// like a user-initiated track change and auto-play. Resetting hasHydrated makes
// the restored track load silently (and resume from its bookmark) exactly like
// the initial app launch. Call this after useQueue.__reset() (so the queue store
// reports not-hydrated) and before useQueue.persist.rehydrate().
export function resetPlayerForScopeChange() {
  resetScrobbleState();
  try {
    player.pause();
  } catch (error) {
    logSwallowed("pause on scope change", error);
  }
  hasHydrated = false;
  playbackInitialized = false;
  // Persist any in-flight podcast position before dropping the outgoing track:
  // the store is global, so a scope switch must not lose it.
  flushPodcastProgress();
  resetPodcastProgressRuntime();
  resetAudiobookPlaybackRuntime();
  lastTrackId = null;
  lastTrack = null;
  pendingResumeId = null;
  positionTrackId = null;
  if (useQueue.persist.hasHydrated()) {
    hydratePlayerFromQueue();
  } else {
    useQueue.persist.onFinishHydration(() => {
      hydratePlayerFromQueue();
    });
  }
}

// Fully stop and unload playback on logout: stop server queue sync, silence the
// engine and clear its lock-screen / now-playing controls, reset transient
// playback state, then empty the queue. The engine instance itself stays alive
// so a subsequent login can reuse it.
export function stopPlayback() {
  stopPlayQueueSync();
  resetScrobbleState();
  try {
    loadTrack(null, false);
  } catch (error) {
    logSwallowed("stop playback", error);
  }
  playbackInitialized = false;
  hasHydrated = false;
  flushPodcastProgress();
  // Runs before the sign-out clears the session, so the book's state still
  // lands in this account's stores.
  resetAudiobookPlaybackRuntime();
  lastTrackId = null;
  lastTrack = null;
  pendingResumeId = null;
  positionTrackId = null;
  useQueue.getState().clearQueue();
}

registerLogoutHandler(stopPlayback);
// The mirrored covers belong to the server being left, and every one of them is
// re-derivable, so there's nothing worth keeping across a sign-out.
registerLogoutHandler(clearArtworkCache);

// React to a route swap (primary <-> fallback for the same server).
//
// The next track load re-resolves its URL and follows the new route for free,
// but the *currently loaded* source was handed to the player as an already
// resolved absolute URL. When its route just failed a probe, it keeps playing
// off its buffer and then errors on the dead host, so rebuild it now and eat a
// ~1s gap. A return to a preferred primary leaves it alone: the route it streams
// from was never probed and is presumably still up, and reloading would only
// interrupt the track. If that route goes away after all, handlePlaybackStatus
// recovers the stale source on the active route.
subscribeRouteSwap(({ fromFailed }) => {
  rewriteQueueRoutes();
  if (!fromFailed) return;
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  // Downloaded tracks play from disk and radio/podcast sources are absolute
  // URLs on other hosts — none of them care which route the server is on.
  if (current.isRadio || isSpokenWordTrack(current)) return;
  const loaded = loadedSourceOf(current);
  if (loaded ? loaded.kind === "disk" : resolveTrackUrl(current).isOffline)
    return;
  reloadAt(current, getCurrentTime());
});

function loadedSourceOf(track: QueueTrack): LoadedSource | null {
  const loaded = useLoadedSource.getState().loaded;
  return loaded?.trackId === track.id ? loaded : null;
}

// Re-applies the stream-over-download rule when the network or its settings
// change. A stream chosen over a download moves to the file as soon as the rule
// stops picking it, mid-track included. The other way only for a track that
// hasn't started: NetInfo says "unknown" right after launch, so a restored
// track loads its download first.
// A stream that died mid-track (see noteInterruption) is a dead source: playing
// it again restarts from 0 and fails the same way. Load a fresh one at the
// position it stopped at. Returns false when this track did not fail that way.
function resumeInterrupted(
  track: QueueTrack,
  position?: number,
  sawOutage = interruptionSawOutage(track.id),
): boolean {
  const at = position ?? manualResumePosition(track.id);
  if (at == null) return false;
  clearInterruption();
  reportBreadcrumb("player", "outage-resume", { trackId: track.id, at });
  lastReportedPlaybackError = null;
  // The failure that stopped this track went through the generic-error
  // transcode retry, which marks the track as needing a server transcode. When
  // the connection was seen going down, the outage was the cause: resume the
  // original, not a lossy copy of it. Without a seen outage the original itself
  // may be what fails, and clearing the mark would bounce between the two loads
  // forever, so the transcode carries on from the stop position instead.
  if (sawOutage) clearTranscodeRetried(track.id);
  reloadAt(track, at);
  player.play();
  return true;
}

// Android's engine goes idle when something outside the app stops the media
// session (a headset or car sending STOP) and after a failure nothing recovered.
// It keeps its position but holds no source, so the track is loaded again there,
// with a current URL and headers (issue #365).
function reloadIdleEngine(track: QueueTrack, at = getCurrentTime()): boolean {
  if (player.currentStatus?.playbackState !== "idle") return false;
  reportBreadcrumb("player", "idle-reload", { trackId: track.id });
  lastReportedPlaybackError = null;
  // An engine that failed mid-play still means to play, and would start the new
  // source before play() has asked for audio focus.
  player.pause();
  if (track.isRadio) {
    loadTrack(track, true);
    return true;
  }
  reloadAt(track, at);
  player.play();
  return true;
}

// Connectivity is back: carry on with a track that was playing when the
// connection dropped, if the outage was short enough to still be wanted.
function resumeAfterOutage() {
  if (!getIsEffectivelyOnline()) {
    noteConnectionLost();
    return;
  }
  if (activeRemoteTarget()) return;
  const current = useQueue.getState().getCurrent();
  if (!current || loadedTrackId !== current.id) return;
  const pending = takeAutoResume(current.id);
  if (pending) resumeInterrupted(current, pending.position, pending.sawOutage);
}

export function reevaluateLoadedSource() {
  if (activeRemoteTarget()) return;
  const current = useQueue.getState().getCurrent();
  const loaded = current ? loadedSourceOf(current) : null;
  if (!current || !loaded) return;
  if (loaded.overDownload) {
    if (resolveTrackUrl(current).streamedOverDownload) return;
    reportBreadcrumb("player", "download-handoff", { trackId: current.id });
    reloadAt(current, getCurrentTime());
    return;
  }
  if (loaded.kind !== "disk" || playbackInitialized || player.playing) return;
  if (!resolveTrackUrl(current).streamedOverDownload) return;
  reloadAt(current, getCurrentTime());
}

// Wired from index.js, not the React tree: playback outlives the UI.
export function startLoadedSourceWatch(): () => void {
  const unsubscribers = [
    subscribeUnmeteredNetwork(reevaluateLoadedSource),
    subscribeConnectionType(() => reevaluateLoadedSource()),
    subscribeEffectiveOnline(reevaluateLoadedSource),
    subscribeEffectiveOnline(resumeAfterOutage),
    useAppBase.subscribe((state, prev) => {
      if (
        state.streamOverLossyDownloads !== prev.streamOverLossyDownloads ||
        state.streamOverLossyDownloadsOnMobileData !==
          prev.streamOverLossyDownloadsOnMobileData ||
        state.streamingFormat !== prev.streamingFormat ||
        state.maxBitRate !== prev.maxBitRate ||
        state.cellularStreamingFormat !== prev.cellularStreamingFormat ||
        state.cellularMaxBitRate !== prev.cellularMaxBitRate
      )
        reevaluateLoadedSource();
    }),
  ];
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}

// Called from both the UI root and the car session (which is the only caller in
// a headless Android Auto boot, where no screen ever mounts), so it has to be
// safe to invoke twice in one process.
// Holds the in-flight/settled call rather than a "done" flag, so concurrent
// callers share one attempt and a rejected one is retried by the next caller
// instead of leaving background playback silently unconfigured for the process.
let playbackConfigured: Promise<void> | null = null;

const PLAYBACK_AUDIO_MODE = {
  playsInSilentMode: true,
  shouldPlayInBackground: true,
  // Persistent focus on Android: a music player takes the output until the
  // user moves elsewhere, rather than lending it to whatever played before.
  interruptionMode:
    Platform.OS === "android" ? "doNotMixPersistent" : "doNotMix",
} as const;

export async function configurePlayback() {
  playbackConfigured ??= setAudioModeAsync(PLAYBACK_AUDIO_MODE).catch((e) => {
    playbackConfigured = null;
    throw e;
  });
  await playbackConfigured;
}

/**
 * Hands the microphone a quiet room for a short clip (Search by recording), and
 * returns the call that gives it back. Local playback is paused so the clip
 * isn't Wavio's own output, and resumed afterwards only if this paused it; a
 * remote target plays elsewhere, so it is left alone. iOS only records once the
 * session allows it, and leaving it that way would keep the play-and-record
 * category (earpiece routing, lower output), so the playback mode is restored.
 */
export async function beginRecordingSession(): Promise<() => Promise<void>> {
  const pausedForRecording = !activeRemoteTarget() && player.playing;
  if (pausedForRecording) pause();
  if (Platform.OS === "ios") {
    try {
      await setAudioModeAsync({
        ...PLAYBACK_AUDIO_MODE,
        allowsRecording: true,
      });
    } catch (error) {
      if (pausedForRecording) play();
      throw error;
    }
  }
  return async () => {
    if (Platform.OS === "ios") {
      await setAudioModeAsync({
        ...PLAYBACK_AUDIO_MODE,
        allowsRecording: false,
      });
    }
    if (pausedForRecording) play();
  };
}

// For a song picked on its own (a search hit, a tap in the car), where
// playTracks would otherwise start whichever visible track follows it.
export function refuseHiddenPick(track: QueueTrack | undefined): boolean {
  if (!track || hiddenReasonNow(track) == null) return false;
  usePlaybackNotice.getState().raise("TRACK_HIDDEN");
  return true;
}

// Returns whether the queue was actually replaced, so callers can tell the user
// when nothing happened.
export function playTracks(
  requested: QueueTrack[],
  requestedStart = 0,
  options?: {
    shuffleFromRandom?: boolean;
    source?: QueueSource;
    shuffle?: boolean;
  },
): boolean {
  if (requested.length === 0) return false;
  const { tracks, startIndex } = withoutHiddenFromStart(
    requested,
    requestedStart,
  );
  if (tracks.length === 0) {
    usePlaybackNotice.getState().raise("ALL_TRACKS_HIDDEN");
    return false;
  }
  const source = options?.source ?? null;
  const shuffle = options?.shuffle ?? resolveSourceShuffle(source);
  const requestedIndex =
    options?.shuffleFromRandom && shuffle
      ? Math.floor(Math.random() * tracks.length)
      : startIndex;
  // Offline with nothing playable at or after the requested index, replacing the
  // queue would strand the player: loadAndPlay finds no playable index, pauses
  // and clears the lock screen — silently killing whatever was playing. Land on
  // a playable track instead, or leave the existing queue alone when the list
  // has none at all.
  const index = resolvePlayableStartIndex(tracks, requestedIndex);
  if (index == null) return false;
  const previousId = lastTrackId;
  useQueue.getState().playNow(tracks, index, source, shuffle);
  const current = useQueue.getState().getCurrent();
  if (!current) return false;
  if (
    source?.type === "playlist" &&
    source.id &&
    usePlaylists.persist.hasHydrated()
  ) {
    usePlaylists.getState().markPlaylistPlayed(source.id);
  }
  // Starting a new track normally auto-plays via the queue subscription, which
  // fires on the id change. Two cases need an explicit push instead: the id
  // didn't change (subscription never fired), or the subscription took a silent
  // load path — during hydration or a server-queue restore (suppressAutoplayOnce
  // / !hasHydrated) it loads the track paused and leaves playbackInitialized
  // false. An explicit user play must start playback regardless. A remote
  // target owns playback elsewhere, so never force the local engine there.
  const remote = activeRemoteTarget();
  if (remote) {
    // Same track again: on the remote that is "start it over", not a local load
    // on top of it.
    if (current.id === previousId) {
      remote.seekTo(0);
      remote.play();
    }
    return true;
  }
  if (current.id === previousId || !playbackInitialized) {
    loadAndPlay(current);
  }
  return true;
}

// Play `seed` alone, then fill the queue behind it with similar tracks. The
// seed plays immediately rather than after the fetch, so the tap is never
// blocked on a round-trip; offline (or on a backend without similarity) the
// fetch yields nothing and the seed simply plays on its own.
export async function startTrackRadio(seed: QueueTrack): Promise<boolean> {
  // The seed can't play (offline and not downloaded) — nothing to build a radio
  // around, and playTracks left the queue as it was.
  if (
    !playTracks([seed], 0, {
      source: { type: "similar", name: seed.title ?? "" },
    })
  ) {
    return false;
  }
  let extras: QueueTrack[] = [];
  trackRadioSeedId = seed.id;
  try {
    extras = await fetchEndlessExtension(seed);
  } catch (error) {
    reportError(error, {
      area: "player",
      endpoint: "startTrackRadio",
      extra: { seedId: seed.id },
    });
    // The seed is playing either way — only the extension failed.
    return true;
  } finally {
    if (trackRadioSeedId === seed.id) trackRadioSeedId = null;
  }
  if (extras.length === 0) return true;
  // The user may have started another radio while this was in flight; those
  // tracks belong to a queue that no longer exists.
  if (useQueue.getState().getCurrent()?.id !== seed.id) return true;
  useQueue.getState().enqueueEnd(extras);
  return true;
}

// The server stores ids alone, so a song a queue style added on this device
// would come back as one of the listener's.
function withLocalMixedIn(restored: QueueTrack[]): QueueTrack[] {
  const mixedIn = new Set(
    useQueue
      .getState()
      .queue.filter((track) => track.mixedIn)
      .map((track) => track.id),
  );
  if (mixedIn.size === 0) return restored;
  return restored.map((track) =>
    mixedIn.has(track.id)
      ? { ...track, autoQueued: true, mixedIn: true as const }
      : track,
  );
}

// Replace the queue with one restored from the server, positioned at `index`
// and `positionSeconds`, without auto-playing. Resets playbackInitialized so
// the user's first play re-loads the track (and applies the seek reliably).
export function restoreServerQueue(
  restored: QueueTrack[],
  restoredIndex: number,
  restoredPositionSeconds: number,
) {
  const { tracks, startIndex: index } = withoutHiddenFromStart(
    withLocalMixedIn(restored),
    restoredIndex,
  );
  if (tracks.length === 0) return;
  const positionSeconds =
    tracks[index]?.id === restored[restoredIndex]?.id
      ? restoredPositionSeconds
      : 0;
  // Explicit null: the server queue carries no "Playing from …" context.
  restoreQueueAt(tracks[index], positionSeconds, () =>
    useQueue.getState().setQueue(tracks, index, null),
  );
}

// The server holds the local queue: point it at `index` and restore the
// position there, keeping its tracks, play-next lane and "Playing from …"
// context, which the server never had (issue #290).
export function restoreServerPosition(index: number, positionSeconds: number) {
  const target = useQueue.getState().queue[index];
  if (!target) return;
  restoreQueueAt(target, positionSeconds, () =>
    useQueue.getState().setCurrentIndex(index),
  );
}

function restoreQueueAt(
  target: QueueTrack | undefined,
  positionSeconds: number,
  apply: () => void,
) {
  const sameTrack = target != null && lastTrackId === target.id;
  // Saved as the track's resume position, so the load below and the reload of
  // the first play both start there, through the same path as a launch resume:
  // offset into the URL for a transcoded stream, armed and seeked otherwise.
  if (target && positionSeconds > 0) armResumeAt(target, positionSeconds);
  suppressAutoplayOnce = true;
  playbackInitialized = false;
  apply();
  // The subscription only consumes it on a track change.
  suppressAutoplayOnce = false;
  if (positionSeconds <= 0) return;
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  // Nothing was reloaded for the same track, whose source may still start at
  // the position saved on the device. A remote target (the jukebox) owns
  // playback meanwhile, and taking over from it loads the track afresh.
  if (sameTrack && !activeRemoteTarget()) loadTrack(current, false);
  if (getResumePosition(current) != null) return;
  // Not one that resumes from the device (or too close to the start for it).
  // Arm the restored position rather than only raw-seeking: the status listener
  // re-applies the armed value once the media is ready and would otherwise undo
  // this seek.
  pendingResumeId = current.id;
  pendingResumeAt = positionSeconds;
  try {
    player.seekTo(positionSeconds);
  } catch (error) {
    logSwallowed("seek to restored position", error);
  }
}

// Add to the queue without ever starting playback. Adding is silent while
// something is already queued, but on an empty queue addToQueue has to set
// currentIndex, and the queue subscription reads that new current track as a
// cue to play — so "Add to queue" would start playing, which is the Play
// button's job and not what the label promises.
// Returns how many tracks were added, so callers can report what happened.
export function enqueueWithoutAutoplay(tracks: QueueTrack[]): number {
  if (tracks.length === 0) return 0;
  if (useQueue.getState().getCurrent() == null) {
    suppressAutoplayOnce = true;
  }
  return useQueue.getState().addToQueue(tracks);
}

// Take over playback locally from a (now stopped) remote target — a jukebox
// session, a UPnP renderer: load the current queue track and resume it at the
// position the remote reached. Arms the pending-resume seek so it re-applies
// once the media is ready.
export function takeOverFromRemote(positionSeconds: number, shouldPlay = true) {
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  // The remote's position replaces the one saved on the device, which loadTrack
  // would otherwise bake into a transcoded stream's URL under the seek below.
  settleResume(current.id);
  if (shouldPlay) {
    // The play the remote announced (and may already have counted) carries on
    // here; starting it over would count it twice.
    loadAndPlay(current, { continuingPlay: true });
  } else {
    loadTrack(current, false);
  }
  const pos = Math.max(0, Math.floor(positionSeconds));
  if (pos > 0) {
    pendingResumeId = current.id;
    pendingResumeAt = pos;
    try {
      player.seekTo(pos);
    } catch (error) {
      logSwallowed("seek to remote takeover position", error);
    }
  }
}

export function togglePlayPause() {
  const waitedAtTail = cancelLocalEndlessWait();
  const remote = activeRemoteTarget();
  if (remote) {
    remote.togglePlayPause();
    return;
  }
  if (player.playing) {
    player.pause();
    return;
  }
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  if (waitedAtTail) {
    restartFinishedTrack(current);
    return;
  }
  if (loadedTrackId !== current.id || !playbackInitialized) {
    loadAndPlay(current);
    return;
  }
  if (resumeInterrupted(current)) return;
  if (reloadIdleEngine(current)) return;
  player.play();
}

/**
 * Makes another queue entry current, and starts it only if something was
 * playing: a track taken out from under a paused player mustn't resume it.
 */
export function moveToIndex(index: number) {
  const queue = useQueue.getState();
  if (!activeRemoteTarget() && !player.playing) suppressAutoplayOnce = true;
  queue.setCurrentIndex(index);
  suppressAutoplayOnce = false;
}

export function pause() {
  // A manual pause during a sleep fade takes over: drop the ramp and restore
  // volume so a later resume isn't stuck quiet.
  cancelSleepFade();
  const remote = activeRemoteTarget();
  if (remote) {
    remote.pause();
    return;
  }
  // Persist the resume position immediately on pause rather than waiting for
  // the next throttled tick that may never come once playback stops.
  const current = useQueue.getState().getCurrent();
  if (current) notePauseIntent(current.id);
  if (current) {
    if (isAudiobookTrack(current)) {
      recordAudiobookProgress(current, player.currentTime ?? 0, {
        playing: false,
        force: true,
      });
    } else if (isPodcastTrack(current)) {
      recordPodcastProgress(
        current,
        effectivePosition(player.currentTime ?? 0),
        { duration: player.duration, force: true },
      );
    } else {
      recordResumePosition(
        current,
        effectivePosition(player.currentTime ?? 0),
        {
          force: true,
        },
      );
    }
  }
  player.pause();
}

function canFinishCurrentTrack(): boolean {
  const remote = activeRemoteTarget();
  return canFinishTrack(
    useQueue.getState().getCurrent(),
    remote ? remote.isPlaying() : player.playing,
    !!remote?.playsOnServer,
  );
}

// Sleep-timer expiry handler: start a volume ramp when playing locally, letting
// the status tick carry it to zero and then pause. If nothing is actively
// playing locally (a remote target owns playback, or we're already paused)
// there's no tick to drive the ramp, so just pause outright.
function handleSleepTimerExpiry() {
  // A book has no "song" to finish; the chapter is the unit a listener means.
  if (useAppBase.getState().sleepTimerFinishTrack) {
    const current = useQueue.getState().getCurrent();
    const chapterEnd = audiobookChapterEnd(current);
    if (chapterEnd && isPlaying()) {
      useSleepTimer
        .getState()
        .setEndOfChapter(chapterEnd.itemId, chapterEnd.bookTime);
      return;
    }
  }
  if (useAppBase.getState().sleepTimerFinishTrack && canFinishCurrentTrack()) {
    useSleepTimer.getState().finishCurrentTrack();
    return;
  }
  if (activeRemoteTarget() || !player.playing) {
    pause();
    return;
  }
  sleepFadeFromVolume = player.volume ?? 1;
  sleepFadeUntil = Date.now() + SLEEP_FADE_MS;
}

registerSleepTimerExpiryHandler(handleSleepTimerExpiry);

export function play() {
  // Resuming during a sleep fade means "keep listening" — abort the ramp and
  // restore full volume before playing.
  cancelSleepFade();
  const waitedAtTail = cancelLocalEndlessWait();
  const remote = activeRemoteTarget();
  if (remote) {
    remote.play();
    return;
  }
  const current = useQueue.getState().getCurrent();
  if (!current) return;
  if (waitedAtTail) {
    restartFinishedTrack(current);
    return;
  }
  if (loadedTrackId !== current.id || !playbackInitialized) {
    loadAndPlay(current);
    return;
  }
  if (resumeInterrupted(current)) return;
  if (reloadIdleEngine(current)) return;
  player.play();
}

// Saves where the current track is, for a restart to resume from. Pauses and
// the playing tick already do; this covers leaving while it plays.
export function savePlaybackPosition() {
  if (activeRemoteTarget() || !playbackInitialized) return;
  const current = useQueue.getState().getCurrent();
  if (!current || loadedTrackId !== current.id) return;
  if (pendingResumeId === current.id) return;
  if (isAudiobookTrack(current) || isPodcastTrack(current)) return;
  recordResumePosition(current, effectivePosition(player.currentTime ?? 0), {
    force: true,
  });
}

export function getCurrentTime() {
  const remote = activeRemoteTarget();
  if (remote) return remote.getCurrentTime();
  // A resume seek armed on a source that isn't prepared yet (a restored track
  // loaded without playing) leaves the engine at 0 until the first play.
  if (pendingResumeId != null && pendingResumeId === loadedTrackId) {
    return pendingResumeAt;
  }
  return effectivePosition(player.currentTime ?? 0);
}

export function isPlaying() {
  const remote = activeRemoteTarget();
  if (remote) return remote.isPlaying();
  return player.playing;
}

// Where the next output picks up. Another remote is released outright rather
// than handed back here first: the hand-back would still be loading when the
// next output asks this device where it is, and answer 0:00, paused.
export async function handOverPlayback(): Promise<{
  position: number;
  playing: boolean;
  fromRemote: boolean;
}> {
  const remote = activeRemoteTarget();
  const position = remote
    ? remote.readSnapshot().currentTime
    : getCurrentTime();
  const playing = isPlaying();
  if (remote) await remote.release();
  else pause();
  return { position, playing, fromRemote: !!remote };
}

function audiobookChapterEnd(
  track: QueueTrack | null,
): { itemId: string; bookTime: number } | null {
  if (!isAudiobookTrack(track)) return null;
  const bookTime = audiobookChapterEndAt(
    track.audiobookItemId,
    bookTimeOf(track, getCurrentTime()),
  );
  return bookTime == null ? null : { itemId: track.audiobookItemId, bookTime };
}

// The queue left the book an "end of chapter" timer was armed on. Like
// end-of-track after a skip, it carries over to whatever plays instead.
function carrySleepEndOfChapter(itemId: string, next: QueueTrack | null) {
  const sleep = useSleepTimer.getState();
  if (sleep.chapterEnd?.itemId !== itemId) return;
  if (isAudiobookTrack(next)) {
    const end = audiobookChapterEndAt(
      next.audiobookItemId,
      getAudiobookPosition(next.audiobookItemId) ?? bookTimeOf(next, 0),
    );
    if (end != null) {
      sleep.setEndOfChapter(next.audiobookItemId, end);
      return;
    }
  }
  if (canFinishTrack(next, true, !!activeRemoteTarget()?.playsOnServer)) {
    sleep.setEndOfTrack();
  } else {
    sleep.cancel();
  }
}

// Book time of the chapter boundary a skip should land on, or undefined when
// the current track isn't a chaptered audiobook (a plain file-to-file skip).
function audiobookChapterTarget(
  direction: "next" | "previous",
): number | null | undefined {
  const current = useQueue.getState().getCurrent();
  if (!isAudiobookTrack(current)) return undefined;
  const book = getAudiobookSnapshot(current.audiobookItemId as string);
  if (!book || book.chapters.length < 2) return undefined;
  const now = bookTimeOf(current, getCurrentTime());
  return direction === "next"
    ? nextChapterStart(book.chapters, now)
    : previousChapterStart(book.chapters, now);
}

/**
 * Seek to a point on a book's whole timeline, crossing into whichever file
 * holds it. False when the current track isn't that book or the file isn't
 * queued.
 */
export function seekAudiobookTo(bookTime: number): boolean {
  const queue = useQueue.getState();
  const current = queue.getCurrent();
  if (!isAudiobookTrack(current)) return false;
  const book = getAudiobookSnapshot(current.audiobookItemId as string);
  if (!book) return false;
  const { fileIndex, offset } = locateInBook(book.files, bookTime);
  const file = book.files[fileIndex];
  const targetId = audiobookTrackId(book.itemId, file.ino);
  if (targetId === current.id) {
    seekTo(offset);
    return true;
  }
  const index = queue.queue.findIndex((track) => track.id === targetId);
  if (index < 0) return false;
  requestAudiobookStart(targetId, offset);
  queue.setCurrentIndex(index);
  return true;
}

export function skipNext() {
  const chapter = audiobookChapterTarget("next");
  if (chapter != null) {
    if (seekAudiobookTo(chapter)) return;
  } else if (chapter === null) {
    // The last chapter: the book's remaining files are part of it, so next
    // means whatever is queued after the book.
    skipPastAudiobook();
    return;
  }
  const state = useQueue.getState();
  if (state.queue.length === 0 || state.currentIndex == null) return;
  if (state.repeatMode === "off") {
    if (state.currentIndex >= state.queue.length - 1) return;
  }
  const remote = activeRemoteTarget();
  if (remote) {
    remote.skipNext();
    return;
  }
  state.next();
}

function skipPastAudiobook() {
  const queue = useQueue.getState();
  if (queue.currentIndex == null) return;
  const index = indexPastAudiobook(
    queue.queue,
    queue.currentIndex,
    queue.repeatMode,
  );
  if (index >= 0) queue.setCurrentIndex(index);
}

export function skipPrevious(options?: { force?: boolean }) {
  const chapter = audiobookChapterTarget("previous");
  if (chapter != null && seekAudiobookTo(chapter)) return;
  const remote = activeRemoteTarget();
  if (remote) {
    remote.skipPrevious();
    return;
  }
  if (!options?.force && effectivePosition(player.currentTime) > 3) {
    seekTo(0);
    return;
  }
  const queue = useQueue.getState();
  // At the start of the playback order with no repeat there is no previous
  // target — restart the current track instead of letting previous() clear the
  // queue position (which would unload it).
  const atStart = queue.repeatMode !== "all" && (queue.currentIndex ?? 0) <= 0;
  if (atStart) {
    seekTo(0);
    return;
  }
  queue.previous();
}

// Rebuild the current track's source (fresh route, headers and transcode
// decision) and carry on from `seconds`, keeping paused-ness.
//
// What the *new* source is decides how: a transcoded stream isn't seekable, so it
// is re-requested at an offset (Subsonic `timeOffset` / Jellyfin
// `StartTimeTicks`) and `streamStartOffset` is added back to every position read.
// Anything else is loaded plainly and seeked: a direct-play stream ignores the
// offset parameters and starts at 0, so applying the offset there restarts the
// audio while the clock carries on from where it was (issue #273).
function reloadAt(track: QueueTrack, seconds: number) {
  const wasPlaying = player.playing;
  const at = Math.max(0, seconds);
  const plain = resolveTrackUrl(track);
  const { url, transcoded, isOffline, streamedOverDownload } = plain.transcoded
    ? resolveTrackUrl(track, at)
    : plain;
  streamStartOffset = transcoded ? at : 0;
  loadedTranscode = { trackId: track.id, active: transcoded };
  setLoadedSource({
    trackId: track.id,
    kind: isOffline ? "disk" : "stream",
    transcoded,
    overDownload: streamedOverDownload,
  });
  syncSessionStreamOffset(transcoded ? at : null);
  player.replace(audioSource(url));
  player.volume = getReplayGainFactor(track);
  applyPlaybackRate(track);
  if (transcoded) {
    pendingResumeId = null;
  } else {
    pendingResumeId = track.id;
    pendingResumeAt = at;
    try {
      player.seekTo(at);
    } catch (error) {
      logSwallowed("seek on reload", error);
    }
  }
  if (wasPlaying) player.play();
}

export function seekTo(seconds: number) {
  endlessResume = null;
  const remote = activeRemoteTarget();
  if (remote) {
    remote.seekTo(seconds);
    return;
  }
  const current = useQueue.getState().getCurrent();
  // The user chose a place: a failed stream on record no longer applies.
  clearInterruption();
  if (current && !playbackInitialized) {
    pickedStart = { id: current.id, at: seconds };
  }
  if (current && isTranscodedStream(current)) {
    reloadAt(current, seconds);
    return;
  }
  // A restored track still has its saved position to apply once it loads, which
  // would undo this seek.
  if (current && pendingResumeId === current.id) pendingResumeAt = seconds;
  player.seekTo(seconds);
}

// Relative seek behind the podcast transport's back/forward buttons. Clamped to
// the media's bounds so a tap near either end lands on the edge instead of being
// dropped by the engine, and routed through seekTo so it keeps working on a
// remote output and on a transcoded stream (which seeks by re-requesting).
// The queue track's own duration wins over the player's: on a transcoded stream
// the loaded media only spans from the current offset onwards.
export function seekBy(deltaSeconds: number) {
  const current = useQueue.getState().getCurrent();
  // A book's ±15/30 s skips carry over into the neighbouring file.
  if (isAudiobookTrack(current)) {
    const position = getCurrentTime() + deltaSeconds;
    const fileDuration = current.duration ?? 0;
    if (
      (position < 0 && Number(current.bookStartOffset) > 0) ||
      (fileDuration > 0 && position > fileDuration)
    ) {
      const target = Math.max(0, bookTimeOf(current, 0) + position);
      if (seekAudiobookTo(target)) return;
    }
  }
  const duration =
    current?.duration && current.duration > 0
      ? current.duration
      : (player.duration ?? 0);
  const target = Math.max(0, getCurrentTime() + deltaSeconds);
  seekTo(duration > 0 ? Math.min(target, duration) : target);
}
