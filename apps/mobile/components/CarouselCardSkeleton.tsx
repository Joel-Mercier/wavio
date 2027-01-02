import { View } from "react-native";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { Skeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { cn } from "@/utils/tailwind";

type CardLine = "title" | "text" | "caption";

interface CarouselCardSkeletonProps {
  lines: CardLine[];
  coverShape?: "square" | "circle";
  spacedLines?: boolean;
}

// A blank line in the card's own text style sets the height, so the row keeps
// its size when the real cards replace it, at any system font size.
function SkeletonLine({ line }: { line: CardLine }) {
  return (
    <View className="justify-center">
      {line === "title" ? (
        <Heading size="sm" numberOfLines={1}>
          {" "}
        </Heading>
      ) : (
        <Text
          numberOfLines={1}
          className={line === "caption" ? "text-sm" : "text-md"}
        >
          {" "}
        </Text>
      )}
      <Skeleton
        className={cn(
          "absolute rounded-sm",
          line === "title" ? "h-3 w-3/5" : "h-2 w-2/5",
        )}
        speed={4}
        startColor="bg-primary-400"
      />
    </View>
  );
}

export default function CarouselCardSkeleton({
  lines,
  coverShape = "square",
  spacedLines = false,
}: CarouselCardSkeletonProps) {
  const rounding = coverShape === "circle" ? "rounded-full" : "rounded-md";
  return (
    <VStack aria-hidden className="w-32 mr-6 gap-y-2">
      <Box className={cn("w-32 h-32 bg-primary-600", rounding)}>
        <Skeleton className={rounding} speed={4} startColor="bg-primary-400" />
      </Box>
      <VStack className={cn({ "gap-y-2": spacedLines })}>
        {lines.map((line, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed list of lines
          <SkeletonLine key={`${line}-${index}`} line={line} />
        ))}
      </VStack>
    </VStack>
  );
}
