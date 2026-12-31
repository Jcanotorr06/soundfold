import { expect, it } from "@effect/vitest";
import type { NetworkRequest } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";

import { makeNavidrome } from "./index.ts";

// Replies that the real server gives only when something is wrong with it. The rest is tested against
// that server, in tools/source-fixtures.

type Query = ReadonlyMap<string, string>;
const queryOf = ({ body }: NetworkRequest): Query =>
  new Map(
    (body ? Redacted.value(body) : "").split("&").map((part) => {
      const [name = "", value = ""] = part.split("=");
      return [name, decodeURIComponent(value)];
    }),
  );

const page = (all: ReadonlyArray<unknown>, query: Query, kind: string) => {
  const offset = Number(query.get(`${kind}Offset`));
  return all.slice(offset, offset + Number(query.get(`${kind}Count`)));
};

const artistAndAlbum = (query: Query) => ({
  artist: page([{ id: "artist", name: "Artist" }], query, "artist"),
  album: page([album], query, "album"),
});

/** A server with made-up Tracks and one album, which answers `search3` in pages as Navidrome does. */
const signedIn = Effect.fnUntraced(function* (
  songs: ReadonlyArray<unknown>,
  reply: (query: Query) => object | undefined = () => undefined,
) {
  const source = yield* makeNavidrome({
    fetch: (request) =>
      Effect.sync(() => {
        const query = queryOf(request);
        return {
          status: 200,
          body: {
            "subsonic-response": {
              status: "ok",
              type: "navidrome",
              serverVersion: "0.66.0",
              tokenInfo: { username: "fixture" },
              scanStatus: {
                scanning: false,
                count: songs.length,
                lastScan: "2026-12-25T18:40:03Z",
              },
              ...(query.has("songCount") && {
                searchResult3: reply(query) ?? {
                  ...artistAndAlbum(query),
                  song: page(songs, query, "song"),
                },
              }),
            },
          },
        };
      }),
  });
  yield* source.signIn(
    "https://music.example",
    { kind: "api-key", key: Redacted.make("fixture-key") },
    () => Effect.void,
  );
  return source;
});

const album = { id: "album", name: "Album", created: "2026-12-25T16:39:43.646Z" };
const song = (id: string) => ({ id, title: `Track ${id}`, albumId: "album", duration: 5 });
const songs = (count: number) => Array.from({ length: count }, (_, index) => song(String(index)));

it.effect("reads every page, also when the last one is full", () =>
  Effect.gen(function* () {
    for (const count of [1, 500, 1200]) {
      const source = yield* signedIn(songs(count));
      const parts = yield* Stream.runCollect(source.readLibrary);
      expect(parts.flatMap(({ tracks }) => tracks)).toHaveLength(count);
      expect(parts.flatMap(({ albums }) => albums)).toHaveLength(1);
    }
  }),
);

it.effect("reads an album's genres and when a Track was last played", () =>
  Effect.gen(function* () {
    const played = { ...song("played"), played: "2026-12-26T10:00:00Z" };
    const source = yield* signedIn([played, song("never")], (query) => ({
      artist: page([{ id: "artist", name: "Artist" }], query, "artist"),
      album: page(
        [
          { ...album, genre: "Folk", genres: [{ name: "Folk" }, { name: "R&B / Soul" }] },
          // What Navidrome sends for an album without any.
          { ...album, id: "plain", genres: [] },
        ],
        query,
        "album",
      ),
      song: page([played, song("never")], query, "song"),
    }));
    const [part] = yield* Stream.runCollect(source.readLibrary);
    expect(part?.albums.map(({ genres }) => genres)).toEqual([["Folk", "R&B / Soul"], undefined]);
    expect(part?.tracks.map(({ playedAt }) => playedAt)).toEqual([
      Date.UTC(2026, 11, 26, 10),
      undefined,
    ]);
  }),
);

it.effect("an empty page that may hide an error is a failure, not the end", () =>
  Effect.gen(function* () {
    // Navidrome logs a failed search and answers as if nothing matched.
    const source = yield* signedIn(songs(1200), (query) =>
      Number(query.get("songOffset")) >= 1000 - 1 ? {} : undefined,
    );
    const seen: Array<number> = [];
    const failure = yield* source.readLibrary.pipe(
      Stream.runForEach((part) => Effect.sync(() => seen.push(part.tracks.length))),
      Effect.flip,
    );
    expect(failure.reason).toBe("invalid-reply");
    expect(seen).toEqual([500, 500]);
  }),
);

it.effect("a page that lacks some items is a failure, not the end", () =>
  Effect.gen(function* () {
    const source = yield* signedIn(songs(8), (query) =>
      query.get("songOffset") === "0" ? { ...artistAndAlbum(query), song: songs(5) } : undefined,
    );
    expect(yield* Effect.flip(Stream.runCollect(source.readLibrary))).toMatchObject({
      reason: "invalid-reply",
    });
  }),
);

