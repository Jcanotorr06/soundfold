import { type Book, SourceFailure, type SourceEffect } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { idOf, reader } from "./read-items.ts";

/** Sends a request for the account that is signed in. A body defaults to POST. */
export type Ask = (
  name: string,
  path: string,
  body?: object,
  method?: "PATCH" | "DELETE",
) => SourceEffect<unknown>;

export const text = Schema.optionalKey(Schema.NullOr(Schema.String));
export const list = Schema.Array(Schema.Unknown);

/** What the server says about one file, as far as it tells whether a device can play it. */
export const AudioFormat = Schema.Struct({ mimeType: text, codec: text });
export const toFormat = ({ mimeType, codec }: typeof AudioFormat.Type) => ({
  ...(mimeType ? { contentType: mimeType } : {}),
  ...(codec ? { codec } : {}),
});
/** Each kind of audio once, because a Book can have hundreds of files. */
export function formatsOf(files: ReadonlyArray<typeof AudioFormat.Type>): Book["formats"] & object {
  const formats = files.map(toFormat);
  return Array.from(new Map(formats.map((format) => [JSON.stringify(format), format])).values());
}

const Libraries = Schema.Struct({
  libraries: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      name: text,
      mediaType: Schema.String,
      lastScan: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    }),
  ),
});
const Page = Schema.Struct({ results: list, total: Schema.Int });
const Details = Schema.Struct({ libraryItems: list });

/** The longest side in pixels. It is sharp on a Book's page, and one size means one copy to keep. */
const COVER_SIZE = 600;

// An item's last change is part of its cover's ID, because the server has no ID for the picture.
export const coverIdOf = (kind: "items" | "authors", id: string, updatedAt: number) =>
  `${kind}/${id}/${updatedAt}`;

/** Where the picture with this ID is. */
export function coverPath(coverId: string) {
  const [, kind, id, changed] = /^(items|authors)\/([\w-]+)\/(\d+)$/u.exec(coverId) ?? [];
  if (kind === undefined || id === undefined || changed === undefined) return undefined;
  const picture = kind === "items" ? "cover" : "image";
  // Only the width can be given without also making a wide cover higher.
  return `/api/${kind}/${id}/${picture}?width=${COVER_SIZE}&ts=${changed}`;
}

const invalidReply = () => new SourceFailure({ reason: "invalid-reply" });
export const decode =
  <Value>(schema: Schema.Codec<Value, unknown>) =>
  (reply: unknown) =>
    Schema.decodeUnknownEffect(schema)(reply).pipe(Effect.mapError(invalidReply));

export const chunksOf = <Item>(items: ReadonlyArray<Item>, size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

/**
 * Everything in a list, page by page. Something that leaves the list meanwhile moves the rest to
 * other pages, so it fails unless the list stayed as long as it was and each item came once.
 */
export const pages = (ask: Ask, name: string, path: string, size: number) =>
  Stream.suspend(() => {
    const seen = new Set<string>();
    let length: number | undefined;
    return Stream.paginate(0, (page) =>
      Effect.gen(function* () {
        const { results, total } = yield* ask(name, `${path}&limit=${size}&page=${page}`).pipe(
          Effect.flatMap(decode(Page)),
        );
        length ??= total;
        if (total !== length) return yield* invalidReply();
        // What has no ID counts too. It is reported as unreadable.
        results.forEach((raw, index) => seen.add(idOf(raw) ?? `${page}/${index}`));
        const isLast = (page + 1) * size >= total;
        if (isLast && seen.size !== total) return yield* invalidReply();
        const shareOf = (read: number) => (total === 0 ? 1 : Math.min(1, read / total));
        const [before, share] = [shareOf(page * size), shareOf((page + 1) * size)];
        return [
          [{ results, before, share }],
          isLast ? Option.none() : Option.some(page + 1),
        ] as const;
      }),
    );
  });

/** The server's libraries that hold one Medium. */
export const librariesOf = (ask: Ask, mediaType: "book" | "podcast") =>
  ask("api.libraries", "/api/libraries").pipe(
    Effect.flatMap(decode(Libraries)),
    Effect.map(({ libraries }) => libraries.filter((library) => library.mediaType === mediaType)),
  );

export const libraryPath = (id: string) => `/api/libraries/${encodeURIComponent(id)}`;

/** Reads every library that holds one Medium as if they were one. */
export const everyLibrary = <Part extends { readonly share: number }>(
  ask: Ask,
  mediaType: "book" | "podcast",
  readLibrary: (path: string) => Stream.Stream<Part, SourceFailure>,
) => {
  const readLibraries = librariesOf(ask, mediaType);
  return Stream.unwrap(
    Effect.map(readLibraries, (libraries) => {
      let share = 0;
      const names = libraries.map(({ id, name }) => ({ id, title: name || id }));
      const parts = Stream.fromIterable(libraries.entries()).pipe(
        Stream.flatMap(([index, { id }]) =>
          readLibrary(libraryPath(id)).pipe(
            Stream.map((part) => {
              // Never goes back, also where a part doesn't say.
              share = Math.max(share, (index + part.share) / libraries.length);
              return { ...part, share, libraries: names };
            }),
          ),
        ),
      );
      const scans = (all: typeof libraries) =>
        all.map(({ id, lastScan }) => `${id} ${lastScan ?? ""}`).join();
      const checkEnd = Effect.flatMap(readLibraries, (after) =>
        scans(after) === scans(libraries) ? Effect.void : Effect.fail(invalidReply()),
      );
      return Stream.concat(parts, Stream.fromEffectDrain(checkEnd));
    }),
  );
};

const LISTED = 500;

type Read<Item> = (raws: ReadonlyArray<unknown>) => Effect.Effect<{
  readonly items: ReadonlyArray<Item>;
  readonly unreadable: ReadonlyArray<string | undefined>;
}>;

/** Reads items in full, by their IDs. */
export const itemsInFull = <Item extends { readonly id: string }>(
  ask: Ask,
  readDetails: Read<Item>,
  ids: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const { libraryItems } = yield* ask("api.items.batch.get", "/api/items/batch/get", {
      libraryItemIds: ids,
    }).pipe(Effect.flatMap(decode(Details)));
    const { items } = yield* readDetails(libraryItems);
    const arrived = new Set(items.map(({ id }) => id));
    // One that the server listed and then left out may only just be gone.
    return { items, unreadable: ids.filter((id) => !arrived.has(id)) };
  });

