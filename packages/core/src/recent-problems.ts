import { type DiagnosticsEntry, TOGETHER } from "./diagnostics.ts";
import { silenceLimits } from "./player.ts";

/** One problem in Settings → Diagnostics. Entries that come down to the same are one. */
export type RecentProblem = {
  /** The entry to get the words from. */
  readonly entry: DiagnosticsEntry;
  readonly from: number;
  readonly until: number;
};

/** What fails together is noted within this time. */
const AT_ONCE_MILLIS = 2000;
/** Asking a Source about a broken file takes no longer than this. */
const ASKING_MILLIS = silenceLimits.neverStarted;

/** What went wrong lately, the latest first. */
export function recentProblems(
  entries: ReadonlyArray<DiagnosticsEntry>,
  /** What a listener reads about it. Without words, it only says something to a developer. */
  wordsOf: (entry: DiagnosticsEntry) => string | undefined,
): ReadonlyArray<RecentProblem> {
  const told = entries.filter((entry) => wordsOf(entry) !== undefined);
  const playerProblems = told.filter(({ error, item }) => error === "PlayerFailure" && item);
  const found: Array<RecentProblem> = [];
  const latest = new Map<string, number>();
  for (const entry of [...told].sort((one, other) => one.time - other.time)) {
    const { time, until, item, error, reason } = entry;
    // A command that fails because of what plays doesn't always know what that is, but the player does.
    const isToldBetter =
      error === "PlayerFailure" &&
      item === undefined &&
      playerProblems.some(
        (other) =>
          (other.reason === reason && Math.abs(other.until - until) <= AT_ONCE_MILLIS) ||
          // The player's own is written once the Source was asked, and can then name another reason.
          (other.until >= until && other.until - until <= ASKING_MILLIS),
      );
    if (isToldBetter) continue;
    const key = JSON.stringify([wordsOf(entry), item]);
    const index = latest.get(key);
    const before = index === undefined ? undefined : found[index];
    // A problem that is back within this time never really went away.
    if (index !== undefined && before && time - before.until <= TOGETHER) {
      found[index] = { ...before, until: Math.max(before.until, until) };
    } else {
      latest.set(key, found.length);
      found.push({ entry, from: time, until });
    }
  }
  return found.sort((one, other) => other.until - one.until);
}
