import { useAudioMuseBase } from "@/stores/audioMuse";
import { currentAuthScope } from "@/stores/auth";

/**
 * Tells whether the store still describes the connection it did when this was
 * called. It is swapped whole on an account switch, so an answer that arrives
 * later must not be written into another account's or server's state.
 */
export function watchConnection(): () => boolean {
  const scope = currentAuthScope();
  const { serverUrl, serverId } = useAudioMuseBase.getState();
  return () => {
    const current = useAudioMuseBase.getState();
    return (
      currentAuthScope() === scope &&
      current.serverUrl === serverUrl &&
      current.serverId === serverId
    );
  };
}
