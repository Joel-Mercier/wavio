import { watchConnection } from "@/services/audioMuse/connection";
import { probeAnalysisCounts } from "@/services/audioMuse/system";
import { useAudioMuseBase } from "@/stores/audioMuse";

/**
 * Re-reads the counts several features are gated on. Unlike a full probe it can
 * only ever update what it learnt: a count nobody answered keeps its last value,
 * except a 0, which would go on hiding features on no evidence.
 */
export async function refreshAnalysisCounts(): Promise<void> {
  const isSameConnection = watchConnection();
  try {
    const counts = await probeAnalysisCounts();
    if (!isSameConnection()) return;
    const stored = useAudioMuseBase.getState();
    stored.setFeatures({
      analyzedTrackCount:
        counts.analyzedTrackCount ?? (stored.analyzedTrackCount || null),
      clapIndexedCount:
        counts.clapIndexedCount ?? (stored.clapIndexedCount || null),
      neuralIndexedCount:
        counts.neuralIndexedCount ?? (stored.neuralIndexedCount || null),
    });
  } catch {
    // A rejected token, which the caller's own requests already surface.
  }
}
