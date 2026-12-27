import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startFavourites } from "./favourites.ts";
import { makeNotices } from "./notices.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceStatus } from "./source-connection.ts";
import { SourceFailure, type Favourite, type MusicSourceService } from "./sources.ts";
import { noStorage, StorageFailure, type StorageService } from "./storage.ts";

const track = { kind: "track", id: "track" } as const;
const album = { kind: "album", id: "album" } as const;

const deviceConnection = () =>
  createStore<SourceStatus>(() => ({
    source: { address: "https://music.example", username: "listener" },
    storageUnavailable: false,
  }));

const until = Effect.fnUntraced(function* (ready: () => boolean) {
  while (!ready()) yield* TestClock.adjust("1 second");
});

function makeServer() {
  const server = {
    remote: new Set<Favourite>(),
    seen: Array<Favourite>(),
    offline: true,
    refusal: false,
    loseReply: false,
    afterWrite: () => {},
  };
  const unreachable = new SourceFailure({ reason: "unreachable" });
  const source = {
    readFavourites: Effect.suspend(() =>
      server.offline
        ? Effect.fail(unreachable)
        : Effect.succeed({ items: Array.from(server.remote), unreadable: [] }),
    ),
    setFavourite: (item, value) =>
      Effect.suspend(() => {
        if (server.offline) return Effect.fail(unreachable);
        server.seen.push(item);
        if (server.refusal) return Effect.fail(new SourceFailure({ reason: "refused" }));
        for (const saved of server.remote) {
          if (saved.kind === item.kind && saved.id === item.id) server.remote.delete(saved);
        }
        if (value) server.remote.add(item);
        server.afterWrite();
        if (server.loseReply) {
          server.offline = true;
          return Effect.fail(unreachable);
        }
        return Effect.void;
      }),
  } satisfies Pick<MusicSourceService, "readFavourites" | "setFavourite">;
  return { server, source };
}

it.effect.each([1, 2, 3, 4])(
  "recovers exactly the edits saved before stopping at save %i",
  (stopAt) =>
    Effect.gen(function* () {
      const device = yield* makePretendStorage;
      const connection = deviceConnection();
      const { server, source } = makeServer();
      const checkpoint = yield* Deferred.make<void>();
      let saves = 0;
      const storage: StorageService = {
        ...device,
        write: (changes) =>
          Effect.suspend(() => {
            // Once the chosen transaction commits, no later transaction or request can land.
            if (saves === stopAt) return Effect.fail(new StorageFailure({ reason: "unavailable" }));
            return Effect.gen(function* () {
              yield* device.write(changes);
              saves += 1;
              if (saves === stopAt) {
                server.offline = true;
                yield* Deferred.succeed(checkpoint, undefined);
              }
            });
          }),
      };
      const running = yield* Scope.make();
      const favourites = yield* startFavourites(source, connection, storage).pipe(
        Scope.provide(running),
      );
      yield* until(() => favourites.state.getState() !== undefined);
      yield* favourites.set(track, true);
      if (stopAt >= 2) yield* favourites.set(album, true);
      if (stopAt >= 3) {
        server.offline = false;
        yield* favourites.refresh;
      }
      yield* Deferred.await(checkpoint);
      yield* Scope.close(running, Exit.void);

      const again = yield* startFavourites(source, connection, device);
      yield* until(() => again.state.getState() !== undefined);
      expect(again.state.getState()?.trackIds).toEqual(new Set([track.id]));
      expect(again.state.getState()?.albumIds).toEqual(new Set(stopAt >= 2 ? [album.id] : []));

      server.offline = false;
      yield* again.refresh;
      const expected = stopAt >= 2 ? [track, album] : [track];
      yield* until(() => server.remote.size === expected.length);
      expect(Array.from(server.remote)).toEqual(expected);
      expect(server.seen).toEqual(expected);
    }),
);

it.effect("rolls back a refused edit and never resends it after a restart", () =>
  Effect.gen(function* () {
    const device = yield* makePretendStorage;
    const connection = deviceConnection();
    const { server, source } = makeServer();
    const notices = yield* makeNotices;
    const running = yield* Scope.make();
    const favourites = yield* startFavourites(source, connection, device, notices.show).pipe(
      Scope.provide(running),
    );
    yield* until(() => favourites.state.getState() !== undefined);
    yield* favourites.set(track, true);
    expect(favourites.state.getState()?.trackIds.has(track.id)).toBe(true);
    server.refusal = true;
    server.offline = false;
    yield* favourites.refresh;
    yield* until(() => notices.state.getState().notice?.type === "favourite-refused");
    expect(favourites.state.getState()?.trackIds.has(track.id)).toBe(false);
    yield* Scope.close(running, Exit.void);

    const again = yield* startFavourites(source, connection, device);
    yield* again.refresh;
    yield* until(() => again.state.getState() !== undefined);
    yield* TestClock.adjust("5 minutes");
    expect(server.seen).toEqual([track]);
    expect(again.state.getState()?.trackIds.has(track.id)).toBe(false);
  }),
);

it.effect(
  "on return, reads external changes while preserving a pending edit with a lost reply",
  () =>
    Effect.gen(function* () {
      const device = yield* makePretendStorage;
      const connection = deviceConnection();
      const { server, source } = makeServer();
      server.offline = false;
      server.loseReply = true;
      const favourites = yield* startFavourites(source, connection, device);
      yield* until(() => favourites.state.getState() !== undefined);
      yield* favourites.set(track, true);
      yield* until(() => server.offline);
      expect(favourites.state.getState()?.trackIds.has(track.id)).toBe(true);
      server.remote.add(album);
      server.loseReply = false;
      server.offline = false;
      yield* favourites.setForeground(true);
      yield* until(() => favourites.state.getState()?.albumIds.has(album.id) === true);
      expect(favourites.state.getState()?.trackIds.has(track.id)).toBe(true);
      expect(server.seen).toEqual([track]);
    }),
);

it.effect(
  "rechecks the next pending edit after a change from another app during the earlier write",
  () =>
    Effect.gen(function* () {
      const device = yield* makePretendStorage;
      const { server, source } = makeServer();
      server.remote.add(album);
      server.offline = false;
      const favourites = yield* startFavourites(source, deviceConnection(), device);
      yield* until(() => favourites.isFavourite(album) === true);

      server.offline = true;
      yield* favourites.set(track, true);
      yield* favourites.set(album, false);
      expect(favourites.isFavourite(album)).toBe(false);
      server.remote.delete(album);
      server.afterWrite = () => {
        if (server.seen.length === 1) server.remote.add(album);
      };
      server.offline = false;
      yield* favourites.refresh;
      yield* until(() => server.seen.includes(album));
      expect(favourites.isFavourite(album)).toBe(false);
      expect(Array.from(server.remote)).toEqual([track]);
    }),
);

it.effect("shows server favourites without sending edits when storage is unavailable", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.remote.add(album);
    server.offline = false;
    const notices = yield* makeNotices;
    const favourites = yield* startFavourites(source, deviceConnection(), noStorage, notices.show);
    yield* until(() => favourites.isFavourite(album) === true);
    yield* favourites.set(track, true);
    expect(notices.state.getState().notice?.type).toBe("favourite-unsaved");
    expect(favourites.isFavourite(track)).toBe(false);
    expect(server.seen).toEqual([]);
  }),
);
