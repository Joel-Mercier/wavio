import {
  getPlaybackSnapshot,
  subscribePlaybackProgress,
  subscribePlaybackState,
} from "@/hooks/player/playbackSnapshot";
import {
  getIsEffectivelyOnline,
  subscribeEffectiveOnline,
} from "@/services/network";
import {
  getCurrentFavorite,
  getPlaybackRateFor,
  subscribeCurrentFavorite,
} from "@/services/player";
import { useAuthBase } from "@/stores/auth";
import { carAutoSettings, useCarAutoBase } from "@/stores/carAuto";
import useOffline from "@/stores/offline";
import useQueue, { type QueueTrack } from "@/stores/queue";
import useRadioNowPlaying, {
  withLiveRadioSong,
} from "@/stores/radioNowPlaying";
import { queueTrackArtwork } from "@/utils/artwork";
import { isLibraryTrack, isSpokenWordTrack } from "@/utils/trackSource";
import {
  CarAutoBridge,
  type CarErrorPayload,
  type NowPlayingPayload,
  type PlayerButtonsPayload,
  type QueuePayload,
} from "./bridge";
import { isCarConnected, subscribeCarConnection } from "./connection";
import { encodeMediaId } from "./mediaId";
import { t } from "./nodes";

// Android Auto opens its queue at the first row and gives no way to scroll it,
// so only the track before the current one is kept above it (issue #325).
const QUEUE_HISTORY = 1;
const QUEUE_AHEAD = 50;
const SEEK_TOLERANCE_MS = 1500;

export function trackToNowPlaying(track: QueueTrack): NowPlayingPayload {
  const artistId = isLibraryTrack(track) ? track.artists?.[0]?.id : undefined;
  const shown = withLiveRadioSong(track);
  return {
    id: track.id,
    title: shown.title || undefined,
    artist: shown.artist || undefined,
    album: shown.album || undefined,
    artworkUrl: queueTrackArtwork(track),
    durationMs: Math.round((track.duration ?? 0) * 1000),
    artistMediaId: artistId
      ? encodeMediaId({ kind: "artist", id: artistId })
      : undefined,
    explicit: track.explicitStatus === "explicit" || undefined,
    downloaded: useOffline.getState().isTrackDownloaded(track.id) || undefined,
  };
}

let lastNowPlaying: string | undefined;
let lastQueue: string | undefined;
let lastState: {
  positionMs: number;
  at: number;
  playing: boolean;
  speed: number;
} | null = null;
let lastButtons: string | null = null;
let lastError: string | null = null;

export function pushNowPlaying(force = false) {
  const current = useQueue.getState().getCurrent();
  const payload = current ? trackToNowPlaying(current) : null;
  const key = JSON.stringify(payload);
  if (!force && key === lastNowPlaying) return;
  lastNowPlaying = key;
  CarAutoBridge.setNowPlaying(payload);
}

export function pushQueue(force = false) {
  const { queue, currentIndex } = useQueue.getState();
  const index = currentIndex ?? 0;
  const start = Math.max(0, index - QUEUE_HISTORY);
  const payload: QueuePayload = {
    tracks: queue.slice(start, index + QUEUE_AHEAD + 1).map(trackToNowPlaying),
    currentIndex: index - start,
    offset: start,
    title:
      currentIndex != null && queue.length > 1
        ? t("queueTitle", { position: index + 1, total: queue.length })
        : undefined,
  };
  const key = JSON.stringify(payload);
  if (!force && key === lastQueue) return;
  lastQueue = key;
  CarAutoBridge.setQueue(payload);
}

export function pushPlaybackState(force = false) {
  const snapshot = getPlaybackSnapshot();
  const queue = useQueue.getState();
  const speed = getPlaybackRateFor(queue.getCurrent());
  const positionMs = Math.round((snapshot.currentTime ?? 0) * 1000);
  const now = Date.now();
  if (!force && lastState && lastState.playing === snapshot.playing) {
    const expected = lastState.playing
      ? lastState.positionMs + (now - lastState.at) * lastState.speed
      : lastState.positionMs;
    if (
      Math.abs(expected - positionMs) < SEEK_TOLERANCE_MS &&
      lastState.speed === speed
    ) {
      return;
    }
  }
  lastState = { positionMs, at: now, playing: snapshot.playing, speed };
  CarAutoBridge.setPlaybackState({
    isPlaying: snapshot.playing,
    buffering: snapshot.buffering,
    positionMs,
    speed,
    shuffle: queue.shuffle,
    repeatMode: queue.repeatMode,
  });
}

