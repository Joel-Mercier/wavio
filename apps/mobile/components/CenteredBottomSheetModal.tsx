import {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  BottomSheetModal,
  type BottomSheetModalProps,
} from "@gorhom/bottom-sheet";
import { forwardRef, useCallback, useEffect, useRef } from "react";
import { BackHandler } from "react-native";
import {
  type CenteredSheetLayoutOptions,
  useCenteredSheetLayout,
} from "@/hooks/useCenteredSheetLayout";

type CenteredBottomSheetModalProps = BottomSheetModalProps &
  Pick<CenteredSheetLayoutOptions, "enableHalfExpand">;

// Module-scoped: an inline arrow is a new component type on every render, which
// remounted the backdrop whenever the parent re-rendered.
export const renderBackdrop = (props: BottomSheetBackdropProps) => (
  <BottomSheetBackdrop appearsOnIndex={0} disappearsOnIndex={-1} {...props} />
);

// Wraps gorhom's BottomSheetModal to constrain it to the portrait width and
// center it. In portrait this is a no-op (maxWidth === screen width); in
// landscape (and on large screens) it stops sheets stretching edge-to-edge.
const CenteredBottomSheetModal = forwardRef<
  BottomSheetModal,
  CenteredBottomSheetModalProps
>(
  (
    {
      style,
      onChange,
      enableHalfExpand,
      snapPoints,
      enableDynamicSizing,
      maxDynamicContentSize,
      topInset,
      onDismiss,
      ...props
    },
    ref,
  ) => {
    const { style: centeredStyle, ...layout } = useCenteredSheetLayout({
      enableHalfExpand,
      snapPoints,
      enableDynamicSizing,
      maxDynamicContentSize,
      topInset,
    });

    // Dismiss the sheet on the Android hardware back button while it's open, so
    // every sheet built on this wrapper is back-dismissible without each call
    // site wiring its own handler. Composes with any consumer `onChange`.
    const modalRef = useRef<BottomSheetModal | null>(null);
    const isVisibleRef = useRef(false);
    const handleChange = useCallback<
      NonNullable<BottomSheetModalProps["onChange"]>
    >(
      (index, position, type) => {
        isVisibleRef.current = index >= 0;
        onChange?.(index, position, type);
      },
      [onChange],
    );

    // The listener is registered for the component's whole lifetime and gates on
    // the ref, rather than being added and removed as the sheet opens and
    // closes. RN runs back handlers in reverse registration order, so this one
    // is consulted before react-navigation's: a subscription that outlived its
    // sheet — or that claimed a press it could not act on — silently kills back
    // navigation app-wide. Declining the press is the only safe default.
    useEffect(() => {
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (!isVisibleRef.current || !modalRef.current) return false;
          modalRef.current.dismiss();
          return true;
        },
      );
      return () => subscription.remove();
    }, []);

    // gorhom treats a dismiss() of a sheet that isn't presented as a dismissal
    // in progress, and ignores every present() after it until the screen
    // remounts. Callers dismiss defensively (a header button sharing a sheet
    // action's handler), so such a dismiss is dropped here.
    const isPresentedRef = useRef(false);
    const handleDismiss = useCallback(() => {
      isPresentedRef.current = false;
      onDismiss?.();
    }, [onDismiss]);

    const setRefs = useCallback(
      (instance: BottomSheetModal | null) => {
        const guarded: BottomSheetModal | null = instance && {
          ...instance,
          present: (...args) => {
            isPresentedRef.current = true;
            instance.present(...args);
          },
          dismiss: (...args) => {
            if (!isPresentedRef.current) return;
            instance.dismiss(...args);
          },
        };
        modalRef.current = guarded;
        if (typeof ref === "function") {
          ref(guarded);
        } else if (ref) {
          ref.current = guarded;
        }
      },
      [ref],
    );

    return (
      <BottomSheetModal
        ref={setRefs}
        onChange={handleChange}
        onDismiss={handleDismiss}
        {...layout}
        style={[centeredStyle, style]}
        backdropComponent={renderBackdrop}
        {...props}
      />
    );
  },
);

CenteredBottomSheetModal.displayName = "CenteredBottomSheetModal";

export default CenteredBottomSheetModal;
