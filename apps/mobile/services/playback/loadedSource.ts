import { create } from "zustand";

// What the engine loaded, recorded where the URL is built; the quality line reads it.
export interface LoadedSource {
  trackId: string;
  // "stream": the server's stream; "disk": a download or a prefetched copy.
  kind: "stream" | "disk";
  transcoded: boolean;
  // The stream was chosen over a lossy download (shouldStreamOverDownload).
  overDownload: boolean;
}

const useLoadedSource = create<{ loaded: LoadedSource | null }>(() => ({
  loaded: null,
}));

export function setLoadedSource(loaded: LoadedSource | null) {
  useLoadedSource.setState({ loaded });
}

export default useLoadedSource;
