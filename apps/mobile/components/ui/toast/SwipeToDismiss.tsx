import { type ReactNode, useEffect } from "react";
import { useWindowDimensions } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from "react-native-gesture-handler";
import Animated, {
  measure,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const ACTIVATE_DISTANCE = 10;
const DISMISS_DISTANCE = 30;
const DISMISS_VELOCITY = 500;
const SHADOW_EXTENT = 32;
const DURATION = 180;

export function SwipeToDismiss({
  towards,
  visible,
  onDismiss,
  children,
}: {
  towards: "top" | "bottom";
  visible: boolean;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const { height: windowHeight } = useWindowDimensions();
  const cardRef = useAnimatedRef<Animated.View>();
  const sign = towards === "top" ? -1 : 1;
  const offset = useSharedValue(0);

  useEffect(() => {
    if (visible) offset.value = 0;
  }, [visible, offset]);

  const pan = usePanGesture({
    activeOffsetY: sign * ACTIVATE_DISTANCE,
    onUpdate: (event) => {
      offset.value = Math.max(0, sign * event.translationY);
    },
    onDeactivate: (event) => {
      const velocity = sign * event.velocityY;
      const dismissed =
        !event.canceled &&
        velocity > -DISMISS_VELOCITY &&
        (offset.value >= DISMISS_DISTANCE || velocity > DISMISS_VELOCITY);
      if (!dismissed) {
        offset.value = withTiming(0, { duration: DURATION });
        return;
      }
      // Measured, since a toast stacked under another one has further to go.
      const card = measure(cardRef);
      const distanceToEdge = !card
        ? windowHeight
        : towards === "top"
          ? card.pageY + card.height
          : windowHeight - card.pageY;
      offset.value = withTiming(
        offset.value + distanceToEdge + SHADOW_EXTENT,
        { duration: DURATION },
        (finished) => {
          if (finished) scheduleOnRN(onDismiss);
        },
      );
    },
  });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: sign * offset.value }],
  }));

  return (
    // Toasts render in an overlay above the app's own GestureHandlerRootView.
    // The style replaces its default `flex: 1`.
    <GestureHandlerRootView style={{ alignSelf: "center" }}>
      <GestureDetector gesture={pan}>
        <Animated.View ref={cardRef} style={style}>
          {children}
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
