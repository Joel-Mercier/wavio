import type { BottomSheetProps } from "@gorhom/bottom-sheet";
import { useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// The collapsed detent for `enableHalfExpand`. gorhom (v5) merges this with the
// dynamic content-height detent and sorts them, so tall sheets get [50%, full]
// (open at 50%) while sheets shorter than 50% keep their content-height detent.
// Module-scoped so the array identity stays stable across renders.
const HALF_EXPAND_SNAP_POINTS = ["50%"];

export interface CenteredSheetLayoutOptions {
  // Spotify-style two-stage expansion: the sheet opens at ~half height (within
  // one-handed reach) and drags up to full. On by default; pass `false` for
  // short sheets whose content never fills half the screen (they'd otherwise
  // gain a half-height detent above their content and drag up into empty space).
  enableHalfExpand?: boolean;
  snapPoints?: BottomSheetProps["snapPoints"];
  enableDynamicSizing?: boolean;
  maxDynamicContentSize?: number;
  topInset?: number;
}

// Sizing and centering shared by every sheet built on CenteredBottomSheetModal,
// and by sheets that must look identical without being a modal.
export function useCenteredSheetLayout({
  enableHalfExpand = true,
  snapPoints,
  enableDynamicSizing = true,
  maxDynamicContentSize,
  topInset,
}: CenteredSheetLayoutOptions = {}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  // `width:100%`+`maxWidth` constrains the sheet (and is needed for its
  // content to measure/render). gorhom pins it with left:0/right:0 *after* the
  // style, so it sits flush-left; symmetric horizontal margins then shift it to
  // center. Both are 0/no-op in portrait.
  const style = useMemo(() => {
    const maxWidth = Math.min(width, height);
    const margin = Math.max(0, (width - maxWidth) / 2);
    return {
      width: "100%",
      maxWidth,
      marginLeft: margin,
      marginRight: margin,
    } as const;
  }, [width, height]);

  // Two-stage expansion only applies to dynamically-sized sheets that don't
  // define their own snap points; sheets with explicit `snapPoints` or fixed
  // sizing (selects, tag pickers) keep their own layout.
  const halfExpand =
    enableHalfExpand && enableDynamicSizing && snapPoints === undefined;

  // With half-expand the full detent stops at `topInset` (below the status bar,
  // leaving a grab zone for the OS notification tray), so no extra cap is
  // needed. Otherwise cap dynamic content at ~80% so a tall sheet's handle
  // never reaches the top edge with nothing left to drag down.
  return {
    snapPoints: halfExpand ? HALF_EXPAND_SNAP_POINTS : snapPoints,
    enableDynamicSizing,
    maxDynamicContentSize: halfExpand
      ? maxDynamicContentSize
      : (maxDynamicContentSize ?? height * 0.8),
    topInset: halfExpand ? insets.top : topInset,
    style,
  };
}
