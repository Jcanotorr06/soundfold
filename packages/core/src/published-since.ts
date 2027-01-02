import type { Episode } from "./sources.ts";

const HOUR = 3_600_000;

/**
 * Whether it was published since then. One without a date isn't known to be new, and a feed can have a date
 * that is years away.
 */
export const isPublishedSince = (
  { publishedAt }: Pick<Episode, "publishedAt">,
  since: number,
  now: number,
) => publishedAt !== undefined && publishedAt >= since && publishedAt < now + HOUR;
