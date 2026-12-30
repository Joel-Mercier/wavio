export interface RadioSong {
  title: string;
  artist?: string;
}

const SEPARATOR = /\s+[-–—]\s+/;
const LINK = /https?:\/\/|\bwww\./i;
const DOMAIN = /\b[\w-]{2,}\.(?:com|net|org|info|online|live|radio|fm)\b/i;
// Only as a whole part: too many of these endings are also words.
const COUNTRY_DOMAIN =
  /^[\w-]{2,}(?:\.[\w-]{2,})*\.(?:ar|at|au|be|br|ca|ch|cl|co|cz|de|dk|es|eu|fi|fr|gr|hr|hu|ie|it|mx|nl|no|nz|pl|pt|ro|rs|ru|se|si|sk|tr|ua|uk|za)$/i;
const BRACKETED = /\([^)]*\)|\[[^\]]*\]/g;
const BRACKETED_SITE =
  /[([]\s*(?:www\.)?[\w-]{2,}\.(?:com|net|org|info|online|live|radio|fm)\s*[)\]]/gi;
const FILLER = /^[\s\-–—_.*]*$/;
const LIBRARY_ID = /^(?:[a-z]+_)?\d{5,}$/i;

const normalize = (value: string) =>
  value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// "Hello (Live from Radio.com)" is a title, "Classic Vinyl on radio.com" isn't.
const isWebsite = (value: string) =>
  LINK.test(value) ||
  DOMAIN.test(value.replace(BRACKETED, " ")) ||
  COUNTRY_DOMAIN.test(value);

const field = (raw: string, name: string) =>
  raw.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1].trim();

// iHeart stations send their playout markup as the title, either
// `title="Song",artist="Artist",url="song_spot="F" …"` or
// `Artist - text="Song" song_spot="M" …`. Spot "T" is talk, news or an advert.
function parseMarkup(raw: string): RadioSong | null {
  if (field(raw, "song_spot") === "T") return null;
  const title = field(raw, "title") ?? field(raw, "text");
  const artist = field(raw, "artist") ?? raw.split(/\s+-\s+text="/)[0].trim();
  if (!title || artist.includes('="')) return null;
  if (artist) return { title, artist };
  return field(raw, "song_spot") === "M" ? { title } : null;
}

/**
 * Turns what a radio stream announces into a song, or null when it says nothing
 * worth showing. "Artist - Title" is a habit rather than a standard, and
 * stations also send their own name, their website and playout ids there.
 */
export function parseRadioStreamTitle(
  raw: string,
  {
    artist,
    stationName,
  }: { artist?: string | null; stationName?: string } = {},
): RadioSong | null {
  const announced = raw.replace(/\s+/g, " ").trim();
  if (/\b(?:title|text)="/.test(announced)) return parseMarkup(announced);
  const text = announced
    .replace(BRACKETED_SITE, " ")
    .replace(/\s+/g, " ")
    .trim();

  const station = normalize(stationName ?? "");
  const isStation = (value: string) =>
    station !== "" && normalize(value) === station;
  const meaningful = (value: string) =>
    !FILLER.test(value) && !isWebsite(value) && !isStation(value);

  const tagArtist = artist?.trim();
  if (tagArtist) {
    if (!meaningful(text)) return null;
    return meaningful(tagArtist)
      ? { title: text, artist: tagArtist }
      : { title: text };
  }

  // Padded so an empty side ("- Title") still splits.
  const all = ` ${text} `.split(SEPARATOR).map((part) => part.trim());
  const parts = all.filter(meaningful);
  // Bands and songs can be all symbols ("!!!", "???"), but not both at once.
  if (parts.every((part) => !normalize(part) || LIBRARY_ID.test(part))) {
    return null;
  }
  // What is left beside a link is an invitation to visit it.
  if (parts.length === 1 && LINK.test(text)) return null;
  // "Station - Programme - Broadcaster": what follows the station's name isn't
  // an artist.
  if (parts.length === 1 || isStation(all[0])) {
    return { title: parts.join(" - ") };
  }
  return { title: parts.slice(1).join(" - "), artist: parts[0] };
}
