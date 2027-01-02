import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";

import {
  hasPlace,
  isAtEnd,
  isDismissed,
  isOnlyDismissed,
  isSameItem,
  isUnsentDismissal,
  type SpokenPlace,
  type SpokenOnDeviceService,
  type openSpokenPlaces,
} from "./spoken-places.ts";
import { progressId } from "./book-views.ts";
import { logOperation, logProblem } from "./observability.ts";
import { accountsOf, isSameAccount, type SourceDetails } from "./source-connection.ts";
import {
  BooksAndShowsSource,
  type Progress,
  SourceFailure,
  type SpokenItem,
  type SpokenMedia,
} from "./sources.ts";

/** Two devices can start at the same moment. For this long, a device takes it that it was the later one. */
const SETTLING_MILLIS = 15_000;
/**
 * A device that reached the server this recently knows that what another one saved since is from now. After a
 * longer gap, it could be from any time.
 */
const IN_TOUCH_MILLIS = 60_000;

/** What the listener plays on this device, from when they last used it. */
interface Claim {
  readonly item: SpokenItem;
  readonly at: number;
  /** The server has had the Place from here since. */
  hasReached?: true;
  /** Another device started later, so this one plays on without saving. */
  isSilent?: true;
  /** It was silent until now, so it hasn't heard from the server for a while, even with a connection. */
  isTakingOver?: boolean;
}

/** Whether the server still has what this device knew, or what it sent. Then the Place here is newer. */
const isKnown = ({ serverTime, serverPlace, pending }: SpokenPlace, remote?: Progress) =>
  (remote?.updatedAt ?? null) === (serverTime ?? null) ||
  isOnlyDismissed(remote, serverPlace) ||
  (pending?.sent !== undefined && hasPlace(remote, pending.sent));

