import type { Child } from "@/services/openSubsonic/types";
import type { OfflineTrack } from "@/stores/offline";

type ServerTags = Pick<OfflineTrack, "artistId" | "artists" | "replayGain">;

export const serverTags = (track: Child): ServerTags => ({
  artistId: track.artistId,
  artists: track.artists?.map(({ id, name }) => ({ id, name })),
  replayGain: track.replayGain,
});

// Fills in what a download made before these tags were recorded is missing.
// Returns the same object when there is nothing to add, so a sync that lists a
// whole library again writes nothing.
export function withServerTags(
  downloaded: OfflineTrack,
  track: Child,
): OfflineTrack {
  const latest = serverTags(track);
  const missing: ServerTags = {};
  if (!downloaded.artistId && latest.artistId) {
    missing.artistId = latest.artistId;
  }
  if (!downloaded.artists && latest.artists?.length) {
    missing.artists = latest.artists;
  }
  if (!downloaded.replayGain && latest.replayGain) {
    missing.replayGain = latest.replayGain;
  }
  return Object.keys(missing).length > 0
    ? { ...downloaded, ...missing }
    : downloaded;
}
