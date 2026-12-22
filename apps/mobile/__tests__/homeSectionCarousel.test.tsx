let mockScreenReaderEnabled = false;
jest.mock("@/hooks/useScreenReaderEnabled", () => ({
  useScreenReaderEnabled: () => mockScreenReaderEnabled,
}));

const mockAppState = { windowWidth: 411, isWideLayout: false };
jest.mock("@/stores/app", () => ({
  __esModule: true,
  SIDEBAR_WIDTH: 240,
  default: (selector: (s: typeof mockAppState) => unknown) =>
    selector(mockAppState),
}));

const mockCancelWarmup = jest.fn();
let mockWarmups: Array<{ id: string; expand: () => void }> = [];
jest.mock("@/components/home/sections/carouselWarmup", () => ({
  HomeSectionIdContext: jest.requireActual("react").createContext(null),
  homeScrollActivity: {
    onScrollBeginDrag: jest.fn(),
    onScrollEndDrag: jest.fn(),
    onMomentumScrollBegin: jest.fn(),
    onMomentumScrollEnd: jest.fn(),
  },
  requestCarouselWarmup: (id: string, expand: () => void) => {
    mockWarmups.push({ id, expand });
    return mockCancelWarmup;
  },
}));

import type * as React from "react";
import { ScrollView, Text } from "react-native";
import TestRenderer from "react-test-renderer";
import {
  HomeSectionIdContext,
  homeScrollActivity,
} from "@/components/home/sections/carouselWarmup";
import HomeSectionCarousel, {
  type CardShape,
  firstScreenCardCount,
  HOME_CARD_PITCH,
} from "@/components/home/sections/HomeSectionCarousel";

