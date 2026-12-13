import type BottomSheet from "@gorhom/bottom-sheet";
import type { BottomSheetScrollViewMethods } from "@gorhom/bottom-sheet";
import {
  type ElementRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { BackHandler } from "react-native";

// A bottom sheet that stays mounted while closed, so opening it re-renders
// content instead of mounting it. It is a plain `BottomSheet` rather than a
// `BottomSheetModal`: a closed-but-mounted modal stays in gorhom's sheet queue,
// and another sheet closing would restore it as a ghost reopen.
export function usePersistentBottomSheet() {
  const sheetRef = useRef<ElementRef<typeof BottomSheet>>(null);
  const scrollRef = useRef<BottomSheetScrollViewMethods>(null);
  const isVisibleRef = useRef(false);
  const [openCount, setOpenCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);

  const requestOpen = useCallback(() => setOpenCount((count) => count + 1), []);
  const close = useCallback(() => sheetRef.current?.close(), []);
  const handleChange = useCallback((index: number) => {
    isVisibleRef.current = index >= 0;
    setIsOpen(index >= 0);
  }, []);

  useLayoutEffect(() => {
    if (openCount === 0) return;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    sheetRef.current?.snapToIndex(0);
  }, [openCount]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (!isVisibleRef.current || !sheetRef.current) return false;
        sheetRef.current.close();
        return true;
      },
    );
    return () => subscription.remove();
  }, []);

  return {
    sheetRef,
    scrollRef,
    openCount,
    isOpen,
    requestOpen,
    close,
    handleChange,
  };
}