/** Sends saved Places one at a time. The device keeps the most recent Place and the last attempt. */
export const startSpokenProgress = Effect.fnUntraced(function* (
  device: SpokenOnDeviceService,
  places: Effect.Success<ReturnType<typeof openSpokenPlaces>>,
  changed: (account: SourceDetails, kind: SpokenItem["kind"]) => void,
) {
  const source = Option.getOrUndefined(yield* Effect.serviceOption(BooksAndShowsSource));
  const readProgress = source?.readProgress;
  const saveProgress = source?.saveProgress;
  const dismiss = source?.dismiss;
  if (!readProgress || !saveProgress) return undefined;

  const wake = yield* Queue.sliding<void>(1);
  const signal = Effect.asVoid(Queue.offer(wake, undefined));

  let claim: Claim | undefined;
  /** When the server last said what it has of each, and that was compared with the Place here. */
  const heardFrom = new Map<string, number>();
  const noteContact = (item: SpokenItem) =>
    Effect.map(Clock.currentTimeMillis, (at) => void heardFrom.set(progressId(item), at));
  const claimOf = (item: SpokenItem) => (claim && isSameItem(claim.item, item) ? claim : undefined);

  /**
   * Which device started later, when another one has saved while this one plays. The clocks don't say. The
   * server's time is when it was told, which can be long after, and Audiobookshelf misreads some.
   * docs/listening.md#syncing-listening-after-reconnecting
   */
  const orderOf = Effect.fnUntraced(function* (item: SpokenItem) {
    const own = claimOf(item);
    if (!own) return "unclear";
    const now = yield* Clock.currentTimeMillis;
    // What another device saved is from after the last contact, which can be long before the claim.
    const lastContact = heardFrom.get(progressId(item)) ?? -Infinity;
    if (now - lastContact > IN_TOUCH_MILLIS) return "unclear";
    if (now - own.at < SETTLING_MILLIS) return "here";
    return own.hasReached ? "elsewhere" : "here";
  });

  const isSignedIn = (owner: SourceDetails) => {
    const active = device.connection.getState().source;
    return active !== undefined && isSameAccount(active, owner);
  };

  /** The server's Place stays shared. The one here isn't sent, and the listener can still go on from it. */
  const keepUnsettled = Effect.fnUntraced(function* (
    owner: SourceDetails,
    { pending: _pending, ...place }: SpokenPlace,
    remote: Progress | undefined,
  ) {
    const { positionSeconds = 0, finished = false, updatedAt = null } = remote ?? {};
    places.put(owner, { ...place, unsettled: { positionSeconds, finished, updatedAt } });
    const own = claimOf(place.item);
    if (own) own.isSilent = true;
    changed(owner, place.item.kind);
    yield* places.save;
  });

  /** Compares what the server has now with the Place that this device had when it asked. */
  const compare = Effect.fnUntraced(function* (
    owner: SourceDetails,
    place: SpokenPlace,
    remote: Progress | undefined,
  ) {
    const { item, serverTime, serverPlace, pending, unsettled } = place;
    if (places.get(owner, item) !== place) return;
    if (unsettled) {
      // The server's times say nothing here. What it has now is what it got last.
      if (
        remote?.updatedAt !== (unsettled.updatedAt ?? undefined) ||
        (remote && !hasPlace(remote, unsettled))
      )
        yield* keepUnsettled(owner, place, remote);
      return;
    }
    if (hasPlace(remote, place)) return yield* noteContact(item);
    if (pending) {
      if (!isKnown(place, remote) && (yield* orderOf(item)) === "unclear")
        yield* keepUnsettled(owner, place, remote);
      else yield* noteContact(item);
      return;
    }
    yield* noteContact(item);
    // It had all that was heard here, so this is newer. A server outside UTC can say an earlier time for it.
    if (remote && serverTime && remote.updatedAt < serverTime && !hasPlace(remote, serverPlace)) {
      const { serverPlace: _place, ...kept } = place;
      places.put(owner, { ...kept, serverTime: null });
      changed(owner, item.kind);
      yield* places.save;
    }
  });

  /** Reads the server, and compares each Place that didn't change meanwhile before anyone uses the answer. */
  const compared = <A>(
    read: Effect.Effect<A, SourceFailure>,
    placesNow: (owner: SourceDetails) => ReadonlyArray<SpokenPlace>,
    /** Nothing if the answer doesn't say. */
    progressIn: (answer: A, item: SpokenItem) => Option.Option<Progress | undefined>,
  ) =>
    Effect.gen(function* () {
      const owner = device.connection.getState().source;
      const before = owner ? placesNow(owner) : [];
      const answer = yield* read;
      // A place that couldn't be saved is still compared, and is saved with the next one.
      if (owner && isSignedIn(owner))
        for (const place of before) {
          const said = progressIn(answer, place.item);
          if (Option.isSome(said)) yield* Effect.ignore(compare(owner, place, said.value));
        }
      return answer;
    });

  /** Gives what the server has afterwards, which is another device's Place if that wrote in the meantime. */
  const sendPlace = Effect.fnUntraced(function* (
    owner: SourceDetails,
    place: SpokenPlace,
    pending: NonNullable<SpokenPlace["pending"]>,
    found: Progress | undefined,
  ) {
    const { item, positionSeconds, finished } = place;
    const { durationSeconds } = pending;
    // Another device infers completion at 100%. Keep the exact Place here and send it
    // just inside the item so that resuming elsewhere still goes back from the end.
    const sleepsAtEnd = place.slept && !finished && isAtEnd(durationSeconds, positionSeconds);
    const sent = {
      positionSeconds: sleepsAtEnd ? Math.max(0, durationSeconds - 0.001) : positionSeconds,
      finished,
    };
    const dismissed = isDismissed(place, found);
    let remote = found;
    let local = places.get(owner, item);
    if (
      !hasPlace(remote, sent) ||
      remote?.dismissed !== dismissed ||
      (sleepsAtEnd && remote && isAtEnd(durationSeconds, remote.positionSeconds))
    ) {
      if (!isKnown(place, remote)) {
        const later = yield* orderOf(item);
        if (later !== "here") {
          // The Place stays on the device.
          const own = claimOf(item);
          if (later === "unclear" && local) yield* keepUnsettled(owner, local, remote);
          else if (own && local) {
            own.isSilent = true;
            const { pending: _pending, serverTime: _time, serverPlace: _place, ...kept } = local;
            // Without what the server had, only the clocks say which was heard last.
            places.put(owner, kept);
            changed(owner, item.kind);
            yield* places.save;
          }
          yield* device.refreshProgress ?? Effect.void;
          return remote;
        }
      }
      places.put(owner, { ...place, pending: { ...pending, sent } });
      yield* places.save;
      if (!isSignedIn(owner)) return remote;
      yield* saveProgress(item, { ...sent, durationSeconds, dismissed });
      remote = yield* readProgress(item);
      local = places.get(owner, item);
      if (!hasPlace(remote, sent)) {
        // Another device wrote in the meantime, which the next try sorts out. Otherwise the server didn't
        // take it, and wouldn't the next time.
        if (!local?.pending || remote?.updatedAt !== found?.updatedAt)
          return yield* new SourceFailure({ reason: "invalid-reply" });
        yield* logProblem("spoken-progress.unverified");
        yield* keepUnsettled(owner, local, remote);
        return remote;
      }
      const own = claimOf(item);
      if (own) own.hasReached = true;
    }

    if (!local?.pending || !remote) return remote;
    const { pending: stillPending, ...kept } = local;
    const { sent: _sent, ...next } = stillPending;
    places.put(owner, {
      ...kept,
      serverTime: remote.updatedAt,
      serverPlace: { positionSeconds: remote.positionSeconds, finished: remote.finished },
      ...(local.positionSeconds === positionSeconds && local.finished === finished
        ? {}
        : { pending: next }),
    });
    changed(owner, item.kind);
    yield* places.save;
    yield* device.refreshProgress ?? Effect.void;
    return remote;
  });

  const sendDismissal = Effect.fnUntraced(function* (
    owner: SourceDetails,
    { item, dismissed }: SpokenPlace,
    found: Progress | undefined,
  ) {
    if (!dismiss || !isSignedIn(owner)) return;
    // Unless it was played on another device since.
    const isWanted = isDismissed(places.get(owner, item), found);
    let remote = found;
    if (isWanted && remote && !remote.dismissed) {
      yield* dismiss(item);
      remote = yield* readProgress(item);
      if (!remote?.dismissed) return yield* new SourceFailure({ reason: "invalid-reply" });
    }
    const local = places.get(owner, item);
    if (!local?.dismissed || local.dismissed !== dismissed) return;
    places.put(owner, {
      ...local,
      dismissed: {
        ...dismissed,
        serverTime: isWanted ? (remote?.updatedAt ?? 0) : 0,
        ...(isWanted && found && { placeTime: found.updatedAt }),
      },
      // The Place that the server has is still the one that this device knew.
      ...(remote && found?.updatedAt === local.serverTime ? { serverTime: remote.updatedAt } : {}),
    });
    changed(owner, item.kind);
    yield* places.save;
    yield* device.refreshProgress ?? Effect.void;
  });

  const send = Effect.fnUntraced(function* (owner: SourceDetails, place: SpokenPlace) {
    const { item, pending, dismissed } = place;
    let remote = yield* readProgress(item);
    const local = places.get(owner, item);
    if (!local || local.pending !== pending || local.dismissed !== dismissed) return;
    if (pending) {
      remote = yield* sendPlace(owner, local, pending, remote);
      yield* noteContact(item);
    }
    if (isUnsentDismissal(place)) yield* sendDismissal(owner, place, remote);
  });

  /** Asks once, at the moment that the listener uses it again. Without an answer, the order is unclear. */
  const checkContact = (owner: SourceDetails) =>
    Effect.suspend(() => {
      if (!claim?.isTakingOver) return Effect.void;
      claim.isTakingOver = false;
      const { item } = places.get(owner, claim.item) ?? {};
      return item
        ? Effect.ignore(Effect.andThen(readProgress(item), noteContact(item)))
        : Effect.void;
    });

  const work = Effect.fnUntraced(function* (owner: SourceDetails) {
    let delay = 1000;
    while (true) {
      yield* checkContact(owner);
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
  return {
    signal,
    read: (item: SpokenMedia) =>
      Effect.suspend(() => {
        const { source: owner } = device.connection.getState();
        const place = owner && places.get(owner, item);
        const reading = compared(readProgress(item), () => (place ? [place] : []), Option.some);
        // Without a Place here, there is nothing to compare.
        return place ? reading : Effect.tap(reading, noteContact(item));
      }),
    readAll:
      source.readAllProgress &&
      compared(source.readAllProgress, places.ofAccount, ({ items, unreadable }, item) => {
        const found = items.find((one) => isSameItem(one, item));
        const isUnknown = !found && unreadable.some((one) => !one || isSameItem(one, item));
        return isUnknown ? Option.none() : Option.some(found);
      }),
    clockAhead: source.clockAhead ?? Effect.undefined,
    /** The listener plays it here, or did something with it, so this device is the latest. */
    claim: (item: SpokenItem) =>
      Effect.flatMap(Clock.currentTimeMillis, (at) => {
        const isTakingOver = claimOf(item)?.isSilent === true;
        claim = { item, at, isTakingOver };
        return isTakingOver ? signal : Effect.void;
      }),
    /** Nothing that was played here counts any more, because the account was removed from this device. */
    forget: () => {
      claim = undefined;
      heardFrom.clear();
    },
    /** Whether another device that started later saves instead. */
    isSilent: (item: SpokenItem) => claimOf(item)?.isSilent === true,
  };
});
