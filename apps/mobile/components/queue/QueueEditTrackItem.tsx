import AudioLines from "lucide-react-native/icons/audio-lines";
import CircleMinus from "lucide-react-native/icons/circle-minus";
import GripVertical from "lucide-react-native/icons/grip-vertical";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import MixedInBadge from "@/components/queue/MixedInBadge";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Image } from "@/components/ui/image";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import type { QueueTrack } from "@/stores/queue";
import { cn } from "@/utils/tailwind";

interface QueueEditTrackItemProps {
  item: QueueTrack;
  isActive: boolean;
  isPlaying: boolean;
  onRemovePress: () => void;
  pinned?: boolean;
}

export default function QueueEditTrackItem({
  item,
  isActive,
  isPlaying,
  onRemovePress,
  pinned = false,
}: QueueEditTrackItemProps) {
  const [gray400, white] = Uniwind.getCSSVariable([
    "--color-gray-400",
    "--color-white",
  ]) as string[];
  return (
    <Box
      className={cn("flex-row items-center justify-between py-2", {
        "bg-primary-600": isActive,
      })}
      style={{ height: 70 }}
    >
      <HStack className="items-center flex-1 mr-2">
        {pinned ? (
          <Box className="mr-4 w-6" />
        ) : (
          <FadeOutScaleDown className="mr-4" onPress={onRemovePress}>
            <CircleMinus size={24} color={gray400} />
          </FadeOutScaleDown>
        )}
        {item.artwork ? (
          <Image
            source={{ uri: item.artwork }}
            className="w-14 h-14 rounded-md aspect-square"
            alt="Track cover"
          />
        ) : (
          <Box className="w-14 h-14 aspect-square rounded-md bg-primary-600 items-center justify-center">
            <AudioLines size={20} color={white} />
          </Box>
        )}
        <VStack className="ml-4 flex-1">
          <Heading
            className={cn("text-lg font-normal", {
              "text-emerald-500": isPlaying,
              "text-white": !isPlaying,
            })}
            numberOfLines={1}
          >
            {item.title}
          </Heading>
          <HStack className="items-center">
            {item.mixedIn && <MixedInBadge accessible className="mr-2" />}
            <Text className="text-primary-100 text-sm" numberOfLines={1}>
              {item.artist}
            </Text>
          </HStack>
        </VStack>
      </HStack>
      {pinned ? (
        <Box className="w-[18px]" />
      ) : (
        <GripVertical size={18} color={gray400} />
      )}
    </Box>
  );
}
