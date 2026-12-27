const mockParams: { downloaded?: string } = {};
let mockOnline = true;
let mockShuffle = false;
let mockStarred: object[] = [];
const mockCapabilities = { songListSorting: true, songAlbumArtist: true };
const mockInfiniteSongs = jest.fn();
const mockStarredData = () => ({ starred2: { song: mockStarred } });
const mockPlayTracks = jest.fn((..._args: unknown[]) => true);

jest.mock("@/config/storage", () => {
  const { createJSONStorage } = jest.requireActual("zustand/middleware");
  const make = () => ({
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  });
  return {
    createThrottledScopedJSONStorage: () => createJSONStorage(make),
  };
});
jest.mock("@/stores/auth", () => ({ currentAuthScope: () => "scope" }));
jest.mock("@/stores/app", () => {
  const { create } = jest.requireActual("zustand");
  return {
    __esModule: true,
    default: create((set: (state: object) => void) => ({
      allTracksSort: "defaultAsc",
      setAllTracksSort: (allTracksSort: string) => set({ allTracksSort }),
    })),
  };
});
jest.mock("@/stores/queue", () => {
  const { create } = jest.requireActual("zustand");
  return {
    __esModule: true,
    MAX_QUEUE_TRACKS: 3,
    default: create(() => ({ source: null })),
  };
});
jest.mock("@/stores/hiddenTracks", () => ({ everyTrackHidden: () => false }));
jest.mock("@/stores/musicFolders", () => ({
  useCurrentMusicFolderIds: () => undefined,
}));
jest.mock("@/services/offline", () => ({
  offlineDownloadService: {},
  librarySyncService: {},
}));
jest.mock("@/services/offline/downloadDestination", () => ({
  downloadedFileIsOnPrimaryVolume: () => true,
}));
jest.mock("@/services/player", () => ({
  playTracks: (...args: unknown[]) => mockPlayTracks(...args),
  togglePlayPause: () => {},
}));
jest.mock("@/services/shuffleLibrary", () => ({
  orderedLibraryWindow: async () => [{ id: "server", title: "Server" }],
  randomLibraryWindow: async () => [{ id: "server", title: "Server" }],
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (child: object) => child,
}));
jest.mock("@/utils/log", () => ({ logError: () => {} }));
jest.mock("@/utils/navigation", () => ({ goBackOrHome: () => {} }));
jest.mock("@/hooks/offline", () => ({
  useHasPlayableTracks: () => true,
  useOfflineTracks: jest.requireActual("@/hooks/offline/useOfflineTracks")
    .useOfflineTracks,
}));
jest.mock("@/hooks/backend/useLists", () => ({
  useInfiniteSongs: (...args: unknown[]) => mockInfiniteSongs(...args),
  useStarred2: () => ({ data: mockStarredData() }),
}));
jest.mock("@/hooks/player", () => ({
  useIsPlaying: () => false,
  usePlayingTrack: () => null,
}));
jest.mock("@/hooks/useCapabilities", () => ({
  useCapabilities: () => mockCapabilities,
}));
jest.mock("@/hooks/useIsOnline", () => ({ useIsOnline: () => mockOnline }));
jest.mock("@/hooks/useScreenBottomPadding", () => ({
  useScreenBottomPadding: () => 0,
}));
jest.mock("@/hooks/useSettingsToast", () => ({
  useSettingsToast: () => ({ showErrorToast: () => {} }),
}));
jest.mock("@/hooks/useSourceShuffle", () => ({
  useSourceShuffle: () => ({ active: mockShuffle, toggle: () => {} }),
}));
jest.mock("@/hooks/useTrackListPress", () => ({
  useTrackListPress: () => () => {},
}));
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({}),
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: (names: string[]) => names.map(() => "#fff") },
}));
jest.mock("@legendapp/list/reanimated", () => ({
  AnimatedLegendList: ({
    ListHeaderComponent,
  }: {
    ListHeaderComponent: unknown;
  }) => ListHeaderComponent,
}));
jest.mock("@/components/FastScroller", () => {
  const fastScroll = {
    getList: () => ({ scrollToOffset: mockScrollToOffset }),
    listProps: {},
  };
  return {
    __esModule: true,
    default: () => null,
    useFastScroll: () => fastScroll,
  };
});
const mockScrollToOffset = jest.fn();
jest.mock("lucide-react-native/icons/arrow-down", () => () => null);
jest.mock("lucide-react-native/icons/arrow-left", () => () => null);
jest.mock("lucide-react-native/icons/arrow-up", () => () => null);
jest.mock("lucide-react-native/icons/search", () => () => null);
jest.mock("lucide-react-native/icons/x", () => () => null);
jest.mock("@/components/EmptyDisplay", () => () => null);
jest.mock("@/components/ErrorDisplay", () => () => null);
jest.mock("@/components/FadeOutScaleDown", () => () => null);
jest.mock("@/components/PlayPauseButton", () => () => null);
jest.mock("@/components/ShuffleToggle", () => () => null);
jest.mock("@/components/SortOptionsSheet", () => ({
  __esModule: true,
  default: () => null,
  useSortFieldLabel: () => (field: string) => field,
}));
jest.mock("@/components/tracks/TrackListItem", () => () => null);
jest.mock("@/components/tracks/TrackListItemSkeleton", () => () => null);
jest.mock("@/components/ui/box", () => ({
  Box: require("react-native").View,
}));
jest.mock("@/components/ui/heading", () => ({
  Heading: require("react-native").Text,
}));
jest.mock("@/components/ui/hstack", () => ({
  HStack: require("react-native").View,
}));
jest.mock("@/components/ui/vstack", () => ({
  VStack: require("react-native").View,
}));
jest.mock("@/components/ui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return {
    Input: View,
    InputField: TextInput,
    InputIcon: () => null,
    InputSlot: View,
  };
});

