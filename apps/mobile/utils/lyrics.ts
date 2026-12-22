import type {
  Agent,
  CueLine,
  Line,
  LyricCue,
  StructuredLyrics,
} from "@/services/openSubsonic/types";

export type LyricAlign = "left" | "right" | "center";

export const LYRIC_FLEX_ALIGN: Record<
  LyricAlign,
  "flex-start" | "flex-end" | "center"
> = {
  left: "flex-start",
  right: "flex-end",
  center: "center",
};

export const KARAOKE_UPCOMING_COLOR = "rgba(255,255,255,0.4)";

export function findCurrentLineIndex(
  lines: Line[],
  positionMs: number,
): number {
  "worklet";
  if (lines.length === 0) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const start = lines[mid].start ?? 0;
    if (start <= positionMs) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // When several lines share a timestamp (original / romanization / translation),
  // highlight the first of the group (the original language) rather than the last.
  while (
    result > 0 &&
    (lines[result - 1].start ?? 0) === (lines[result].start ?? 0)
  ) {
    result--;
  }
  return result;
}

// A layer can claim `synced` while carrying no usable timestamps (Jellyfin marks
// synced from a `.some()` over its lines), and findCurrentLineIndex coerces a
// missing start to 0 — so callers must gate on this rather than on `synced`.
export function isSyncedLyrics(
  lyrics: StructuredLyrics | null | undefined,
): boolean {
  return !!lyrics?.synced && lyrics.line.some((l) => l.start != null);
}

export function findCurrentCueIndex(
  cues: LyricCue[],
  positionMs: number,
): number {
  if (cues.length === 0) return -1;
  let lo = 0;
  let hi = cues.length - 1;
  let result = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= positionMs) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}

export function getCueLineForLine(
  lyrics: StructuredLyrics | null | undefined,
  lineIndex: number,
): CueLine | undefined {
  return lyrics?.cueLine?.find((c) => c.index === lineIndex);
}

// Scripts written without spaces between words, where a line may break between
// any two characters.
const UNSPACED_SCRIPT_RE = /[฀-๿　-ヿ㐀-䶿一-鿿豈-﫿＀-￯]/;

const isUnspacedScript = (char: string | undefined) =>
  !!char && UNSPACED_SCRIPT_RE.test(char);

// Whether each cue is followed by a space. Read from the line's own text,
// because cue values are trimmed by some servers and byte offsets don't share
// one convention: Navidrome's are inclusive UTF-8, ours are exclusive UTF-16.
// Japanese words and the syllables of one romanised word are timed as separate
// cues with nothing between them.
export function cueSpacing(cueLine: CueLine): boolean[] {
  const cues = cueLine.cue ?? [];
  const text = cueLine.value ?? "";
  let cursor = 0;
  return cues.map((cue, i) => {
    const next = cues[i + 1];
    const core = cue.value.trim();
    if (!next || !core) return false;
    if (/\s$/.test(cue.value) || /^\s/.test(next.value)) return true;
    const at = core ? text.indexOf(core, cursor) : -1;
    if (at >= 0) {
      cursor = at + core.length;
      return /\s/.test(text.charAt(cursor));
    }
    return !(
      isUnspacedScript(core.at(-1)) || isUnspacedScript(next.value.trim()[0])
    );
  });
}

export type FillSegment = { text: string; start: number; end: number };
// Segments of one word render joined and never break across lines, so a word
// timed syllable by syllable still fills each syllable at its own pace.
export type FillWord = { segments: FillSegment[]; spaceAfter: boolean };

