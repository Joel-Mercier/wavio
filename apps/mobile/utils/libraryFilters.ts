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
