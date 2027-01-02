import useRadioNowPlaying from "@/stores/radioNowPlaying";

/** The song a radio station says it is playing, or null when it says nothing. */
export function useLiveRadioSong(
  track: { id: string; isRadio?: boolean } | null | undefined,
) {
  return useRadioNowPlaying((store) =>
    track?.isRadio && store.song?.stationId === track.id ? store.song : null,
  );
}
