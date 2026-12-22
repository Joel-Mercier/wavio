import { parseLocalPodcastEpisodeId } from "@/services/local/keys";
import {
  isGpodderSyncConnected,
  type PendingEpisodeAction,
  useGpodderSyncBase,
} from "@/stores/gpodderSync";

// What the rest of the app reports to gPodder sync: the user's own changes to
// on-device podcasts. Kept free of the sync engine's imports so the player and
// the podcast services can call it without pulling the engine in; the engine
// registers its scheduler here when it starts.

// After a change while listening, sync no sooner than this: positions move every
// few seconds and only the latest is worth a request.
export const LISTENING_SYNC_DELAY_MS = 5 * 60_000;
export const SETTLED_SYNC_DELAY_MS = 30_000;

let scheduler: ((delayMs: number) => void) | null = null;

export function setGpodderSyncScheduler(
  next: ((delayMs: number) => void) | null,
): void {
  scheduler = next;
}

function syncedEpisode(id: string): boolean {
  return isGpodderSyncConnected() && parseLocalPodcastEpisodeId(id) !== null;
}

function record(id: string, action: PendingEpisodeAction, delayMs: number) {
  useGpodderSyncBase.getState().setEpisodeAction(id, action);
  scheduler?.(delayMs);
}

export function noteFeedSubscription(url: string, subscribed: boolean): void {
  if (!isGpodderSyncConnected()) return;
  useGpodderSyncBase.getState().noteSubscription(url, subscribed);
  scheduler?.(SETTLED_SYNC_DELAY_MS);
}

export function noteEpisodeProgress(
  id: string,
  position: number,
  total: number | undefined,
  resumedFrom: number | undefined,
  settled: boolean,
  at: number = Date.now(),
): void {
  if (!syncedEpisode(id)) return;
  const queued = useGpodderSyncBase.getState().pendingActions[id];
  const started =
    queued?.kind === "play" && !queued.played && queued.started !== undefined
      ? queued.started
      : (resumedFrom ?? position);
  record(
    id,
    {
      kind: "play",
      at,
      started: Math.min(started, position),
      position,
      total,
    },
    settled ? SETTLED_SYNC_DELAY_MS : LISTENING_SYNC_DELAY_MS,
  );
}

export function noteEpisodesPlayed(ids: string[], total?: number): void {
  const at = Date.now();
  let recorded = false;
  for (const id of ids) {
    if (!syncedEpisode(id)) continue;
    useGpodderSyncBase
      .getState()
      .setEpisodeAction(id, { kind: "play", at, played: true, total });
    recorded = true;
  }
  if (recorded) scheduler?.(SETTLED_SYNC_DELAY_MS);
}

export function noteEpisodesUnplayed(ids: string[]): void {
  const at = Date.now();
  let recorded = false;
  for (const id of ids) {
    if (!syncedEpisode(id)) continue;
    useGpodderSyncBase.getState().setEpisodeAction(id, { kind: "new", at });
    recorded = true;
  }
  if (recorded) scheduler?.(SETTLED_SYNC_DELAY_MS);
}
