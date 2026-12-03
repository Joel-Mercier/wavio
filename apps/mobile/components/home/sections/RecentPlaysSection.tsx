import type { TFunction } from "i18next";
import { memo, useMemo } from "react";
import { useTranslation } from "react-i18next";
import HomeShortcut from "@/components/home/HomeShortcut";
import ShuffleLibraryShortcut from "@/components/home/ShuffleLibraryShortcut";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { VStack } from "@/components/ui/vstack";
import { useIsPlaying } from "@/hooks/player";
import { usePlaylistFolderOptions } from "@/hooks/usePlaylistFolderOptions";
import { useEnabledFeatures, visibleRecentPlays } from "@/services/features";
import useApp from "@/stores/app";
import useQueue from "@/stores/queue";
import useRecentPlays, { type RecentPlay } from "@/stores/recentPlays";
import { activeRecentPlayKey, recentPlayKey } from "@/utils/activeRecentPlay";
import {
  type PlaylistFolderOptions,
  playlistTitleInFolder,
} from "@/utils/playlistFolders";

type Shortcut =
  | { kind: "recentPlay"; key: string; recentPlay: RecentPlay; title: string }
  | { kind: "shuffleLibrary"; key: string };

const SHUFFLE_LIBRARY_SHORTCUT: Shortcut = {
  kind: "shuffleLibrary",
  key: "shuffleLibrary",
};

function shortcutTitle(
  recentPlay: RecentPlay,
  folderOptions: PlaylistFolderOptions,
  t: TFunction,
) {
  switch (recentPlay.type) {
    case "favorites":
      return t("app.favorites.title");
    case "playlist":
      return playlistTitleInFolder(
        { id: recentPlay.id, name: recentPlay.title },
        folderOptions,
      );
    default:
      return recentPlay.title;
  }
}

function RecentPlaysSection() {
  const { t } = useTranslation();
  const allRecentPlays = useRecentPlays((store) => store.recentPlays);
  const features = useEnabledFeatures();
  const recentPlays = useMemo(
    () => visibleRecentPlays(allRecentPlays, features),
    [allRecentPlays, features],
  );
  const homeShortcutsCount = useApp((store) => store.homeShortcutsCount);
  const showShuffleLibrary = useApp(
    (store) => store.showShuffleLibraryShortcut,
  );
  const activeKey = useQueue((store) =>
    activeRecentPlayKey(
      store.source,
      store.currentIndex != null ? store.queue[store.currentIndex] : null,
    ),
  );
  const isPlaying = useIsPlaying();
  const folderOptions = usePlaylistFolderOptions();
  const rows = useMemo(() => {
    const shown: Shortcut[] = recentPlays.map((recentPlay) => ({
      kind: "recentPlay",
      key: recentPlayKey(recentPlay),
      recentPlay,
      title: shortcutTitle(recentPlay, folderOptions, t),
    }));
    if (showShuffleLibrary) {
      const afterFavorites = recentPlays[0]?.type === "favorites" ? 1 : 0;
      shown.splice(afterFavorites, 0, SHUFFLE_LIBRARY_SHORTCUT);
    }
    shown.length = Math.min(shown.length, homeShortcutsCount);
    const out: { a: Shortcut; b?: Shortcut }[] = [];
    for (let i = 0; i < shown.length; i += 2) {
      out.push({ a: shown[i], b: shown[i + 1] });
    }
    return out;
  }, [recentPlays, homeShortcutsCount, showShuffleLibrary, folderOptions, t]);

  if (!rows.length) return null;

  const renderShortcut = (shortcut: Shortcut) => {
    if (shortcut.kind === "shuffleLibrary") return <ShuffleLibraryShortcut />;
    const isActive = shortcut.key === activeKey;
    return (
      <HomeShortcut
        recentPlay={shortcut.recentPlay}
        title={shortcut.title}
        isActive={isActive}
        playing={isActive && isPlaying}
      />
    );
  };

  return (
    <Box className="px-6 mb-4">
      <VStack className="gap-y-4">
        {rows.map(({ a, b }) => (
          <HStack key={`row-${a.key}`} className="gap-x-4">
            {renderShortcut(a)}
            {b && renderShortcut(b)}
          </HStack>
        ))}
      </VStack>
    </Box>
  );
}

export default memo(RecentPlaysSection);
