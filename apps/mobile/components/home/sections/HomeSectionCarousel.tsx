import {
  Children,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  View,
} from "react-native";
import {
  HomeSectionIdContext,
  homeScrollActivity,
  requestCarouselWarmup,
} from "@/components/home/sections/carouselWarmup";
import { ScrollView } from "@/components/ui/scroll-view";
import { useScreenReaderEnabled } from "@/hooks/useScreenReaderEnabled";
import useApp, { SIDEBAR_WIDTH } from "@/stores/app";

// w-32 + mr-6 at the app's 14 px rem (metro.config.js), in dp.
export const HOME_CARD_PITCH = 133;

export function firstScreenCardCount(
  windowWidth: number,
  isWideLayout: boolean,
): number {
  const rowWidth = windowWidth - (isWideLayout ? SIDEBAR_WIDTH : 0);
  return Math.ceil(rowWidth / HOME_CARD_PITCH) + 1;
}

export type CardShape = "square" | "circle";

const placeholders = (count: number, shape: CardShape) =>
  Array.from({ length: count }, (_, i) => (
    <View
      // biome-ignore lint/suspicious/noArrayIndexKey: stand-ins have no identity
      key={`home-carousel-placeholder-${i}`}
      className={
        shape === "circle"
          ? "w-32 h-32 mr-6 rounded-full bg-primary-600"
          : "w-32 h-32 mr-6 rounded-md bg-primary-600"
      }
    />
  ));

const isScrolledAway = (event: NativeSyntheticEvent<NativeScrollEvent>) =>
  event.nativeEvent.contentOffset.x > 0;

interface HomeSectionCarouselProps {
  fallbackKey: string;
  cardShape?: CardShape;
  children: ReactNode;
}

export default function HomeSectionCarousel({
  fallbackKey,
  cardShape = "square",
  children,
}: HomeSectionCarouselProps) {
  const sectionKey = useContext(HomeSectionIdContext) ?? fallbackKey;
  const windowWidth = useApp((s) => s.windowWidth);
  const isWideLayout = useApp((s) => s.isWideLayout);
  const screenReaderEnabled = useScreenReaderEnabled();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  // A recycled row keeps its native scroll offset, which could sit over the
  // stand-ins.
  const [scrolledAway, setScrolledAway] = useState(false);
  const expand = useCallback(() => setExpandedKey(sectionKey), [sectionKey]);
  const onDragStart = useCallback(() => {
    homeScrollActivity.onScrollBeginDrag();
    setExpandedKey(sectionKey);
  }, [sectionKey]);
  const expandOnScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (isScrolledAway(event)) setScrolledAway(true);
      setExpandedKey(sectionKey);
    },
    [sectionKey],
  );
  const onDragEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      homeScrollActivity.onScrollEndDrag();
      setScrolledAway(isScrolledAway(event));
    },
    [],
  );
  const onMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      homeScrollActivity.onMomentumScrollEnd();
      setScrolledAway(isScrolledAway(event));
    },
    [],
  );

  // toArray in both branches so the cards keep their keys when the row expands.
  const cards = Children.toArray(children);
  const firstCount = firstScreenCardCount(windowWidth, isWideLayout);
  const collapsed =
    !screenReaderEnabled &&
    !scrolledAway &&
    expandedKey !== sectionKey &&
    cards.length > firstCount;

  useEffect(() => {
    if (!collapsed) return;
    return requestCarouselWarmup(sectionKey, expand);
  }, [collapsed, sectionKey, expand]);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      onScrollBeginDrag={
        collapsed ? onDragStart : homeScrollActivity.onScrollBeginDrag
      }
      onScroll={collapsed ? expandOnScroll : undefined}
      scrollEventThrottle={16}
      onScrollEndDrag={onDragEnd}
      onMomentumScrollBegin={homeScrollActivity.onMomentumScrollBegin}
      onMomentumScrollEnd={onMomentumEnd}
      contentContainerClassName="pl-6 mb-6"
    >
      {collapsed
        ? [
            ...cards.slice(0, firstCount),
            ...placeholders(cards.length - firstCount, cardShape),
          ]
        : cards}
    </ScrollView>
  );
}
