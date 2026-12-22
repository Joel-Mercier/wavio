import { AppState } from "react-native";
import { queryClient } from "@/config/queryClient";
import { getCapabilities } from "@/services/backend/capabilities";
import {
  type BackgroundTimer,
  clearBackgroundTimer,
  setBackgroundTimeout,
} from "@/services/backgroundTimer";
import { isNetworkNoise, reportError } from "@/services/errorReporting";
import { isFeatureEnabled } from "@/services/features";
import { createGpodderNetClient } from "@/services/gpodderSync/gpodderNet";
import {
  GpodderAuthError,
  GpodderNotFoundError,
  httpStatus,
} from "@/services/gpodderSync/http";
import { keepQueuedActionIdentities } from "@/services/gpodderSync/identity";
import { createNextcloudClient } from "@/services/gpodderSync/nextcloud";
import {
  feedKey,
  formatTimestamp,
  type GpodderClient,
  latestListeningActions,
  type RemoteEpisodeAction,
  type WireEpisodeAction,
} from "@/services/gpodderSync/protocol";
import { setGpodderSyncScheduler } from "@/services/gpodderSync/recorder";
import type { PodcastChannelRow, PodcastEpisodeRow } from "@/services/local/db";
import { localPodcastEpisodeId } from "@/services/local/keys";
import {
  createPodcastChannel as createLocalChannel,
  deletePodcastChannel as deleteLocalChannel,
} from "@/services/local/podcasts";
import {
  queryPodcastChannels,
  queryPodcastEpisodeIdentities,
  queryPodcastEpisodesByGuids,
  queryPodcastEpisodesByIds,
  updatePodcastChannelUrl,
} from "@/services/local/repository";
import { getIsOnline, subscribeIsOnline } from "@/services/network";
import { InvalidFeedError } from "@/services/podcastFeed";
import {
  END_GUARD_SECONDS,
  MIN_POSITION_SECONDS,
} from "@/services/podcastProgress";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import {
  type EpisodeIdentity,
  isGpodderSyncConnected,
  type PendingEpisodeAction,
  useGpodderSyncBase,
} from "@/stores/gpodderSync";
import {
  podcastPlayedBucket,
  usePodcastPlayedBase,
} from "@/stores/podcastPlayed";
import {
  type PodcastProgressEntry,
  podcastProgressForScope,
  usePodcastsBase,
} from "@/stores/podcasts";
import useQueue from "@/stores/queue";

// Two-way sync of the on-device podcast channels with a gPodder server, after
// AntennaPod's algorithm: subscriptions first (download, apply, upload what
// changed here), then episode actions the same way. Each stream keeps the
// server's own `since` timestamp. On the first sync of an account everything
// this device has is uploaded, so both sides end up with the union.

export type GpodderSyncOutcome =
  | "synced"
  | "unavailable"
  | "offline"
  | "auth"
  | "error";

const UPLOAD_CHUNK = 50;
const START_DELAY_MS = 5_000;
const FOREGROUND_DELAY_MS = 2_000;
const FOREGROUND_MIN_INTERVAL_MS = 5 * 60_000;
const RETRY_DELAY_MS = 15 * 60_000;

let started = false;
let generation = 0;
let timer: BackgroundTimer | null = null;
let timerDueAt = 0;
let running: Promise<GpodderSyncOutcome> | null = null;
let rerunRequested = false;
let lastAttemptAt = 0;
let unsubscribeOnline: (() => void) | null = null;
let appStateSub: { remove: () => void } | null = null;
let lastOnline = false;

export function isGpodderSyncAvailable(): boolean {
  return (
    isFeatureEnabled("podcasts") &&
    getCapabilities(useAuthBase.getState().serverType).podcastSync
  );
}

function buildClient(): GpodderClient | null {
  const { provider, serverUrl, username, password, deviceId } =
    useGpodderSyncBase.getState();
  if (provider === "nextcloud") {
    return createNextcloudClient({ serverUrl, username, password });
  }
  if (provider === "gpodder") {
    return createGpodderNetClient({ serverUrl, username, password, deviceId });
  }
  return null;
}

function clearTimer() {
  if (timer) {
    clearBackgroundTimer(timer);
    timer = null;
  }
}

