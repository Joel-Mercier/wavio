import type { Playlist } from "@/services/openSubsonic/types";

// Smart playlists are spotted from the Subsonic listing too (OpenSubsonic sets
// `validUntil` on them only), so sessions without Navidrome's native API, such
// as API-key ones, still treat them as smart. Their rules stay native-only.
export function playlistEditing(
  playlist: Pick<Playlist, "readonly" | "validUntil"> | undefined,
  hasRules: boolean,
) {
  const smart = hasRules || !!playlist?.validUntil;
  return {
    smart,
    editRules: hasRules,
    editTracks: !smart && playlist?.readonly !== true,
  };
}
