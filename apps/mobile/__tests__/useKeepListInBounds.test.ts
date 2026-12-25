let mockFocus: () => (() => void) | undefined = () => undefined;
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => (() => void) | undefined) => {
    mockFocus = effect;
  },
}));

import type { LegendListRef } from "@legendapp/list/react-native";
import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useKeepListInBounds } from "@/hooks/useKeepListInBounds";

const scrollToOffset = jest.fn();
let state = { scroll: 0, contentLength: 0, scrollLength: 800 };
const listRef = {
  current: { getState: () => state, scrollToOffset },
} as unknown as { current: LegendListRef | null };

function mountHook() {
  function Probe() {
    useKeepListInBounds(listRef);
    return null;
  }
  act(() => {
    TestRenderer.create(React.createElement(Probe));
  });
}

beforeEach(() => {
  scrollToOffset.mockClear();
  mountHook();
});

const leaveAndReturn = (
  before: { scroll: number; contentLength: number },
  after: { scroll: number; contentLength: number },
) => {
  const blur = mockFocus();
  state = { ...before, scrollLength: 800 };
  blur?.();
  state = { ...after, scrollLength: 800 };
  mockFocus();
};

it("moves a list that shrank behind another screen back to its end", () => {
  leaveAndReturn(
    { scroll: 1200, contentLength: 2000 },
    { scroll: 1200, contentLength: 1000 },
  );
  expect(scrollToOffset).toHaveBeenCalledWith({ offset: 200, animated: false });
});

it("shows the top when what is left fits the screen", () => {
  leaveAndReturn(
    { scroll: 500, contentLength: 2000 },
    { scroll: 500, contentLength: 300 },
  );
  expect(scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false });
});

it("corrects the view even when the list already thinks it is in bounds", () => {
  leaveAndReturn(
    { scroll: 1200, contentLength: 2000 },
    { scroll: 200, contentLength: 1000 },
  );
  expect(scrollToOffset).toHaveBeenCalledWith({ offset: 200, animated: false });
});

it("leaves the position alone when nothing was lost or it still fits", () => {
  leaveAndReturn(
    { scroll: 1200, contentLength: 2000 },
    { scroll: 1200, contentLength: 2000 },
  );
  leaveAndReturn(
    { scroll: 100, contentLength: 2000 },
    { scroll: 100, contentLength: 1800 },
  );
  expect(scrollToOffset).not.toHaveBeenCalled();
});
