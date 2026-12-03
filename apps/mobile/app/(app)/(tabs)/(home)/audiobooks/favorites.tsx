import AudiobookFavoritesScreen from "@/components/audiobooks/AudiobookFavoritesScreen";
import { withFeatureGate } from "@/components/FeatureGate";

function AudiobookFavoritesRoute() {
  return <AudiobookFavoritesScreen />;
}

export default withFeatureGate("audiobooks", AudiobookFavoritesRoute);
