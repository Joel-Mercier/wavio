// An inline backdropComponent arrow is a new component type on every render,
// so the backdrop unmounted and remounted whenever the parent re-rendered.

const mockProps: { backdropComponent?: unknown }[] = [];

jest.mock("@gorhom/bottom-sheet", () => {
  const React = jest.requireActual("react");
  return {
    BottomSheetBackdrop: () => null,
    BottomSheetModal: React.forwardRef(
      (props: { backdropComponent?: unknown }) => {
        mockProps.push(props);
        return null;
      },
    ),
  };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import CenteredBottomSheetModal from "@/components/CenteredBottomSheetModal";

function render() {
  return React.createElement(
    CenteredBottomSheetModal,
    {} as React.ComponentProps<typeof CenteredBottomSheetModal>,
    React.createElement(React.Fragment),
  );
}

it("hands the same backdrop component to every render", () => {
  mockProps.length = 0;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render());
  });
  act(() => renderer.update(render()));
  expect(mockProps.length).toBeGreaterThanOrEqual(2);
  expect(new Set(mockProps.map((p) => p.backdropComponent)).size).toBe(1);
});
