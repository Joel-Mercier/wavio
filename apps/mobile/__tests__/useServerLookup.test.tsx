import TestRenderer, { act } from "react-test-renderer";
import { useServerLookup } from "@/hooks/useServerLookup";

type Props = {
  url: string;
  headers?: Record<string, string>;
  isTyping: boolean;
};

const lookup = jest.fn();
let result: unknown;

function Probe({ url, headers, isTyping }: Props) {
  result = useServerLookup(url, headers, isTyping, lookup);
  return null;
}

let renderer: TestRenderer.ReactTestRenderer | undefined;
const render = async (props: Props) => {
  await act(async () => {
    if (renderer) renderer.update(<Probe {...props} />);
    else renderer = TestRenderer.create(<Probe {...props} />);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
};

const secret = { "CF-Access-Client-Secret": "s" };

beforeEach(() => {
  jest.useFakeTimers();
  lookup.mockReset().mockResolvedValue("found");
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  jest.useRealTimers();
});

it("looks up while typing when there are no headers to leak", async () => {
  await render({ url: "https://music.co", isTyping: true });
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(result).toBe("found");
});

it("holds custom headers back until the address is finished", async () => {
  await render({ url: "https://music.co", headers: secret, isTyping: true });
  expect(lookup).not.toHaveBeenCalled();
  expect(result).toBeUndefined();

  const url = "https://music.company.net";
  await render({ url, headers: secret, isTyping: true });
  await render({ url, headers: secret, isTyping: false });
  expect(lookup.mock.calls).toEqual([[url, secret]]);
  expect(result).toBe("found");
});

it("keeps the answer while the same address is focused again", async () => {
  const url = "https://music.company.net";
  await render({ url, headers: secret, isTyping: false });
  await render({ url, headers: secret, isTyping: true });
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(result).toBe("found");
});
