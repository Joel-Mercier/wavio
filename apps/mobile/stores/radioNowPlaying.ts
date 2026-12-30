import { create } from "zustand";
import type { RadioSong } from "@/utils/radioStreamTitle";

export interface LiveRadioSong extends RadioSong {
  stationId: string;
}

// The song the playing station announces in its stream. Kept out of the queue,
// whose entry is the station: it is persisted, favorited and replayed as such.
interface RadioNowPlayingStore {
  song: LiveRadioSong | null;
  setSong: (song: LiveRadioSong | null) => void;
}

const useRadioNowPlaying = create<RadioNowPlayingStore>()((set, get) => ({
  song: null,
  setSong: (song) => {
    const current = get().song;
    if (
      current?.stationId === song?.stationId &&
      current?.title === song?.title &&
      current?.artist === song?.artist
    ) {
      return;
    }
    set({ song });
  },
}));

/**
 * The track as it should be shown: a station whose stream announces a song reads
 * as that song, with the station as its album. Anything else is returned as is.
 */
export function withLiveRadioSong<
  T extends {
    id: string;
    title?: string;
    artist?: string;
    album?: string;
    isRadio?: boolean;
  },
>(track: T, song = useRadioNowPlaying.getState().song): T {
  if (!track.isRadio || song?.stationId !== track.id) return track;
  return {
    ...track,
    title: song.title,
    artist: song.artist ?? track.title,
    album: track.title,
  };
}

export default useRadioNowPlaying;
