jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  return {
    storage: {
      set: (k: string, v: string) => mem.set(k, v),
      getString: (k: string) => mem.get(k) ?? null,
      remove: (k: string) => mem.delete(k),
    },
    zustandStorage: {
      setItem: (k: string, v: string) => mem.set(k, v),
      getItem: (k: string) => mem.get(k) ?? null,
      removeItem: (k: string) => mem.delete(k),
    },
  };
});

const mockOnline = { value: true };
const mockOnlineListeners = new Set<() => void>();
jest.mock("@/services/network", () => ({
  getIsEffectivelyOnline: () => mockOnline.value,
  subscribeEffectiveOnline: (cb: () => void) => {
    mockOnlineListeners.add(cb);
    return () => mockOnlineListeners.delete(cb);
  },
}));

jest.mock("@/services/navidrome/auth", () => ({
  reauthenticateNavidrome: jest.fn(),
}));

import { AppState, type AppStateStatus } from "react-native";
import { reauthenticateNavidrome } from "@/services/navidrome/auth";
import { startNavidromeNativeRecovery } from "@/services/navidrome/nativeSessionRecovery";
import { useAuthBase } from "@/stores/auth";

const reauth = reauthenticateNavidrome as jest.MockedFunction<
  typeof reauthenticateNavidrome
>;

const flush = () => new Promise((resolve) => setImmediate(resolve));
const appStateListeners = new Set<(state: AppStateStatus) => void>();

let stop: () => void = () => {};
let now = 1_000_000;

beforeEach(() => {
  reauth.mockReset();
  mockOnline.value = true;
  now += 10 * 60_000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  appStateListeners.clear();
  jest.spyOn(AppState, "addEventListener").mockImplementation((_, cb) => {
    appStateListeners.add(cb);
    return { remove: () => appStateListeners.delete(cb) };
  });
  useAuthBase.setState({
    isAuthenticated: true,
    serverId: "s1",
    username: "joel",
    password: "hunter2",
    serverType: "navidrome",
    authMethod: "password",
    hasNavidromeNative: false,
    signedInAt: 1,
  });
});

afterEach(() => {
  stop();
  jest.restoreAllMocks();
});

describe("Navidrome native session recovery", () => {
  it("re-acquires a missing native session at boot", () => {
    reauth.mockResolvedValue("token");
    stop = startNavidromeNativeRecovery();
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an API-key session", { authMethod: "apiKey" as const }],
    ["a session that has one", { hasNavidromeNative: true }],
    ["another server type", { serverType: "opensubsonic" as const }],
    ["a session with no password", { password: "" }],
  ])("leaves %s alone", (_, state) => {
    useAuthBase.setState(state);
    stop = startNavidromeNativeRecovery();
    expect(reauth).not.toHaveBeenCalled();
  });

  it("waits for the server, then tries when it becomes reachable", () => {
    reauth.mockResolvedValue("token");
    mockOnline.value = false;
    stop = startNavidromeNativeRecovery();
    expect(reauth).not.toHaveBeenCalled();
    mockOnline.value = true;
    for (const listener of mockOnlineListeners) listener();
    expect(reauth).toHaveBeenCalledTimes(1);
  });

  it("retries a transient failure on return to the foreground, at most once a minute", async () => {
    reauth.mockRejectedValue(new Error("502"));
    stop = startNavidromeNativeRecovery();
    await flush();
    for (const listener of appStateListeners) listener("active");
    expect(reauth).toHaveBeenCalledTimes(1);
    now += 61_000;
    for (const listener of appStateListeners) listener("active");
    expect(reauth).toHaveBeenCalledTimes(2);
  });

  it("stops after the server refuses, until the next sign-in", async () => {
    reauth.mockResolvedValue(null);
    stop = startNavidromeNativeRecovery();
    await flush();
    now += 61_000;
    for (const listener of appStateListeners) listener("active");
    expect(reauth).toHaveBeenCalledTimes(1);
    useAuthBase.setState({ signedInAt: 2 });
    expect(reauth).toHaveBeenCalledTimes(2);
  });
});
