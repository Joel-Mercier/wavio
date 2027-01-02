const mockGet = jest.fn();
const mockCreateClient = jest.fn((..._args: unknown[]) => ({ get: mockGet }));
jest.mock("@/services/backend/probe", () => ({
  createBareClient: (...args: unknown[]) => mockCreateClient(...args),
}));

import {
  getNavidromePluginLogins,
  navidromeCreatePlayerUrl,
} from "@/services/navidrome/appConfig";

const page = (config: unknown) => ({
  status: 200,
  data: `<html><script>window.__APP_CONFIG__ = ${JSON.stringify(
    JSON.stringify(config),
  )}</script></html>`,
});

describe("getNavidromePluginLogins", () => {
  it("lists the sign-in buttons plugins add to the login page", async () => {
    mockGet.mockResolvedValue(
      page({
        pluginLogins: [
          { label: 'Sign in with "Home"', url: "/auth/plugin/oidc/home/login" },
          { url: "/auth/plugin/broken/login" },
        ],
      }),
    );
    await expect(
      getNavidromePluginLogins("https://music.example.com", { "X-Key": "1" }),
    ).resolves.toEqual(['Sign in with "Home"']);
    expect(mockCreateClient).toHaveBeenCalledWith(
      "https://music.example.com",
      expect.any(Number),
      { "X-Key": "1" },
    );
    expect(mockGet).toHaveBeenCalledWith("/app/", expect.anything());
  });

  it.each([
    ["no plugin is installed", page({ pluginLogins: [] })],
    ["the server is older than 0.66", page({ version: "0.65.0" })],
    ["the page isn't Navidrome's", { status: 200, data: "<html></html>" }],
    ["the page is missing", { status: 404, data: "" }],
  ])("is empty when %s", async (_label, response) => {
    mockGet.mockResolvedValue(response);
    await expect(
      getNavidromePluginLogins("https://x.example"),
    ).resolves.toEqual([]);
  });
});

it("links to Navidrome's new player page under the server's base path", () => {
  expect(navidromeCreatePlayerUrl("https://example.com/music")).toBe(
    "https://example.com/music/app/#/player/create",
  );
});
