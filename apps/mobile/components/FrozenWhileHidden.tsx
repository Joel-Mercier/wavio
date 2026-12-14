import { memo, type ReactNode } from "react";

interface FrozenWhileHiddenProps {
  visible: boolean;
  // Render once more on the update that hides it, for subtrees that change
  // their own props as they hide (a backdrop removed, screen-reader access).
  updateOnHide?: boolean;
  children?: ReactNode;
}

// Skips re-rendering its subtree while `visible` is false, so a mounted but
// hidden view costs nothing when its parent re-renders; the next visible
// render brings it up to date. Hidden content is never on screen, so the stale
// handlers it holds can't be pressed.
const FrozenWhileHidden = memo(
  function FrozenWhileHidden({ children }: FrozenWhileHiddenProps) {
    return <>{children}</>;
  },
  (previous, next) =>
    !next.visible && (!previous.visible || !next.updateOnHide),
);

export default FrozenWhileHidden;
