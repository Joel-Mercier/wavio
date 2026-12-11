import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSectionEnabled } from "@/components/home/enabledSections";
import HomeSection from "@/components/home/sections/HomeSection";
import { PLAYLIST_CAROUSEL_SKELETON } from "@/components/home/sections/skeletons";
import PlaylistListItem from "@/components/playlists/PlaylistListItem";
import { usePlaylistFolderOptions } from "@/hooks/usePlaylistFolderOptions";
import { useYourPlaylists } from "@/hooks/useYourPlaylists";
import { playlistFolderPlacements } from "@/utils/playlistFolders";

interface PlaylistCarouselSectionProps {
  sectionIndex: number;
  size?: number;
  shuffleSeed?: number;
}

function PlaylistCarouselSection({
  sectionIndex,
  size = 12,
  shuffleSeed,
}: PlaylistCarouselSectionProps) {
  const enabled = useSectionEnabled(sectionIndex);
  const { t } = useTranslation();
  const [mountSeed] = useState(() => Date.now());
  const seed = shuffleSeed ?? mountSeed;
  const {
    playlists: sorted,
    all,
    isLoading,
    error,
  } = useYourPlaylists(seed, enabled);
  const playlists = useMemo(() => sorted.slice(0, size), [sorted, size]);
  const folderOptions = usePlaylistFolderOptions();
  const placements = useMemo(
    () => playlistFolderPlacements(all, folderOptions),
    [all, folderOptions],
  );
  const hasFolders = playlists.some((playlist) => placements.has(playlist.id));
  return (
    <HomeSection
      title={t("app.home.yourPlaylists")}
      seeAllHref="/(app)/(tabs)/(home)/playlists"
      isLoading={!enabled || isLoading}
      error={error}
      isEmpty={!playlists.length}
      skeleton={PLAYLIST_CAROUSEL_SKELETON}
    >
      {playlists.map((playlist, index) => (
        <PlaylistListItem
          key={playlist.id}
          playlist={playlist}
          index={index}
          layout="horizontal"
          folder={placements.get(playlist.id)}
          reserveFolderLine={hasFolders}
        />
      ))}
    </HomeSection>
  );
}

export default memo(PlaylistCarouselSection);
