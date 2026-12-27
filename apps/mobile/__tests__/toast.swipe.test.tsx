type PanEvent = {
  translationY: number;
  velocityY: number;
  canceled?: boolean;
};
type PanConfig = {
  activeOffsetY: number;
  onUpdate: (event: PanEvent) => void;
  onDeactivate: (event: PanEvent) => void;
};

let mockPan: PanConfig;
let mockCard: { pageY: number; height: number } | null;
const mockWithTiming = jest.fn(
  (
    value: number,
    _config: unknown,
    onEnd?: (finished: boolean) => void,
  ): number => {
    onEnd?.(true);
    return value;
  },
);

jest.mock("react-native-gesture-handler", () => ({
  GestureDetector: "GestureDetector",
  GestureHandlerRootView: "GestureHandlerRootView",
  usePanGesture: (config: PanConfig) => {
    mockPan = config;
    return config;
  },
}));
jest.mock("react-native-reanimated", () => {
  const { useRef } = jest.requireActual("react");
  return {
    __esModule: true,
    default: { View: "AnimatedView" },
    measure: () => mockCard,
    useAnimatedRef: () => useRef(null),
    useAnimatedStyle: (worklet: () => unknown) => worklet(),
    useSharedValue: (value: number) => useRef({ value }).current,
    withTiming: (
      value: number,
      config: unknown,
      onEnd?: (finished: boolean) => void,
    ) => mockWithTiming(value, config, onEnd),
  };
});
jest.mock("react-native-worklets", () => ({
  scheduleOnRN: (run: () => void) => run(),
}));

import TestRenderer, { act } from "react-test-renderer";
import { SwipeToDismiss } from "@/components/ui/toast/SwipeToDismiss";

const swipe = (event: PanEvent) => {
  mockPan.onUpdate(event);
  mockPan.onDeactivate(event);
};

function mount(towards: "top" | "bottom" = "top") {
  const onDismiss = jest.fn();
  act(() => {
    TestRenderer.create(
      <SwipeToDismiss towards={towards} visible onDismiss={onDismiss}>
        {null}
      </SwipeToDismiss>,
    );
  });
  return onDismiss;
}

beforeEach(() => {
  mockWithTiming.mockClear();
  mockCard = { pageY: 40, height: 80 };
});

test("a swipe up slides the toast past the status bar and closes it", () => {
  const onDismiss = mount();
  expect(mockPan.activeOffsetY).toBeLessThan(0);
  swipe({ translationY: -45, velocityY: -100 });
  expect(mockWithTiming.mock.calls[0][0]).toBeGreaterThanOrEqual(120);
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

test("a toast stacked under another one leaves the screen too", () => {
  mockCard = { pageY: 130, height: 80 };
  mount();
  swipe({ translationY: -45, velocityY: -100 });
  expect(mockWithTiming.mock.calls[0][0]).toBeGreaterThanOrEqual(210);
});

test("a swipe the system interrupts springs back", () => {
  const onDismiss = mount();
  swipe({ translationY: -60, velocityY: -900, canceled: true });
  expect(mockWithTiming.mock.calls[0][0]).toBe(0);
  expect(onDismiss).not.toHaveBeenCalled();
});

test("flicking the toast back into place keeps it", () => {
  const onDismiss = mount();
  swipe({ translationY: -45, velocityY: 900 });
  expect(mockWithTiming.mock.calls[0][0]).toBe(0);
  expect(onDismiss).not.toHaveBeenCalled();
});

test("a short quick flick closes it too", () => {
  const onDismiss = mount();
  swipe({ translationY: -12, velocityY: -900 });
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

test("a short slow drag or a downward one springs back", () => {
  const onDismiss = mount();
  swipe({ translationY: -12, velocityY: -100 });
  swipe({ translationY: 60, velocityY: 900 });
  expect(mockWithTiming.mock.calls.map(([value]) => value)).toEqual([0, 0]);
  expect(onDismiss).not.toHaveBeenCalled();
});

test("a toast at the bottom is swiped down", () => {
  const onDismiss = mount("bottom");
  expect(mockPan.activeOffsetY).toBeGreaterThan(0);
  swipe({ translationY: -60, velocityY: -900 });
  expect(onDismiss).not.toHaveBeenCalled();
  swipe({ translationY: 60, velocityY: 100 });
  expect(onDismiss).toHaveBeenCalledTimes(1);
});
