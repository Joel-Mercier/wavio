import { useMemo } from "react";
import type { StructuredLyrics } from "@/services/openSubsonic/types";
import useApp from "@/stores/app";
import {
  buildLyricGroups,
  DEFAULT_LYRIC_LAYER_SIZES,
  type LyricLayers,
  type LyricRow,
  pickTranslation,
} from "@/utils/lyrics";

export function useLyricLayerSizes() {
  const sizes = useApp((s) => s.lyricsLayerSizes);
  return useMemo(() => ({ ...DEFAULT_LYRIC_LAYER_SIZES, ...sizes }), [sizes]);
}

export function useLyricGroups(
  lyrics: StructuredLyrics | null,
  layers: LyricLayers,
): LyricRow[][] {
  const translationLang = useApp((s) => s.lyricsTranslationLang);
  const showPronunciation = useApp((s) => s.lyricsShowPronunciation);
  const showOriginal = useApp((s) => s.lyricsShowOriginal);
  const order = useApp((s) => s.lyricsLayerOrder);
  const lead = useApp((s) => s.lyricsLead);

  const showTranslation = useApp((s) => s.lyricsShowTranslation);
  const translation = useMemo(
    () =>
      pickTranslation(layers.translations, showTranslation, translationLang),
    [layers.translations, showTranslation, translationLang],
  );
  const pronunciation = showPronunciation
    ? (layers.pronunciations[0] ?? null)
    : null;

  return useMemo(
    () =>
      buildLyricGroups({
        main: lyrics,
        pronunciation,
        translation,
        order,
        lead,
        showOriginal,
      }),
    [lyrics, pronunciation, translation, order, lead, showOriginal],
  );
}
