import AudiobookLibraryScreen from "@/components/audiobooks/AudiobookLibraryScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookLibraryRoute() {
  return <AudiobookLibraryScreen />;
}

export default withFeatureGate("audiobooks", AudiobookLibraryRoute);
