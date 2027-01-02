type Gesture = Record<string, (event?: unknown) => void>;
const mockGestures: { pan: Gesture; press: Gesture } = { pan: {}, press: {} };
let mockFinishDrop: (() => void) | undefined;

jest.mock("@/services/haptics", () => ({ selectionHaptic: jest.fn() }));
jest.mock("react-native-worklets", () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) =>
    fn(...args),
}));
jest.mock("react-native-gesture-handler", () => ({
  GestureDetector: ({ children }: { children: unknown }) => children,
  GestureStateManager: { activate: jest.fn(), deactivate: jest.fn() },
  ScrollView: "ScrollView",
  usePanGesture: (config: Gesture) => {
    mockGestures.pan = config;
    return { handlerTag: 1 };
  },
  useLongPressGesture: (config: Gesture) => {
    mockGestures.press = config;
  },
  useSimultaneousGestures: jest.fn(),
}));
jest.mock("react-native-reanimated", () => {
  const { useRef } = jest.requireActual("react");
  const makeMutable = (value: unknown) => ({ value });
  return {
    __esModule: true,
    default: { View: "AnimatedView" },
    Easing: { out: jest.fn(), ease: jest.fn() },
    makeMutable,
    scrollTo: jest.fn(),
    useAnimatedReaction: jest.fn(),
    useAnimatedRef: () => useRef(null),
    useAnimatedStyle: (style: () => unknown) => style(),
    useFrameCallback: () => ({ setActive: jest.fn() }),
    useScrollOffset: () => useRef(makeMutable(0)).current,
    useSharedValue: (value: unknown) => useRef(makeMutable(value)).current,
    withTiming: (value: unknown, _config: unknown, done?: () => void) => {
      mockFinishDrop = done;
      return value;
    },
  };
});
jest.mock("@legendapp/list/react-native", () => {
  const { createElement, Fragment } = jest.requireActual("react");
  return {
    LegendList: ({
      data,
      renderItem,
      keyExtractor,
    }: {
      data: unknown[];
      renderItem: (row: { item: unknown; index: number }) => unknown;
      keyExtractor: (item: unknown, index: number) => string;
    }) =>
      data.map((item, index) =>
        createElement(
          Fragment,
          { key: keyExtractor(item, index) },
          renderItem({ item, index }),
        ),
      ),
  };
});

import { Text } from "react-native";
import TestRenderer from "react-test-renderer";
import DraggableList from "@/components/DraggableList";

type Row = { uid: string };
const HEIGHT = 80;
const rows = (names: string) => names.split("").map((uid) => ({ uid }));
const onSort = jest.fn();

const list = (data: Row[]) => (
  <DraggableList
    data={data}
    itemHeight={HEIGHT}
    keyExtractor={(row) => row.uid}
    onSort={onSort}
    renderItem={(row, _index, isActive) => (
      <Text>{isActive ? `held ${row.uid}` : row.uid}</Text>
    )}
  />
);

let screen: TestRenderer.ReactTestRenderer;
const act = (run: () => void) => TestRenderer.act(run);
const show = (data: Row[]) => {
  act(() => screen.update(list(data)));
  // Shared values don't re-render, so read the styles on a second pass.
  act(() => screen.update(list(data)));
};

// What is actually visible: a hidden slot keeps its row at zero opacity.
const visible = () =>
  screen.root
    .findAll((node) => (node.type as unknown) === "AnimatedView")
    .filter((node) => node.props.style?.opacity !== 0)
    .flatMap((node) => {
      const child = node.props.children;
      return child?.type === Text ? [child.props.children as string] : [];
    });

const pickUp = (index: number) =>
  act(() => mockGestures.press.onActivate({ y: (index + 0.5) * HEIGHT }));
const dragTo = (index: number) =>
  act(() => mockGestures.pan.onUpdate({ y: (index + 0.5) * HEIGHT }));
const drop = () => {
  act(() => mockGestures.pan.onFinalize());
  act(() => mockFinishDrop?.());
};

beforeEach(() => {
  onSort.mockClear();
  mockFinishDrop = undefined;
  act(() => {
    screen = TestRenderer.create(list(rows("abcde")));
  });
  const root = screen.root.findAll(
    (node) => (node.type as unknown) === "AnimatedView" && node.props.onLayout,
  )[0];
  act(() => root.props.onLayout({ nativeEvent: { layout: { height: 2000 } } }));
});

afterEach(() => act(() => screen.unmount()));

describe("DraggableList while a row is held", () => {
  it("draws the held row once", () => {
    pickUp(3);
    show(rows("abcde"));
    expect(visible()).toEqual(["a", "b", "c", "e", "held d"]);
  });

  it("keeps drawing it once when a row above leaves", () => {
    pickUp(3);
    show(rows("bcde"));
    expect(visible()).toEqual(["b", "c", "e", "held d"]);

    dragTo(1);
    drop();
    expect(onSort).toHaveBeenCalledWith(2, 1);
  });

  it("follows it when a row is added above", () => {
    pickUp(3);
    show(rows("xabcde"));
    expect(visible()).toEqual(["x", "a", "b", "c", "e", "held d"]);

    dragTo(0);
    drop();
    expect(onSort).toHaveBeenCalledWith(4, 0);
  });

  it("lets go when the held row itself leaves", () => {
    pickUp(0);
    show(rows("bcde"));
    expect(visible()).toEqual(["b", "c", "d", "e"]);

    dragTo(2);
    drop();
    expect(onSort).not.toHaveBeenCalled();
  });

  it("moves nothing when the held row leaves during the drop", () => {
    pickUp(0);
    dragTo(2);
    act(() => mockGestures.pan.onFinalize());
    show(rows("bcde"));
    act(() => mockFinishDrop?.());
    expect(onSort).not.toHaveBeenCalled();

    pickUp(3);
    dragTo(0);
    drop();
    expect(onSort).toHaveBeenCalledWith(3, 0);
  });
});
