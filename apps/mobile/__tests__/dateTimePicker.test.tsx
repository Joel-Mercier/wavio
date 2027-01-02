import { Platform, Text } from "react-native";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
}));

// Gluestack ships untranspiled ESM, which Jest doesn't load from node_modules.
jest.mock("@gluestack-ui/core/date-time-picker/creator", () => {
  const React = jest.requireActual("react");
  const Context = React.createContext({});
  return {
    createDateTimePicker: (parts: Record<string, React.ElementType>) =>
      Object.assign(parts.Root, parts),
    DateTimePickerProvider: ({
      children,
      ...props
    }: React.PropsWithChildren) => {
      const [isOpen, setIsOpen] = React.useState(false);
      return (
        <Context.Provider value={{ ...props, isOpen, setIsOpen }}>
          {children}
        </Context.Provider>
      );
    },
    useDateTimePicker: () => React.useContext(Context),
  };
});
jest.mock("@gluestack-ui/core/icon/creator", () => ({ UIIcon: () => null }));
jest.mock("@gluestack-ui/utils/nativewind-utils", () => ({
  tva: () => () => "",
  useStyleContext: () => ({}),
  withStyleContext: (Component: React.ElementType) => {
    const { createElement } = jest.requireActual("react");
    return ({ context: _context, ...props }: { context?: unknown }) =>
      createElement(Component, props);
  },
}));
jest.mock("uniwind", () => ({
  withUniwind: (Component: React.ElementType) => Component,
}));

import DateTimePickerNative from "@react-native-community/datetimepicker";
import {
  DateTimePicker,
  DateTimePickerTrigger,
} from "@/components/ui/date-time-picker";

const originalOS = Platform.OS;
let renderer: TestRenderer.ReactTestRenderer;
const onChange = jest.fn();

const findPressable = (
  matches: (node: TestRenderer.ReactTestInstance) => boolean,
) =>
  renderer.root.findAll(
    (node) => typeof node.props.onPress === "function" && matches(node),
  )[0];

const open = (
  os: "ios" | "android",
  mode: "date" | "datetime",
  value?: Date,
) => {
  Platform.OS = os;
  act(() => {
    renderer = TestRenderer.create(
      <DateTimePicker mode={mode} value={value} onChange={onChange}>
        <DateTimePickerTrigger testID="trigger" />
      </DateTimePicker>,
    );
  });
  act(() => {
    findPressable((node) => node.props.testID === "trigger").props.onPress();
  });
};
const native = () => renderer.root.findAllByType(DateTimePickerNative);
const emit = (type: string, date: Date) =>
  act(() => native()[0].props.onChange({ type }, date));
const press = (label: string) =>
  act(() => {
    findPressable((node) =>
      node.findAllByType(Text).some((text) => text.props.children === label),
    ).props.onPress();
  });

const before = new Date(2024, 0, 1);
const spun = new Date(2019, 5, 6);

beforeEach(() => onChange.mockReset());
afterEach(() => {
  act(() => renderer.unmount());
  Platform.OS = originalOS;
});

describe("on iOS", () => {
  it("reports the date shown when Done is tapped without spinning", () => {
    open("ios", "date");
    const shown = native()[0].props.value;
    press("Done");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(shown);
  });

  it("reports the spun date on Done only", () => {
    open("ios", "date", before);
    emit("set", spun);
    expect(onChange).not.toHaveBeenCalled();
    press("Done");
    expect(onChange.mock.calls).toEqual([[spun]]);
  });

  it("changes nothing on Cancel", () => {
    open("ios", "date", before);
    emit("set", spun);
    press("Cancel");
    expect(onChange).not.toHaveBeenCalled();
    expect(native()).toHaveLength(0);
  });
});

describe("on Android", () => {
  it("changes nothing when the date dialog is cancelled", () => {
    open("android", "date");
    emit("dismissed", new Date());
    expect(onChange).not.toHaveBeenCalled();
    expect(native()).toHaveLength(0);
  });

  it("closes a date and time picker cancelled at either step", () => {
    open("android", "datetime");
    emit("dismissed", new Date());
    expect(native()).toHaveLength(0);
    act(() => renderer.unmount());

    open("android", "datetime");
    emit("set", spun);
    expect(native()[0].props.mode).toBe("time");
    emit("dismissed", spun);
    expect(native()).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("still combines the date and the time", () => {
    open("android", "datetime");
    emit("set", spun);
    emit("set", new Date(2024, 0, 1, 18, 30));
    expect(onChange.mock.calls).toEqual([[new Date(2019, 5, 6, 18, 30)]]);
  });
});
