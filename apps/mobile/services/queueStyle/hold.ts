let holds = 0;

/** Stops songs being added between others until the returned call. */
export function holdMixing(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
  };
}

export const isMixingHeld = () => holds > 0;
