let mockHiddenFeatures: string[] = [];
let mockSettings = {
  tabs: ["home", "radio", "podcasts", "audiobooks"],
  libraryEntries: ["playlists", "radio", "podcasts", "audiobooks"],
};
let mockRecentPlays: { id: string; type: string; title: string }[] = [];

jest.mock("@/config/storage", () => ({
  createDynamicScopedStorage: () => ({
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }),
}));
jest.mock("@/services/backend/lists", () => ({}));
jest.mock("@/services/libraryContext", () => ({
  currentLibraryCapabilities: () => ({ offlineDownload: true }),
}));
jest.mock("@/stores/app", () => ({
  __esModule: true,
  default: { getState: () => ({ homeShortcutsCount: 8 }) },
  useAppBase: { getState: () => ({ hiddenFeatures: mockHiddenFeatures }) },
}));
jest.mock("@/stores/audiobookshelf", () => ({
  isAudiobookshelfConnected: () => true,
}));
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => "scope" }));
jest.mock("@/stores/carAuto", () => ({
  ...jest.requireActual("@/stores/carAuto"),
  carAutoSettings: () => mockSettings,
}));
jest.mock("@/stores/podcasts", () => ({
  __esModule: true,
  default: { getState: () => ({ favoritePodcasts: [{ uuid: "p1" }] }) },
  podcastFavoritesForScope: (favorites: unknown[]) => favorites,
}));
jest.mock("@/stores/recentPlays", () => ({
  __esModule: true,
  default: { getState: () => ({ recentPlays: mockRecentPlays }) },
}));
jest.mock("@/services/carAuto/nodes", () => ({
  sectionNode: (id: string, title: string) => ({ id, title }),
  artistNode: (artist: { id: string }) => ({ id: `artist:${artist.id}` }),
  albumNode: jest.fn(),
  cover: (id?: string) => id,
  playsOnTap: () => true,
  styleFor: () => "list",
  SUB_ICONS: {},
  t: (key: string) => key,
}));
jest.mock("@/services/carAuto/providers/shared", () => ({
  folderIds: () => undefined,
}));

import {
  libraryListing,
  recentListing,
  rootListing,
} from "@/services/carAuto/providers/sections";

const ids = (listing: { nodes: { id: string }[] }) =>
  listing.nodes.map((node) => node.id);

beforeEach(() => {
  mockHiddenFeatures = [];
  mockSettings = {
    tabs: ["home", "radio", "podcasts", "audiobooks"],
    libraryEntries: ["playlists", "radio", "podcasts", "audiobooks"],
  };
  mockRecentPlays = [];
});

describe("car sections and turned-off features", () => {
  it("offers every feature's tab while they are on", () => {
    expect(ids(rootListing())).toEqual([
      "section:home",
      "section:radio",
      "section:podcasts",
      "section:audiobooks",
    ]);
  });

  it("drops the tabs and library entries of features turned off", () => {
    mockHiddenFeatures = ["internetRadio", "audiobooks"];

    expect(ids(rootListing())).toEqual(["section:home", "section:podcasts"]);
    expect(ids(libraryListing())).toEqual([
      "section:playlists",
      "section:podcasts",
    ]);
  });

  it("falls back to Home when every chosen tab is turned off", () => {
    mockHiddenFeatures = ["internetRadio"];
    mockSettings = { ...mockSettings, tabs: ["radio"] };

    expect(ids(rootListing())).toEqual(["section:home"]);
  });

  it("leaves radio stations out of Recent while radio is off", () => {
    mockRecentPlays = [
      { id: "st1", type: "internetRadioStation", title: "FIP" },
      { id: "ar1", type: "artist", title: "Artist" },
    ];
    expect(ids(recentListing())).toEqual(["radio:st1", "artist:ar1"]);

    mockHiddenFeatures = ["internetRadio"];
    expect(ids(recentListing())).toEqual(["artist:ar1"]);
  });
});