const FALLBACK_CUE_MS = 600;
const LAST_CUE_MIN_CAP_MS = 1500;
const LAST_CUE_MEDIAN_FACTOR = 3;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Servers end a line's last cue where the next line starts, so before a pause
// the final word would crawl across the whole gap. It's capped relative to the
// line's own pace, which still leaves room for a held note.
export function buildFillWords(cueLine: CueLine): FillWord[] {
  const cues = cueLine.cue ?? [];
  const spacing = cueSpacing(cueLine);
  const segments: (FillSegment & { spaceAfter: boolean })[] = [];
  cues.forEach((cue, i) => {
    const text = cue.value.trim();
    if (!text) {
      const prev = segments[segments.length - 1];
      if (prev) prev.spaceAfter = true;
      return;
    }
    const end =
      cue.end ??
      cues[i + 1]?.start ??
      cueLine.end ??
      cue.start + FALLBACK_CUE_MS;
    segments.push({
      text,
      start: cue.start,
      end: Math.max(cue.start, end),
      spaceAfter: spacing[i],
    });
  });

  const last = segments[segments.length - 1];
  if (last) {
    const others = segments.slice(0, -1).map((s) => s.end - s.start);
    const cap = Math.max(
      LAST_CUE_MIN_CAP_MS,
      others.length ? LAST_CUE_MEDIAN_FACTOR * median(others) : 0,
    );
    last.end = Math.min(last.end, last.start + cap);
    last.spaceAfter = false;
  }

  const words: FillWord[] = [];
  segments.forEach(({ spaceAfter, ...segment }, i) => {
    const prev = segments[i - 1];
    const word = words[words.length - 1];
    const joins =
      word &&
      !prev.spaceAfter &&
      !isUnspacedScript(prev.text.at(-1)) &&
      !isUnspacedScript(segment.text[0]);
    if (joins) {
      word.segments.push(segment);
      word.spaceAfter = spaceAfter;
    } else {
      words.push({ segments: [segment], spaceAfter });
    }
  });
  return words;
}

export function wordFillProgress(
  positionMs: number,
  start: number,
  end: number,
): number {
  "worklet";
  if (positionMs >= end) return 1;
  if (positionMs <= start) return 0;
  return (positionMs - start) / (end - start);
}

const CLOCK_SNAP_MS = 250;

// Playback reports land every ~250 ms and trail the frame-integrated position by
// their own latency, so a report slightly behind is ignored (stepping back would
// make the fill flicker); a report ahead or far off (a seek) is taken as is.
export function reconcileLyricsClock(
  extrapolatedMs: number,
  reportedMs: number,
): number {
  "worklet";
  const drift = reportedMs - extrapolatedMs;
  if (drift >= 0 || drift < -CLOCK_SNAP_MS) return reportedMs;
  return extrapolatedMs;
}

export function hasKaraoke(
  lyrics: StructuredLyrics | null | undefined,
): boolean {
  return !!lyrics?.cueLine?.some((c) => !!c.cue?.length);
}

// A server can answer getLyricsBySongId with a structured entry that holds no
// actual text — a file tagged with an empty LYRICS frame, an empty .lrc
// sidecar, or lines that were nothing but time tokens before sanitizing. Such an
// entry must not count as lyrics: it renders as a blank view *and* (in
// useSyncedLyrics) suppresses the LRCLIB fallback for a track LRCLIB has.
export function hasLyricContent(
  lyrics: StructuredLyrics | null | undefined,
): boolean {
  return !!lyrics?.line?.some((l) => l.value.trim().length > 0);
}

// Agents (multi-voice) live at the word level: each cueLine carries an agentId
// that resolves to an entry in the layer's `agents` list. Lines without a
// cueLine (or in single-voice tracks) resolve to no agent.
export function getAgentForLine(
  lyrics: StructuredLyrics | null | undefined,
  lineIndex: number,
): Agent | undefined {
  const agents = lyrics?.agents;
  if (!agents?.length) return undefined;
  const agentId = getCueLineForLine(lyrics, lineIndex)?.agentId;
  if (!agentId) return undefined;
  return agents.find((a) => a.id === agentId);
}

export function agentAlign(role: string | undefined): LyricAlign {
  switch (role) {
    case "voice":
      return "right";
    case "bg":
    case "group":
      return "center";
    default:
      return "left";
  }
}

