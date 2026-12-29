import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";

import {
  type SpokenPlace,
  type SpokenOnDeviceService,
  type openSpokenPlaces,
} from "./spoken-places.ts";
import { logOperation } from "./observability.ts";
import { accountsOf, isSameAccount, type SourceDetails } from "./source-connection.ts";
import {
  BooksAndShowsSource,
  type Progress,
  SourceFailure,
  type SpokenItem,
  type SpokenMedia,
} from "./sources.ts";

const matches = (
  remote: Progress | undefined,
  local: Pick<SpokenPlace, "positionSeconds" | "finished">,
) =>
  remote !== undefined &&
  remote.finished === local.finished &&
  (local.finished || Math.abs(remote.positionSeconds - local.positionSeconds) < 0.01);

/** Sends saved Places one at a time. The device keeps the most recent Place and the last attempt. */
export const startSpokenProgress = Effect.fnUntraced(function* (
  device: SpokenOnDeviceService,
  places: Effect.Success<ReturnType<typeof openSpokenPlaces>>,
  changed: (account: SourceDetails, kind: SpokenItem["kind"]) => void,
) {
  const source = Option.getOrUndefined(yield* Effect.serviceOption(BooksAndShowsSource));
  const readProgress = source?.readProgress;
  const saveProgress = source?.saveProgress;
  if (!readProgress || !saveProgress) return undefined;

  const wake = yield* Queue.sliding<void>(1);
  const signal = Effect.asVoid(Queue.offer(wake, undefined));

  const send = Effect.fnUntraced(function* (owner: SourceDetails, place: SpokenPlace) {
    const { item, pending, positionSeconds, finished, serverTime } = place;
    if (!pending) return;
    const latest = () => places.get(owner, item);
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
    changed(owner, item.kind);
    yield* places.save;
    yield* device.refreshProgress ?? Effect.void;
  });

  const work = Effect.fnUntraced(function* (owner: SourceDetails) {
    let delay = 1000;
    while (true) {
      let failed = false;
      for (const place of places.unsent(owner)) {
        const result = yield* Effect.result(
          logOperation("command.spoken-progress.sync", send(owner, place)),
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
  return { signal, read: (item: SpokenMedia) => readProgress(item) };
});
