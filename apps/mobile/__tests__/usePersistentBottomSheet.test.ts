import * as React from "react";
import { BackHandler } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import { usePersistentBottomSheet } from "@/hooks/usePersistentBottomSheet";

const sheet = { close: jest.fn(), snapToIndex: jest.fn() };
const scroll = { scrollTo: jest.fn() };
let backPress: (() => boolean | null | undefined) | undefined;
const removeListener = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  backPress = undefined;
  jest
    .spyOn(BackHandler, "addEventListener")
    .mockImplementation((_event, handler) => {
      backPress = () => handler({ type: "hardwareBackPress" } as never);
      return { remove: removeListener };
    });
});

function mountHook() {
  const result = {} as ReturnType<typeof usePersistentBottomSheet>;
  function Probe() {
    Object.assign(result, usePersistentBottomSheet());
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(Probe));
  });
  Object.assign(result.sheetRef, { current: sheet });
  Object.assign(result.scrollRef, { current: scroll });
  return { result, renderer };
}

it("does not snap the sheet on mount", () => {
  mountHook();
  expect(sheet.snapToIndex).not.toHaveBeenCalled();
});

it("scrolls to the top and snaps to the first detent after an open request", () => {
  const { result } = mountHook();
  act(() => result.requestOpen());
  expect(scroll.scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
  expect(sheet.snapToIndex).toHaveBeenCalledWith(0);
  expect(result.openCount).toBe(1);
});

it("snaps again for every open request", () => {
  const { result } = mountHook();
  act(() => result.requestOpen());
  act(() => result.requestOpen());
  expect(sheet.snapToIndex).toHaveBeenCalledTimes(2);
  expect(result.openCount).toBe(2);
});

it("closes the sheet without presenting anything", () => {
  const { result } = mountHook();
  result.close();
  expect(sheet.close).toHaveBeenCalledTimes(1);
  expect(sheet.snapToIndex).not.toHaveBeenCalled();
});

it("leaves the back button alone while the sheet is closed", () => {
  mountHook();
  expect(backPress?.()).toBe(false);
  expect(sheet.close).not.toHaveBeenCalled();
});

it("closes the sheet on back while it is open", () => {
  const { result } = mountHook();
  result.handleChange(0);
  expect(backPress?.()).toBe(true);
  expect(sheet.close).toHaveBeenCalledTimes(1);
});

it("leaves the back button alone again once the sheet has closed", () => {
  const { result } = mountHook();
  result.handleChange(1);
  result.handleChange(-1);
  expect(backPress?.()).toBe(false);
});

it("removes the back listener on unmount", () => {
  const { renderer } = mountHook();
  act(() => renderer.unmount());
  expect(removeListener).toHaveBeenCalledTimes(1);
});

it("reports open only while the sheet is at a detent, so closed content can be hidden from screen readers", () => {
  const { result } = mountHook();
  expect(result.isOpen).toBe(false);
  act(() => result.handleChange(0));
  expect(result.isOpen).toBe(true);
  act(() => result.handleChange(-1));
  expect(result.isOpen).toBe(false);
});
