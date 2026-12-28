import Turntable from "lucide-react-native/icons/turntable";
import { Uniwind } from "uniwind";
import { Box } from "@/components/ui/box";
import { useQueueStyleState } from "@/hooks/useQueueStyle";
import useApp from "@/stores/app";

/** Green while the style adds songs, a grey dot while it is on but paused. */
export default function QueueStyleIcon({ size = 24 }: { size?: number }) {
  const [emerald500, white] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-white",
  ]) as string[];
  const enabled = useApp((s) => s.queueStyleEnabled);
  const { active } = useQueueStyleState();
  return (
    <>
      <Turntable size={size} color={active ? emerald500 : white} />
      {enabled && (
        <Box className="absolute left-0 right-0 -bottom-2 flex items-center justify-center">
          <Box
            className={
              active
                ? "bg-emerald-500 rounded-full size-1"
                : "bg-gray-400 rounded-full size-1"
            }
          />
        </Box>
      )}
    </>
  );
}