import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { TextInput } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import AllTracksScreen from "@/components/library/AllTracksScreen";
import PlayPauseButton from "@/components/PlayPauseButton";
import SortOptionsSheet from "@/components/SortOptionsSheet";
import type { Child } from "@/services/openSubsonic/types";
import useOffline, { type OfflineTrack } from "@/stores/offline";

const offlineTrack = (
  id: string,
  title: string,
  artist: string,
): OfflineTrack => ({
  id,
  title,
  artist,
  duration: 1,
  path: `/doc/${id}.mp3`,
  size: 1,
  downloadedAt: "2026-01-01T00:00:00.000Z",
});

let renderer: TestRenderer.ReactTestRenderer;
const render = () =>
  act(() => {
    renderer = TestRenderer.create(<AllTracksScreen />);
  });
const listProps = () =>
  renderer.root.findByType(AnimatedLegendList as unknown as React.ElementType)
    .props as { data: Child[]; onEndReached: () => void };
const listedIds = () => listProps().data.map((track) => track.id);
const sheet = () => renderer.root.findByType(SortOptionsSheet).props;
const fetchNextPage = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockParams.downloaded = "1";
  mockOnline = true;
  mockShuffle = false;
  mockStarred = [];
  mockCapabilities.songListSorting = true;
  mockInfiniteSongs.mockReturnValue({
    data: {
      pages: [{ songs: { song: [{ id: "server", title: "Server" }] } }],
    },
    isLoading: false,
    error: null,
    fetchNextPage,
    hasNextPage: true,
    isFetchingNextPage: false,
  });
  useOffline.setState({
    downloadedTracks: {
      b: offlineTrack("b", "Beta", "Abba"),
      a: offlineTrack("a", "Alpha", "Zappa"),
    },
    downloadQueue: [],
  });
});

afterEach(() => {
  act(() => renderer.unmount());
  jest.useRealTimers();
});

