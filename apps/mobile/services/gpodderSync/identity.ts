import { queryPodcastEpisodesByIds } from "@/services/local/repository";
import {
  type EpisodeIdentity,
  isGpodderSyncConnected,
  useGpodderSyncBase,
} from "@/stores/gpodderSync";

// Deleting a channel deletes its episode rows, which is where an upload reads
// the feed and media URLs from. Copied into the queued actions first, so what
// was listened to before unsubscribing still reaches the other devices.
export async function keepQueuedActionIdentities(channel: {
  id: string;
  url: string;
}): Promise<void> {
  if (!isGpodderSyncConnected()) return;
  const ids = Object.keys(useGpodderSyncBase.getState().pendingActions);
  if (ids.length === 0) return;
  const identities: Record<string, EpisodeIdentity> = {};
  for (const row of await queryPodcastEpisodesByIds(ids)) {
    if (row.channel_id !== channel.id) continue;
    identities[row.id] = {
      podcast: channel.url,
      episode: row.stream_url,
      ...(row.guid ? { guid: row.guid } : {}),
      ...(row.duration ? { duration: row.duration } : {}),
    };
  }
  useGpodderSyncBase.getState().attachIdentities(identities);
}
