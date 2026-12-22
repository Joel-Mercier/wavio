import AudiobookshelfSettingsScreen from "@/components/audiobooks/AudiobookshelfSettingsScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookshelfSettings() {
  return <AudiobookshelfSettingsScreen />;
}

export default withFeatureGate("audiobooks", AudiobookshelfSettings);