// The kind layers (translation / pronunciation) are independent entries with no
// guaranteed 1:1 line alignment, so map each layer line onto the main line whose
// [start, nextStart) window contains it. Falls back to positional index mapping
// when the main layer is unsynced (no timestamps to bucket by).
export type AlignedLayerLine = { line: Line; index: number };

export function alignLayerToMain(
  mainLines: Line[],
  layerLines: Line[] | undefined,
): AlignedLayerLine[][] {
  const buckets: AlignedLayerLine[][] = mainLines.map(() => []);
  if (!layerLines?.length || !mainLines.length) return buckets;

  const mainSynced = mainLines.some((l) => l.start != null);
  const layerSynced = layerLines.some((l) => l.start != null);

  if (!mainSynced || !layerSynced) {
    layerLines.forEach((line, index) => {
      if (index < buckets.length) buckets[index].push({ line, index });
    });
    return buckets;
  }

  layerLines.forEach((line, index) => {
    const target = findCurrentLineIndex(mainLines, line.start ?? 0);
    buckets[Math.max(0, target)].push({ line, index });
  });
  return buckets;
}

export type LyricLayers = {
  main: StructuredLyrics | null;
  translations: StructuredLyrics[];
  pronunciations: StructuredLyrics[];
};

// The preferred language when the track has it, else its first translation.
export function pickTranslation(
  translations: StructuredLyrics[],
  show: boolean,
  preferredLang: string | null,
): StructuredLyrics | null {
  if (!show) return null;
  return (
    translations.find((l) => l.lang === preferredLang) ??
    translations[0] ??
    null
  );
}

export type LyricLayerKind = "original" | "pronunciation" | "translation";
export type LyricLeadLayer = "original" | "pronunciation";
export type LyricsTextSize = "sm" | "md" | "lg" | "xl" | "2xl";

export const LYRIC_LAYER_KINDS: LyricLayerKind[] = [
  "original",
  "pronunciation",
  "translation",
];
export const LYRICS_TEXT_SIZES: LyricsTextSize[] = [
  "sm",
  "md",
  "lg",
  "xl",
  "2xl",
];
export const DEFAULT_LYRIC_LAYER_SIZES: Record<LyricLayerKind, LyricsTextSize> =
  { original: "xl", pronunciation: "sm", translation: "sm" };

export function stepTextSize(
  size: LyricsTextSize,
  delta: number,
): LyricsTextSize {
  const index = Math.max(0, LYRICS_TEXT_SIZES.indexOf(size));
  const next = Math.min(
    LYRICS_TEXT_SIZES.length - 1,
    Math.max(0, index + delta),
  );
  return LYRICS_TEXT_SIZES[next];
}

// A persisted order is trusted only as far as it names known layers once each;
// anything missing is appended in the default order.
export function normalizeLayerOrder(order: unknown): LyricLayerKind[] {
  const known = Array.isArray(order)
    ? order.filter(
        (kind, i): kind is LyricLayerKind =>
          (LYRIC_LAYER_KINDS as unknown[]).includes(kind) &&
          order.indexOf(kind) === i,
      )
    : [];
  return [...known, ...LYRIC_LAYER_KINDS.filter((k) => !known.includes(k))];
}

