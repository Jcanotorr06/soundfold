import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";

export class StorageFailure extends Data.TaggedError("StorageFailure")<{
  readonly reason: "unavailable" | "full" | "damaged" | "newer-version";
}> {}

export class SecureStorageFailure extends Data.TaggedError("SecureStorageFailure")<{
  readonly reason: "unavailable" | "locked";
}> {}

/** @public */
export type StorageArea =
  | "library"
  | "places"
  | "pending-edits"
  /** What to keep on the device. Its files are elsewhere. */
  | "downloads"
  | "settings"
  | "diagnostics"
  | "format";
/**
 * Says for each Source that the record of what to keep may be gone, although its files aren't. Disconnect
 * removes it.
 */
export const LOST_DOWNLOADS = {
  music: { area: "downloads", key: '["downloads","lost"]' },
  "books-and-shows": { area: "downloads", key: '["spoken-downloads","lost"]' },
} as const;
/** Whether no server has what is in it, so that losing it must be told. */
export const isOnlyHere = (area: StorageArea) => area === "places" || area === "pending-edits";

export type StorageKey = { readonly area: StorageArea; readonly key: string };
/** @public */
export type StorageChange = StorageKey & { readonly value: string | undefined };

export interface StorageService {
  readonly read: (key: StorageKey) => Effect.Effect<string | undefined, StorageFailure>;
  /** Which records an area has, so that all that is about something can be found and removed. */
  readonly keys: (area: StorageArea) => Effect.Effect<ReadonlyArray<string>, StorageFailure>;
  /** Apply the entire batch atomically. Undefined removes a record. */
  readonly write: (changes: ReadonlyArray<StorageChange>) => Effect.Effect<void, StorageFailure>;
}
/** For when the device or browser refuses storage. The app still opens, and says what isn't saved. */
export const noStorage: StorageService = {
  read: () => Effect.fail(new StorageFailure({ reason: "unavailable" })),
  keys: () => Effect.fail(new StorageFailure({ reason: "unavailable" })),
  write: () => Effect.fail(new StorageFailure({ reason: "unavailable" })),
};
export const Storage = Context.Service<StorageService>("@soundfold/core/Storage");

export type SourceKind = "music" | "books-and-shows";

export interface SecureStorageService {
  readonly read: (
    source: SourceKind,
  ) => Effect.Effect<Redacted.Redacted | undefined, SecureStorageFailure>;
  readonly write: (
    source: SourceKind,
    credential: Redacted.Redacted | undefined,
  ) => Effect.Effect<void, SecureStorageFailure>;
}
export const SecureStorage = Context.Service<SecureStorageService>("@soundfold/core/SecureStorage");
