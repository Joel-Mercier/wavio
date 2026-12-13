let mockScreenReaderEnabled = false;
jest.mock("@/hooks/useScreenReaderEnabled", () => ({
  useScreenReaderEnabled: () => mockScreenReaderEnabled,
}));

import type * as React from "react";
import { ScrollView, Text, useWindowDimensions } from "react-native";
import TestRenderer from "react-test-renderer";
import HomeSectionCarousel, {
  firstScreenCardCount,
  HOME_CARD_PITCH,
} from "@/components/home/sections/HomeSectionCarousel";

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    width: 411,
    height: 914,
    scale: 2.625,
    fontScale: 1,
  })),
}));

const cards = (n: number, prefix = "a") =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`).map((id) => (
    <Text key={id}>{id}</Text>
  ));

const renderCarousel = (sectionKey: string, children: React.ReactNode) => {
  let root!: TestRenderer.ReactTestRenderer;
  TestRenderer.act(() => {
    root = TestRenderer.create(
      <HomeSectionCarousel sectionKey={sectionKey}>
        {children}
      </HomeSectionCarousel>,
    );
  });
  return root;
};

const shownCards = (root: TestRenderer.ReactTestRenderer) =>
  root.root.findAllByType(Text).map((t) => t.props.children);

const dragRow = (root: TestRenderer.ReactTestRenderer) =>
  TestRenderer.act(() => {
    root.root.findByType(ScrollView).props.onScrollBeginDrag?.();
  });

const endScrollAt = (root: TestRenderer.ReactTestRenderer, x: number) =>
  TestRenderer.act(() => {
    root.root.findByType(ScrollView).props.onMomentumScrollEnd({
      nativeEvent: { contentOffset: { x, y: 0 } },
    });
  });

const spacerWidth = (root: TestRenderer.ReactTestRenderer) => {
  const content = root.root.findByType(ScrollView).props.children;
  const last = Array.isArray(content) ? content[content.length - 1] : null;
  return last?.key?.includes("home-carousel-spacer")
    ? last.props.style.width
    : 0;
};

beforeEach(() => {
  mockScreenReaderEnabled = false;
});

describe("firstScreenCardCount", () => {
  test.each([320, 360, 411, 480, 600, 800, 1280])(
    "covers every card at least partly visible in a %i dp window",
    (width) => {
      // The row starts at pl-6 (21 dp), so this many cards reach the right edge.
      const visible = Math.ceil((width - 21) / HOME_CARD_PITCH);
      expect(firstScreenCardCount(width)).toBeGreaterThan(visible);
    },
  );
});

describe("HomeSectionCarousel", () => {
  test("mounts only the first screenful of a long row, keeping its scroll width", () => {
    const root = renderCarousel("Recently added", cards(12));
    expect(shownCards(root)).toEqual(["a0", "a1", "a2", "a3", "a4"]);
    expect(spacerWidth(root)).toBe(7 * HOME_CARD_PITCH);
  });

  test("mounts the rest on the row's first drag, keeping the mounted cards", () => {
    const root = renderCarousel("Recently added", cards(12));
    const first = root.root.findAllByType(Text)[0];
    dragRow(root);
    expect(shownCards(root)).toHaveLength(12);
    expect(spacerWidth(root)).toBe(0);
    expect(root.root.findAllByType(Text)[0]).toBe(first);
    expect(
      root.root.findByType(ScrollView).props.onScrollBeginDrag,
    ).toBeUndefined();
  });

  test("mounts the rest when the row scrolls without a drag, as switch access or a mouse wheel does", () => {
    const root = renderCarousel("Recently added", cards(12));
    TestRenderer.act(() => {
      root.root.findByType(ScrollView).props.onScroll?.();
    });
    expect(shownCards(root)).toHaveLength(12);
    expect(root.root.findByType(ScrollView).props.onScroll).toBeUndefined();
  });

  test("a short row needs no drag handler", () => {
    const root = renderCarousel("Playlists", cards(3));
    expect(shownCards(root)).toHaveLength(3);
    expect(spacerWidth(root)).toBe(0);
    expect(
      root.root.findByType(ScrollView).props.onScrollBeginDrag,
    ).toBeUndefined();
    expect(root.root.findByType(ScrollView).props.onScroll).toBeUndefined();
  });

  test("a recycled row showing another section starts collapsed again", () => {
    const root = renderCarousel("Recently added", cards(12));
    dragRow(root);
    endScrollAt(root, 0);
    TestRenderer.act(() => {
      root.update(
        <HomeSectionCarousel sectionKey="Most played">
          {cards(12, "b")}
        </HomeSectionCarousel>,
      );
    });
    expect(shownCards(root)).toHaveLength(5);
  });

  test("a recycled row left scrolled sideways shows the next section in full", () => {
    const root = renderCarousel("Recently added", cards(12));
    dragRow(root);
    endScrollAt(root, 800);
    TestRenderer.act(() => {
      root.update(
        <HomeSectionCarousel sectionKey="Most played">
          {cards(12, "b")}
        </HomeSectionCarousel>,
      );
    });
    expect(shownCards(root)).toHaveLength(12);
  });

  test("mounts every card for a screen reader, which moves focus without touching", () => {
    mockScreenReaderEnabled = true;
    const root = renderCarousel("Recently added", cards(12));
    expect(shownCards(root)).toHaveLength(12);
  });

  test("follows the window width", () => {
    jest.mocked(useWindowDimensions).mockReturnValueOnce({
      width: 1280,
      height: 800,
      scale: 2,
      fontScale: 1,
    });
    const root = renderCarousel("Recently added", cards(12));
    expect(shownCards(root)).toHaveLength(firstScreenCardCount(1280));
  });
});
