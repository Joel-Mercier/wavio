type ToastButton = { onPress: () => void };
type ToastOptions = {
  render: (props: { id: string }) => { props: { button: ToastButton } };
};

const mockRestoreAt = jest.fn();
const mockClose = jest.fn();
const mockShown: ToastOptions[] = [];

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("lucide-react-native/icons/undo-2", () => ({
  __esModule: true,
  default: "Undo2",
}));
jest.mock("@/components/ui/toast", () => ({
  Toast: "Toast",
  ToastDescription: "ToastDescription",
  ToastTitle: "ToastTitle",
  useToast: () => ({
    show: (options: ToastOptions) => `toast-${mockShown.push(options) - 1}`,
    close: mockClose,
  }),
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => ({ restoreAt: mockRestoreAt }) },
}));

import TestRenderer, { act } from "react-test-renderer";
import { useHiddenTracksToast } from "@/hooks/useHiddenTracksToast";
import { useQueueRemovalToast } from "@/hooks/useQueueRemovalToast";

function run<T>(useHook: () => T): T {
  let result!: T;
  const Probe = () => {
    result = useHook();
    return null;
  };
  act(() => {
    TestRenderer.create(<Probe />);
  });
  return result;
}

const pressUndo = (index: number) =>
  mockShown[index].render({ id: `toast-${index}` }).props.button.onPress();

beforeEach(() => {
  jest.clearAllMocks();
  mockShown.length = 0;
});

test("a second tap on Undo doesn't put the track back twice", () => {
  const track = { id: "song", title: "Song" } as never;
  run(useQueueRemovalToast)([{ track, index: 2 }]);
  pressUndo(0);
  pressUndo(0);
  expect(mockRestoreAt.mock.calls).toEqual([[track, 2]]);
  expect(mockClose).toHaveBeenCalledWith("toast-0");
});

test("a second tap on Undo doesn't unhide twice", () => {
  const onUndo = jest.fn();
  run(useHiddenTracksToast)("Hidden", onUndo);
  pressUndo(0);
  pressUndo(0);
  expect(onUndo).toHaveBeenCalledTimes(1);
});
