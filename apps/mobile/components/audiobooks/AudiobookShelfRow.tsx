import type { ReactNode } from "react";
import AudiobookAuthorCard from "@/components/audiobooks/AudiobookAuthorCard";
import AudiobookCard from "@/components/audiobooks/AudiobookCard";
import AudiobookSeriesCard from "@/components/audiobooks/AudiobookSeriesCard";
import PodcastSeriesListItemSkeleton from "@/components/podcasts/PodcastSeriesListItemSkeleton";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { ScrollView } from "@/components/ui/scroll-view";
import type { ProgressOf } from "@/hooks/audiobooks/useAudiobooks";
import type {
  AuthorSummary,
  BookSummary,
  SeriesSummary,
} from "@/services/audiobooks/types";
import { loadingData } from "@/utils/loadingData";

export type ShelfEntities =
  | { type: "book"; entities: BookSummary[] }
  | { type: "series"; entities: SeriesSummary[] }
  | { type: "authors"; entities: AuthorSummary[] };

interface AudiobookShelfRowProps {
  title: ReactNode;
  shelf?: ShelfEntities;
  isLoading?: boolean;
  progressOf: ProgressOf;
  skeletonKey?: string;
}

export default function AudiobookShelfRow({
  title,
  shelf,
  isLoading,
  progressOf,
  skeletonKey = "abs-shelf",
}: AudiobookShelfRowProps) {
  if (!isLoading && (!shelf || shelf.entities.length === 0)) return null;
  return (
    <>
      <Box className="px-6 mt-4 mb-4">
        <Heading size="xl" className="text-white">
          {title}
        </Heading>
      </Box>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="mb-6 pl-6"
      >
        {isLoading || !shelf
          ? loadingData(4).map((placeholder, index) => (
              <PodcastSeriesListItemSkeleton
                key={`${skeletonKey}-${placeholder.id}`}
                index={index}
                layout="horizontal"
              />
            ))
          : shelf.type === "book"
            ? shelf.entities.map((book) => (
                <AudiobookCard
                  key={book.id}
                  itemId={book.id}
                  title={book.title}
                  subtitle={book.author}
                  progress={progressOf(book)}
                />
              ))
            : shelf.type === "series"
              ? shelf.entities.map((series) => (
                  <AudiobookSeriesCard
                    key={series.id}
                    seriesId={series.id}
                    name={series.name}
                    coverItemId={series.coverBookId}
                    bookCount={series.bookCount}
                  />
                ))
              : shelf.entities.map((author) => (
                  <AudiobookAuthorCard
                    key={author.id}
                    authorId={author.id}
                    name={author.name}
                    hasImage={author.hasImage}
                    bookCount={author.bookCount}
                  />
                ))}
      </ScrollView>
    </>
  );
}
