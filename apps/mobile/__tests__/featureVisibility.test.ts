import { visibleRecentPlays } from "@/services/features";
import { keepHiddenKeys } from "@/utils/hiddenKeys";
import { visibleLibraryFilters } from "@/utils/libraryFilters";

jest.mock("@/stores/app", () => ({
  useAppBase: { getState: () => ({ hiddenFeatures: [] }) },
}));

describe("visibleLibraryFilters", () => {
  it("ignores saved filters on hidden buckets without touching the others", () => {
    expect(
      visibleLibraryFilters(["podcasts", "albums", "radioStations"], {
        podcasts: false,
        radioStations: true,
      }),
    ).toEqual(["albums", "radioStations"]);
  });

  it("acts as no filter when only hidden buckets were selected", () => {
    expect(
      visibleLibraryFilters(["podcasts"], {
        podcasts: false,
        radioStations: false,
      }),
    ).toEqual([]);
  });

  it("keeps downloaded and the ungated buckets", () => {
    expect(
      visibleLibraryFilters(["downloaded", "folders"], {
        podcasts: false,
        radioStations: false,
      }),
    ).toEqual(["downloaded", "folders"]);
  });
});

describe("keepHiddenKeys", () => {
  const hidden = (key: string) => key === "radio" || key === "podcasts";

  it("puts hidden keys back near their original position after a reorder", () => {
    expect(
      keepHiddenKeys(
        ["library", "home"],
        ["home", "radio", "library", "podcasts"],
        hidden,
      ),
    ).toEqual(["library", "radio", "home", "podcasts"]);
  });

  it("keeps hidden keys when a visible one is switched off", () => {
    expect(
      keepHiddenKeys(["home"], ["home", "radio", "library"], hidden),
    ).toEqual(["home", "radio"]);
  });

  it("adds nothing that wasn't saved before", () => {
    expect(keepHiddenKeys(["home"], ["home"], hidden)).toEqual(["home"]);
  });
});

describe("visibleRecentPlays", () => {
  const plays = [
    { type: "album" as const },
    { type: "internetRadioStation" as const },
    { type: "favorites" as const },
  ];
  const features = { podcasts: true, internetRadio: true, audiobooks: true };

  it("keeps radio stations while radio is on", () => {
    expect(visibleRecentPlays(plays, features)).toEqual(plays);
  });

  it("drops radio stations while radio is off", () => {
    expect(
      visibleRecentPlays(plays, { ...features, internetRadio: false }),
    ).toEqual([{ type: "album" }, { type: "favorites" }]);
  });
});
