import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";

import { type BookPlace, type BooksOnDeviceService, type openBookPlaces } from "./book-places.ts";
import { logOperation } from "./observability.ts";
import { accountsOf, isSameAccount, type SourceDetails } from "./source-connection.ts";
import { BooksAndShowsSource, type Progress, SourceFailure } from "./sources.ts";

const matches = (
  remote: Progress | undefined,
  local: Pick<BookPlace, "positionSeconds" | "finished">,
) =>
  remote !== undefined &&
  remote.finished === local.finished &&
  (local.finished || Math.abs(remote.positionSeconds - local.positionSeconds) < 0.01);

/** Sends saved Places one at a time. The device keeps the most recent Place and the last attempt. */
export const startBookProgress = Effect.fnUntraced(function* (
  device: BooksOnDeviceService,
  places: Effect.Success<ReturnType<typeof openBookPlaces>>,
  changed: (account: SourceDetails) => void,
) {
  const source = Option.getOrUndefined(yield* Effect.serviceOption(BooksAndShowsSource));
  const readProgress = source?.readProgress;
  const saveProgress = source?.saveProgress;
  if (!readProgress || !saveProgress) return undefined;

  const wake = yield* Queue.sliding<void>(1);
  const signal = Effect.asVoid(Queue.offer(wake, undefined));

  const send = Effect.fnUntraced(function* (owner: SourceDetails, place: BookPlace) {
    const { bookId, pending, positionSeconds, finished, serverTime } = place;
    if (!pending) return;
    const item = { kind: "book", id: bookId } as const;
    const latest = () => places.get(owner, bookId);
    let remote = yield* readProgress(item);
    let local = latest();
    if (local?.pending !== pending) return;

    if (!matches(remote, place)) {
      const sameServerPlace = (remote?.updatedAt ?? null) === (serverTime ?? null);
      if (!sameServerPlace && !(pending.sent && matches(remote, pending.sent))) {
        // Another device wrote in the meantime. Keep this Place on the device.
        yield* device.refreshProgress ?? Effect.void;
        return;
      }
      const sent = { positionSeconds, finished };
      places.put(owner, { ...local, pending: { ...pending, sent } });
      yield* places.save;
      const active = device.connection.getState().source;
      if (!active || !isSameAccount(active, owner)) return;
      yield* saveProgress(item, {
        ...sent,
        durationSeconds: pending.durationSeconds,
        dismissed: false,
      });
      remote = yield* readProgress(item);
      if (!matches(remote, sent)) return yield* new SourceFailure({ reason: "invalid-reply" });
      local = latest();
    }

    if (!local?.pending || !remote) return;
    const { pending: stillPending, ...kept } = local;
    const { sent: _sent, ...next } = stillPending;
    places.put(owner, {
      ...kept,
      serverTime: remote.updatedAt,
      ...(local.positionSeconds === positionSeconds && local.finished === finished
        ? {}
        : { pending: next }),
    });
    changed(owner);
    yield* places.save;
    yield* device.refreshProgress ?? Effect.void;
  });

  const work = Effect.fnUntraced(function* (owner: SourceDetails) {
    let delay = 1000;
    while (true) {
      let failed = false;
      for (const place of places.of(owner).values()) {
        if (!place.pending) continue;
        const result = yield* Effect.result(
          logOperation("command.book-progress.sync", send(owner, place)),
        );
        failed ||= Result.isFailure(result);
      }
      yield* Effect.raceFirst(Queue.take(wake), failed ? Effect.sleep(delay) : Effect.never);
      delay = failed ? Math.min(delay * 2, 300_000) : 1000;
    }
  });

  yield* accountsOf(device.connection).pipe(
    Stream.switchMap((owner) => (owner ? Stream.fromEffectDrain(work(owner)) : Stream.empty)),
    Stream.runDrain,
    Effect.forkScoped,
  );
  return { signal, read: (id: string) => readProgress({ kind: "book", id }) };
});