it.effect("no albums beside Tracks is a failure", () =>
  Effect.gen(function* () {
    const source = yield* signedIn(songs(3), (query) =>
      query.get("songCount") === "0" ? undefined : { song: songs(3) },
    );
    expect(yield* Effect.flip(Stream.runCollect(source.readLibrary))).toMatchObject({
      reason: "invalid-reply",
    });
  }),
);

it.effect("a server with nothing on it is empty without a failure", () =>
  Effect.gen(function* () {
    const source = yield* signedIn([], () => ({}));
    const parts = yield* Stream.runCollect(source.readLibrary);
    expect(parts).toEqual([{ tracks: [], albums: [], artists: [], unreadable: [] }]);
  }),
);

it.effect("skips and logs a malformed item by its ID, and reads the rest", () => {
  const messages: Array<string> = [];
  const logger = Logger.make((entry) => {
    messages.push(Logger.formatJson.log(entry));
  });
  return Effect.gen(function* () {
    const source = yield* signedIn([
      song("first"),
      { ...song("broken"), title: 12, artist: "Private Name" },
      "Private Text",
      { ...song("last"), albumId: undefined },
    ]);
    const [part] = yield* Stream.runCollect(source.readLibrary);
    expect(part?.tracks.map(({ id }) => id)).toEqual(["first"]);
    expect(part?.unreadable).toEqual(["broken", undefined, "last"]);
    const output = messages.join("\n");
    expect(output).toContain("broken");
    expect(output).not.toContain("Private");
  }).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
});

it.effect("a reply without lists of items is a failure", () =>
  Effect.gen(function* () {
    const source = yield* signedIn(songs(1), () => ({ song: "nothing" }));
    expect(yield* Effect.flip(Stream.runCollect(source.readLibrary))).toMatchObject({
      reason: "invalid-reply",
    });
  }),
);

/** Two libraries, of which `search3` and `getAlbumList2` give one each. */
const twoLibraries = (
  albumsIn: Readonly<Record<string, ReadonlyArray<object>>>,
  songsIn: Readonly<Record<string, ReadonlyArray<object>>>,
  listedIn = albumsIn,
) =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome({
      fetch: (request) =>
        Effect.sync(() => {
          const query = queryOf(request);
          const folder = query.get("musicFolderId") ?? "none";
          return {
            status: 200,
            body: {
              "subsonic-response": {
                status: "ok",
                type: "navidrome",
                serverVersion: "0.66.0",
                tokenInfo: { username: "fixture" },
                scanStatus: { scanning: false, count: 2, lastScan: "2026-12-25T18:40:03Z" },
                musicFolders: {
                  musicFolder: [
                    { id: 1, name: "Music Library" },
                    { id: 2, name: "Children" },
                  ],
                },
                albumList2: { album: listedIn[folder] },
                searchResult3: {
                  artist: page(
                    songsIn[folder]?.length ? [{ id: "artist", name: "Artist" }] : [],
                    query,
                    "artist",
                  ),
                  album: page(albumsIn[folder] ?? [], query, "album"),
                  song: page(songsIn[folder] ?? [], query, "song"),
                },
              },
            },
          };
        }),
    });
    yield* source.signIn(
      "https://music.example",
      { kind: "api-key", key: Redacted.make("fixture-key") },
      () => Effect.void,
    );
    return yield* Stream.runCollect(source.readLibrary);
  });

const where = (items: ReadonlyArray<{ readonly id: string; readonly libraryId?: string }>) =>
  items.map(({ id, libraryId }) => `${id} in ${libraryId}`);

it.effect("says which of the server's libraries each album and Track is in", () =>
  Effect.gen(function* () {
    const parts = yield* twoLibraries(
      { 1: [album], 2: [{ ...album, id: "other" }] },
      { 1: [song("a")], 2: [song("b"), song("c")] },
    );
    expect(parts[0]?.libraries).toEqual([
      { id: "1", title: "Music Library" },
      { id: "2", title: "Children" },
    ]);
    expect(where(parts.flatMap(({ albums }) => albums))).toEqual(["album in 1", "other in 2"]);
    expect(where(parts.flatMap(({ tracks }) => tracks))).toEqual(["a in 1", "b in 2", "c in 2"]);
  }),
);

it.effect("one of several libraries can be empty, but not when the server still lists albums", () =>
  Effect.gen(function* () {
    const parts = yield* twoLibraries({ 1: [album] }, { 1: [song("a")] });
    expect(parts.flatMap(({ tracks }) => tracks)).toHaveLength(1);
    const hiddenError = twoLibraries(
      { 1: [album] },
      { 1: [song("a")] },
      { 1: [album], 2: [album] },
    );
    expect((yield* Effect.flip(hiddenError)).reason).toBe("invalid-reply");
  }),
);
