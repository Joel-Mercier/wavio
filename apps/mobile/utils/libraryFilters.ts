import type { LibraryFilter } from "@/stores/app";

export type GatedLibraryBucket = "podcasts" | "radioStations";

export function visibleLibraryFilters<T extends LibraryFilter>(
  filters: readonly T[],
  visible: Record<GatedLibraryBucket, boolean>,
): T[] {
  return filters.filter(
    (f) => (f !== "podcasts" && f !== "radioStations") || visible[f],
  );
}

// Downloaded tracks belong to no bucket, so their row leaves as soon as one is
// selected.
export function showsDownloadedTracks(
  filter: readonly LibraryFilter[],
  hasDownloadedTracks: boolean,
): boolean {
  return hasDownloadedTracks && filter.every((f) => f === "downloaded");
}
