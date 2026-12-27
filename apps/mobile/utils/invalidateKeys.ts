import type { Query, QueryClient } from "@tanstack/react-query";

type QueryKeys = readonly (readonly unknown[])[];

export const matchesAnyKey = (query: Query, queryKeys: QueryKeys) =>
  queryKeys.some(
    (key) =>
      query.queryKey.length >= key.length &&
      key.every((k, i) => query.queryKey[i] === k),
  );

export function invalidateKeys(queryClient: QueryClient, queryKeys: QueryKeys) {
  return queryClient.invalidateQueries({
    predicate: (query) => matchesAnyKey(query, queryKeys),
  });
}
