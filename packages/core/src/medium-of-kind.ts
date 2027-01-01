import type { Medium } from "./player.ts";

/** The Medium of each kind of item that Home and search mix. */
export const mediumOfKind = {
  queue: "music",
  artist: "music",
  album: "music",
  track: "music",
  playlist: "music",
  genre: "music",
  book: "audiobook",
  author: "audiobook",
  series: "audiobook",
  collection: "audiobook",
  show: "podcast",
  episode: "podcast",
} as const satisfies Readonly<Record<string, Medium>>;

/** What is played of each Medium. */
export const kindOfMedium = { music: "track", audiobook: "book", podcast: "episode" } as const;
