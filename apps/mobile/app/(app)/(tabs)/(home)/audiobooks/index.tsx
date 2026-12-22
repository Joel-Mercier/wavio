import AudiobooksScreen from "@/components/audiobooks/AudiobooksScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobooksRoute() {
  return <AudiobooksScreen />;
}

export default withFeatureGate("audiobooks", AudiobooksRoute);
