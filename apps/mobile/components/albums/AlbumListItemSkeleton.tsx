import CarouselCardSkeleton from "@/components/CarouselCardSkeleton";
import { Box } from "@/components/ui/box";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { VStack } from "@/components/ui/vstack";
import { cn } from "@/utils/tailwind";

interface AlbumListItemSkeletonProps {
  index: number;
  layout?: "vertical" | "horizontal" | "grid";
}

export default function AlbumListItemSkeleton({
  index,
  layout = "vertical",
}: AlbumListItemSkeletonProps) {
  if (layout === "horizontal") {
    return <CarouselCardSkeleton lines={["text", "title", "text"]} />;
  }

  return (
    <VStack
      className={cn("gap-y-2", {
        "mt-6": layout === "vertical" && index === 0,
        "mt-4": layout === "vertical",
        "mx-6": layout === "vertical",
        "flex-row items-center": layout === "vertical",
        "mb-4 px-2": layout === "grid",
      })}
    >
      <Box
        className={cn("bg-primary-600 rounded-md aspect-square", {
          "w-full": layout === "grid",
          "w-32 h-32": layout !== "grid",
        })}
      >
        <Skeleton
          className="aspect-square rounded-md items-center justify-center"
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
