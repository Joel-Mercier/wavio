import CarouselCardSkeleton from "@/components/CarouselCardSkeleton";
import { Box } from "@/components/ui/box";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { VStack } from "@/components/ui/vstack";
import { cn } from "@/utils/tailwind";

interface PodcastSeriesListItemSkeletonProps {
  index: number;
  layout?: "vertical" | "horizontal";
}

export default function PodcastSeriesListItemSkeleton({
  index,
  layout = "vertical",
}: PodcastSeriesListItemSkeletonProps) {
  if (layout === "horizontal") {
    return <CarouselCardSkeleton lines={["title", "text"]} />;
  }

  return (
    <VStack
      className={cn("gap-y-2", {
        "mt-6": layout === "vertical" && index === 0,
        "mt-4": layout === "vertical",
        "mx-6": layout === "vertical",
        "flex-row items-center": layout === "vertical",
      })}
    >
      <Box className="bg-primary-600">
        <Skeleton
          className={cn(
            "w-32 h-32 aspect-square rounded-md items-center justify-center",
            { "w-16 h-16": layout === "vertical" },
          )}
          variant="rounded"
          startColor="bg-primary-400"
          speed={4}
        />
      </Box>
      <VStack
        className={cn("w-full", {
          "flex-col ml-4": layout === "vertical",
        })}
      >
        <SkeletonText
          className="text-white h-3 mb-2 w-2/5"
          _lines={1}
          speed={4}
          startColor="bg-primary-400"
        />
        <SkeletonText
          _lines={1}
          className="text-md text-primary-100 h-2 w-1/5"
          speed={4}
          startColor="bg-primary-400"
        />
      </VStack>
    </VStack>
  );
}
