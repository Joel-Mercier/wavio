import { queryClient } from "@/config/queryClient";
import { findSonicPath, getArtist, getSong } from "@/services/backend/browsing";
import { getRandomSongs } from "@/services/backend/lists";
import { currentLibraryCapabilities } from "@/services/libraryContext";
import {
  isLocalArtistId,
  localArtistId,
  normalizeKey,
} from "@/services/local/keys";
import { artistPool } from "@/services/mixes/artistMix";
import {
  adaptiveArtistCap,
  type CurateMixOptions,
  curateMix,
  dedupeSongs,
  mixArtistKey,
  songKey,
} from "@/services/mixes/curate";
import { normalize } from "@/services/musicbrainz/match";
import type { Child } from "@/services/openSubsonic/types";
import type { QueueStyle, TailStyle } from "@/services/queueStyle/styles";
import {
  selectedMusicFolderIds,
  withinSelectedLibraries,
} from "@/services/selectedLibraries";
import { fetchSimilarSongs } from "@/services/similarSongs";
import { fetchTopSongs } from "@/services/topSongs";
import { withoutHidden, withoutUnrecommended } from "@/stores/hiddenTracks";
import type { QueueTrack } from "@/stores/queue";

const SIMILAR_POOL = 30;
// The closest match never changes, so always taking it would put the same song
// after a given one every time. Any of the closest few is as good a pick.
const SIMILAR_PICKS = 10;
const ECLECTIC_SIMILAR_POOL = 60;
// The closest matches are what the Similar style plays.
const ECLECTIC_SKIPPED = 10;
const ECLECTIC_LIMITS = { maxPerArtist: 1, maxPerAlbum: 1, minSpacing: 0 };
const RANDOM_POOL = 60;
const ARTIST_ALBUM_SAMPLES = 4;
const ARTIST_TOP_SONGS = 30;
const LONGER_PATH = 12;
const NEARBY_TRACKS = 25;
const NEARBY_ARTISTS = 5;

type Accept = (songs: Child[]) => Child[];

export type StyleContext = {
  seed: QueueTrack;
  /** Every track the result will sit among; none of them is added again. */
  queue: readonly QueueTrack[];
  /** Where in `queue` the songs go. */
  at: number;
  count: number;
};

const asChild = (track: QueueTrack) => track as unknown as Child;

// Another release of a song heard a moment ago is the usual closest match of
// all, under an id of its own. Only checked nearby: hours apart it isn't a
// repeat, and the queue can hold a thousand tracks.
function acceptFor({ seed, queue, at }: StyleContext): Accept {
  const ids = new Set(queue.map((track) => track.id)).add(seed.id);
  const songs = new Set(
    [
      seed,
      ...queue.slice(Math.max(0, at - NEARBY_TRACKS), at + NEARBY_TRACKS),
    ].map((track) => songKey(asChild(track))),
  );
  return (candidates) =>
    withoutUnrecommended(withoutHidden(candidates)).filter((song) => {
      if (ids.has(song.id)) return false;
      const key = songKey(song);
      return key === null || !songs.has(key);
    });
}

const similarTo = (seed: QueueTrack, count: number) =>
  fetchSimilarSongs(seed.id, count, {
    title: seed.title,
    artist: seed.artist,
    musicBrainzId: seed.musicBrainzId,
  });

async function similarSongs({ seed }: StyleContext, accept: Accept) {
  return accept(await similarTo(seed, SIMILAR_POOL)).slice(0, SIMILAR_PICKS);
}

// `artistId` on a track is the album artist, so it only counts when it names
// the artist actually playing. A local track's credits carry that same id, but
// there an artist's own id follows from the name.
async function seedArtist(
  seed: QueueTrack,
): Promise<{ id?: string; name: string } | null> {
  const credited = seed.artists?.[0];
  const name: string = credited?.name || seed.artist || "";
  if (credited?.id) {
    const id = isLocalArtistId(credited.id)
      ? localArtistId(normalizeKey(name))
      : credited.id;
    return { id, name };
  }
  if (!name) return null;
  const albumArtistId: string | undefined = seed.artistId;
  if (!albumArtistId) return { name };
  const albumArtist = await queryClient
    .fetchQuery({
      queryKey: ["artist", albumArtistId],
      queryFn: () => getArtist(albumArtistId),
    })
    .then((rsp) => rsp.artist?.name)
    .catch(() => undefined);
  return albumArtist && normalize(albumArtist) === normalize(name)
    ? { id: albumArtistId, name }
    : { name };
}

function isBy(song: Child, artist: { id?: string; name: string }): boolean {
  const name = normalize(artist.name);
  const credits = song.artists?.filter(({ id }) => !isLocalArtistId(id ?? ""));
  if (credits?.length) {
    return credits.some(
      (credit) =>
        (artist.id && credit.id === artist.id) ||
        (name !== "" && normalize(credit.name) === name),
    );
  }
  return name !== "" && normalize(song.artist ?? "").includes(name);
}

async function artistSongs({ seed }: StyleContext, accept: Accept) {
  const artist = await seedArtist(seed);
  if (!artist) return [];
  const pool = artist.id
    ? await artistPool(
        { id: artist.id, name: artist.name },
        ARTIST_ALBUM_SAMPLES,
        Math.random,
      )
    : await fetchTopSongs({ name: artist.name, count: ARTIST_TOP_SONGS }).catch(
        () => [],
      );
  return withinSelectedLibraries(
    accept(pool.filter((song) => isBy(song, artist))),
    selectedMusicFolderIds(),
  );
}

