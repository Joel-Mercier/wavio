import { useEffect } from "react";
import { useSharedValue, withTiming } from "react-native-reanimated";

const COLOR_TRANSITION_MS = 400;

export function useAnimatedColor(color: string) {
  const value = useSharedValue(color);

  useEffect(() => {
    value.value = withTiming(color, { duration: COLOR_TRANSITION_MS });
  }, [color, value]);

  return value;
}
