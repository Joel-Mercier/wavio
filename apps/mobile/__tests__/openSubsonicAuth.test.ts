jest.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { MD5: "MD5" },
  CryptoEncoding: { HEX: "hex", BASE64: "base64" },
  randomUUID: () => "11111111-2222-3333-4444-555555555555",
  digestStringAsync: jest.fn(async (_algorithm: string, data: string) =>
    require("node:crypto").createHash("md5").update(data).digest("hex"),
  ),
}));

const authState = {
  username: "joel",
  password: "sesame",
  subsonicSalt: "salt" as string | null,
  subsonicToken: "tok" as string | null,
  useTokenAuth: true,
  authMethod: "password" as "password" | "oidc" | "apiKey",
};
jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => authState },
}));

import {
  computeSubsonicToken,
  encodePasswordParam,
  generateSalt,
  subsonicAuthParams,
  subsonicAuthQuery,
} from "@/services/openSubsonic/auth";

describe("openSubsonic auth", () => {
  it("computes the Subsonic token from the spec vector", async () => {
    // From the Subsonic API docs: md5("sesame" + "c19b2d").
    const token = await computeSubsonicToken("sesame", "c19b2d");
    expect(token).toBe("26719a1196d2a940705a59634eb18eab");
  });

  it("returns a lowercase hex token", async () => {
    const token = await computeSubsonicToken("p@ss", "saltsalt");
    expect(token).toMatch(/^[0-9a-f]+$/);
  });

  it("generates a salt of at least six characters with no dashes", () => {
    const salt = generateSalt();
    expect(salt.length).toBeGreaterThanOrEqual(6);
    expect(salt).not.toContain("-");
  });

  it("hex-encodes the password for the enc: param", () => {
    expect(encodePasswordParam("sesame")).toBe("enc:736573616d65");
  });

  it("encodes spaces and unicode as UTF-8 hex", () => {
    // "é" is two UTF-8 bytes (0xc3 0xa9); a space is 0x20.
    expect(encodePasswordParam("a é")).toBe("enc:6120c3a9");
  });
});

describe("subsonicAuthParams", () => {
  beforeEach(() => {
    authState.username = "joel";
    authState.password = "sesame";
    authState.subsonicSalt = "salt";
    authState.subsonicToken = "tok";
    authState.useTokenAuth = true;
  });

  it("sends token+salt for token-auth sessions", () => {
    expect(subsonicAuthParams()).toEqual({ u: "joel", t: "tok", s: "salt" });
  });

  it("sends the enc: password when the server rejected token auth", () => {
    authState.useTokenAuth = false;
    authState.subsonicSalt = null;
    authState.subsonicToken = null;
    expect(subsonicAuthParams()).toEqual({
      u: "joel",
      p: "enc:736573616d65",
    });
  });

  it("falls back to password auth when a token-auth session has no token", () => {
    // axios drops null params, so this session would otherwise send `u` alone —
    // which a server answers with error 40, the same code as a wrong password.
    // A session that can never succeed and used to sign itself out on every
    // request is worse than one that authenticates the old way.
    authState.useTokenAuth = true;
    authState.subsonicSalt = null;
    authState.subsonicToken = null;
    expect(subsonicAuthParams()).toEqual({
      u: "joel",
      p: "enc:736573616d65",
    });
  });

  it("never sends two auth mechanisms at once", () => {
    // Supplying both `p` and `t`/`s` is Subsonic error 43.
    for (const state of [true, false]) {
      authState.useTokenAuth = state;
      const params = subsonicAuthParams();
      expect("p" in params && "t" in params).toBe(false);
    }
  });
});

describe("subsonicAuthQuery", () => {
  beforeEach(() => {
    authState.username = "joel";
    authState.password = "sesame";
    authState.subsonicSalt = "salt";
    authState.subsonicToken = "tok";
    authState.useTokenAuth = true;
    authState.authMethod = "password";
  });

  it("uses token+salt for token-auth sessions", () => {
    expect(subsonicAuthQuery()).toBe("u=joel&t=tok&s=salt");
  });

  it("falls back to enc: password auth when the server rejected token auth", () => {
    // Password-auth sessions store no token/salt (services/auth/authenticate.ts)
    // — the query must carry `p`, never a literal t=null&s=null.
    authState.useTokenAuth = false;
    authState.subsonicSalt = null;
    authState.subsonicToken = null;
    expect(subsonicAuthQuery()).toBe("u=joel&p=enc%3A736573616d65");
  });

  it("URL-encodes reserved characters in the username", () => {
    authState.username = "a b&c";
    expect(subsonicAuthQuery()).toBe("u=a%20b%26c&t=tok&s=salt");
  });

  // Behind an SSO proxy the bearer header authenticates the request and
  // Navidrome's external auth ignores p/t/s, so stream and cover URLs built
  // from this must not carry a stale or empty credential.
  it("sends only the username for a password-less single-sign-on session", () => {
    authState.authMethod = "oidc";
    authState.password = "";
    authState.subsonicSalt = null;
    authState.subsonicToken = null;
    expect(subsonicAuthQuery()).toBe("u=joel");
  });

  it("keeps Subsonic credentials when SSO fronts a password-checking server", () => {
    authState.authMethod = "oidc";
    expect(subsonicAuthQuery()).toBe("u=joel&t=tok&s=salt");
  });

  // The extension forbids `u` beside the key: Navidrome answers error 43 when
  // `u`, `p`, `t`, `s` or `jwt` is in the query at all, even empty.
  it("sends the API key alone for an API-key session", () => {
    authState.authMethod = "apiKey";
    authState.password = "nds_abc+/=";
    expect(subsonicAuthParams()).toEqual({ apiKey: "nds_abc+/=" });
    expect(subsonicAuthQuery()).toBe("apiKey=nds_abc%2B%2F%3D");
  });

  it("ignores a stored token and salt for an API-key session", () => {
    authState.authMethod = "apiKey";
    authState.password = "nds_key";
    authState.useTokenAuth = true;
    const params = subsonicAuthParams();
    for (const conflicting of ["u", "p", "t", "s", "jwt"]) {
      expect(conflicting in params).toBe(false);
    }
  });
});
