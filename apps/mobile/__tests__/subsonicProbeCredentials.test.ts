// The reachability probe takes the app offline when it fails, which stops every
// request that could have reported a dead credential. So when the session's own
// address answers 40 or 44, the probe hands it to the corroborated sign-out.
const mockGet = jest.fn();
const mockNoteAuthFailure = jest.fn();
let mockState: { serverType: string; url: string };

jest.mock("axios", () => ({
  __esModule: true,
  default: { create: () => ({ get: mockGet, request: jest.fn() }) },
}));
jest.mock("@/modules/smb", () => ({ smbProbe: jest.fn() }));
jest.mock("@/services/auth/credentialFailure", () => ({
  noteSubsonicAuthFailure: (...args: unknown[]) => mockNoteAuthFailure(...args),
}));
jest.mock("@/services/backgroundTimer", () => ({
  setBackgroundTimeout: () => 1,
  clearBackgroundTimer: jest.fn(),
}));
jest.mock("@/services/jellyfin/index", () => ({
  buildAuthorizationHeader: () => "",
}));
jest.mock("@/services/network", () => ({ USER_AGENT: "wavio" }));
jest.mock("@/services/oidc/session", () => ({
  ensureFreshAccessToken: jest.fn(async () => {}),
  recoverFromUnauthorized: jest.fn(async () => false),
}));
jest.mock("@/services/openSubsonic/auth", () => ({
  subsonicAuthParams: () => ({ apiKey: "nds_key" }),
}));
jest.mock("@/services/serverHeaders", () => ({
  customHeadersForUrl: () => ({}),
  requestHeadersForUrl: () => ({}),
}));
jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => mockState },
}));

import { probeUrl } from "@/services/backend/probe";

const PRIMARY = "http://192.168.1.20:4533";
const failed = (code: number) => ({
  status: 200,
  data: { "subsonic-response": { status: "failed", error: { code } } },
});

beforeEach(() => {
  mockGet.mockReset();
  mockNoteAuthFailure.mockReset();
  mockState = { serverType: "navidrome", url: PRIMARY };
});

describe("Subsonic probe and dead credentials", () => {
  it.each([40, 44])(
    "reports error %i on the session's address",
    async (code) => {
      mockGet.mockResolvedValue(failed(code));
      await expect(probeUrl(PRIMARY)).resolves.toBe(false);
      expect(mockNoteAuthFailure).toHaveBeenCalledWith(
        "/rest/ping (probe)",
        code,
      );
    },
  );

  // A fallback route that rejects us may be someone else's server: it just
  // isn't usable, and says nothing about the active session.
  it("leaves a rejecting fallback route alone", async () => {
    mockGet.mockResolvedValue(failed(44));
    await expect(probeUrl("https://music.example.com")).resolves.toBe(false);
    expect(mockNoteAuthFailure).not.toHaveBeenCalled();
  });

  it("ignores errors that aren't about credentials", async () => {
    mockGet.mockResolvedValue(failed(0));
    await expect(probeUrl(PRIMARY)).resolves.toBe(false);
    expect(mockNoteAuthFailure).not.toHaveBeenCalled();
  });

  it("stays quiet when the server accepts the session", async () => {
    mockGet.mockResolvedValue({
      status: 200,
      data: { "subsonic-response": { status: "ok" } },
    });
    await expect(probeUrl(PRIMARY)).resolves.toBe(true);
    expect(mockNoteAuthFailure).not.toHaveBeenCalled();
  });
});
