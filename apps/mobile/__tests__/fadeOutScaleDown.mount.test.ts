// Every row used to start a withSpring on mount to settle on an opacity its
// shared value already held, which was ~25 springs when the track menu opened.

const mockWithSpring = jest.fn((value: number) => value);

jest.mock("react-native-reanimated", () => {
  const React = jest.requireActual("react");
  return {
    __esModule: true,
    default: {
      createAnimatedComponent: (component: unknown) => component,
    },
    useSharedValue: (initial: number) =>
      React.useRef({ value: initial }).current,
    withSpring: (value: number) => mockWithSpring(value),
  };
});

jest.mock("expo-router", () => ({
  useRouter: () => ({ navigate: jest.fn() }),
}));

jest.mock("@/components/ui/pressable", () => ({
  Pressable: () => null,
}));

import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";

function render(disabled: boolean) {
  return React.createElement(FadeOutScaleDown, { disabled });
}

beforeEach(() => mockWithSpring.mockClear());

it("does not animate on mount", () => {
  act(() => {
    TestRenderer.create(render(false));
  });
  expect(mockWithSpring).not.toHaveBeenCalled();
});

it("animates to the disabled opacity when disabled changes", () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render(false));
  });
  act(() => renderer.update(render(true)));
  expect(mockWithSpring).toHaveBeenCalledTimes(1);
  expect(mockWithSpring).toHaveBeenCalledWith(0.6);
});

it("does not animate again when a re-render keeps the same opacity", () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render(true));
  });
  act(() => renderer.update(render(true)));
  expect(mockWithSpring).not.toHaveBeenCalled();
});
