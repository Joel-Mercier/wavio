const mockWindow = { width: 400, height: 800 };

jest.mock("react-native", () => ({
  useWindowDimensions: () => mockWindow,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  type CenteredSheetLayoutOptions,
  useCenteredSheetLayout,
} from "@/hooks/useCenteredSheetLayout";

function layoutFor(options?: CenteredSheetLayoutOptions) {
  let result!: ReturnType<typeof useCenteredSheetLayout>;
  function Probe() {
    result = useCenteredSheetLayout(options);
    return null;
  }
  act(() => {
    TestRenderer.create(React.createElement(Probe));
  });
  return result;
}

beforeEach(() => {
  mockWindow.width = 400;
  mockWindow.height = 800;
});

it("opens a default sheet at half height, sized to its content below the status bar", () => {
  const { style, ...layout } = layoutFor();
  expect(layout).toEqual({
    snapPoints: ["50%"],
    enableDynamicSizing: true,
    maxDynamicContentSize: undefined,
    topInset: 24,
  });
});

it("leaves sheets with their own snap points alone", () => {
  const snapPoints = ["30%"];
  const { style, ...layout } = layoutFor({ snapPoints, topInset: 10 });
  expect(layout).toEqual({
    snapPoints,
    enableDynamicSizing: true,
    maxDynamicContentSize: 640,
    topInset: 10,
  });
});

it("caps a dynamic sheet without half-expand at 80% of the screen", () => {
  const { style, ...layout } = layoutFor({ enableHalfExpand: false });
  expect(layout.snapPoints).toBeUndefined();
  expect(layout.maxDynamicContentSize).toBe(640);
  expect(layout.topInset).toBeUndefined();
});

it("centers the sheet at portrait width in landscape", () => {
  mockWindow.width = 900;
  mockWindow.height = 400;
  expect(layoutFor().style).toEqual({
    width: "100%",
    maxWidth: 400,
    marginLeft: 250,
    marginRight: 250,
  });
});

it("keeps the same style object across re-renders", () => {
  const styles: unknown[] = [];
  function Probe() {
    styles.push(useCenteredSheetLayout().style);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(Probe));
  });
  act(() => renderer.update(React.createElement(Probe)));
  expect(styles).toHaveLength(2);
  expect(styles[0]).toBe(styles[1]);
});