const Me = Schema.Struct({ mediaProgress: list });
export const readMe = (ask: Ask) => ask("api.me", "/api/me").pipe(Effect.flatMap(decode(Me)));

/** How many begun Books or Shows a new device gets first. */
const MOST_BEGUN = 20;
const Begun = Schema.Struct({
  // Missing for something that the server no longer has.
  libraryItemId: text,
  episodeId: text,
  currentTime: Schema.Finite,
  isFinished: Schema.Boolean,
  hideFromContinueListening: Schema.Boolean,
  lastUpdate: Schema.Finite,
});
const readProgress = reader("progress", Begun, (raw) => raw);

/** The Books, or the Shows with an Episode, that the listener is in the middle of. The latest first. */
export const readBegun = (ask: Ask, mediaType: "book" | "podcast") =>
  Effect.gen(function* () {
    const { mediaProgress } = yield* readMe(ask);
    const { items } = yield* readProgress(mediaProgress);
    const begun = items
      .filter(
        ({ episodeId, currentTime, isFinished, hideFromContinueListening }) =>
          Boolean(episodeId) === (mediaType === "podcast") &&
          currentTime > 0 &&
          !isFinished &&
          !hideFromContinueListening,
      )
      .sort((one, other) => other.lastUpdate - one.lastUpdate);
    return Array.from(new Set(begun.flatMap(({ libraryItemId }) => libraryItemId || []))).slice(
      0,
      MOST_BEGUN,
    );
  });

/** The IDs of what was begun and of what is new, each once. If either can't be read, the other is enough. */
export const begunAndNew = (
  begun: Effect.Effect<ReadonlyArray<string>, SourceFailure>,
  added: Effect.Effect<ReadonlyArray<string>, SourceFailure>,
) =>
  Effect.map(
    Effect.all([Effect.orElseSucceed(begun, () => []), Effect.orElseSucceed(added, () => [])], {
      concurrency: "unbounded",
    }),
    (lists) => Array.from(new Set(lists.flat())),
  );

/**
 * The items of one of the server's libraries. The list says only enough of each to tell whether it
 * changed, and those that did are then read in full.
 */
export const changedItems = <
  Listed extends { readonly id: string },
  Item extends { readonly id: string },
>(
  ask: Ask,
  path: string,
  {
    readListed,
    isUnchanged,
    readDetails,
    atOnce,
  }: {
    readonly readListed: Read<Listed>;
    readonly isUnchanged: (listed: Listed) => boolean;
    readonly readDetails: Read<Item>;
    /** How many are read in full in one request, which has 15 seconds. */
    readonly atOnce: number;
  },
) =>
  pages(ask, "api.libraries.items", `${path}/items?minified=1&sort=addedAt`, LISTED).pipe(
    Stream.flatMap(({ results, before, share }) =>
      Stream.unwrap(
        Effect.map(readListed(results), ({ items: listed, unreadable }) => {
          const unchanged = listed.filter(isUnchanged);
          const isThere = new Set(unchanged);
          const changed = listed.filter((item) => !isThere.has(item)).map(({ id }) => id);
          const chunks = chunksOf(changed, atOnce);
          return Stream.concat(
            Stream.succeed({
              items: new Array<Item>(),
              unchanged: unchanged.map(({ id }) => id),
              unreadable,
              share: changed.length === 0 ? share : before,
            }),
            Stream.fromIterable(chunks.entries()).pipe(
              Stream.mapEffect(([index, ids]) =>
                Effect.map(itemsInFull(ask, readDetails, ids), (part) => ({
                  ...part,
                  unchanged: [],
                  share: before + ((share - before) * (index + 1)) / chunks.length,
                })),
              ),
            ),
          );
        }),
      ),
    ),
  );
