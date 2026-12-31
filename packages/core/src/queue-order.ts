import type { Track } from "./sources.ts";

/** So that Navidrome can always save the Queue. docs/listening.md#what-goes-in-the-queue */
export const MOST_TRACKS = 5000;

/** The Queue's Tracks in the order they play, with the current one at `index`. */
export interface QueueOrder {
  readonly tracks: ReadonlyArray<Track>;
  readonly index: number;
  /** While shuffled, a number for each Track. Sorting by it gives the order from before. */
  readonly unshuffled: ReadonlyArray<number> | undefined;
}

/** Right after the current Track, or after all the others. */
export type AddedWhere = "next" | "last";

export function addTracks(
  { tracks, index, unshuffled }: QueueOrder,
  added: ReadonlyArray<Track>,
  where: AddedWhere,
): QueueOrder {
  const insert = <Item>(list: ReadonlyArray<Item>, items: ReadonlyArray<Item>) =>
    list.toSpliced(where === "next" ? index + 1 : list.length, 0, ...items);
  // Next to the same Track once it is un-shuffled too.
  const from =
    1 +
    (where === "next"
      ? (unshuffled?.[index] ?? 0)
      : (unshuffled?.reduce((one, other) => Math.max(one, other), 0) ?? 0));
  return {
    tracks: insert(tracks, added),
    index,
    unshuffled:
      unshuffled &&
      insert(
        unshuffled.map((number) => (number < from ? number : number + added.length)),
        added.map((_, at) => from + at),
      ),
  };
}

/** The Queue with its Tracks in another order, or with fewer. Without the current one, `index` is -1. */
const reorder = (
  { tracks, index, unshuffled }: QueueOrder,
  /** Where each Track was before. */
  positions: ReadonlyArray<number>,
): QueueOrder => ({
  tracks: positions.flatMap((at) => tracks[at] ?? []),
  index: positions.indexOf(index),
  unshuffled: unshuffled && positions.flatMap((at) => unshuffled[at] ?? []),
});

const without = ({ tracks }: QueueOrder, position: number) =>
  Array.from(tracks.keys()).filter((at) => at !== position);

/** Puts a Track at `to`, or right after the current one. */
export function moveTrack(queue: QueueOrder, from: number, to: number | "next"): QueueOrder {
  if (to === "next" && from === queue.index) return queue;
  const positions = without(queue, from);
  positions.splice(to === "next" ? positions.indexOf(queue.index) + 1 : to, 0, from);
  return reorder(queue, positions);
}

export const removeTrack = (queue: QueueOrder, position: number) =>
  reorder(queue, without(queue, position));

/** Without some Tracks. If the current one is among them, the next that stays takes its place. */
export function leaveOut(
  queue: QueueOrder,
  isOut: (track: Track, position: number) => boolean,
): QueueOrder {
  const positions = Array.from(queue.tracks.keys()).filter((at) => {
    const track = queue.tracks[at];
    return track && !isOut(track, at);
  });
  if (positions.length === queue.tracks.length) return queue;
  const rest = reorder(queue, positions);
  if (rest.index >= 0) return rest;
  return {
    ...rest,
    index: Math.max(
      0,
      positions.findIndex((at) => at > queue.index),
    ),
  };
}

/** Starts with the current Track, so that all the others are still to come. */
export function shuffleTracks(
  queue: QueueOrder,
  /** Every position, in a random order. */
  random: ReadonlyArray<number>,
): QueueOrder {
  const others = random.filter((at) => at !== queue.index);
  const positions = [queue.index, ...others].slice(0, MOST_TRACKS);
  return { ...reorder(queue, positions), unshuffled: positions };
}

export function unshuffleTracks(queue: QueueOrder): QueueOrder {
  const { unshuffled = [] } = queue;
  const positions = Array.from(unshuffled.keys()).sort(
    (one, other) => (unshuffled[one] ?? 0) - (unshuffled[other] ?? 0),
  );
  return reorder({ ...queue, unshuffled: undefined }, positions);
}

/** A row of the Queue that is dragged by its handle. */
export interface RowDrag {
  readonly from: number;
  /** The gap where the row would go: before the row with this index. */
  readonly gap: number;
}

/** Where the row goes when it is let go of, or nothing when it stays. */
export function droppedAt({ from, gap }: RowDrag) {
  const to = gap > from ? gap - 1 : gap;
  return to === from ? undefined : to;
}

/** A key for each row of a list. It tells apart rows with the same Track, and stays with one that moves. */
export function rowKeys(tracks: ReadonlyArray<Track>) {
  const seen = new Map<string, number>();
  return tracks.map(({ id }) => {
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return `${count} ${id}`;
  });
}
