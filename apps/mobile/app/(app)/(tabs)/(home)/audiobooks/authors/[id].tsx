import AudiobookAuthorScreen from "@/components/audiobooks/AudiobookAuthorScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookAuthorRoute() {
  return <AudiobookAuthorScreen />;
}

export default withFeatureGate("audiobooks", AudiobookAuthorRoute);
