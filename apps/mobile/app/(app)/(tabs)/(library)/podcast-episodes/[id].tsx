import { withFeatureGate } from "@/components/FeatureGate";
import ServerPodcastEpisodeScreen from "@/components/podcasts/ServerPodcastEpisodeScreen";

function PodcastEpisodeScreen() {
  return <ServerPodcastEpisodeScreen />;
}

export default withFeatureGate("podcasts", PodcastEpisodeScreen);
