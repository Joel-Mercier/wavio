const mockFiles = new Set<string>();
const mockUnstattable = new Set<string>();
const mockDir = {
  uri: "file:///doc/offline/srv_1_alice",
  exists: true,
  list: jest.fn(),
};

jest.mock("expo-file-system", () => ({
  File: class {
    uri: string;
    constructor(uri: string) {
      if (mockUnstattable.has(uri)) throw new Error("bad uri");
      this.uri = uri;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
  },
}));
jest.mock("@/services/offline/downloadDestination", () => ({
  internalScopedDirectory: () => mockDir,
}));

import { reconcileDownloads } from "@/services/offline/missingDownloads";

const SCOPE = "srv_1_alice";
const missing = (...args: Parameters<typeof reconcileDownloads>) =>
  reconcileDownloads(...args).missing;
const inScope = (name: string) => `${mockDir.uri}/${name}`;
const SAF =
  "content://com.android.externalstorage.documents/tree/primary%3AMusic/document/primary%3AMusic%2Fa.mp3";
const OTHER_APP =
  "file:///data/user/0/com.other/files/offline/srv_1_alice/x.mp3";

beforeEach(() => {
  mockFiles.clear();
  mockUnstattable.clear();
  mockDir.exists = true;
  mockDir.list.mockReset();
  mockDir.list.mockReturnValue([]);
});

describe("reconcileDownloads — every launch", () => {
  it("costs one stat when the scope's directory is there", () => {
    const tracks = { a: { path: inScope("a.mp3") } };
    expect(missing(tracks, SCOPE, { thorough: false })).toEqual([]);
    expect(mockDir.list).not.toHaveBeenCalled();
  });

  it("drops every app-storage record once the directory is gone", () => {
    mockDir.exists = false;
    const tracks = {
      a: { path: inScope("a.mp3") },
      saf: { path: SAF },
      other: { path: OTHER_APP },
    };
    expect(missing(tracks, SCOPE, { thorough: false })).toEqual(["a"]);
  });
});

describe("reconcileDownloads — restore", () => {
  it("checks app-storage records against one listing of the directory", () => {
    mockDir.list.mockReturnValue([{ uri: inScope("a.mp3") }]);
    const tracks = {
      a: { path: inScope("a.mp3") },
      b: { path: inScope("b.flac") },
    };
    expect(missing(tracks, SCOPE, { thorough: true })).toEqual(["b"]);
  });

  it("matches names however the two sides encoded them", () => {
    mockDir.list.mockReturnValue([{ uri: inScope("a b.mp3") }]);
    const tracks = { a: { path: inScope("a%20b.mp3") } };
    expect(missing(tracks, SCOPE, { thorough: true })).toEqual([]);
  });

  it("moves a record from another container onto the file that is here", () => {
    const oldContainer =
      "file:///var/mobile/Containers/Data/Application/OLD/Documents/offline/srv_1_alice/a.mp3";
    mockDir.list.mockReturnValue([{ uri: inScope("a.mp3") }]);
    expect(
      reconcileDownloads({ a: { path: oldContainer } }, SCOPE, {
        thorough: true,
      }),
    ).toEqual({ missing: [], moved: { a: inScope("a.mp3") } });
  });

  it("leaves other containers alone on launch", () => {
    const oldContainer =
      "file:///var/mobile/Containers/Data/Application/OLD/Documents/offline/srv_1_alice/a.mp3";
    mockDir.exists = false;
    expect(
      reconcileDownloads({ a: { path: oldContainer } }, SCOPE, {
        thorough: false,
      }),
    ).toEqual({ missing: [], moved: {} });
  });

  it("stats records outside the directory, keeping any it can't check", () => {
    const kept = "file:///doc/legacy/kept.mp3";
    const odd = "file:///doc/legacy/odd.mp3";
    mockFiles.add(kept);
    mockUnstattable.add(odd);
    const tracks = {
      other: { path: OTHER_APP },
      kept: { path: kept },
      odd: { path: odd },
    };
    expect(missing(tracks, SCOPE, { thorough: true })).toEqual(["other"]);
  });

  it("never reports a download-folder record", () => {
    mockDir.exists = false;
    expect(missing({ saf: { path: SAF } }, SCOPE, { thorough: true })).toEqual(
      [],
    );
  });

  it("keeps everything when the directory can't be listed", () => {
    mockDir.list.mockImplementation(() => {
      throw new Error("io");
    });
    const tracks = { a: { path: inScope("a.mp3") } };
    expect(missing(tracks, SCOPE, { thorough: true })).toEqual([]);
  });
});
