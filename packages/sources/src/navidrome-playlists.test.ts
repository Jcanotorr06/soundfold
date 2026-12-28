import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { expect } from "vite-plus/test";

import { makeNavidrome } from "./index.ts";

/** An account whose server gives each endpoint one reply. */
const signedIn = Effect.fnUntraced(function* (replies: Readonly<Record<string, object>>) {
  const sent: Array<string> = [];
  const source = yield* makeNavidrome({
    fetch: ({ url, body }) =>
      Effect.sync(() => {
        const endpoint = /\/rest\/(\w+)/u.exec(Redacted.value(url))?.[1] ?? "";
        if (body) sent.push(`${endpoint}?${Redacted.value(body)}`);
        return {
          status: 200,
          body: {
            "subsonic-response": {
              status: "ok",
              type: "navidrome",
              serverVersion: "0.66.0",
              tokenInfo: { username: "Listener" },
              ...replies[endpoint],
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
  return { source, sent };
});

it.effect("tells which playlists are the listener's, and leaves out what isn't theirs to see", () =>
  Effect.gen(function* () {
    const { source } = yield* signedIn({
      getPlaylists: {
        playlists: {
          playlist: [
            {
              id: "own",
              name: "Morning",
              owner: "listener",
              songCount: 2,
              changed: "2026-01-02T00:00:00Z",
              created: "2026-01-01T00:00:00Z",
              coverArt: "pl-own_1",
            },
            {
              id: "smart",
              name: "Never played",
              owner: "listener",
              readonly: true,
              changed: "2026-01-02T00:00:00Z",
            },
            {
              id: "shared",
              name: "Party",
              owner: "somebody",
              public: true,
              readonly: true,
              songCount: 9,
              changed: "2026-01-02T00:00:00Z",
            },
            // An administrator is also sent what others keep to themselves.
            { id: "private", name: "Secret", owner: "somebody", readonly: true, songCount: 1 },
            { id: "broken", owner: "listener" },
            { name: "Without an ID", owner: "listener" },
            // A playlist with an empty name still plays.
            { id: "unnamed", name: "", owner: "listener" },
          ],
        },
      },
    });
    expect(yield* source.readPlaylists).toEqual({
      items: [
        {
          id: "own",
          title: "Morning",
          editable: true,
          trackCount: 2,
          revision: "2026-01-02T00:00:00Z",
          addedAt: Date.UTC(2026, 0, 1),
          coverId: "pl-own_1",
        },
        // Reading a smart playlist is what refreshes it, so its date says nothing.
        { id: "smart", title: "Never played", editable: false, trackCount: 0 },
        {
          id: "shared",
          title: "Party",
          owner: "somebody",
          editable: false,
          trackCount: 9,
          revision: "2026-01-02T00:00:00Z",
        },
        { id: "unnamed", title: "", editable: true, trackCount: 0 },
      ],
      unreadable: ["broken", undefined],
    });
  }),
);

it.effect("reads a playlist's Tracks in order, except those without an ID", () =>
  Effect.gen(function* () {
    const { source } = yield* signedIn({
      getPlaylist: {
        playlist: {
          id: "own",
          name: "Morning",
          owner: "listener",
          songCount: 4,
          entry: [{ id: "b" }, { title: "Broken" }, { id: "a" }, { id: "b" }],
        },
      },
    });
    expect((yield* source.readPlaylist("own")).trackIds).toEqual(["b", "a", "b"]);
  }),
);

it.effect("doesn't take a reply without playlists for an account that has none", () =>
  Effect.gen(function* () {
    const { source } = yield* signedIn({});
    expect((yield* Effect.flip(source.readPlaylists)).reason).toBe("invalid-reply");
    expect((yield* Effect.flip(source.readPlaylist("own"))).reason).toBe("invalid-reply");
    const { source: empty } = yield* signedIn({ getPlaylists: { playlists: {} } });
    expect(yield* empty.readPlaylists).toEqual({ items: [], unreadable: [] });
  }),
);

it.effect("adds the same Track as often as it is asked to", () =>
  Effect.gen(function* () {
    const { source, sent } = yield* signedIn({});
    yield* source.addPlaylistTracks("own", ["a", "b&c", "a"]);
    expect(sent.at(-1)).toMatch(
      /^updatePlaylist\?.*&playlistId=own&songIdToAdd=a&songIdToAdd=b%26c&songIdToAdd=a$/u,
    );
  }),
);

it.effect.each([
  [50, "refused"],
  [70, "missing"],
  [40, "sign-in-required"],
] as const)("classifies a failed playlist change (%i)", ([code, reason]) =>
  Effect.gen(function* () {
    const { source } = yield* signedIn({ updatePlaylist: { status: "failed", error: { code } } });
    expect((yield* Effect.flip(source.addPlaylistTracks("own", ["a"]))).reason).toBe(reason);
  }),
);