// Moves a layer past its nearest neighbour among the layers this track has, so
// a step in the sheet always changes what is on screen.
export function moveLayer(
  order: LyricLayerKind[],
  kind: LyricLayerKind,
  direction: -1 | 1,
  available: LyricLayerKind[],
): LyricLayerKind[] {
  const next = normalizeLayerOrder(order);
  const from = next.indexOf(kind);
  let to = from + direction;
  while (to >= 0 && to < next.length && !available.includes(next[to])) {
    to += direction;
  }
  if (to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export type LyricRow = {
  kind: LyricLayerKind;
  value: string;
  cueLine?: CueLine;
  // The row the user sings along with: the most prominent one.
  lead: boolean;
  // The row carrying the word highlight on this line, at most one per line.
  fill: boolean;
};

export type LyricGroupsInput = {
  main: StructuredLyrics | null;
  pronunciation: StructuredLyrics | null;
  translation: StructuredLyrics | null;
  order: LyricLayerKind[];
  lead: LyricLeadLayer;
  showOriginal: boolean;
};

const hasCues = (row: LyricRow) => !!row.cueLine?.cue?.length;

function layerRows(
  layer: StructuredLyrics | null,
  aligned: AlignedLayerLine[] | undefined,
  kind: LyricLayerKind,
): LyricRow[] {
  return (aligned ?? [])
    .filter(({ line }) => line.value.trim().length > 0)
    .map(({ line, index }) => ({
      kind,
      value: line.value,
      cueLine: getCueLineForLine(layer, index),
      lead: false,
      fill: false,
    }));
}

// One group per main line, holding every visible layer in the chosen order.
// A transliteration usually covers only the lines in a foreign script, so a
// line without one always shows its original, whatever the settings say.
export function buildLyricGroups({
  main,
  pronunciation,
  translation,
  order,
  lead,
  showOriginal,
}: LyricGroupsInput): LyricRow[][] {
  const lines = main?.line ?? [];
  const pronunciationByLine = alignLayerToMain(lines, pronunciation?.line);
  const translationByLine = alignLayerToMain(lines, translation?.line);
  const sequence = normalizeLayerOrder(order);

  return lines.map((line, index) => {
    const pronunciations = layerRows(
      pronunciation,
      pronunciationByLine[index],
      "pronunciation",
    );
    const original: LyricRow = {
      kind: "original",
      value: line.value,
      cueLine: getCueLineForLine(main, index),
      lead: false,
      fill: false,
    };
    const originals =
      showOriginal || pronunciations.length === 0 ? [original] : [];
    const leadRows =
      (lead === "pronunciation" || originals.length === 0) &&
      pronunciations.length > 0
        ? pronunciations
        : originals;
    const otherRows = leadRows === originals ? pronunciations : originals;
    for (const row of leadRows) row.lead = true;
    const fillRow = leadRows.find(hasCues) ?? otherRows.find(hasCues);
    if (fillRow) fillRow.fill = true;

    const byKind: Record<LyricLayerKind, LyricRow[]> = {
      original: originals,
      pronunciation: pronunciations,
      translation: layerRows(
        translation,
        translationByLine[index],
        "translation",
      ),
    };
    return sequence.flatMap((kind) => byKind[kind]);
  });
}

// Removes LRC time tokens left inside a line's text — either bracketed line
// stamps `[mm:ss.xx]` (leading or trailing, as some sources emit) or A2
// word-level stamps `<mm:ss.xx>` — then collapses the resulting gaps.
const LYRIC_TIME_TOKEN_RE = /[[<]\d{1,3}:\d{2}(?:[.:]\d{1,3})?[\]>]/g;

export function stripLyricTimeTokens(value: string): string {
  return value
    .replace(LYRIC_TIME_TOKEN_RE, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function sanitizeStructuredLyrics(
  lyrics: StructuredLyrics,
): StructuredLyrics {
  return {
    ...lyrics,
    line: lyrics.line.map((l) => ({
      ...l,
      value: stripLyricTimeTokens(l.value),
    })),
  };
}

const LRC_TIMESTAMP_RE = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
// Same sign as OpenSubsonic's `offset`: positive shows the lyrics earlier.
const LRC_OFFSET_RE = /^\s*\[offset:\s*([+-]?\d+)\s*\]/im;
const A2_WORD_STAMP_RE = /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>/g;

function lrcStampToMs(match: RegExpExecArray): number | null {
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  const frac = Number((match[3] ?? "0").padEnd(3, "0").slice(0, 3));
  if (Number.isNaN(minutes) || Number.isNaN(seconds)) return null;
  return minutes * 60_000 + seconds * 1000 + frac;
}

// Enhanced (A2) LRC times each word with a `<mm:ss.xx>` stamp in front of it;
// the first word starts at the line stamp unless it carries its own, and a
// trailing stamp with no text after it closes the last word.
function parseA2Cues(text: string, lineStart: number): LyricCue[] {
  const cues: LyricCue[] = [];
  let start = lineStart;
  let cursor = 0;
  let byte = 0;
  const push = (value: string, end?: number) => {
    if (!value.trim()) return;
    cues.push({
      start,
      end,
      byteStart: byte,
      byteEnd: byte + value.length,
      value,
    });
    byte += value.length;
  };
  A2_WORD_STAMP_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  // biome-ignore lint/suspicious/noAssignInExpressions: standard regex loop
  while ((match = A2_WORD_STAMP_RE.exec(text)) !== null) {
    const stamp = lrcStampToMs(match);
    if (stamp == null) continue;
    push(text.slice(cursor, match.index), stamp);
    start = stamp;
    cursor = match.index + match[0].length;
  }
  if (cursor === 0) return [];
  push(text.slice(cursor));
  return cues;
}

function parseSyncedLrc(text: string): {
  line: Line[];
  cueLine: CueLine[];
} {
  const entries: { line: Line; cues: LyricCue[] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    LRC_TIMESTAMP_RE.lastIndex = 0;
    const stamps: number[] = [];
    let match: RegExpExecArray | null;
    // biome-ignore lint/suspicious/noAssignInExpressions: standard regex loop
    while ((match = LRC_TIMESTAMP_RE.exec(raw)) !== null) {
      const stamp = lrcStampToMs(match);
      if (stamp != null) stamps.push(stamp);
    }
    if (stamps.length === 0) continue;
    // Strip all stamps rather than slicing after the last one, so trailing-stamp
    // formats (`text[mm:ss.xx]`) keep their text instead of collapsing to empty.
    const value = stripLyricTimeTokens(raw);
    // Word stamps are absolute, so they only fit a line sung once.
    const cues =
      stamps.length === 1
        ? parseA2Cues(raw.replace(LRC_TIMESTAMP_RE, ""), stamps[0])
        : [];
    for (const start of stamps) {
      entries.push({ line: { value, start }, cues });
    }
  }
  entries.sort((a, b) => (a.line.start ?? 0) - (b.line.start ?? 0));
  const cueLine: CueLine[] = [];
  entries.forEach(({ line, cues }, index) => {
    if (!cues.length) return;
    cueLine.push({
      index,
      start: line.start,
      end: entries[index + 1]?.line.start,
      value: line.value,
      cue: cues,
    });
  });
  return { line: entries.map((e) => e.line), cueLine };
}

export function parseLrcToStructuredLyrics(
  record: {
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
  } | null,
  displayTitle?: string,
  displayArtist?: string,
): StructuredLyrics | null {
  if (!record) return null;
  if (record.syncedLyrics) {
    const { line, cueLine } = parseSyncedLrc(record.syncedLyrics);
    if (line.length > 0) {
      const offset = LRC_OFFSET_RE.exec(record.syncedLyrics)?.[1];
      return {
        lang: "xxx",
        synced: true,
        line,
        ...(cueLine.length ? { cueLine } : {}),
        ...(offset ? { offset: Number(offset) } : {}),
        displayTitle,
        displayArtist,
      };
    }
  }
  if (record.plainLyrics) {
    const line = record.plainLyrics
      .split(/\r?\n/)
      .map((v) => ({ value: stripLyricTimeTokens(v) }))
      .filter((l) => l.value.length > 0);
    if (line.length > 0) {
      return {
        lang: "xxx",
        synced: false,
        line,
        displayTitle,
        displayArtist,
      };
    }
  }
  return null;
}
