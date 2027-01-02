import type { MixOutlook } from "@/services/queueStyle/transitions";

export const QUEUE_STYLES = [
  "similar",
  "sameArtist",
  "sameDecade",
  "eclectic",
  "path",
] as const;

export type QueueStyle = (typeof QUEUE_STYLES)[number];

export const SONGS_BETWEEN_OPTIONS = [0, 1, 2, 3] as const;

export type SongsBetween = (typeof SONGS_BETWEEN_OPTIONS)[number];

export type QueueStyleSupport = Record<QueueStyle, boolean>;

/** `sonic` is the server's `sonicSimilarity` extension. */
export function queueStyleSupport({
  songLists,
  sonic,
}: {
  songLists: boolean;
  sonic: boolean;
}): QueueStyleSupport {
  return {
    similar: true,
    sameArtist: true,
    sameDecade: songLists,
    eclectic: true,
    path: sonic,
  };
}

// The setting is app-wide while support is per server, so a style this server
// can't do falls back without forgetting the listener's pick.
export function effectiveQueueStyle(
  style: QueueStyle,
  support: QueueStyleSupport,
): QueueStyle {
  return support[style] ? style : "similar";
}

// A path needs a song at both ends, so past the last track it is just similar.
export type TailStyle = Exclude<QueueStyle, "path">;

export function tailStyleOf(style: QueueStyle | null): TailStyle {
  return style === null || style === "path" ? "similar" : style;
}

export type QueueStylePause =
  | "notMusic"
  | "offline"
  | "nothingSelected"
  | "nothingLeft"
  | "repeatOne"
  | "repeatAll"
  | "jukebox"
  | "jukeboxRepeatAll";

export type QueueStyleState = {
  /** Songs are being added to the current queue, or will be. */
  active: boolean;
  between: boolean;
  /** More songs are still to come between those already queued. */
  inserting: boolean;
  atEnd: boolean;
  /** Why an enabled style adds nothing right now. */
  paused: QueueStylePause | null;
};

export function queueStyleState({
  enabled,
  songsBetween,
  endless,
  online,
  repeatMode,
  jukebox,
  playingOther,
  mix,
}: {
  enabled: boolean;
  songsBetween: SongsBetween;
  endless: boolean;
  online: boolean;
  repeatMode: "off" | "all" | "one";
  jukebox: boolean;
  /** A radio station, podcast or audiobook is playing. */
  playingOther: boolean;
  mix: MixOutlook;
}): QueueStyleState {
  const paused = (reason: QueueStylePause | null): QueueStyleState => ({
    active: false,
    between: false,
    inserting: false,
    atEnd: false,
    paused: reason,
  });
  if (!enabled) return paused(null);
  if (playingOther) return paused("notMusic");
  if (!online) return paused("offline");
  if (songsBetween === 0 && !endless) return paused("nothingSelected");
  if (repeatMode === "one") return paused("repeatOne");
  const canMix = songsBetween > 0 && !jukebox;
  const between = canMix && mix !== "none";
  const atEnd = endless && repeatMode === "off";
  if (!between && !atEnd) {
    if (canMix) return paused("nothingLeft");
    if (!jukebox) return paused("repeatAll");
    return paused(repeatMode === "all" ? "jukeboxRepeatAll" : "jukebox");
  }
  return {
    active: true,
    between,
    inserting: canMix && mix === "pending",
    atEnd,
    paused: null,
  };
}
