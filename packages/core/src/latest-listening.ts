import type { KeptQueue, QueueSharingState } from "./music-queue.ts";
import type { Progress, SharedQueue, SpokenItem } from "./sources.ts";

/** Resuming this soon is instant. After that, a newer Place is looked for first. */
export const CHECK_AFTER_MILLIS = 60_000;

/** A shorter move in the same Track, Book or Episode isn't worth a notice. docs/listening.md#checking-for-a-newer-place */
export const NOTICEABLE_SECONDS = 30;

/** Coming back to the app again and again doesn't ask the servers each time. */
export const LOOK_EVERY_MILLIS = 30_000;

/** How often a playing device saves the Queue for the others. */
export const SHARE_EVERY_MILLIS = 30_000;
/** What was heard is this much ahead of what the server has at most: the time between two saves, and a little. */
const SHARED_WITHIN_MILLIS = SHARE_EVERY_MILLIS + 10_000;

/** What the servers said was played last on any device. Each part is missing until its server has answered. */
export interface Elsewhere {
  /** Null if the server has no Queue. */
  queue?: SharedQueue | null;
  progress?: ReadonlyArray<SpokenItem & Progress>;
}

/**
 * Whether the server's Queue was played after the one here. If the server had what was heard here, any other
 * save is newer, however wrong its clock is. Otherwise the clocks have to say. Their difference is in
 * `clockAhead`, if it can be read.
 */
export function isPlayedLater(
  { savedAt }: SharedQueue,
  leftAt: KeptQueue["leftAt"],
  { at, seen }: QueueSharingState,
  clockAhead: number | undefined,
) {
  if (savedAt === seen) return false;
  if (leftAt === undefined) return true;
  if (clockAhead !== undefined) return savedAt - clockAhead > leftAt;
  return (at !== undefined && leftAt - at <= SHARED_WITHIN_MILLIS) || savedAt > leftAt;
}

export const hasSameTracks = (
  one: ReadonlyArray<{ readonly id: string }>,
  other: ReadonlyArray<{ readonly id: string }>,
) => one.length === other.length && one.every(({ id }, at) => id === other[at]?.id);
