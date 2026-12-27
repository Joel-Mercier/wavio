let mockReducedMotion = false;
const mockWithTiming = jest.fn((value: number, _config: unknown) => value);

jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: "AnimatedView" },
  cancelAnimation: jest.fn(),
  Easing: { linear: "linear" },
  SlideInUp: {},
  useAnimatedStyle: (worklet: () => unknown) => worklet(),
  useReducedMotion: () => mockReducedMotion,
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number, config: unknown) => mockWithTiming(value, config),
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: () => ["#ffffff"] },
  withUniwind: (component: unknown) => component,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock("@gluestack-ui/core/overlay/creator", () => ({ Overlay: "Overlay" }));
jest.mock("@gluestack-ui/utils/hooks", () => ({
  useKeyboardBottomInset: () => 0,
}));
jest.mock("@/components/ui/toast/SwipeToDismiss", () => ({
  SwipeToDismiss: ({ children }: { children: unknown }) => children,
}));
jest.mock("@/components/FadeOutScaleDown", () => ({
  __esModule: true,
  default: "FadeOutScaleDown",
}));
jest.mock("lucide-react-native/icons/check", () => ({
  __esModule: true,
  default: "Check",
}));
jest.mock("lucide-react-native/icons/exclamation-mark", () => ({
  __esModule: true,
  default: "ExclamationMark",
}));

import type { ReactNode } from "react";
import { AccessibilityInfo } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { Toast, ToastDescription, ToastTitle } from "@/components/ui/toast";
import type { ToastTiming } from "@/components/ui/toast/store";
import { ToastTimingContext } from "@/components/ui/toast/ToastList";

const title = "Success";
const description = "Removed";
const copy = [
  <ToastTitle key="title">{title}</ToastTitle>,
  <ToastDescription key="description">{description}</ToastDescription>,
];

function render(element: ReactNode, timing: ToastTiming | null = null) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ToastTimingContext value={timing}>{element}</ToastTimingContext>,
    );
  });
  return tree.root;
}

const hosts = (root: TestRenderer.ReactTestInstance, className: string) =>
  root.findAll(
    (node) =>
      typeof node.type === "string" &&
      typeof node.props.className === "string" &&
      node.props.className.split(" ").includes(className),
  );

const reportTextHeight = (
  root: TestRenderer.ReactTestInstance,
  height: number,
) =>
  act(() => {
    root
      .findAll((node) => typeof node.props.onLayout === "function")[0]
      .props.onLayout({ nativeEvent: { layout: { height } } });
  });

beforeEach(() => {
  jest.useFakeTimers({ now: 10_000 });
  mockReducedMotion = false;
  mockWithTiming.mockClear();
});

afterEach(() => jest.useRealTimers());

test("the button runs its handler and is absent without one", () => {
  const onPress = jest.fn();
  const root = render(
    <Toast action="success" button={{ label: "Undo", onPress, testID: "undo" }}>
      {copy}
    </Toast>,
  );
  root.findByProps({ testID: "undo" }).props.onPress();
  expect(onPress).toHaveBeenCalledTimes(1);

  const plain = render(<Toast action="success">{copy}</Toast>);
  expect(plain.findAllByType("FadeOutScaleDown" as never)).toHaveLength(0);
});

test("screen readers get the title and the message in one announcement", () => {
  const announce = jest.mocked(AccessibilityInfo.announceForAccessibility);
  announce.mockClear();
  render(<Toast action="success">{copy}</Toast>);
  expect(announce.mock.calls).toEqual([["Success. Removed"]]);
});

test("the bar drains over the time the toast has left", () => {
  const root = render(<Toast action="error">{copy}</Toast>, {
    duration: 6000,
    expiresAt: 14_000,
  });
  expect(hosts(root, "bg-red-400")).toHaveLength(1);
  expect(mockWithTiming).toHaveBeenCalledWith(
    0,
    expect.objectContaining({ duration: 4000 }),
  );
});

test("a toast that never expires has no bar", () => {
  const root = render(<Toast action="success">{copy}</Toast>);
  expect(hosts(root, "bg-emerald-500")).toHaveLength(0);
});

test("the bar stays still under reduced motion", () => {
  mockReducedMotion = true;
  render(<Toast action="success">{copy}</Toast>, {
    duration: 6000,
    expiresAt: 16_000,
  });
  expect(mockWithTiming).not.toHaveBeenCalled();
});

test("the icon moves to the top once the text gets long, sooner with a button", () => {
  const { fontScale } = jest
    .requireActual("react-native")
    .Dimensions.get("window");
  const threeLines = 62 * fontScale;
  const plain = render(<Toast action="success">{copy}</Toast>);
  reportTextHeight(plain, threeLines);
  expect(hosts(plain, "items-start")).toHaveLength(0);
  reportTextHeight(plain, 81 * fontScale);
  expect(hosts(plain, "items-start")).toHaveLength(1);

  const withButton = render(
    <Toast action="success" button={{ label: "Undo", onPress: jest.fn() }}>
      {copy}
    </Toast>,
  );
  reportTextHeight(withButton, threeLines);
  expect(hosts(withButton, "items-start")).toHaveLength(1);
});