export function pushButtons(force = false) {
  const current = useQueue.getState().getCurrent();
  const { playerButtons } = carAutoSettings();
  const longForm = isSpokenWordTrack(current);
  const music = isLibraryTrack(current);
  const queueModes = !longForm && !current?.isRadio;
  const buttons: PlayerButtonsPayload = {
    favorite: playerButtons.favorite && music ? getCurrentFavorite() : null,
    shuffle: playerButtons.shuffle && queueModes,
    repeat: playerButtons.repeat && queueModes,
    radio: playerButtons.radio && music,
    longForm,
  };
  const key = JSON.stringify(buttons);
  if (!force && key === lastButtons) return;
  lastButtons = key;
  CarAutoBridge.setPlayerButtons(buttons);
}

function currentError(): CarErrorPayload {
  if (!useAuthBase.getState().isAuthenticated) {
    return { code: "authentication", message: t("errors.signedOut") };
  }
  const queue = useQueue.getState();
  if (
    !getIsEffectivelyOnline() &&
    !queue.getCurrent() &&
    useOffline.getState().getDownloadedTracksCount() === 0
  ) {
    return { code: "network", message: t("errors.offline") };
  }
  return null;
}

export function pushError(force = false) {
  const error = currentError();
  const key = JSON.stringify(error);
  if (!force && key === lastError) return;
  lastError = key;
  CarAutoBridge.setError(error);
}

export function pushAll() {
  pushQueue(true);
  pushNowPlaying(true);
  pushPlaybackState(true);
  pushButtons(true);
  pushError(true);
}

let started = false;

export function startPlaybackMirror() {
  if (started || !CarAutoBridge.available) return;
  started = true;
  pushAll();

  useQueue.subscribe((state, prev) => {
    const currentId =
      state.currentIndex != null ? state.queue[state.currentIndex]?.id : null;
    const prevId =
      prev.currentIndex != null ? prev.queue[prev.currentIndex]?.id : null;
    if (currentId !== prevId) {
      pushNowPlaying();
      pushButtons();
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
      pushPlaybackState(true);
    }
    if ((currentId == null) !== (prevId == null)) pushError();
  });
  // The mirrored queue row carries the song too: native shows that row as the
  // current item, and Bluetooth stalls while the two disagree.
  useRadioNowPlaying.subscribe(() => {
    pushNowPlaying();
    pushQueue();
  });
  subscribePlaybackState(() => pushPlaybackState(true));
  let stopProgress: (() => void) | null = null;
  const followProgress = (connected: boolean) => {
    if (connected && !stopProgress) {
      stopProgress = subscribePlaybackProgress(() => pushPlaybackState());
    } else if (!connected && stopProgress) {
      stopProgress();
      stopProgress = null;
    }
  };
  subscribeCarConnection(followProgress);
  followProgress(isCarConnected());
  subscribeCurrentFavorite(() => pushButtons());
  useCarAutoBase.subscribe((state, prev) => {
    if (state.playerButtons !== prev.playerButtons) pushButtons();
  });
  useAuthBase.subscribe((state, prev) => {
    if (state.isAuthenticated !== prev.isAuthenticated) pushError();
  });
  subscribeEffectiveOnline(() => {
    pushError();
    pushNowPlaying();
    pushQueue();
  });
  useOffline.subscribe((state, prev) => {
    const coversChanged =
      state.artworkCache !== prev.artworkCache && !getIsEffectivelyOnline();
    if (state.downloadedTracks === prev.downloadedTracks && !coversChanged) {
      return;
    }
    pushNowPlaying();
    pushQueue();
  });
}
