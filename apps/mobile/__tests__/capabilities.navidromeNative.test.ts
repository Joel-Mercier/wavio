// Navidrome checks API keys on its Subsonic API only, and its /auth/login takes
// the real password, so an API-key session never has the native REST API. What
// Wavio reaches through that API has to disappear for such a session rather
// than fail with a 401.
import {
  getCapabilities,
  NAVIDROME_NATIVE_ONLY,
  sessionCapabilities,
} from "@/services/backend/capabilities";

jest.mock("@/config/storage", () => ({
  storage: { set: () => {}, getString: () => null, remove: () => {} },
  zustandStorage: {
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  },
}));

const navidrome = {
  serverType: "navidrome",
  isAdmin: false,
} as const;

describe("Navidrome native-only capabilities", () => {
  it("are all offered to a password session with the native API", () => {
    const capabilities = sessionCapabilities({
      ...navidrome,
      authMethod: "password",
      hasNavidromeNative: true,
    });
    for (const capability of NAVIDROME_NATIVE_ONLY) {
      expect(capabilities[capability]).toBe(true);
    }
  });

  it("are all hidden from an API-key session", () => {
    const capabilities = sessionCapabilities({
      ...navidrome,
      authMethod: "apiKey",
      hasNavidromeNative: false,
    });
    for (const capability of NAVIDROME_NATIVE_ONLY) {
      expect(capabilities[capability]).toBe(false);
    }
  });

  it("are hidden from a password session whose native login was refused", () => {
    const capabilities = sessionCapabilities({
      ...navidrome,
      authMethod: "password",
      hasNavidromeNative: false,
    });
    for (const capability of NAVIDROME_NATIVE_ONLY) {
      expect(capabilities[capability]).toBe(false);
    }
  });

  // Everything the Subsonic surface serves stays: browsing, playlists, sharing,
  // queue sync, scrobbling, multi-library selection (a repeated musicFolderId).
  it("leave the Subsonic features of an API-key session alone", () => {
    const capabilities = sessionCapabilities({
      ...navidrome,
      authMethod: "apiKey",
      hasNavidromeNative: false,
    });
    const expected = { ...getCapabilities("navidrome") };
    for (const capability of NAVIDROME_NATIVE_ONLY)
      expected[capability] = false;
    expect(capabilities).toEqual(expected);
  });

  it("don't touch other server types", () => {
    for (const serverType of ["opensubsonic", "jellyfin", "local"] as const) {
      expect(
        sessionCapabilities({
          serverType,
          authMethod: "password",
          isAdmin: false,
          hasNavidromeNative: false,
        }),
      ).toEqual(getCapabilities(serverType));
    }
  });
});

describe("sort capabilities", () => {
  // Navidrome sorts through its native API; plain OpenSubsonic browses through
  // search3 and getAlbumList2, neither of which takes an order.
  it("follow what each backend can order server-side", () => {
    expect(getCapabilities("opensubsonic").songListSorting).toBe(false);
    expect(getCapabilities("opensubsonic").albumListOrder).toBe(false);
    for (const serverType of [
      "navidrome",
      "jellyfin",
      "local",
      "webdav",
      "smb",
    ] as const) {
      expect(getCapabilities(serverType).songListSorting).toBe(true);
      expect(getCapabilities(serverType).albumListOrder).toBe(true);
    }
  });
});

describe("completeUserList", () => {
  // Navidrome's Subsonic getUsers names only the caller, so trusting it would
  // forget every other account saved for the server.
  it("is off for Navidrome, whose full list needs the native API", () => {
    expect(getCapabilities("navidrome").completeUserList).toBe(false);
  });

  it("stays on where getUsers lists every account", () => {
    expect(getCapabilities("opensubsonic").completeUserList).toBe(true);
    expect(getCapabilities("jellyfin").completeUserList).toBe(true);
  });
});
