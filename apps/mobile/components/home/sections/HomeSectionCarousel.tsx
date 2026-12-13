import { Children, type ReactNode, useCallback, useState } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  useWindowDimensions,
  View,
} from "react-native";
import { ScrollView } from "@/components/ui/scroll-view";
import { useScreenReaderEnabled } from "@/hooks/useScreenReaderEnabled";

// Every home carousel card is w-32 plus mr-6: 8rem + 1.5rem at the app's 14 px
// rem (metro.config.js), in dp.
export const HOME_CARD_PITCH = 133;

// Cards that fill the window, plus one for a partly visible card past the edge.
export function firstScreenCardCount(windowWidth: number): number {
  return Math.ceil(windowWidth / HOME_CARD_PITCH) + 1;
}

interface HomeSectionCarouselProps {
  // Identifies the section; a recycled home row showing another section starts
  // collapsed again.
  sectionKey: string;
  children: ReactNode;
}

// Rows mount with the home list as it scrolls vertically, and only about three
// cards of a row are on screen, so the rest wait for the row's first
// horizontal drag instead of mounting with every row that scrolls by. A spacer
// of their width keeps the scroll range, so a fast first fling is not cut
// short. Any scroll expands too, since switch access, voice access and a mouse
// wheel scroll without a drag. A screen reader reaches cards without scrolling,
// so it gets all.
export default function HomeSectionCarousel({
  sectionKey,
  children,
}: HomeSectionCarouselProps) {
  const { width } = useWindowDimensions();
  const screenReaderEnabled = useScreenReaderEnabled();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  // A recycled row keeps its native scroll offset, which could sit over the spacer.
  const [scrolledAway, setScrolledAway] = useState(false);
  const expand = useCallback(() => setExpandedKey(sectionKey), [sectionKey]);
  const trackOffset = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) =>
      setScrolledAway(event.nativeEvent.contentOffset.x > 0),
    [],
  );

  // toArray in both branches so the cards keep their keys when the row expands.
  const cards = Children.toArray(children);
  const firstCount = firstScreenCardCount(width);
  const collapsed =
    !screenReaderEnabled &&
    !scrolledAway &&
    expandedKey !== sectionKey &&
    cards.length > firstCount;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      onScrollBeginDrag={collapsed ? expand : undefined}
      onScroll={collapsed ? expand : undefined}
      scrollEventThrottle={16}
      onScrollEndDrag={trackOffset}
      onMomentumScrollEnd={trackOffset}
      contentContainerClassName="pl-6 mb-6"
    >
      {collapsed
        ? [
            ...cards.slice(0, firstCount),
            <View
              key="home-carousel-spacer"
              style={{ width: (cards.length - firstCount) * HOME_CARD_PITCH }}
            />,
          ]
        : cards}
    </ScrollView>
  );
}
