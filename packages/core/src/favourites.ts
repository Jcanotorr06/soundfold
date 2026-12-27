import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";

import { openEditJournal } from "./edit-journal.ts";
import type { Notice } from "./notices.ts";
import { logOperation } from "./observability.ts";
import { lessAndLessOften } from "./retrying.ts";
import { accountsOf, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import { type Favourite, type MusicSourceService, type SourceFailure } from "./sources.ts";
import { noStorage, Storage, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const Item = Schema.Struct({
  kind: Schema.Literals(["track", "album", "artist"]),
  id: Schema.String,
});
const Edit = Schema.Struct({ item: Item, value: Schema.Boolean });
const Saved = Schema.fromJsonString(
  Schema.Struct({
    confirmed: Schema.Array(Item),
    pending: Schema.Array(Edit),
  }),
);
type Snapshot = typeof Saved.Type;

const keyOf = ({ kind, id }: Favourite) => `${kind}/${id}`;
const index = (items: ReadonlyArray<Favourite>) =>
  new Map(items.map((item) => [keyOf(item), item]));

function apply(items: Map<string, Favourite>, { item, value }: typeof Edit.Type) {
  if (value) items.set(keyOf(item), item);
  else items.delete(keyOf(item));
}

interface FavouritesState {
  readonly trackIds: ReadonlySet<string>;
  readonly albumIds: ReadonlySet<string>;
  readonly artistIds: ReadonlySet<string>;
}

function withPending({ confirmed, pending }: Snapshot) {
  const items = index(confirmed);
  for (const edit of pending) apply(items, edit);
  return items;
}

function shown(snapshot: Snapshot): FavouritesState {
  const trackIds = new Set<string>();
  const albumIds = new Set<string>();
  const artistIds = new Set<string>();
  for (const { kind, id } of withPending(snapshot).values()) {
    if (kind === "track") trackIds.add(id);
    if (kind === "album") albumIds.add(id);
    if (kind === "artist") artistIds.add(id);
  }
  return { trackIds, albumIds, artistIds };
}

const refused = ({ reason }: SourceFailure) => reason === "refused" || reason === "missing";

export const startFavourites = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "readFavourites" | "setFavourite">,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  deviceStorage: StorageService,
  tell: (notice: Notice) => Effect.Effect<void> = () => Effect.void,
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, deviceStorage),
    Effect.orElseSucceed(() => noStorage),
  );
  const state = createStore<FavouritesState | undefined>(() => undefined);
  const wake = yield* Queue.sliding<void>(1);
  const refresh = Effect.asVoid(Queue.offer(wake, undefined));
  let foreground = true;

  const openAccount = (owner: SourceDetails) =>
    openEditJournal(
      storage,
      { area: "pending-edits", key: JSON.stringify(["favourites", owner.address, owner.username]) },
      (saved) => {
        const empty: Snapshot = { confirmed: [], pending: [] };
        if (saved === undefined) return Effect.succeed(empty);
        const decoded = Schema.decodeOption(Saved)(saved);
        return Option.isSome(decoded)
          ? Effect.succeed(decoded.value)
          : Effect.as(tell({ type: "favourites-damaged" }), empty);
      },
      (snapshot) => state.setState(shown(snapshot), true),
    );

  let active:
    | { owner: SourceDetails; journal: Effect.Success<ReturnType<typeof openAccount>> }
    | undefined;

  const keep = Effect.fnUntraced(function* (owner: SourceDetails) {
    const journal = yield* openAccount(owner);
    active = { owner, journal };
    const sameAccount = () => connection.getState().source === owner;

    const synchronise = Effect.gen(function* () {
      while (sameAccount()) {
        const sending = journal.read().pending[0];
        // A fresh baseline includes changes elsewhere and settles an accepted write whose reply
        // or local acknowledgement was lost. Each queued edit gets its own check.
        const { items, unreadable } = yield* source.readFavourites;
        const remote = index(items);
        const confirmed = index([
          ...journal.read().confirmed.filter(({ kind }) => unreadable.includes(kind)),
          ...items,
        ]);
        if (!sameAccount()) return;
        const saveConfirmed = journal.refresh((before) => {
          const saved = index(before);
          if (
            saved.size === confirmed.size &&
            Array.from(confirmed.keys()).every((id) => saved.has(id))
          )
            return before;
          return Array.from(confirmed.values());
        });
        if (!sending) {
          yield* saveConfirmed;
          return;
        }

        const found = remote.has(keyOf(sending.item));
        const known = found || !unreadable.includes(sending.item.kind);
        const result = yield* Effect.result(
          known && found === sending.value
            ? Effect.void
            : source.setFavourite(sending.item, sending.value),
        );
        if (Result.isFailure(result) && !refused(result.failure)) {
          yield* saveConfirmed;
          return yield* result.failure;
        }
        if (Result.isSuccess(result)) apply(confirmed, sending);

        yield* journal.finish(Array.from(confirmed.values()));
        if (Result.isFailure(result)) {
          yield* tell({ type: "favourite-refused" });
        }
        if (!journal.read().pending.length) return;
      }
    });

    let delay = 1000;
    while (sameAccount()) {
      const result = yield* Effect.result(logOperation("command.favourites.sync", synchronise));
      const after = Result.isSuccess(result) ? "3 minutes" : delay;
      delay = Result.isSuccess(result) ? 1000 : Math.min(delay * 2, 300_000);
      yield* Effect.raceFirst(
        Queue.take(wake),
        foreground &&
          !(
            Result.isFailure(result) &&
            "reason" in result.failure &&
            result.failure.reason === "sign-in-required"
          )
          ? Effect.sleep(after)
          : Effect.never,
      );
    }
  });

  yield* accountsOf(connection).pipe(
    Stream.switchMap((owner) =>
      Stream.fromEffectDrain(
        Effect.gen(function* () {
          active = undefined;
          state.setState(undefined, true);
          if (owner) {
            yield* keep(owner).pipe(Effect.retry(lessAndLessOften));
          }
        }),
      ),
    ),
    Stream.runDrain,
    Effect.forkScoped,
  );

  const set = (item: Favourite, value?: boolean) =>
    logOperation(
      "command.favourites.set",
      Effect.gen(function* () {
        if (!active || active.owner !== connection.getState().source) return;
        yield* active.journal
          .enqueue((before) => {
            const current = withPending(before).has(keyOf(item));
            return value === current ? undefined : { item, value: value ?? !current };
          })
          .pipe(
            Effect.tap(refresh),
            Effect.catch(() => tell({ type: "favourite-unsaved" })),
          );
      }),
    );

  return {
    state: { getState: state.getState, subscribe: state.subscribe },
    isFavourite: ({ kind, id }: Favourite) => {
      const current = state.getState();
      switch (kind) {
        case "track":
          return current?.trackIds.has(id);
        case "album":
          return current?.albumIds.has(id);
        case "artist":
          return current?.artistIds.has(id);
      }
    },
    set,
    setForeground: (visible: boolean) =>
      Effect.sync(() => {
        foreground = visible;
      }).pipe(Effect.andThen(refresh)),
    refresh,
  };
});
