import AudiobookSeriesScreen from "@/components/audiobooks/AudiobookSeriesScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookSeriesRoute() {
  return <AudiobookSeriesScreen />;
}

export default withFeatureGate("audiobooks", AudiobookSeriesRoute);
