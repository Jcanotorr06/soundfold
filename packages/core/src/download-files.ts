import * as Schema from "effect/Schema";
import type { SpokenItem, SpokenMedia } from "./sources.ts";
import type { SourceKind } from "./storage.ts";

/** When the listener or Soundfold asked for it. Missing after the record of it was lost. */
const addedAt = Schema.optionalKey(Schema.Finite);

/** One thing that was Downloaded, with what it takes to find its files again. */
export const Download = Schema.Union([
  Schema.Struct({
    addedAt,
    kind: Schema.Literals(["track", "album", "playlist"]),
    id: Schema.NonEmptyString,
    /** Those that it had then. */
    trackIds: Schema.Array(Schema.NonEmptyString),
  }),
  Schema.Struct({
    addedAt,
    kind: Schema.Literal("book"),
    id: Schema.NonEmptyString,
    fileCount: Schema.Int.check(Schema.isGreaterThan(0)),
  }),
  Schema.Struct({
    addedAt,
    kind: Schema.Literal("episode"),
    id: Schema.NonEmptyString,
    /** The server keeps an Episode with its Show. */
    showId: Schema.NonEmptyString,
    /** Soundfold Downloaded it by itself, and removes it once it was heard. */
    automatic: Schema.optionalKey(Schema.Literal(true)),
  }),
]);
export type Download = typeof Download.Type;
/** @public */
export type DownloadItem = Pick<Download, "kind" | "id">;

/** One file of a Book or an Episode, as the server has it. */
export interface SpokenFile {
  /** What the Downloader calls it. */
  readonly key: string;
  readonly item: SpokenMedia;
  /** Which of the Book's files it is, and of how many. */
  readonly index: number;
  readonly count: number;
}
/** A file that at least one Download needs. */
export type FileToKeep =
  | { readonly key: string; readonly item: { readonly kind: "track"; readonly id: string } }
  | SpokenFile;

export const isAutomatic = (download: Download) =>
  download.kind === "episode" && download.automatic === true;

export const nameOf = ({ kind, id }: DownloadItem) => `${kind}/${id}`;
/** Gives the list from before for as long as it has the same items, so that a screen isn't drawn again. */
export function keepingList() {
  let kept: ReadonlyArray<DownloadItem> = [];
  return (now: ReadonlyArray<DownloadItem>) => {
    const isSame =
      now.length === kept.length &&
      now.every((item, at) => nameOf(item) === nameOf(kept[at] ?? item));
    if (!isSame) kept = now.map(({ kind, id }) => ({ kind, id }));
    return kept;
  };
}
export const isSpokenFile = (file: FileToKeep): file is SpokenFile => file.item.kind !== "track";
export const isSpokenDownload = (item: DownloadItem): item is SpokenItem =>
  item.kind === "book" || item.kind === "episode";

const trackFile = (id: string): FileToKeep => ({
  key: `track-${id}`,
  item: { kind: "track", id },
});
// The key has all that it takes to know what the file is of, for when the record of it is lost.
const bookFile = (id: string, index: number, count: number): SpokenFile => ({
  key: `book-${index}-${count}-${id}`,
  item: { kind: "book", id },
  index,
  count,
});
const episodeFile = (id: string, showId: string): SpokenFile => ({
  key: `episode-${showId}~${id}`,
  item: { kind: "episode", id, showId },
  index: 0,
  count: 1,
});

/** Whether a file of the device belongs to a Source, by its key. */
export const isOfSource: Readonly<Record<SourceKind, (key: string) => boolean>> = {
  music: (key) => key.startsWith("track-"),
  "books-and-shows": (key) => /^(?:book|episode)-/u.test(key),
};

export const trackKey = (id: string) => trackFile(id).key;

/** In the order in which they are heard. */
export function filesOf(download: Download): ReadonlyArray<FileToKeep> {
  switch (download.kind) {
    case "track":
    case "album":
    case "playlist":
      return download.trackIds.map(trackFile);
    case "book": {
      const { id, fileCount } = download;
      return Array.from({ length: fileCount }, (_, index) => bookFile(id, index, fileCount));
    }
    case "episode":
      return [episodeFile(download.id, download.showId)];
  }
}

/** What to Download for a file to be needed, if it is the key of one. */
export function downloadFor(key: string): Download | undefined {
  const [, trackId] = /^track-(.+)$/su.exec(key) ?? [];
  if (trackId !== undefined) return { kind: "track", id: trackId, trackIds: [trackId] };
  const [, showId, episodeId] = /^episode-([^~]+)~(.+)$/su.exec(key) ?? [];
  if (showId !== undefined && episodeId !== undefined)
    return { kind: "episode", id: episodeId, showId };
  const [, count, bookId] = /^book-\d+-([1-9]\d*)-(.+)$/su.exec(key) ?? [];
  if (bookId !== undefined) return { kind: "book", id: bookId, fileCount: Number(count) };
  return undefined;
}
