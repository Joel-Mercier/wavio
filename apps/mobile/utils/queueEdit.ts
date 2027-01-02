import type useQueue from "@/stores/queue";
import { claimMixedIn, type QueueTrack } from "@/stores/queue";

type QueueSnapshot = Pick<
  ReturnType<typeof useQueue.getState>,
  "queue" | "currentIndex"
>;

// Rows carry a uid of their own: a positional key would change for every row
// between the two positions on each drop (throwing away the list's recycled
// rows), and the queue can hold the same track twice, so the track id alone is
// not unique either. The lane boundary is a row of its own so the split stays
// visible while dragging and moving a track across it is what changes its
// lane, rather than a silent demotion on Done.
export type EditRow =
  | { kind: "track"; uid: string; track: QueueTrack }
  | { kind: "divider"; uid: "divider" };

type LiveTrack = { uid: string; id: string; inLane: boolean };

/**
 * The rows being edited, and the upcoming tracks of the live queue they started
 * from. A row the listener removed stays in `live` until the queue moves on.
 */
export type QueueEdit = {
  rows: EditRow[];
  live: LiveTrack[];
};

const LANE_DIVIDER: EditRow = { kind: "divider", uid: "divider" };

let lastUid = 0;
const toRow = (track: QueueTrack): EditRow => ({
  kind: "track",
  uid: `${track.id}:${++lastUid}`,
  track,
});

const isSame = (live: LiveTrack, track: QueueTrack) =>
  live.id === track.id && live.inLane === Boolean(track.queuedManually);

const upcomingOf = ({ queue, currentIndex }: QueueSnapshot) =>
  queue.slice(currentIndex == null ? 0 : currentIndex + 1);

const dividerIndex = (rows: readonly EditRow[]) =>
  rows.findIndex((row) => row.kind === "divider");

export function startQueueEdit(state: QueueSnapshot): QueueEdit {
  return followQueue({ rows: [], live: [] }, state);
}

/**
 * Carries over what changed in the live queue since: the track moved on, songs
 * were added or removed elsewhere. The listener's own edits are left alone.
 */
export function followQueue(edit: QueueEdit, state: QueueSnapshot): QueueEdit {
  const { live } = edit;
  const upcoming = upcomingOf(state);

  // From the end first: a track change shifts the front.
  let tail = 0;
  const shortest = Math.min(live.length, upcoming.length);
  while (
    tail < shortest &&
    isSame(live[live.length - 1 - tail], upcoming[upcoming.length - 1 - tail])
  ) {
    tail++;
  }
  let start = 0;
  while (start < shortest - tail && isSame(live[start], upcoming[start])) {
    start++;
  }
  const removed = live.slice(start, live.length - tail);
  const added = upcoming.slice(start, upcoming.length - tail);
  if (removed.length === 0 && added.length === 0) return edit;

  const gone = new Set(removed.map(({ uid }) => uid));
  let rows = edit.rows.filter((row) => !gone.has(row.uid));
  // The lane has played through, or going back a track ended it.
  if (removed.length > 0 && rows[0]?.kind === "divider") rows = rows.slice(1);

  const addedRows = added.map(toRow);
  const inLane = addedRows.filter((_, i) => added[i].queuedManually);
  const inContext = addedRows.filter((_, i) => !added[i].queuedManually);

  const atEnd = start > 0 && start === live.length;
  const before = new Set(live.slice(0, start).map(({ uid }) => uid));
  const anchor = atEnd
    ? rows.length
    : rows.findLastIndex((row) => before.has(row.uid)) + 1;
  if (inContext.length > 0) {
    rows.splice(Math.max(anchor, dividerIndex(rows) + 1), 0, ...inContext);
  }
  if (inLane.length > 0) {
    const divider = dividerIndex(rows);
    if (divider === -1) rows.unshift(...inLane, LANE_DIVIDER);
    else rows.splice(Math.min(anchor, divider), 0, ...inLane);
  }

  return {
    rows,
    live: [
      ...live.slice(0, start),
      ...addedRows.map(({ uid }, i) => ({
        uid,
        id: added[i].id,
        inLane: Boolean(added[i].queuedManually),
      })),
      ...live.slice(live.length - tail),
    ],
  };
}

/** The whole queue as edited, or null when that changes nothing. */
export function editedQueue(
  edit: QueueEdit,
  state: QueueSnapshot,
): QueueTrack[] | null {
  const { rows } = followQueue(edit, state);
  const { queue, currentIndex } = state;
  // Everything above the divider is the lane, everything below is context.
  const dividerAt = dividerIndex(rows);
  const upcoming: QueueTrack[] = [];
  rows.forEach((row, index) => {
    if (row.kind !== "track") return;
    const inLane = index < dividerAt;
    if (inLane === Boolean(row.track.queuedManually)) {
      upcoming.push(row.track);
      return;
    }
    const { queuedManually: _, ...track } = inLane
      ? claimMixedIn(row.track)
      : row.track;
    upcoming.push(inLane ? { ...track, queuedManually: true } : track);
  });
  const next = [
    ...queue.slice(0, currentIndex == null ? 0 : currentIndex + 1),
    ...upcoming,
  ];
  const unchanged =
    next.length === queue.length && next.every((t, i) => t === queue[i]);
  return unchanged ? null : next;
}
