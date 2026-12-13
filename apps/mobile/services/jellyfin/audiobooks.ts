import type { AxiosRequestConfig } from "axios";
import jellyfinApiInstance, {
  type JellyfinRequestFlags,
} from "@/services/jellyfin/index";
import type {
  BaseItemDto,
  JellyfinItemsResult,
} from "@/services/jellyfin/types";
import { useAuthBase } from "@/stores/auth";

// Audiobooks live in Jellyfin's "books" libraries, where every audio file is an
// `AudioBook` item (never `Audio`, so the music queries never see them). A book
// split over several files is not grouped by the server: each file is its own
// item, and that is how they are shown here too. Chapters, the Author/Narrator
// people and the description are read from the tags by 12.0 and later only.

export const TICKS_PER_SECOND = 10_000_000;

export const AUDIOBOOK_FIELDS =
  "DateCreated,Genres,People,Overview,PremiereDate,ProductionYear";
const DETAIL_FIELDS = `${AUDIOBOOK_FIELDS},Chapters,Studios,CanDelete,MediaSources`;

const flags = (
  value: AxiosRequestConfig & JellyfinRequestFlags,
): AxiosRequestConfig => value;

function userId(): string {
  return useAuthBase.getState().jellyfinUserId ?? "";
}

export interface JellyfinBookLibrary {
  id: string;
  name: string;
}

/** The user's books libraries that hold at least one audiobook. */
export async function getAudiobookLibraries(): Promise<JellyfinBookLibrary[]> {
  const views = await jellyfinApiInstance.get<JellyfinItemsResult>(
    "/UserViews",
    { params: { UserId: userId() } },
  );
  const books = (views.data?.Items ?? []).filter(
    (view) => view.CollectionType === "books",
  );
  const counted = await Promise.all(
    books.map(async (library) => {
      const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>("/Items", {
        params: {
          UserId: userId(),
          ParentId: library.Id,
          Recursive: true,
          IncludeItemTypes: "AudioBook",
          Limit: 0,
        },
      });
      return (rsp.data?.TotalRecordCount ?? 0) > 0
        ? { id: library.Id, name: library.Name ?? "" }
        : null;
    }),
  );
  return counted.filter((library): library is JellyfinBookLibrary => !!library);
}

export type AudiobookItemsParams = Record<
  string,
  string | number | boolean | undefined
>;

export async function getAudiobookItems(
  params: AudiobookItemsParams,
): Promise<JellyfinItemsResult> {
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>(
    "/Items",
    flags({
      params: {
        UserId: userId(),
        Recursive: true,
        IncludeItemTypes: "AudioBook",
        Fields: AUDIOBOOK_FIELDS,
        EnableUserData: true,
        ...params,
      },
      notFoundIsExpected: !!params.ParentId,
    }),
  );
  return rsp.data ?? { Items: [] };
}

export async function getAudiobookItem(id: string): Promise<BaseItemDto> {
  const rsp = await jellyfinApiInstance.get<BaseItemDto>(
    `/Items/${id}`,
    flags({
      params: { UserId: userId(), Fields: DETAIL_FIELDS },
      notFoundIsExpected: true,
    }),
  );
  return rsp.data;
}

/** Books started and not finished, most recently played first. */
export async function getResumingAudiobooks(
  limit: number,
): Promise<BaseItemDto[]> {
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>(
    "/UserItems/Resume",
    {
      params: {
        UserId: userId(),
        IncludeItemTypes: "AudioBook",
        Fields: AUDIOBOOK_FIELDS,
        EnableUserData: true,
        Limit: limit,
      },
    },
  );
  return rsp.data?.Items ?? [];
}

// /Artists/AlbumArtists spans every library unless scoped (#245), and takes a
// single parent, so authors are read per books library. The album artist is the
// author on 10.11 too, where the Author people don't exist yet.
export async function getAudiobookAuthors(
  libraryIds: string[],
  params: AudiobookItemsParams = {},
): Promise<BaseItemDto[]> {
  const lists = await Promise.all(
    libraryIds.map(async (libraryId) => {
      const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>(
        "/Artists/AlbumArtists",
        flags({
          params: {
            UserId: userId(),
            ParentId: libraryId,
            Fields: "Overview",
            EnableUserData: true,
            ...params,
          },
          notFoundIsExpected: true,
        }),
      );
      return rsp.data?.Items ?? [];
    }),
  );
  const seen = new Set<string>();
  return lists.flat().filter((author) => {
    if (seen.has(author.Id)) return false;
    seen.add(author.Id);
    return true;
  });
}

export async function getJellyfinItem(id: string): Promise<BaseItemDto> {
  const rsp = await jellyfinApiInstance.get<BaseItemDto>(
    `/Items/${id}`,
    flags({
      params: { UserId: userId(), Fields: "Overview" },
      notFoundIsExpected: true,
    }),
  );
  return rsp.data;
}

export async function getAudiobookGenres(): Promise<string[]> {
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>("/Genres", {
    params: { UserId: userId(), IncludeItemTypes: "AudioBook" },
  });
  return (rsp.data?.Items ?? [])
    .map((genre) => genre.Name ?? "")
    .filter((name) => !!name);
}