describe("Downloaded tracks view", () => {
  it("lists only downloads while online, without asking the server", () => {
    render();
    expect(listedIds()).toEqual(["a", "b"]);
    expect(mockInfiniteSongs).toHaveBeenLastCalledWith(expect.anything(), {
      enabled: false,
    });
    listProps().onEndReached();
    expect(fetchNextPage).not.toHaveBeenCalled();
  });

  it("searches only the downloads", () => {
    render();
    act(() => {
      renderer.root.findByType(TextInput).props.onChangeText("alph");
    });
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(listedIds()).toEqual(["a"]);
  });

  it("plays the downloads under the source Android Auto uses", async () => {
    render();
    await act(async () => {
      await renderer.root.findByType(PlayPauseButton).props.onPress();
    });
    const [tracks, , options] = mockPlayTracks.mock.calls[0] as [
      Child[],
      number,
      { source: object },
    ];
    expect(tracks.map((track) => track.id)).toEqual(["a", "b"]);
    expect(options.source).toMatchObject({
      type: "allTracks",
      id: "downloads",
    });
  });

  it("shuffles from every download, not one stretch of the list", async () => {
    mockShuffle = true;
    const ids = Array.from({ length: 40 }, (_, i) =>
      String(i).padStart(2, "0"),
    );
    useOffline.setState({
      downloadedTracks: Object.fromEntries(
        ids.map((id) => [id, offlineTrack(id, id, "Abba")]),
      ),
    });
    render();
    const drawn: string[][] = [];
    for (let i = 0; i < 20; i++) {
      await act(async () => {
        await renderer.root.findByType(PlayPauseButton).props.onPress();
      });
      const [tracks] = mockPlayTracks.mock.calls[i] as [Child[]];
      drawn.push(tracks.map((track) => track.id));
    }
    for (const draw of drawn) {
      expect(draw).toHaveLength(3);
      expect(draw).toEqual([...draw].sort());
    }
    expect(drawn.some((draw) => Number(draw[2]) - Number(draw[0]) > 2)).toBe(
      true,
    );
  });

  it("shows favorites on the downloads", () => {
    mockStarred = [{ id: "a", title: "Alpha", starred: "2026-01-02" }];
    render();
    expect(listProps().data.map((track) => track.starred)).toEqual([
      "2026-01-02",
      undefined,
    ]);
  });

  it("sorts, and returns to the top, where the backend can't sort", () => {
    mockCapabilities.songListSorting = false;
    render();
    expect(sheet().fields).toContain("artist");
    mockScrollToOffset.mockClear();
    act(() => sheet().onSelect("artistAsc"));
    expect(listedIds()).toEqual(["b", "a"]);
    expect(mockScrollToOffset).toHaveBeenCalledTimes(1);
    act(() => sheet().onSelect("defaultAsc"));
  });

  it("holds finished downloads until the queue drains", () => {
    act(() => {
      useOffline.getState().addManyToDownloadQueue([
        { id: "c", isDir: false, title: "Gamma" },
        { id: "d", isDir: false, title: "Delta" },
      ]);
    });
    render();
    act(() => {
      useOffline
        .getState()
        .completeDownloads([offlineTrack("c", "Gamma", "Muse")]);
    });
    expect(listedIds()).toEqual(["a", "b"]);
    act(() => {
      useOffline
        .getState()
        .completeDownloads([offlineTrack("d", "Delta", "Muse")]);
    });
    expect(listedIds()).toEqual(["a", "b", "d", "c"]);
  });

  it("shows an empty list once the last download is removed", () => {
    render();
    act(() => {
      useOffline.setState({ downloadedTracks: {} });
    });
    expect(listedIds()).toEqual([]);
  });
});

describe("All tracks", () => {
  beforeEach(() => {
    mockParams.downloaded = undefined;
  });

  it("still browses the server while online", () => {
    render();
    expect(listedIds()).toEqual(["server"]);
    listProps().onEndReached();
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("falls back to downloads offline", () => {
    mockOnline = false;
    render();
    expect(listedIds()).toEqual(["a", "b"]);
  });

  it("keeps the sort hidden offline where the backend can't sort", () => {
    mockOnline = false;
    mockCapabilities.songListSorting = false;
    render();
    expect(sheet().fields).toEqual([]);
  });
});
