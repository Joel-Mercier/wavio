import * as Application from "expo-application";
import i18n from "@/config/i18n";
import {
  getPlaybackSnapshot,
  subscribePlaybackState,
} from "@/hooks/player/playbackSnapshot";
import { getRandomSongs } from "@/services/backend/lists";
import { getPlaylist } from "@/services/backend/playlists";
import { backgroundSleep } from "@/services/backgroundTimer";
import {
  BluetoothResumeBridge,
  type ResumeRequest,
} from "@/services/bluetoothResume/bridge";
import { activeRemoteTarget } from "@/services/playback/remoteTarget";
import {
  configurePlayback,
  isPlaying,
  pause,
  play,
  playTracks,
} from "@/services/player";
import {
  applyStartupLocale,
  hydratePlaybackStores,
} from "@/services/startupHydration";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import {
  type BluetoothResumeDevice,
  readBluetoothResumeConfig,
  writeBluetoothResumeConfig,
} from "@/stores/bluetoothResume";
import useQueue from "@/stores/queue";
import { childToTrack } from "@/utils/childToTrack";

// Starts playback when a chosen Bluetooth device connects (issue #219).
//
// The native side (BluetoothResumeService in modules/car-auto) catches the
// connection, boots JS if it isn't running, waits out calls, the media route
// and the user's delay, and hands over a `resume`. Like the car session this
// lives outside React, started from index.js: the usual case is a phone in a
// pocket with no UI at all. Every wait goes through backgroundSleep, since JS
// timers don't run in the background.

const PLAY_ATTEMPTS = 3;
const PLAY_VERIFY_MS = 20_000;
const PLAY_POLL_MS = 500;
const FETCH_RETRY_DELAYS_MS = [3_000, 6_000];
const RANDOM_MIX_SIZE = 50;
// Car radios that pause on connect do it within a few seconds of playback
// starting; past this window a pause is the user's.
const INSIST_WINDOW_MS = 12_000;
const INSIST_POLL_MS = 250;
const MAX_INSISTS = 2;
// Lets ExoPlayer's own "audio becoming noisy" pause land before deciding
// whether there is a position to save.
const DISCONNECT_SETTLE_MS = 1_000;
// Pauses from these come from the user (the media notification and the system
// media controls); the app's own package covers its notification and widgets.
const USER_CONTROLLERS = new Set(["com.android.systemui"]);

const log = (message: string, error?: unknown) => {
  if (!__DEV__) return;
  if (error !== undefined) console.log(`[bluetooth] ${message}`, error);
  else console.log(`[bluetooth] ${message}`);
};

async function waitUntilPlaying(): Promise<boolean> {
  for (let waited = 0; waited < PLAY_VERIFY_MS; waited += PLAY_POLL_MS) {
    if (isPlaying()) return true;
    await backgroundSleep(PLAY_POLL_MS);
  }
  return isPlaying();
}

async function withRetries<T>(fetch: () => Promise<T>): Promise<T> {
  for (const delay of FETCH_RETRY_DELAYS_MS) {
    try {
      return await fetch();
    } catch (e) {
      log(`fetch failed, retrying in ${delay} ms`, e);
      await backgroundSleep(delay);
    }
  }
  return fetch();
}

function startSavedQueue(): boolean {
  if (!useQueue.getState().getCurrent()) return false;
  play();
  return true;
}

async function startRandomMix(): Promise<boolean> {
  const rsp = await withRetries(() =>
    getRandomSongs({ size: RANDOM_MIX_SIZE }),
  ).catch(() => null);
  const songs = rsp?.songs?.song ?? [];
  return playTracks(songs.map(childToTrack), 0);
}

async function startPlaylist(device: BluetoothResumeDevice): Promise<boolean> {
  const target = device.target;
  if (!target || target.scope !== currentAuthScope()) return false;
  const rsp = await withRetries(() => getPlaylist(target.id)).catch(() => null);
  const entries = rsp?.playlist?.entry ?? [];
  return playTracks(entries.map(childToTrack), 0, {
    source: { type: "playlist", name: target.label, id: target.id },
  });
}

function startRadio(device: BluetoothResumeDevice): boolean {
  const target = device.target;
  if (!target?.streamUrl) return false;
  // Server stations belong to the server they were picked on.
  if (target.source === "server" && target.scope !== currentAuthScope()) {
    return false;
  }
  return playTracks(
    [
      {
        id: target.id,
        url: target.streamUrl,
        title: target.label,
        artwork: target.imageUrl,
        artist: target.homePageUrl,
        isRadio: true,
        streamUrl: target.streamUrl,
        homePageUrl: target.homePageUrl,
        source: target.source,
      },
    ],
    0,
  );
}

