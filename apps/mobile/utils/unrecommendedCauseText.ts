import type { TFunction } from "i18next";
import type { UnrecommendedCause } from "@/services/hiddenTracks/match";

type Cause = UnrecommendedCause & { name?: string };

function causeName(t: TFunction, { kind, key, name }: Cause): string {
  if (name) return name;
  if (kind === "artist") return t("app.shared.unknownArtist");
  if (kind === "album") return t("app.shared.unknownAlbum");
  return key;
}

export function recommendCauseLabel(t: TFunction, cause: Cause): string {
  const name = causeName(t, cause);
  if (cause.kind === "artist") {
    return t("app.hiddenTracks.recommendArtistNamed", { name });
  }
  if (cause.kind === "album") {
    return t("app.hiddenTracks.recommendAlbumNamed", { name });
  }
  return t("app.hiddenTracks.recommendGenreNamed", { name });
}

export function recommendedCauseMessage(t: TFunction, cause: Cause): string {
  const name = causeName(t, cause);
  if (cause.kind === "artist") {
    return t("app.hiddenTracks.artistRecommendedMessage", { name });
  }
  if (cause.kind === "album") {
    return t("app.hiddenTracks.albumRecommendedMessage", { name });
  }
  return t("app.hiddenTracks.genreRecommendedMessage", { name });
}
