/**
 * What a repeat-all wrap starts over with. The mixed-in songs of the pass go,
 * or each new one would pile up on the last.
 */
export function repeatPass<T extends { mixedIn?: true }>(queue: T[]): T[] {
  const own = queue.filter((track) => !track.mixedIn);
  return own.length > 0 && own.length < queue.length ? own : queue;
}
