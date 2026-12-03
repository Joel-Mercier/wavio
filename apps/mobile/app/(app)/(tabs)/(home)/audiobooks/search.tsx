import AudiobookSearchScreen from "@/components/audiobooks/AudiobookSearchScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookSearchRoute() {
  return <AudiobookSearchScreen />;
}

export default withFeatureGate("audiobooks", AudiobookSearchRoute);
