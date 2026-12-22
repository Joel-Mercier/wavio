import { create } from "zustand";
import createSelectors from "@/utils/createSelectors";

// A one-shot channel for telling the user that playback failed.
//
// `services/player.ts` is a background service, started from index.js and living
// outside the React tree (it has to: Android Auto binds the media service with no
// Activity at all). It therefore can't call a toast hook. This store is the seam:
// the service raises a code, and a headless component in the app tree renders it.
//
// Deliberately not persisted and not scoped — a playback failure is about the
// track that just stopped, and is meaningless after a restart.

export type PlaybackNoticeCode =
  /** The source couldn't be opened and there is no fallback left to try. */
  | "PLAYBACK_SOURCE_UNAVAILABLE"
  /** This device can't decode the track's format and no transcode is left to try. */
  | "PLAYBACK_FORMAT_UNSUPPORTED"
  /** A remote output (renderer, Cast receiver) would not take the track. */
  | "REMOTE_TRACK_REFUSED"
  /** The stream is on a Tailscale address, which the remote output can't reach. */
  | "REMOTE_TAILNET_UNREACHABLE"
  /** The output accepted a track this phone serves, but never fetched it. */
  | "REMOTE_RELAY_UNREACHED"
  /** The output couldn't reach the server, and plays through this phone instead. */
  | "REMOTE_RELAY_FALLBACK"
  /** A remote output stopped answering; playback came back to this device. */
  | "REMOTE_LOST"
  /** Every track the user asked to play is hidden or by a blocked artist. */
  | "ALL_TRACKS_HIDDEN"
  /** The one song the user picked is hidden or by a blocked artist. */
  | "TRACK_HIDDEN"
  /** "Shuffle library" found nothing it could play. */
  | "SHUFFLE_LIBRARY_FAILED"
  /** Every song "Shuffle library" drew is one the user chose not to have recommended. */
  | "SHUFFLE_LIBRARY_ALL_UNRECOMMENDED";

export type PlaybackNoticeParams = Record<string, string>;

interface PlaybackNoticeStore {
  notice: PlaybackNoticeCode | null;
  params: PlaybackNoticeParams | null;
  raise: (notice: PlaybackNoticeCode, params?: PlaybackNoticeParams) => void;
  clear: () => void;
}

const usePlaybackNoticeBase = create<PlaybackNoticeStore>()((set) => ({
  notice: null,
  params: null,
  raise: (notice, params) => set({ notice, params: params ?? null }),
  clear: () => set({ notice: null, params: null }),
}));

export const usePlaybackNotice = createSelectors(usePlaybackNoticeBase);
export default usePlaybackNoticeBase;
