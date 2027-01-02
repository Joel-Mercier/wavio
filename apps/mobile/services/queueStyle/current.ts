import { currentLibraryCapabilities } from "@/services/libraryContext";
import {
  effectiveQueueStyle,
  type QueueStyle,
  queueStyleSupport,
} from "@/services/queueStyle/styles";
import { useAppBase } from "@/stores/app";
import {
  mayHaveExtension,
  useServerExtensionsBase,
} from "@/stores/serverExtensions";

/** The style in force on this server, or null while the feature is off. */
export function currentQueueStyle(): QueueStyle | null {
  const { queueStyleEnabled, queueStyle } = useAppBase.getState();
  if (!queueStyleEnabled) return null;
  return effectiveQueueStyle(
    queueStyle,
    queueStyleSupport({
      songLists: currentLibraryCapabilities().songLists,
      sonic: mayHaveExtension(
        useServerExtensionsBase.getState(),
        "sonicSimilarity",
      ),
    }),
  );
}