const randomSongs = (
  filter: { genre?: string; fromYear?: number; toYear?: number } = {},
) =>
  getRandomSongs({
    ...filter,
    size: RANDOM_POOL,
    musicFolderIds: selectedMusicFolderIds(),
  })
    .then((rsp) => rsp.songs?.song ?? [])
    .catch(() => []);

// A queue saved before tracks carried their year has to ask for it.
async function seedYear(seed: QueueTrack): Promise<number | undefined> {
  if (seed.year) return seed.year;
  return getSong(seed.id)
    .then((rsp) => rsp.song?.year || undefined)
    .catch(() => undefined);
}

async function decadeSongs({ seed, count }: StyleContext, accept: Accept) {
  const year = await seedYear(seed);
  if (!year) return [];
  const fromYear = Math.floor(year / 10) * 10;
  const toYear = fromYear + 9;
  const draw = async (genre?: string) =>
    accept(
      (await randomSongs({ fromYear, toYear, genre })).filter(
        (song) => !song.year || (song.year >= fromYear && song.year <= toYear),
      ),
    );
  const genre: string | undefined = seed.genres?.[0]?.name ?? seed.genre;
  const sameGenre = genre ? await draw(genre) : [];
  return sameGenre.length >= count
    ? sameGenre
    : [...sameGenre, ...(await draw())];
}

async function eclecticSongs(
  { seed, queue, at, count }: StyleContext,
  accept: Accept,
) {
  const [similar, random] = await Promise.all([
    similarTo(seed, ECLECTIC_SIMILAR_POOL),
    currentLibraryCapabilities().songLists ? randomSongs() : [],
  ]);
  const heard = new Set(
    [seed, ...queue.slice(Math.max(0, at - NEARBY_ARTISTS), at + 1)].map(
      (track) => mixArtistKey(asChild(track)),
    ),
  );
  const skipped = Math.min(ECLECTIC_SKIPPED, Math.floor(similar.length / 3));
  const other = (songs: Child[]) =>
    accept(songs).filter((song) => !heard.has(mixArtistKey(song)));
  const lessObvious = other(similar.slice(skipped));
  // The limits come before the cut: a small library draws the same few artists.
  const anything = curateMix(
    other(random),
    { target: Math.max(lessObvious.length, count), ...ECLECTIC_LIMITS },
    Math.random,
  );
  return [...lessObvious, ...anything];
}

const SOURCES: Record<
  TailStyle,
  (context: StyleContext, accept: Accept) => Promise<Child[]>
> = {
  similar: similarSongs,
  sameArtist: artistSongs,
  sameDecade: decadeSongs,
  eclectic: eclecticSongs,
};

function limitsFor(
  style: TailStyle,
  pool: readonly Child[],
  count: number,
): Omit<CurateMixOptions, "target"> {
  if (style === "sameArtist") {
    return { maxPerArtist: count, maxPerAlbum: count, minSpacing: 0 };
  }
  if (style === "eclectic") {
    return ECLECTIC_LIMITS;
  }
  return {
    maxPerArtist: adaptiveArtistCap(pool, count, { floor: 1, ceiling: count }),
    maxPerAlbum: count,
    minSpacing: 2,
  };
}

/** Songs in `style` that follow on from the seed, in no meaningful order. */
export async function fetchStyledSongs(
  style: TailStyle,
  context: StyleContext,
): Promise<Child[]> {
  const pool = await SOURCES[style](context, acceptFor(context));
  return curateMix(
    pool,
    { target: context.count, ...limitsFor(style, pool, context.count) },
    Math.random,
  );
}

// Spread over the whole path, so it still leads all the way across.
function spread(songs: Child[], count: number): Child[] {
  if (songs.length <= count) return songs;
  const step = (songs.length + 1) / (count + 1);
  return Array.from(
    { length: count },
    (_, i) => songs[Math.round((i + 1) * step) - 1],
  );
}

// Both ends come back too, and count towards the length.
async function pathSongs(
  context: StyleContext,
  next: QueueTrack,
): Promise<Child[]> {
  const accept = acceptFor(context);
  const between = async (length: number) => {
    const matches = await findSonicPath(context.seed.id, next.id, {
      count: length,
    })
      .then((rsp) => rsp.sonicPath?.sonicMatch ?? [])
      .catch(() => []);
    const songs = await withinSelectedLibraries(
      dedupeSongs(accept(matches.map((match) => match.entry))),
      selectedMusicFolderIds(),
    );
    return { linked: matches.length > 0, songs };
  };
  const direct = await between(context.count + 2);
  if (!direct.linked || direct.songs.length >= context.count) {
    return direct.songs.slice(0, context.count);
  }
  // The shortest way between two songs of an album rarely leaves the album.
  const detour = await between(LONGER_PATH);
  return detour.songs.length > direct.songs.length
    ? spread(detour.songs, context.count)
    : direct.songs;
}

// A plain server may know nothing similar to a song, and a song may have no
// year: its artist's own songs are there on every server.
const FALLBACKS: readonly TailStyle[] = ["similar", "sameArtist"];

/** Songs to play between the seed and `next`, in playing order. */
export async function fetchSongsBetween(
  style: QueueStyle,
  context: StyleContext,
  next: QueueTrack,
): Promise<Child[]> {
  const picked =
    style === "path"
      ? await pathSongs(context, next)
      : await fetchStyledSongs(style, context);
  if (picked.length > 0) return picked;
  for (const fallback of FALLBACKS) {
    if (fallback === style) continue;
    const songs = await fetchStyledSongs(fallback, context);
    if (songs.length > 0) return songs;
  }
  return [];
}
