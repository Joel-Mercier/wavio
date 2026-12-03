import { withFeatureGate } from "@/components/FeatureGate";
import InternetRadioStationDetail from "@/components/internetRadioStations/InternetRadioStationDetail";

function InternetRadioStationDetailScreen() {
  return <InternetRadioStationDetail />;
}

export default withFeatureGate(
  "internetRadio",
  InternetRadioStationDetailScreen,
);
