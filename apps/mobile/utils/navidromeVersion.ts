export type SemVer = [number, number, number];

export function parseServerVersion(
  raw: string | null | undefined,
): SemVer | null {
  if (!raw) return null;
  const match = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareVersion(a: SemVer, b: SemVer): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

export function gte(version: SemVer | null, target: SemVer): boolean {
  if (!version) return false;
  return compareVersion(version, target) >= 0;
}

// Nested all/any rule groups need no gate of their own: they landed with the
// criteria API rewrite in v0.47.0, below the floor for smart playlists at all.
export const SMART_PLAYLIST_MIN_VERSION: SemVer = [0, 49, 0];
// Older servers read "year,title" as one unknown field and sort by title.
export const MULTI_FIELD_SORT_MIN_VERSION: SemVer = [0, 57, 0];
// v0.62.0 added ReplayGain criteria fields (rgalbumgain/...) and the
// isMissing/isPresent tag-presence operators to smart playlists.
export const V062_MIN_VERSION: SemVer = [0, 62, 0];
// v0.64.0 added the per-playlist `refreshDelay` criteria key (navidrome#5790),
// which pins how long a smart playlist keeps its evaluated track list.
export const V064_MIN_VERSION: SemVer = [0, 64, 0];
// v0.56.0 added the native API's `artists_id` song filter (album artist or
// track artist). Older servers drop the unknown filter and list every song.
export const ARTISTS_ID_FILTER_MIN_VERSION: SemVer = [0, 56, 0];

export function supportsSmartPlaylists(
  raw: string | null | undefined,
): boolean {
  return gte(parseServerVersion(raw), SMART_PLAYLIST_MIN_VERSION);
}

export function supportsMultiFieldSort(
  raw: string | null | undefined,
): boolean {
  return gte(parseServerVersion(raw), MULTI_FIELD_SORT_MIN_VERSION);
}

export function supportsReplayGainCriteria(
  raw: string | null | undefined,
): boolean {
  return gte(parseServerVersion(raw), V062_MIN_VERSION);
}

export function supportsTagPresenceOperators(
  raw: string | null | undefined,
): boolean {
  return gte(parseServerVersion(raw), V062_MIN_VERSION);
}

export function supportsRefreshDelay(raw: string | null | undefined): boolean {
  return gte(parseServerVersion(raw), V064_MIN_VERSION);
}

export function supportsArtistsIdFilter(
  raw: string | null | undefined,
): boolean {
  return gte(parseServerVersion(raw), ARTISTS_ID_FILTER_MIN_VERSION);
}
