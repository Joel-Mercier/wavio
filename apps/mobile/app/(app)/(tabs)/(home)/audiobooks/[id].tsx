import AudiobookDetailScreen from "@/components/audiobooks/AudiobookDetailScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookDetailRoute() {
  return <AudiobookDetailScreen />;
}

export default withFeatureGate("audiobooks", AudiobookDetailRoute);