// Only audiobooks carry Narrator people, so the server-wide list is the books'.
export async function getAudiobookNarrators(): Promise<string[]> {
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>("/Persons", {
    params: { UserId: userId(), PersonTypes: "Narrator" },
  });
  return (rsp.data?.Items ?? [])
    .map((person) => person.Name ?? "")
    .filter((name) => !!name);
}

const COLLECTION_COUNT_BATCH = 6;

/** Collections (box sets) holding at least one audiobook, with that count. */
export async function getAudiobookCollections(): Promise<
  { item: BaseItemDto; bookCount: number }[]
> {
  const sets = await jellyfinApiInstance.get<JellyfinItemsResult>("/Items", {
    params: {
      UserId: userId(),
      Recursive: true,
      IncludeItemTypes: "BoxSet",
      Fields: "ChildCount,Overview",
      SortBy: "SortName",
    },
  });
  // Jellyfin can't say which box sets hold books, so each is counted; a few at
  // a time, as movie and show collections can number in the hundreds.
  const candidates = (sets.data?.Items ?? []).filter(
    (set) => (set.ChildCount ?? 1) > 0,
  );
  const counted: { item: BaseItemDto; bookCount: number }[] = [];
  for (let i = 0; i < candidates.length; i += COLLECTION_COUNT_BATCH) {
    counted.push(
      ...(await Promise.all(
        candidates.slice(i, i + COLLECTION_COUNT_BATCH).map(async (set) => {
          const books = await getAudiobookItems({ ParentId: set.Id, Limit: 0 });
          return { item: set, bookCount: books.TotalRecordCount ?? 0 };
        }),
      )),
    );
  }
  return counted.filter((entry) => entry.bookCount > 0);
}

export interface PlaybackReport {
  itemId: string;
  playSessionId: string;
  positionSeconds: number;
  isPaused?: boolean;
}

function playbackBody({
  itemId,
  playSessionId,
  positionSeconds,
  isPaused,
}: PlaybackReport) {
  return {
    ItemId: itemId,
    PlaySessionId: playSessionId,
    PositionTicks: Math.round(positionSeconds * TICKS_PER_SECOND),
    IsPaused: isPaused ?? false,
    CanSeek: true,
    PlayMethod: "DirectPlay",
  };
}

export async function reportAudiobookStart(report: PlaybackReport) {
  await jellyfinApiInstance.post("/Sessions/Playing", playbackBody(report));
}

export async function reportAudiobookProgress(report: PlaybackReport) {
  await jellyfinApiInstance.post(
    "/Sessions/Playing/Progress",
    playbackBody(report),
  );
}

export async function reportAudiobookStopped(report: PlaybackReport) {
  await jellyfinApiInstance.post(
    "/Sessions/Playing/Stopped",
    playbackBody(report),
  );
}

export interface AudiobookUserData {
  PlaybackPositionTicks?: number;
  Played?: boolean;
  LastPlayedDate?: string;
  IsFavorite?: boolean;
}

export async function getAudiobookUserData(
  itemId: string,
): Promise<AudiobookUserData> {
  const rsp = await jellyfinApiInstance.get<AudiobookUserData>(
    `/UserItems/${itemId}/UserData`,
    flags({ params: { UserId: userId() }, notFoundIsExpected: true }),
  );
  return rsp.data ?? {};
}

// Playback reports go through the server's resume rules, which for audiobooks
// drop a position in the first 5 minutes and call the last 5 finished. Writing
// the user data directly stores the position as it is.
export async function saveAudiobookPosition(
  itemId: string,
  {
    positionSeconds,
    played,
    at,
  }: { positionSeconds: number; played: boolean; at: number },
) {
  await jellyfinApiInstance.post(
    `/UserItems/${itemId}/UserData`,
    {
      PlaybackPositionTicks: played
        ? 0
        : Math.round(positionSeconds * TICKS_PER_SECOND),
      Played: played,
      LastPlayedDate: new Date(at).toISOString(),
    },
    { params: { UserId: userId() } },
  );
}

export async function setAudiobookPlayed(itemId: string, played: boolean) {
  if (played) {
    await jellyfinApiInstance.post(`/UserPlayedItems/${itemId}`, null, {
      params: { UserId: userId() },
    });
    return;
  }
  // Clears the position too: the book starts over.
  await jellyfinApiInstance.delete(`/UserPlayedItems/${itemId}`, {
    params: { UserId: userId() },
  });
}

export async function setJellyfinFavorite(itemId: string, favorite: boolean) {
  const path = `/UserFavoriteItems/${itemId}`;
  const config = { params: { UserId: userId() } };
  if (favorite) await jellyfinApiInstance.post(path, null, config);
  else await jellyfinApiInstance.delete(path, config);
}

/** Removes the book from the library and its file from the server's disk. */
export async function deleteAudiobookItem(itemId: string) {
  await jellyfinApiInstance.delete(
    `/Items/${itemId}`,
    flags({ refusalIsExpected: true }),
  );
}
