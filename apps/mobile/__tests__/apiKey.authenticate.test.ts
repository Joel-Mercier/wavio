jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (k: string) => k },
}));
jest.mock("@/modules/ssl-trust", () => ({
  getCertificateInfo: jest.fn(),
  isCertificateTrusted: jest.fn().mockResolvedValue(false),
  isSSLError: () => false,
  isSslTrustAvailable: () => false,
}));
jest.mock("@/services/backend/probe", () => ({
  createBareClient: (_url: string, _timeout: unknown, headers: unknown) => {
    mockClientHeaders.push(headers as Record<string, string>);
    return {
      get: (path: string, config: { params?: Record<string, string> }) => {
        mockRequests.push({ path, params: config?.params ?? {} });
        return mockRoute(path, config?.params ?? {});
      },
    };
  },
}));
jest.mock("@/services/jellyfin/auth", () => ({
  authenticateByName: jest.fn(),
}));
jest.mock("@/services/navidrome/auth", () => ({
  nativeLogin: (...args: unknown[]) => mockNativeLogin(...args),
}));
jest.mock("@/services/openSubsonic", () => ({
  openSubsonicErrorCodes: { 44: "Invalid API key." },
}));
jest.mock("@/services/openSubsonic/auth", () => ({
  computeSubsonicToken: async () => "tok",
  encodePasswordParam: (p: string) => `enc:${p}`,
  generateSalt: () => "salt",
  isCredentialErrorCode: (code: unknown) =>
    typeof code === "number" && [40, 41, 42, 43, 44].includes(code),
}));

const mockClientHeaders: Record<string, string>[] = [];
const mockRequests: { path: string; params: Record<string, string> }[] = [];
const mockNativeLogin = jest.fn();
let mockRoute: (
  path: string,
  params: Record<string, string>,
) => Promise<{ status: number; data: unknown }>;

import {
  ApiKeyRequiredError,
  authenticateRemote,
  InvalidCredentialsError,
  LoginFailedError,
  looksLikeNavidromeApiKey,
} from "@/services/auth/authenticate";

const URL = "https://music.example.com";
const KEY = "nds_0123456789abcdefghijkl";
const envelope = (body: Record<string, unknown>) => ({
  status: 200,
  data: { "subsonic-response": body },
});
const extensions = (...names: string[]) =>
  envelope({
    status: "ok",
    openSubsonicExtensions: names.map((name) => ({ name, versions: [1] })),
  });

// A Navidrome 0.65 answering a valid key for `Joel`.
const navidrome065 = async (path: string) => {
  if (path === "/rest/getOpenSubsonicExtensions")
    return extensions("transcodeOffset", "apiKeyAuthentication");
  if (path === "/rest/ping") return envelope({ status: "ok" });
  if (path === "/rest/tokenInfo")
    return envelope({ status: "ok", tokenInfo: { username: "Joel" } });
  throw new Error(`unexpected ${path}`);
};

const signIn = (type: "navidrome" | "opensubsonic" = "navidrome") =>
  authenticateRemote(
    type,
    URL,
    "typed-name",
    KEY,
    { "CF-Access-Client-Id": "id" },
    false,
    undefined,
    true,
  );

beforeEach(() => {
  mockClientHeaders.length = 0;
  mockRequests.length = 0;
  mockNativeLogin.mockReset();
  mockRoute = navidrome065;
});

