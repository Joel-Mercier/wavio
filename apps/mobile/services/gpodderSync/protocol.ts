// The gPodder sync protocol, shared by both dialects (gpodder.net API v2 and the
// Nextcloud GPodder Sync app): a podcast is its feed URL, an episode its media
// URL (plus a guid on Nextcloud), and every time is in seconds.

export type GpodderActionName = "play" | "download" | "delete" | "new";

export type WireEpisodeAction = {
  podcast: string;
  episode: string;
  guid?: string;
  device?: string;
  action: string;
  timestamp?: string;
  started?: number;
  position?: number;
  total?: number;
};

export type SubscriptionChanges = {
  add: string[];
  remove: string[];
  timestamp: number;
};

export type EpisodeActionChanges = {
  actions: WireEpisodeAction[];
  timestamp: number;
};

export type UploadResult = {
  timestamp: number;
  // [old, new] pairs: URLs the server rewrote, which the client should adopt.
  updateUrls: [string, string][];
};

export interface GpodderClient {
  getSubscriptionChanges(since: number): Promise<SubscriptionChanges>;
  uploadSubscriptionChanges(
    add: string[],
    remove: string[],
  ): Promise<UploadResult>;
  getEpisodeActions(since: number): Promise<EpisodeActionChanges>;
  uploadEpisodeActions(actions: WireEpisodeAction[]): Promise<UploadResult>;
}

// AntennaPod's format, which every server in the ecosystem accepts: UTC with no
// zone designator.
export function formatTimestamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19);
}

export function parseTimestamp(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`;
  const ms = Date.parse(zoned);
  return Number.isFinite(ms) ? ms : null;
}

export function isHttpUrl(url: unknown): url is string {
  return typeof url === "string" && /^https?:\/\//i.test(url.trim());
}

// Two spellings of the same feed: the scheme, the host's case and a trailing
// slash vary between clients and redirects.
export function feedKey(url: string): string {
  const trimmed = url.trim();
  const match = trimmed.match(/^https?:\/\/([^/?#]+)(.*)$/i);
  if (!match) return trimmed;
  const path = match[2].replace(/\/+$/, "");
  return `${match[1].toLowerCase()}${path}`;
}

export function isValidGuid(guid: unknown): guid is string {
  return typeof guid === "string" && guid.trim() !== "" && guid !== "null";
}

function finiteSeconds(value: unknown): number | undefined {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

export type RemoteEpisodeAction = {
  podcast: string;
  episode: string;
  guid?: string;
  action: GpodderActionName;
  at: number | null;
  position?: number;
  total?: number;
};

export function readRemoteAction(
  raw: WireEpisodeAction,
): RemoteEpisodeAction | null {
  if (!raw || !isHttpUrl(raw.episode)) return null;
  const action = String(raw.action ?? "").toLowerCase();
  if (
    action !== "play" &&
    action !== "download" &&
    action !== "delete" &&
    action !== "new"
  ) {
    return null;
  }
  return {
    podcast: typeof raw.podcast === "string" ? raw.podcast.trim() : "",
    episode: raw.episode.trim(),
    guid: isValidGuid(raw.guid) ? raw.guid : undefined,
    action,
    at: parseTimestamp(raw.timestamp),
    position: finiteSeconds(raw.position),
    total: finiteSeconds(raw.total),
  };
}

// The newest play/new action per episode. Download and delete say nothing about
// listening, which is all Wavio syncs.
export function latestListeningActions(
  raw: WireEpisodeAction[],
): RemoteEpisodeAction[] {
  const latest = new Map<string, RemoteEpisodeAction>();
  for (const item of raw) {
    const action = readRemoteAction(item);
    if (!action || (action.action !== "play" && action.action !== "new")) {
      continue;
    }
    const key = action.guid ?? action.episode;
    const current = latest.get(key);
    if (!current || (action.at ?? -1) >= (current.at ?? -1)) {
      latest.set(key, action);
    }
  }
  return [...latest.values()].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

export function readUpdateUrls(value: unknown): [string, string][] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (pair): pair is [string, string] =>
      Array.isArray(pair) &&
      typeof pair[0] === "string" &&
      typeof pair[1] === "string" &&
      pair[0] !== pair[1] &&
      isHttpUrl(pair[1]),
  );
}

export function readStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => isHttpUrl(item))
    : [];
}

export function readTimestamp(value: unknown, fallback: number): number {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}
