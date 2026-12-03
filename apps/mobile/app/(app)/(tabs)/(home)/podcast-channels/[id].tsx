import { withFeatureGate } from "@/components/FeatureGate";
import ServerPodcastChannelScreen from "@/components/podcasts/ServerPodcastChannelScreen";

function PodcastChannelScreen() {
  return <ServerPodcastChannelScreen />;
}

export default withFeatureGate("podcasts", PodcastChannelScreen);
