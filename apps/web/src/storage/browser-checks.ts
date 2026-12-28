import {
  checkCovers,
  checkStorage,
  ContractViolation,
  type CoverUnavailable,
  type StorageFailure,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";

import { openBrowserCovers } from "../library/browser-covers.ts";
import { openBrowserStorage } from "./browser-storage.ts";

// What the browser's storage must do. The first is what every version of Storage must do.

const setting = { area: "settings", key: "fixture" } as const;
const read = (storage: Effect.Success<ReturnType<typeof openBrowserStorage>>) =>
  storage.read(setting);
const expectValue = (value: string | undefined, expected: string, check: string) =>
  value === expected ? Effect.void : Effect.fail(new ContractViolation({ check }));

const onlyTheNewestWrites = Effect.fnUntraced(function* (name: string) {
  const older = yield* openBrowserStorage(name);
  yield* older.write([{ ...setting, value: "older" }]);
  // Started before the takeover, and still under way when it happens.
  const [, newer] = yield* Effect.all(
    [Effect.result(older.write([{ ...setting, value: "last" }])), openBrowserStorage(name)],
    { concurrency: "unbounded" },
  );
  const before = yield* read(newer);
  const late = yield* Effect.result(older.write([{ ...setting, value: "late" }]));
  if (Result.isSuccess(late)) return yield* new ContractViolation({ check: "refuse-older-tab" });
  yield* expectValue(yield* read(newer), before ?? "", "older-tab-changes-nothing");
  yield* newer.write([{ ...setting, value: "newer" }]);
  yield* expectValue(yield* read(newer), "newer", "newer-tab-writes");
}, Effect.scoped);

const worksAfterClearing = Effect.fnUntraced(function* (name: string) {
  const storage = yield* openBrowserStorage(name);
  yield* storage.write([{ ...setting, value: "before" }]);
  yield* Effect.callback<void>((resume) => {
    const request = indexedDB.deleteDatabase(name);
    request.addEventListener("success", () => resume(Effect.void));
  });
  yield* storage.write([{ ...setting, value: "after" }]);
  yield* expectValue(yield* read(storage), "after", "save-after-clearing");
}, Effect.scoped);

type Check = Effect.Effect<void, ContractViolation | CoverUnavailable | StorageFailure>;
export const browserChecks: Record<string, (name: string) => Check> = {
  // The journey answers at these addresses.
  covers: (username: string) =>
    checkCovers(openBrowserCovers("covers")({ address: "https://covers.test", username }), {
      picture: Redacted.make("https://covers.test/cover"),
      notAPicture: Redacted.make("https://covers.test/error"),
    }),
  storage: (name: string) => checkStorage(openBrowserStorage(name)),
  "only-the-newest-writes": onlyTheNewestWrites,
  "works-after-clearing": worksAfterClearing,
};
