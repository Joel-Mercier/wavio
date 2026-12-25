import type { LegendListRef } from "@legendapp/list/react-native";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";

// Android only pulls a scroll position back to the end of shorter content while
// the list is on screen (`isShown` in ReactScrollView.onLayoutChange). A list
// that loses rows behind another screen, such as downloads removed from an album
// opened on top, comes back scrolled past its end: blank until it is dragged.
export function useKeepListInBounds(listRef: {
  readonly current: LegendListRef | null;
}) {
  const left = useRef({ scroll: 0, contentLength: 0 });

  useFocusEffect(
    useCallback(() => {
      const state = listRef.current?.getState();
      if (state && state.contentLength < left.current.contentLength) {
        const end = Math.max(0, state.contentLength - state.scrollLength);
        if (left.current.scroll > end) {
          listRef.current?.scrollToOffset({ offset: end, animated: false });
        }
      }
      return () => {
        const leaving = listRef.current?.getState();
        left.current = {
          scroll: leaving?.scroll ?? 0,
          contentLength: leaving?.contentLength ?? 0,
        };
      };
    }, [listRef]),
  );
}
