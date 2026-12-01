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

import axios, { type AxiosResponse } from "axios";
import { reauthenticateNavidrome } from "@/services/navidrome/auth";
import { useAuthBase } from "@/stores/auth";

const mockPost = jest.fn();

const failure = (status?: number) =>
  new axios.AxiosError(
    "failed",
    status ? "ERR_BAD_RESPONSE" : "ERR_NETWORK",
    undefined,
    {},
    status
      ? ({ status, statusText: "", headers: {}, data: {} } as AxiosResponse)
      : undefined,
  );

beforeEach(() => {
  mockPost.mockReset();
  jest
    .spyOn(axios, "create")
    .mockReturnValue({ post: mockPost } as unknown as ReturnType<
      typeof axios.create
    >);
  useAuthBase.setState({
    url: "https://navidrome.example",
    username: "joel",
    password: "hunter2",
    authMethod: "password",
    serverType: "navidrome",
  });
});

afterEach(() => jest.restoreAllMocks());

describe("reauthenticateNavidrome", () => {
  it("stores the fresh native session", async () => {
    mockPost.mockResolvedValue({
      data: { token: "jwt", id: "u1", isAdmin: true },
    });
    await expect(reauthenticateNavidrome()).resolves.toBe("jwt");
    expect(useAuthBase.getState()).toMatchObject({
      token: "jwt",
      hasNavidromeNative: true,
    });
  });

  it.each([401, 403, 404])(
    "resolves null when the server refuses with %i",
    async (status) => {
      mockPost.mockRejectedValue(failure(status));
      await expect(reauthenticateNavidrome()).resolves.toBeNull();
    },
  );

  // A restarting server behind its proxy, a rate limit, no answer at all: none
  // says anything about the session, so the caller must keep it.
  it.each([undefined, 408, 429, 500, 502, 503, 504])(
    "rejects on a transient failure (%p)",
    async (status) => {
      mockPost.mockRejectedValue(failure(status));
      await expect(reauthenticateNavidrome()).rejects.toBeDefined();
    },
  );

  it("never sends an API key to /auth/login", async () => {
    useAuthBase.setState({ authMethod: "apiKey", password: "nds_key" });
    await expect(reauthenticateNavidrome()).resolves.toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