// The chosen content, then the saved queue, then a random mix: a playlist on
// another server or an unreachable network still gets music going.
async function startContent(device: BluetoothResumeDevice | undefined) {
  const action = device?.action ?? "queue";
  if (device && action === "playlist" && (await startPlaylist(device))) {
    return true;
  }
  if (device && action === "radio" && startRadio(device)) return true;
  if (action === "random" && (await startRandomMix())) return true;
  if (startSavedQueue()) return true;
  return action !== "random" && (await startRandomMix());
}

async function playAndVerify(device: BluetoothResumeDevice | undefined) {
  if (!(await startContent(device))) return false;
  for (let attempt = 1; attempt <= PLAY_ATTEMPTS; attempt++) {
    if (await waitUntilPlaying()) return true;
    if (attempt < PLAY_ATTEMPTS) play();
  }
  return false;
}

function pausedByDevice(since: number): boolean {
  const origin = BluetoothResumeBridge.getLastPauseOrigin();
  if (!origin) return false;
  if (Date.now() - origin.ageMs < since) return false;
  return (
    origin.packageName !== Application.applicationId &&
    !USER_CONTROLLERS.has(origin.packageName)
  );
}

// Many car radios send "pause" right after connecting. Only a pause the media
// session can attribute to another controller is overridden; one from the app,
// its notification or the system controls never is, nor a pause with no
// controller behind it (audio focus loss, a cable unplugged).
async function insist() {
  const until = Date.now() + INSIST_WINDOW_MS;
  let since = Date.now();
  let restarts = 0;
  while (Date.now() < until && restarts < MAX_INSISTS) {
    await backgroundSleep(INSIST_POLL_MS);
    if (isPlaying() || !pausedByDevice(since)) continue;
    log("paused by the device, restarting playback");
    restarts++;
    since = Date.now();
    play();
  }
}

async function handleResume({ address, name, test }: ResumeRequest) {
  try {
    await Promise.allSettled([
      Promise.resolve().then(() => applyStartupLocale()),
      hydratePlaybackStores(),
      configurePlayback(),
    ]);
    if (!useAuthBase.getState().isAuthenticated) return;
    // Never pull a Cast / UPnP / jukebox session back onto the phone.
    if (activeRemoteTarget()) return;
    // A test always runs, so it can be tried from the settings screen while
    // something is already playing.
    if (!test && isPlaying()) return;
    const device = readBluetoothResumeConfig().devices[address];
    log(`resuming for ${name}`);
    const started = await playAndVerify(device);
    if (!started) {
      log(`playback did not start for ${name}`);
      return;
    }
    if (device?.insist) await insist();
  } catch (e) {
    log(`resume for ${name} failed`, e);
  } finally {
    BluetoothResumeBridge.resumeFinished(address);
  }
}

// ExoPlayer already pauses when the Bluetooth route goes away; calling pause()
// on top saves the resume position at once rather than on the next throttled
// tick, so a reconnect picks up where the device left off.
async function handleDisconnected() {
  if (activeRemoteTarget()) return;
  await backgroundSleep(DISCONNECT_SETTLE_MS);
  if (isPlaying() || !useQueue.getState().getCurrent()) return;
  pause();
}

let started = false;

export function startBluetoothResume() {
  if (started || !BluetoothResumeBridge.available) return;
  started = true;
  try {
    BluetoothResumeBridge.onResume((request) => void handleResume(request));
    BluetoothResumeBridge.onDisconnected(() => void handleDisconnected());
    // A "tap to play" prompt is moot once music plays some other way.
    let wasPlaying = getPlaybackSnapshot().playing;
    subscribePlaybackState(() => {
      const playing = getPlaybackSnapshot().playing;
      if (playing && !wasPlaying) BluetoothResumeBridge.dismissPrompts();
      wasPlaying = playing;
    });
    // The native notification copy is stored with the settings, so it follows
    // a language change made after they were saved.
    i18n.on("languageChanged", () => {
      const config = readBluetoothResumeConfig();
      if (config.enabled) writeBluetoothResumeConfig(config);
    });
  } finally {
    BluetoothResumeBridge.notifyReady();
  }
}