describe("authenticateRemote with an API key", () => {
  it("signs in as the account the server names, with no native session", async () => {
    const options = await signIn();
    expect(options).toEqual({
      serverType: "navidrome",
      navidrome: null,
      subsonicSalt: null,
      subsonicToken: null,
      useTokenAuth: false,
      authMethod: "apiKey",
      username: "Joel",
    });
    // Navidrome's /auth/login checks the real password only.
    expect(mockNativeLogin).not.toHaveBeenCalled();
    expect(mockClientHeaders[0]).toEqual({ "CF-Access-Client-Id": "id" });
  });

  // Navidrome answers error 43 when any of these is present, even empty.
  it("sends the key with no other credential", async () => {
    await signIn();
    const authenticated = mockRequests.filter((r) => "apiKey" in r.params);
    expect(authenticated.map((r) => r.path)).toEqual([
      "/rest/ping",
      "/rest/tokenInfo",
    ]);
    for (const { params } of authenticated) {
      expect(params.apiKey).toBe(KEY);
      for (const conflicting of ["u", "p", "t", "s", "jwt"]) {
        expect(conflicting in params).toBe(false);
      }
    }
  });

  it("never sends the key to the public extensions endpoint", async () => {
    await signIn();
    const probe = mockRequests.find(
      (r) => r.path === "/rest/getOpenSubsonicExtensions",
    );
    expect(probe?.params.apiKey).toBeUndefined();
  });

  it("refuses before sending the key when the server lacks the extension", async () => {
    mockRoute = async (path) => {
      if (path === "/rest/getOpenSubsonicExtensions")
        return extensions("transcodeOffset");
      throw new Error(`unexpected ${path}`);
    };
    const attempt = signIn();
    await expect(attempt).rejects.toBeInstanceOf(LoginFailedError);
    await expect(attempt).rejects.toMatchObject({
      userMessage: "auth.login.apiKeyUnsupported",
    });
    expect(mockRequests.some((r) => "apiKey" in r.params)).toBe(false);
  });

  // A pre-0.65 Navidrome reads a request without `u` as missing a parameter.
  it.each([10, 41, 42])(
    "reads ping error %i as a server without API keys",
    async (code) => {
      mockRoute = async (path) =>
        path === "/rest/ping"
          ? envelope({ status: "failed", error: { code } })
          : { status: 404, data: "" };
      await expect(signIn("opensubsonic")).rejects.toMatchObject({
        userMessage: "auth.login.apiKeyUnsupported",
        subsonicCode: code,
      });
    },
  );

  it.each([40, 44])(
    "reports error %i as a wrong or revoked key",
    async (code) => {
      mockRoute = async (path) =>
        path === "/rest/getOpenSubsonicExtensions"
          ? extensions("apiKeyAuthentication")
          : envelope({ status: "failed", error: { code } });
      const attempt = signIn();
      await expect(attempt).rejects.toBeInstanceOf(InvalidCredentialsError);
      await expect(attempt).rejects.toThrow("Invalid API key.");
    },
  );

  it("fails legibly when tokenInfo doesn't name the user", async () => {
    mockRoute = async (path) => {
      if (path === "/rest/tokenInfo")
        return envelope({ status: "failed", error: { code: 0 } });
      return navidrome065(path);
    };
    await expect(signIn()).rejects.toMatchObject({
      userMessage: "auth.login.apiKeyUsernameUnknown",
    });
  });

  // A network failure is not "the server didn't say": it has to reach
  // authenticateWithFallback, which tries the fallback address on it.
  it("lets a tokenInfo network failure through", async () => {
    const timeout = Object.assign(new Error("timeout"), { isAxiosError: true });
    mockRoute = async (path) => {
      if (path === "/rest/tokenInfo") throw timeout;
      return navidrome065(path);
    };
    await expect(signIn()).rejects.toBe(timeout);
  });
});

describe("password sign-in to a server that takes API keys only", () => {
  const passwordSignIn = () =>
    authenticateRemote("opensubsonic", URL, "joel", "secret");
  const refuse = (code: number, helpUrl?: unknown) =>
    envelope({ status: "failed", error: { code, helpUrl } });

  it("asks for a key once the password itself is refused with 42", async () => {
    mockRoute = async (_path, params) =>
      "t" in params
        ? refuse(42, "https://music.example.com/settings/keys")
        : refuse(42);
    const attempt = passwordSignIn();
    await expect(attempt).rejects.toBeInstanceOf(ApiKeyRequiredError);
    await expect(attempt).rejects.toMatchObject({
      userMessage: "auth.login.apiKeyRequired",
      helpUrl: "https://music.example.com/settings/keys",
      subsonicCode: 42,
    });
    expect(mockRequests.map((r) => r.params.p ?? r.params.t)).toEqual([
      "tok",
      "enc:secret",
    ]);
  });

  it("drops a help link that isn't a web address", async () => {
    mockRoute = async () => refuse(42, "javascript:alert(1)");
    await expect(passwordSignIn()).rejects.toMatchObject({ helpUrl: null });
  });

  it("still calls a wrong password a wrong password", async () => {
    mockRoute = async (_path, params) =>
      "t" in params ? refuse(41) : refuse(40);
    await expect(passwordSignIn()).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
  });
});

describe("looksLikeNavidromeApiKey", () => {
  it("recognises a Navidrome key, even with stray whitespace", () => {
    expect(looksLikeNavidromeApiKey(KEY)).toBe(true);
    expect(looksLikeNavidromeApiKey(` ${KEY}\n`)).toBe(true);
  });

  it("leaves passwords alone", () => {
    expect(looksLikeNavidromeApiKey("d137f913d8")).toBe(false);
    expect(looksLikeNavidromeApiKey("nds_short")).toBe(false);
    expect(looksLikeNavidromeApiKey(`${KEY}x`)).toBe(false);
  });
});