// Drops whatever an in-flight sync was doing for the previous account.
export function abandonGpodderSync(): void {
  generation++;
}

export function scheduleGpodderSync(delayMs: number): void {
  if (!started) return;
  const dueAt = Date.now() + delayMs;
  if (timer && timerDueAt <= dueAt) return;
  clearTimer();
  timerDueAt = dueAt;
  timer = setBackgroundTimeout(() => {
    timer = null;
    void syncGpodderNow();
  }, delayMs);
}

export function syncGpodderNow(): Promise<GpodderSyncOutcome> {
  if (running) {
    rerunRequested = true;
    return running;
  }
  running = (async () => {
    try {
      let outcome = await runSync();
      while (rerunRequested) {
        rerunRequested = false;
        outcome = await runSync();
      }
      return outcome;
    } finally {
      running = null;
    }
  })();
  return running;
}

async function runSync(): Promise<GpodderSyncOutcome> {
  if (!isGpodderSyncConnected() || !isGpodderSyncAvailable()) {
    return "unavailable";
  }
  if (!getIsOnline()) return "offline";
  const client = buildClient();
  if (!client) return "unavailable";
  const gen = generation;
  lastAttemptAt = Date.now();
  let step = "subscriptions";
  try {
    await syncSubscriptions(client, gen);
    if (gen !== generation) return "unavailable";
    step = "episode-actions";
    await syncEpisodeActions(client, gen);
    if (gen !== generation) return "unavailable";
    useGpodderSyncBase.getState().setSyncResult(null);
    return "synced";
  } catch (error) {
    if (gen !== generation) return "unavailable";
    if (error instanceof GpodderAuthError) {
      useGpodderSyncBase.getState().setSyncResult("auth");
      return "auth";
    }
    if (isNetworkNoise(error) || !getIsOnline()) {
      useGpodderSyncBase.getState().setSyncResult("network");
      scheduleGpodderSync(RETRY_DELAY_MS);
      return "offline";
    }
    useGpodderSyncBase.getState().setSyncResult("server");
    scheduleGpodderSync(RETRY_DELAY_MS);
    if (error instanceof GpodderNotFoundError) return "error";
    reportError(error, {
      area: "api",
      api: "gpodder",
      endpoint: step,
      status: httpStatus(error),
      extra: { provider: useGpodderSyncBase.getState().provider },
    });
    return "error";
  }
}

class StaleSyncError extends Error {}

function assertCurrent(gen: number) {
  if (gen !== generation) throw new StaleSyncError();
}

