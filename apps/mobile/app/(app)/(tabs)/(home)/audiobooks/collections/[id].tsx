import AudiobookCollectionScreen from "@/components/audiobooks/AudiobookCollectionScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookCollectionRoute() {
  return <AudiobookCollectionScreen />;
}

export default withFeatureGate("audiobooks", AudiobookCollectionRoute);
