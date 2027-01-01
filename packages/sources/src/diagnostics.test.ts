import { expect, it } from "@effect/vitest";
import {
  accountWords,
  makeDiagnostics,
  makePretendStorage,
  type NetworkService,
  startSourceConnection,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { makeAudiobookshelf, makeNavidrome } from "./index.ts";

const ok = {
  status: "ok",
  type: "navidrome",
  serverVersion: "0.66.0",
};
const hidden = {
  title: "hidden-title",
  name: "hidden-name",
  artist: "hidden-artist",
  owner: "hidden-owner",
  description: "hidden-note",
  message: "hidden-message for hidden-user",
};

/** Opens a record, and gives all that was ever written to it. */
const openRecord = Effect.gen(function* () {
  const inner = yield* makePretendStorage;
  const written: Array<string> = [];
  const diagnostics = yield* makeDiagnostics;
  const open = (words: () => ReadonlyArray<string>) =>
    diagnostics.open(
      {
        read: inner.read,
        keys: inner.keys,
        write: (changes) => {
          for (const { value } of changes) if (value !== undefined) written.push(value);
          return inner.write(changes);
        },
      },
      words,
    );
  return { diagnostics, open, written };
});

const parse = (href: string) => ({
  href,
  protocol: "https:",
  hostname: "hidden-host.test",
  username: "",
  password: "",
});

it.effect("replies from Navidrome leave no private detail in the record", () =>
  Effect.gen(function* () {
    const { diagnostics, open, written } = yield* openRecord;
    let failing = false;
    const network: NetworkService = {
      fetch: ({ url }) =>
        Effect.sync(() => {
          const address = Redacted.value(url);
          if (failing && address.includes("/rest/getPlaylists"))
            return { status: 500, body: hidden };
          const error = { code: 70, ...hidden };
          const body =
            failing && (address.includes("/rest/getSong") || address.includes("/rest/star"))
              ? { ...ok, status: "failed", error }
              : {
                  ...ok,
                  tokenInfo: { username: "hidden-user" },
                  playlists: { playlist: [{ ...hidden, id: "list-1", owner: 3 }] },
                  starred2: { song: [{ ...hidden }], album: hidden },
                };
          return { status: 200, body: { "subsonic-response": body } };
        }),
    };
    yield* Effect.gen(function* () {
      const source = yield* makeNavidrome(network);
      const connection = yield* startSourceConnection("music", source, parse, {
        local: yield* makePretendStorage,
      });
      yield* open(() => accountWords([connection.state]));
      const signIn = { kind: "api-key", key: Redacted.make("hidden-key") } as const;
      yield* connection.signIn("https://hidden-host.test", signIn);
      expect(connection.serverVersion()).toBe("0.66.0");
      yield* Effect.exit(source.readPlaylists);
      yield* Effect.exit(source.readFavourites);
      failing = true;
      yield* Effect.exit(source.readPlaylists);
      yield* Effect.exit(source.readLastPlayedAt("track-1"));
      yield* Effect.exit(source.setFavourite({ kind: "track", id: "track-1" }, true));
      yield* TestClock.adjust(0);
    }).pipe(diagnostics.record);

    expect(diagnostics.state.getState().entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          operation: "reply.malformed",
          item: { kind: "playlist", id: "list-1" },
        }),
        expect.objectContaining({
          operation: "server.navidrome.getPlaylists",
          status: 500,
          source: "music",
        }),
        expect.objectContaining({ operation: "server.navidrome.getSong", reason: "missing" }),
      ]),
    );
    expect(written.join("\n")).toContain("list-1");
    expect(written.join("\n")).not.toMatch(/hidden/iu);
  }),
);

it.effect("replies from Audiobookshelf leave no private detail in the record", () =>
  Effect.gen(function* () {
    const { diagnostics, open, written } = yield* openRecord;
    // {"iat":0,"exp":3600}
    const claims = "eyJpYXQiOjAsImV4cCI6MzYwMH0=";
    const user = {
      username: "hidden-user",
      accessToken: `hidden-access.${claims}.hidden`,
      refreshToken: "hidden-refresh",
    };
    const network: NetworkService = {
      fetch: ({ url }) =>
        Effect.sync(() => {
          const address = Redacted.value(url);
          if (address.endsWith("/status"))
            return { status: 200, body: { app: "audiobookshelf", serverVersion: "3.0.1" } };
          if (address.endsWith("/login") || address.endsWith("/authorize"))
            return { status: 200, body: { user } };
          return address.includes("/api/me")
            ? { status: 200, body: { ...hidden, mediaProgress: [hidden], bookmarks: [hidden] } }
            : { status: 503, body: hidden };
        }),
    };
    yield* Effect.gen(function* () {
      const source = yield* makeAudiobookshelf(network);
      const connection = yield* startSourceConnection("books-and-shows", source, parse, {
        local: yield* makePretendStorage,
      });
      yield* open(() => accountWords([connection.state]));
      yield* connection.signIn("https://hidden-host.test", {
        kind: "password",
        username: "hidden-user",
        password: Redacted.make("hidden-password"),
      });
      expect(connection.serverVersion()).toBe("3.0.1");
      yield* Effect.exit(source.readAllProgress);
      yield* Effect.exit(source.readAllBookmarks);
      yield* Effect.exit(source.readEpisodeNotes({ id: "episode-1", showId: "show-1" }));
      yield* Effect.exit(Stream.runDrain(source.readBooks(() => undefined)));
      yield* TestClock.adjust(0);
    }).pipe(diagnostics.record);

    const operations = diagnostics.state.getState().entries.map(({ operation }) => operation);
    expect(operations).toContain("reply.malformed");
    expect(operations.some((name) => name.startsWith("server.audiobookshelf."))).toBe(true);
    expect(written.join("\n")).not.toMatch(/hidden/iu);
  }),
);
