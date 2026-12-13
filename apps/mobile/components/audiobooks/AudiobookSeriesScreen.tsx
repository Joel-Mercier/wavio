import { LegendList } from "@legendapp/list/react-native";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import AudiobookCard from "@/components/audiobooks/AudiobookCard";
import AudiobookFavoriteToggle from "@/components/audiobooks/AudiobookFavoriteToggle";
import AudiobookScreenHeader from "@/components/audiobooks/AudiobookScreenHeader";
import EmptyDisplay from "@/components/EmptyDisplay";
import ErrorDisplay from "@/components/ErrorDisplay";
import RichText from "@/components/RichText";
import TabHeaderGradient from "@/components/TabHeaderGradient";
import { Box } from "@/components/ui/box";
import { Spinner } from "@/components/ui/spinner";
import {
  useAudiobookSeries,
  useBookProgress,
} from "@/hooks/audiobooks/useAudiobooks";
import { useScreenBottomPadding } from "@/hooks/useScreenBottomPadding";
import type { SeriesDetail } from "@/services/audiobooks/types";

type SeriesBook = SeriesDetail["books"][number];

export default function AudiobookSeriesScreen() {
  const { t } = useTranslation();
  const screenBottomPadding = useScreenBottomPadding();
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const series = useAudiobookSeries(params.id);
  const progressOf = useBookProgress();
  const name = series.data?.name ?? params.name ?? "";
  const items = series.data?.books ?? [];

  return (
    <Box className="h-full">
      <TabHeaderGradient />
      <AudiobookScreenHeader
        title={name}
        right={
          <AudiobookFavoriteToggle
            favorite={{
              kind: "series",
              id: params.id,
              name,
              coverItemId: items[0]?.id,
            }}
          />
        }
      />
      {series.error ? (
        <ErrorDisplay error={series.error} />
      ) : series.isLoading ? (
        <Spinner className="mt-10" />
      ) : (
        <LegendList
          recycleItems
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }: { item: SeriesBook }) => {
            const { sequence } = item;
            return (
              <AudiobookCard
                itemId={item.id}
                title={
                  sequence
                    ? t("app.audiobooks.bookSequence", {
                        sequence,
                        title: item.title,
                      })
                    : item.title
                }
                subtitle={item.author}
                progress={progressOf(item)}
                layout="vertical"
              />
            );
          }}
          ListHeaderComponent={
            series.data?.description ? (
              <RichText
                className="text-md text-primary-50"
                containerClassName="px-6 mb-4"
                collapsedLines={3}
              >
                {series.data.description}
              </RichText>
            ) : null
          }
          ListEmptyComponent={<EmptyDisplay />}
          contentContainerStyle={{ paddingBottom: screenBottomPadding }}
          showsVerticalScrollIndicator={false}
        />
      )}
    </Box>
  );
}
