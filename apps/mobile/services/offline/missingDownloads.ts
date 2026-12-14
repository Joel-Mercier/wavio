import { File } from "expo-file-system";
import { internalScopedDirectory } from "@/services/offline/downloadDestination";

type RecordedTracks = Record<string, { path?: unknown } | null | undefined>;

export type DownloadReconciliation = {
  missing: string[];
  moved: Record<string, string>;
};

// `content://` downloads are never reported missing: their folder grant belongs
// to the install that picked it, and picking the same folder again restores
// every one of them.
export function reconcileDownloads(
  tracks: RecordedTracks,
  scope: string,
  { thorough }: { thorough: boolean },
): DownloadReconciliation {
  const result: DownloadReconciliation = { missing: [], moved: {} };
  const dir = internalScopedDirectory(scope);
  const present = new Map<string, string>();
  try {
    if (dir.exists) {
      if (!thorough) return result;
      for (const entry of dir.list())
        present.set(fileName(entry.uri), entry.uri);
    }
  } catch {
    return result;
  }

  const prefix = withTrailingSlash(decode(dir.uri));
  const scopeSegment = `/offline/${scope}/`;
  for (const [id, track] of Object.entries(tracks)) {
    const path = track?.path;
    if (typeof path !== "string" || path.startsWith("content://")) continue;
    const decoded = decode(path);
    if (decoded.startsWith(prefix)) {
      if (!present.has(fileName(path))) result.missing.push(id);
      continue;
    }
    if (!thorough) continue;
    // Another container's copy of this scope's folder: iOS moves the app
    // container on update, and a backup can come from another build variant.
    const here = decoded.includes(scopeSegment)
      ? present.get(fileName(path))
      : undefined;
    if (here) result.moved[id] = here;
    else if (!fileExists(path)) result.missing.push(id);
  }
  return result;
}

function fileExists(path: string): boolean {
  try {
    return new File(path).exists;
  } catch {
    return true;
  }
}

function fileName(uri: string): string {
  const decoded = decode(uri);
  return decoded.slice(decoded.lastIndexOf("/") + 1);
}

function decode(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    return uri;
  }
}

const withTrailingSlash = (uri: string): string =>
  uri.endsWith("/") ? uri : `${uri}/`;
