export function keepHiddenKeys<T>(
  next: readonly T[],
  previous: readonly T[],
  isHidden: (key: T) => boolean,
): T[] {
  const out = next.filter((key) => !isHidden(key));
  previous.forEach((key, index) => {
    if (isHidden(key) && !out.includes(key)) {
      out.splice(Math.min(index, out.length), 0, key);
    }
  });
  return out;
}
