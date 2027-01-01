import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { createStore } from "zustand/vanilla";

import { isRefusal, startEditSync } from "./edit-sync.ts";
import { logOperation } from "./observability.ts";
import { type BooksAndShowsSourceService, UpNextEdit, UpNextEpisode } from "./sources.ts";
import type { SpokenOnDeviceService } from "./spoken-places.ts";
import { applyUpNextEdit, orderUpNext } from "./up-next-order.ts";

const Saved = Schema.fromJsonString(
  Schema.Struct({ confirmed: Schema.Array(UpNextEpisode), pending: Schema.Array(UpNextEdit) }),
);

export const startUpNext = Effect.fnUntraced(function* (
  source: Pick<BooksAndShowsSourceService, "readUpNext" | "changeUpNext">,
  { connection, storage, reportPending, notices: { show, clear } }: SpokenOnDeviceService,
) {
  const state = createStore<ReadonlyArray<UpNextEpisode> | undefined>(() => undefined);
  const sync = yield* startEditSync(connection, storage, {
    name: "up-next",
    reportPending,
    saved: Saved,
    empty: { confirmed: [], pending: [] },
    tellDamaged: show({ type: "up-next-damaged" }),
    publish: (snapshot) =>
      state.setState(
        snapshot && snapshot.pending.reduce(applyUpNextEdit, snapshot.confirmed),
        true,
      ),
    synchronise: Effect.fnUntraced(function* (journal, isCurrent) {
      while (isCurrent()) {
        const {
          confirmed,
          pending: [edit],
        } = journal.read();
        if (!edit) {
          const latest = orderUpNext(yield* source.readUpNext, confirmed);
          if (isCurrent())
            yield* journal.refresh((before) =>
              before.length === latest.length &&
              before.every(({ id, showId, libraryId }, index) => {
                const current = latest[index];
                return (
                  current?.id === id && current.showId === showId && current.libraryId === libraryId
                );
              })
                ? before
                : latest,
            );
          return;
        }
        const result = yield* Effect.result(source.changeUpNext(edit, confirmed));
        if (!isCurrent()) return;
        if (Result.isSuccess(result)) {
          yield* journal.finish(result.success);
        } else {
          if (!isRefusal(result.failure)) return yield* result.failure;
          const latest = orderUpNext(yield* source.readUpNext, confirmed);
          if (!isCurrent()) return;
          yield* journal.finish(latest);
          yield* show({ type: "up-next-refused" });
        }
        if (!journal.read().pending.length) return;
      }
    }),
  });

  const edit = (change: UpNextEdit) =>
    logOperation(
      `command.up-next.${change.kind}`,
      sync
        .enqueue(() => [change])
        .pipe(
          Effect.orElseSucceed(() => false),
          Effect.tap((saved) =>
            saved ? clear("up-next-unsaved") : show({ type: "up-next-unsaved" }),
          ),
        ),
    );
  return {
    state: { getState: state.getState, subscribe: state.subscribe },
    edit,
    refresh: sync.refresh,
    setForeground: sync.setForeground,
  };
});