function uniqueByFeed(urls: string[]): string[] {
  const seen = new Set<string>();
  return urls.filter((url) => {
    const key = feedKey(url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function syncSubscriptions(
  client: GpodderClient,
  gen: number,
): Promise<void> {
  const store = useGpodderSyncBase.getState();
  const { subscriptionsSince, pendingAdds, pendingRemoves, retryAdds } = store;
  const firstSync = subscriptionsSince === 0;
  const remote = await client.getSubscriptionChanges(subscriptionsSince);
  assertCurrent(gen);

  const localChannels = await queryPodcastChannels();
  assertCurrent(gen);
  const byKey = new Map<string, PodcastChannelRow | null>(
    localChannels.map((channel) => [feedKey(channel.url), channel]),
  );
  const pendingAddKeys = new Set(pendingAdds.map(feedKey));
  const pendingRemoveKeys = new Set(pendingRemoves.map(feedKey));
  const remoteRemoveKeys = new Set(remote.remove.map(feedKey));
  const remoteAddKeys = new Set(remote.add.map(feedKey));
  let changed = false;

  // From zero the server lists every unsubscribe the account ever made, often
  // long before this device knew the feed. A first sync is a merge, so the
  // feeds already here are uploaded rather than deleted.
  if (!firstSync) {
    for (const url of remote.remove) {
      const key = feedKey(url);
      if (pendingAddKeys.has(key)) continue;
      const channel = byKey.get(key);
      if (!channel) continue;
      await keepQueuedActionIdentities(channel);
      assertCurrent(gen);
      await deleteLocalChannel(channel.id);
      assertCurrent(gen);
      byKey.delete(key);
      changed = true;
    }
  }

  const failed: string[] = [];
  const toFetch = uniqueByFeed([
    ...retryAdds.filter((url) => !remoteRemoveKeys.has(feedKey(url))),
    ...remote.add,
  ]);
  for (const url of toFetch) {
    const key = feedKey(url);
    if (pendingRemoveKeys.has(key) || byKey.has(key)) continue;
    try {
      await createLocalChannel(url);
      byKey.set(key, null);
      changed = true;
    } catch (error) {
      if (!(error instanceof InvalidFeedError)) failed.push(url);
    }
    assertCurrent(gen);
  }
  store.setRetryAdds(failed);
  if (changed) void queryClient.invalidateQueries({ queryKey: ["podcasts"] });

  const adds = uniqueByFeed(
    firstSync
      ? [...localChannels.map((channel) => channel.url), ...pendingAdds]
      : pendingAdds,
  ).filter(
    (url) => byKey.has(feedKey(url)) && !remoteAddKeys.has(feedKey(url)),
  );
  const addKeys = new Set(adds.map(feedKey));
  const removes = uniqueByFeed(pendingRemoves).filter((url) => {
    const key = feedKey(url);
    return !byKey.has(key) && !remoteRemoveKeys.has(key) && !addKeys.has(key);
  });

  let since = remote.timestamp;
  if (adds.length > 0 || removes.length > 0) {
    const result = await client.uploadSubscriptionChanges(adds, removes);
    assertCurrent(gen);
    if (result.timestamp > 0) since = result.timestamp;
    for (const [from, to] of result.updateUrls) {
      const channel = byKey.get(feedKey(from));
      if (channel && !byKey.has(feedKey(to))) {
        await updatePodcastChannelUrl(channel.id, to);
        assertCurrent(gen);
      }
    }
  }
  useGpodderSyncBase
    .getState()
    .clearPendingSubscriptions(pendingAdds, pendingRemoves);
  useGpodderSyncBase.getState().setSubscriptionsSince(since);
}

function actionKey(action: RemoteEpisodeAction): string {
  return action.guid ?? action.episode;
}

function mergeRemoteActions(
  earlier: RemoteEpisodeAction[],
  later: RemoteEpisodeAction[],
): RemoteEpisodeAction[] {
  const merged = new Map<string, RemoteEpisodeAction>();
  for (const action of [...earlier, ...later]) {
    const current = merged.get(actionKey(action));
    if (!current || (action.at ?? -1) >= (current.at ?? -1)) {
      merged.set(actionKey(action), action);
    }
  }
  return [...merged.values()].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

async function syncEpisodeActions(
  client: GpodderClient,
  gen: number,
): Promise<void> {
  const { actionsSince, pendingActions, deferredActions } =
    useGpodderSyncBase.getState();
  const remote = await client.getEpisodeActions(actionsSince);
  assertCurrent(gen);
  const { deferred, applied } = await applyRemoteActions(
    mergeRemoteActions(deferredActions, latestListeningActions(remote.actions)),
    gen,
  );
  useGpodderSyncBase.getState().setDeferredActions(deferred);

  const snapshot = { ...pendingActions };
  const channelUrls = new Map(
    (await queryPodcastChannels()).map((channel) => [channel.id, channel.url]),
  );
  assertCurrent(gen);
  const rows = new Map(
    (await queryPodcastEpisodesByIds(Object.keys(snapshot))).map((row) => [
      row.id,
      row,
    ]),
  );
  assertCurrent(gen);
  const uploads: WireEpisodeAction[] = [];
  const settled: Record<string, number> = {};
  for (const [id, action] of Object.entries(snapshot)) {
    const row = rows.get(id);
    const podcast = row ? channelUrls.get(row.channel_id) : undefined;
    const identity: EpisodeIdentity | undefined =
      row && podcast
        ? {
            podcast,
            episode: row.stream_url,
            guid: row.guid ?? undefined,
            duration: row.duration ?? undefined,
          }
        : action.identity;
    const wire = identity ? toWireAction(identity, action) : null;
    if (wire === "hold") continue;
    if (wire) uploads.push(wire);
    settled[id] = action.at;
  }
  if (actionsSince === 0) {
    uploads.push(
      ...(await initialActions(snapshot, applied, channelUrls, gen)),
    );
  }

  let since = remote.timestamp;
  for (let i = 0; i < uploads.length; i += UPLOAD_CHUNK) {
    const result = await client.uploadEpisodeActions(
      uploads.slice(i, i + UPLOAD_CHUNK),
    );
    assertCurrent(gen);
    if (result.timestamp > 0) since = result.timestamp;
  }
  useGpodderSyncBase.getState().clearEpisodeActions(settled);
  useGpodderSyncBase.getState().setActionsSince(since);
}

function wholeSeconds(value: number): number {
  return Math.max(0, Math.round(value));
}

// "hold": a played mark for an episode whose length nobody knows yet. The
// protocol can only say "played" as position = total, so it waits for a length
// (the episode being played here, or a feed refresh that adds one).
function toWireAction(
  identity: EpisodeIdentity,
  action: PendingEpisodeAction,
): WireEpisodeAction | "hold" | null {
  const base = {
    podcast: identity.podcast,
    episode: identity.episode,
    ...(identity.guid ? { guid: identity.guid } : {}),
    timestamp: formatTimestamp(action.at),
  };
  if (action.kind === "new") return { ...base, action: "new" };
  const total = action.total ?? identity.duration ?? 0;
  if (!(total > 0)) return action.played ? "hold" : null;
  const position = action.played ? total : (action.position ?? 0);
  const started = action.played ? total : (action.started ?? position);
  return {
    ...base,
    action: "play",
    started: wholeSeconds(Math.min(started, position)),
    position: wholeSeconds(position),
    total: wholeSeconds(total),
  };
}

// The first sync of an account: every episode this device has finished or is
// partway through, so the account starts from what was already listened to.
// Episodes the account itself just set are left out.
async function initialActions(
  skip: Record<string, PendingEpisodeAction>,
  applied: Set<string>,
  channelUrls: Map<string, string>,
  gen: number,
): Promise<WireEpisodeAction[]> {
  const rows = await queryPodcastEpisodeIdentities();
  assertCurrent(gen);
  const scope = currentAuthScope();
  const bucket = podcastPlayedBucket("server", scope);
  const played = usePodcastPlayedBase.getState();
  const progress = new Map(
    podcastProgressForScope(usePodcastsBase.getState().podcastProgress, scope)
      .filter((entry) => entry.source === "server")
      .map((entry) => [entry.id, entry]),
  );
  const actions: WireEpisodeAction[] = [];
  for (const row of rows) {
    if (skip[row.id] || applied.has(row.id)) continue;
    const podcast = channelUrls.get(row.channel_id);
    if (!podcast) continue;
    const playedAt = bucket ? played.playedAt(bucket, row.id) : undefined;
    const entry = progress.get(row.id);
    const action: PendingEpisodeAction | null =
      playedAt !== undefined
        ? { kind: "play", at: playedAt, played: true }
        : entry
          ? {
              kind: "play",
              at: entry.updatedAt,
              position: entry.position,
              total: entry.duration,
            }
          : null;
    if (!action) continue;
    const wire = toWireAction(
      {
        podcast,
        episode: row.stream_url,
        guid: row.guid ?? undefined,
        duration: row.duration ?? undefined,
      },
      action,
    );
    if (wire && wire !== "hold") actions.push(wire);
  }
  return actions;
}

// `deferred`: actions for the episode loaded in the player, whose position the
// engine owns until it moves on. `applied`: the episodes whose state now
// comes from the account.
async function applyRemoteActions(
  actions: RemoteEpisodeAction[],
  gen: number,
): Promise<{ deferred: RemoteEpisodeAction[]; applied: Set<string> }> {
  const applied = new Set<string>();
  if (actions.length === 0) return { deferred: [], applied };
  const guids = actions.flatMap((action) => (action.guid ? [action.guid] : []));
  const byGuid = new Map<string, PodcastEpisodeRow[]>();
  for (const row of await queryPodcastEpisodesByGuids(guids)) {
    const list = byGuid.get(row.guid as string) ?? [];
    list.push(row);
    byGuid.set(row.guid as string, list);
  }
  const byId = new Map(
    (
      await queryPodcastEpisodesByIds(
        actions.map((action) => localPodcastEpisodeId(action.episode)),
      )
    ).map((row) => [row.id, row]),
  );
  const channels = new Map(
    (await queryPodcastChannels()).map((channel) => [channel.id, channel]),
  );
  assertCurrent(gen);

  const bucket = podcastPlayedBucket("server", currentAuthScope());
  if (!bucket) return { deferred: [], applied };
  const currentId = useQueue.getState().getCurrent()?.id;
  const { pendingActions } = useGpodderSyncBase.getState();
  const deferred: RemoteEpisodeAction[] = [];
  const progress: PodcastProgressEntry[] = [];

  // A guid is only unique within its feed.
  const sameFeed = (row: PodcastEpisodeRow, action: RemoteEpisodeAction) => {
    const channel = channels.get(row.channel_id);
    return !!channel && feedKey(channel.url) === feedKey(action.podcast);
  };

  for (const action of actions) {
    const row =
      (action.guid
        ? byGuid.get(action.guid)?.find((r) => sameFeed(r, action))
        : undefined) ?? byId.get(localPodcastEpisodeId(action.episode));
    if (!row) continue;
    if (row.id === currentId) {
      deferred.push(action);
      continue;
    }
    const played = usePodcastPlayedBase.getState();
    const entry = usePodcastsBase
      .getState()
      .podcastProgress.find((item) => item.id === row.id);
    const localAt = Math.max(
      pendingActions[row.id]?.at ?? -1,
      entry?.updatedAt ?? -1,
      played.playedAt(bucket, row.id) ?? -1,
    );
    if ((action.at ?? 0) <= localAt) continue;
    const at = action.at ?? Date.now();
    applied.add(row.id);

    if (action.action === "new") {
      usePodcastsBase.getState().clearPodcastProgress(row.id);
      played.markUnplayed(bucket, row.id);
      continue;
    }
    const position = action.position ?? 0;
    const total =
      action.total && action.total > 0 ? action.total : (row.duration ?? 0);
    if (total > 0 && position >= total - END_GUARD_SECONDS) {
      usePodcastsBase.getState().clearPodcastProgress(row.id);
      played.markPlayed(bucket, row.id, at);
    } else if (position >= MIN_POSITION_SECONDS) {
      progress.push(
        progressEntry(row, channels.get(row.channel_id), position, total, at),
      );
      played.markUnplayed(bucket, row.id);
    } else {
      usePodcastsBase.getState().clearPodcastProgress(row.id);
    }
  }
  usePodcastsBase.getState().mergePodcastProgress(progress);
  return { deferred, applied };
}

function progressEntry(
  row: PodcastEpisodeRow,
  channel: PodcastChannelRow | undefined,
  position: number,
  total: number,
  at: number,
): PodcastProgressEntry {
  const image =
    row.original_image_url ?? channel?.original_image_url ?? undefined;
  return {
    id: row.id,
    source: "server",
    scope: currentAuthScope(),
    streamId: row.id,
    title: row.title ?? undefined,
    seriesName: channel?.title ?? undefined,
    artwork: image,
    coverArt: row.original_image_url ?? undefined,
    duration: total > 0 ? total : undefined,
    position,
    updatedAt: at,
    channelId: row.channel_id,
  };
}

/**
 * Call once the gPodder store has hydrated for the active scope. Syncs shortly
 * after, then on every return to the foreground, offline→online transition and
 * local change.
 */
export function initGpodderSync(): void {
  if (started) return;
  started = true;
  setGpodderSyncScheduler(scheduleGpodderSync);
  lastOnline = getIsOnline();
  unsubscribeOnline = subscribeIsOnline(() => {
    const online = getIsOnline();
    if (online && !lastOnline) scheduleGpodderSync(START_DELAY_MS);
    lastOnline = online;
  });
  appStateSub = AppState.addEventListener("change", (status) => {
    if (
      status === "active" &&
      Date.now() - lastAttemptAt > FOREGROUND_MIN_INTERVAL_MS
    ) {
      scheduleGpodderSync(FOREGROUND_DELAY_MS);
    }
  });
  scheduleGpodderSync(START_DELAY_MS);
}

export function stopGpodderSync(): void {
  started = false;
  generation++;
  setGpodderSyncScheduler(null);
  unsubscribeOnline?.();
  unsubscribeOnline = null;
  appStateSub?.remove();
  appStateSub = null;
  clearTimer();
  rerunRequested = false;
}