const cards = (n: number, prefix = "a") =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`).map((id) => (
    <Text key={id}>{id}</Text>
  ));

const carousel = (
  title: string,
  children: React.ReactNode,
  sectionId: string | null = null,
  cardShape?: CardShape,
) => (
  <HomeSectionIdContext value={sectionId}>
    <HomeSectionCarousel fallbackKey={title} cardShape={cardShape}>
      {children}
    </HomeSectionCarousel>
  </HomeSectionIdContext>
);

const renderCarousel = (...args: Parameters<typeof carousel>) => {
  let root!: TestRenderer.ReactTestRenderer;
  TestRenderer.act(() => {
    root = TestRenderer.create(carousel(...args));
  });
  return root;
};

const update = (
  root: TestRenderer.ReactTestRenderer,
  ...args: Parameters<typeof carousel>
) =>
  TestRenderer.act(() => {
    root.update(carousel(...args));
  });

const mockActivity = jest.mocked(homeScrollActivity);

const scrollView = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findByType(ScrollView);

const shownCards = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map((t) => t.props.children);

const placeholders = (root: TestRenderer.ReactTestRenderer) =>
  [scrollView(root).props.children]
    .flat()
    .filter((child) =>
      String(child?.key ?? "").includes("home-carousel-placeholder"),
    );

const scrollEvent = (x: number) => ({
  nativeEvent: { contentOffset: { x, y: 0 } },
});

const dragRow = (root: TestRenderer.ReactTestRenderer) =>
  TestRenderer.act(() => {
    scrollView(root).props.onScrollBeginDrag();
  });

const endScrollAt = (root: TestRenderer.ReactTestRenderer, x: number) =>
  TestRenderer.act(() => {
    scrollView(root).props.onMomentumScrollEnd(scrollEvent(x));
  });

beforeEach(() => {
  mockScreenReaderEnabled = false;
  mockAppState.windowWidth = 411;
  mockAppState.isWideLayout = false;
  mockWarmups = [];
  mockCancelWarmup.mockClear();
  for (const fn of Object.values(mockActivity)) fn.mockClear();
});

describe("firstScreenCardCount", () => {
  test.each([320, 360, 411, 480, 599])(
    "covers every card at least partly visible in a %i dp window",
    (width) => {
      // The row starts at pl-6 (21 dp), so this many cards reach the right edge.
      const visible = Math.ceil((width - 21) / HOME_CARD_PITCH);
      expect(firstScreenCardCount(width, false)).toBeGreaterThan(visible);
    },
  );

  test.each([600, 800, 914, 1280, 1366])(
    "covers every visible card beside the wide-layout sidebar at %i dp",
    (width) => {
      const visible = Math.ceil((width - 240 - 21) / HOME_CARD_PITCH);
      expect(firstScreenCardCount(width, true)).toBeGreaterThan(visible);
    },
  );

  test("the sidebar leaves fewer cards to mount", () => {
    expect(firstScreenCardCount(1280, true)).toBe(9);
    expect(firstScreenCardCount(1280, false)).toBe(11);
  });

  test("is never below a loading row's four skeleton cards", () => {
    expect(firstScreenCardCount(320, false)).toBeGreaterThanOrEqual(4);
    expect(firstScreenCardCount(600, true)).toBeGreaterThanOrEqual(4);
  });
});

describe("HomeSectionCarousel", () => {
  test("mounts only the first screenful of a long row, standing in for the rest", () => {
    const root = renderCarousel("Recently added", cards(12));
    expect(shownCards(root)).toEqual(["a0", "a1", "a2", "a3", "a4"]);
    expect(placeholders(root)).toHaveLength(7);
    expect(placeholders(root)[0].props.className).toContain("rounded-md");
  });

  test("stands in with circles on rows of circular cards", () => {
    const root = renderCarousel("Artists", cards(12), null, "circle");
    expect(placeholders(root)[0].props.className).toContain("rounded-full");
  });

  test("mounts the rest on the row's first drag, keeping the mounted cards", () => {
    const root = renderCarousel("Recently added", cards(12));
    const first = root.root.findAllByType(Text)[0];
    dragRow(root);
    expect(shownCards(root)).toHaveLength(12);
    expect(placeholders(root)).toHaveLength(0);
    expect(root.root.findAllByType(Text)[0]).toBe(first);
    expect(mockActivity.onScrollBeginDrag).toHaveBeenCalledTimes(1);
  });

  test("reports its horizontal scrolling as home scroll activity", () => {
    const root = renderCarousel("Recently added", cards(12));
    dragRow(root);
    TestRenderer.act(() => {
      scrollView(root).props.onScrollBeginDrag();
      scrollView(root).props.onScrollEndDrag(scrollEvent(200));
      scrollView(root).props.onMomentumScrollBegin();
    });
    endScrollAt(root, 400);
    expect(mockActivity.onScrollBeginDrag).toHaveBeenCalledTimes(2);
    expect(mockActivity.onScrollEndDrag).toHaveBeenCalledTimes(1);
    expect(mockActivity.onMomentumScrollBegin).toHaveBeenCalledTimes(1);
    expect(mockActivity.onMomentumScrollEnd).toHaveBeenCalledTimes(1);
  });

  test("mounts the rest when the row scrolls without a drag, as switch access or a mouse wheel does", () => {
    const root = renderCarousel("Recently added", cards(12));
    TestRenderer.act(() => {
      scrollView(root).props.onScroll?.(scrollEvent(0));
    });
    expect(shownCards(root)).toHaveLength(12);
    expect(scrollView(root).props.onScroll).toBeUndefined();
  });

  test("a row moved without a drag stays full when recycled for another section", () => {
    const root = renderCarousel("Recently added", cards(12), "recent");
    TestRenderer.act(() => {
      scrollView(root).props.onScroll?.(scrollEvent(300));
    });
    update(root, "Most played", cards(12, "b"), "frequent");
    expect(shownCards(root)).toHaveLength(12);
  });

  test("a short row needs no stand-ins or expansion", () => {
    const root = renderCarousel("Playlists", cards(3));
    expect(shownCards(root)).toHaveLength(3);
    expect(placeholders(root)).toHaveLength(0);
    expect(scrollView(root).props.onScroll).toBeUndefined();
    expect(mockWarmups).toHaveLength(0);
  });

  test("a recycled row showing another section starts collapsed again", () => {
    const root = renderCarousel("Recently added", cards(12), "recent");
    dragRow(root);
    endScrollAt(root, 0);
    update(root, "Most played", cards(12, "b"), "frequent");
    expect(shownCards(root)).toHaveLength(5);
  });

  test("sections are told apart by their id, not their title", () => {
    const root = renderCarousel("", cards(12), "artistAlbums:1");
    dragRow(root);
    endScrollAt(root, 0);
    update(root, "", cards(12, "b"), "artistAlbums:2");
    expect(shownCards(root)).toHaveLength(5);
  });

  test("a section stays expanded when its title changes", () => {
    const root = renderCarousel("", cards(12), "becauseYouListened");
    dragRow(root);
    endScrollAt(root, 0);
    update(root, "Because you listened to X", cards(12), "becauseYouListened");
    expect(shownCards(root)).toHaveLength(12);
  });

  test("a recycled row left scrolled sideways shows the next section in full", () => {
    const root = renderCarousel("Recently added", cards(12), "recent");
    dragRow(root);
    endScrollAt(root, 800);
    update(root, "Most played", cards(12, "b"), "frequent");
    expect(shownCards(root)).toHaveLength(12);
  });

  test("mounts every card for a screen reader, which moves focus without touching", () => {
    mockScreenReaderEnabled = true;
    const root = renderCarousel("Recently added", cards(12));
    expect(shownCards(root)).toHaveLength(12);
  });

  test("follows the row width beside the wide-layout sidebar", () => {
    mockAppState.windowWidth = 1280;
    mockAppState.isWideLayout = true;
    const root = renderCarousel("Recently added", cards(12));
    expect(shownCards(root)).toHaveLength(9);
    expect(placeholders(root)).toHaveLength(3);
  });

  describe("warm-up", () => {
    test("a collapsed row asks for it under its section id", () => {
      renderCarousel("Recently added", cards(12), "recent");
      expect(mockWarmups.map((w) => w.id)).toEqual(["recent"]);
    });

    test("mounts the rest of the row when it runs, and withdraws the request", () => {
      const root = renderCarousel("Recently added", cards(12), "recent");
      TestRenderer.act(() => mockWarmups[0].expand());
      expect(shownCards(root)).toHaveLength(12);
      expect(mockCancelWarmup).toHaveBeenCalledTimes(1);
    });

    test("a row that is already full never asks again", () => {
      const root = renderCarousel("Recently added", cards(12), "recent");
      dragRow(root);
      expect(mockWarmups).toHaveLength(1);
      expect(mockCancelWarmup).toHaveBeenCalledTimes(1);
    });
  });
});
