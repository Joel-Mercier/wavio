import {
  audiobookCoverUri,
  getContinueListening,
  getRecentlyAdded,
} from "@/services/audiobooks";
import type { BookSummary } from "@/services/audiobooks/types";
import { useAudiobookProgressBase } from "@/stores/audiobookProgress";
import { encodeMediaId } from "../mediaId";
import { t } from "../nodes";
import type { BrowseNode } from "../types";
import type { Listing } from "./shared";

const RECENT_LIMIT = 50;

function completion(book: BookSummary): number {
  const local = useAudiobookProgressBase.getState().positions[book.id];
  const server = book.progress;
  if (local && (!server || local.updatedAt >= server.updatedAt)) {
    if (local.isFinished) return 1;
    return local.duration > 0
      ? Math.min(1, Math.max(0, local.currentTime / local.duration))
      : 0;
  }
  if (!server) return 0;
  return server.isFinished ? 1 : Math.min(1, Math.max(0, server.progress));
}

const bookNode = (book: BookSummary, groupTitle: string): BrowseNode => ({
  id: encodeMediaId({ kind: "book", id: book.id }),
  title: book.title,
  subtitle: book.author,
  artworkUrl: book.hasCover ? audiobookCoverUri(book.id) : undefined,
  playable: true,
  groupTitle,
  completion: completion(book),
});

export async function audiobooksListing(): Promise<Listing> {
  const [continuing, recent] = await Promise.all([
    getContinueListening(RECENT_LIMIT).catch(() => [] as BookSummary[]),
    getRecentlyAdded(RECENT_LIMIT).catch(() => [] as BookSummary[]),
  ]);
  const continuingIds = new Set(continuing.map((book) => book.id));
  return {
    nodes: [
      ...continuing.map((book) => bookNode(book, t("continueListening"))),
      ...recent
        .filter((book) => !continuingIds.has(book.id))
        .map((book) => bookNode(book, t("recentlyAdded"))),
    ],
  };
}
