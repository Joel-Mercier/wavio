jest.mock("@/services/jellyfin/audiobooks", () => ({
  TICKS_PER_SECOND: 10_000_000,
}));
jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ serverType: "jellyfin" }) },
}));
jest.mock("@/stores/jellyfinAudiobooks", () => ({
  useJellyfinAudiobooksBase: { getState: () => ({ libraries: [] }) },
}));

import {
  jellyfinBookDetail,
  jellyfinProgress,
  jellyfinSnapshot,
} from "@/services/audiobooks/jellyfin";
import type { BaseItemDto } from "@/services/jellyfin/types";

const TICKS = 10_000_000;

const item = {
  Id: "abc",
  Name: "Metamorphosis",
  Type: "AudioBook",
  AlbumArtist: "Franz Kafka",
  AlbumArtists: [{ Id: "kafka", Name: "Franz Kafka" }],
  People: [
    { Name: "Franz Kafka", Type: "Author" },
    { Name: "David Barnes", Type: "Narrator" },
  ],
  RunTimeTicks: 600 * TICKS,
  ImageTags: { Primary: "tag" },
  Container: "mov,mp4,m4a,3gp,3g2,mj2",
  MediaSources: [{ Container: "m4b", Size: 1234 }],
  Chapters: [
    { Name: "Two", StartPositionTicks: 300 * TICKS },
    { Name: "One", StartPositionTicks: 0 },
    { Name: "Leftover", StartPositionTicks: 900 * TICKS },
  ],
  UserData: {
    PlaybackPositionTicks: 120 * TICKS,
    Played: false,
    IsFavorite: true,
    LastPlayedDate: "2026-12-01T10:00:00.000Z",
  },
} as unknown as BaseItemDto;

describe("Jellyfin audiobook mappers", () => {
  it("makes one-file snapshots under a prefixed id", () => {
    const snapshot = jellyfinSnapshot(item);
    expect(snapshot).toMatchObject({
      itemId: "jf:abc",
      title: "Metamorphosis",
      author: "Franz Kafka",
      narrator: "David Barnes",
      duration: 600,
      files: [
        {
          index: 1,
          ino: "abc",
          startOffset: 0,
          duration: 600,
          ext: "m4b",
          mimeType: "audio/mp4",
          size: 1234,
        },
      ],
    });
  });

  it("takes the file's extension over a demuxer list", () => {
    const snapshot = jellyfinSnapshot({
      ...item,
      MediaSources: [{ Container: "mov,mp4,m4a,3gp,3g2,mj2", Size: 1 }],
      Path: "/media/books/Metamorphosis.m4b",
    } as BaseItemDto);
    expect(snapshot?.files[0]).toMatchObject({
      ext: "m4b",
      mimeType: "audio/mp4",
    });
  });

  it("orders chapters and drops those past the end", () => {
    expect(jellyfinSnapshot(item)?.chapters).toEqual([
      { start: 0, end: 300, title: "One" },
      { start: 300, end: 600, title: "Two" },
    ]);
  });

  it("reads progress from the user data", () => {
    expect(jellyfinProgress(item)).toEqual({
      progress: 0.2,
      currentTime: 120,
      duration: 600,
      isFinished: false,
      updatedAt: Date.parse("2026-12-01T10:00:00.000Z"),
    });
    expect(
      jellyfinProgress({
        ...item,
        UserData: { PlaybackPositionTicks: 0, Played: true },
      } as BaseItemDto),
    ).toMatchObject({ progress: 1, currentTime: 600, isFinished: true });
    expect(
      jellyfinProgress({
        ...item,
        UserData: { PlaybackPositionTicks: 0, Played: false },
      } as BaseItemDto),
    ).toBeUndefined();
  });

  it("deletes files with the book and has no series", () => {
    expect(jellyfinBookDetail(item)).toMatchObject({
      id: "jf:abc",
      authors: [{ id: "jf:kafka", name: "Franz Kafka" }],
      series: [],
      deleteRemovesFiles: true,
      canDelete: false,
      isFavorite: true,
      hasAudio: true,
    });
  });
});
