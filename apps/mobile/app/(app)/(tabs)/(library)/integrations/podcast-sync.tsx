import { withFeatureGate } from "@/components/FeatureGate";
import GpodderSyncSettingsScreen from "@/components/gpodderSync/GpodderSyncSettingsScreen";

function PodcastSyncSettings() {
  return <GpodderSyncSettingsScreen />;
}

export default withFeatureGate("podcasts", PodcastSyncSettings);
