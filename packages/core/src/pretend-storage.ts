import * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import type { SecureStorageService, SourceKind, StorageKey, StorageService } from "./storage.ts";

const recordKey = ({ area, key }: StorageKey) => `${area}/${key}`;

export const makePretendStorage = Effect.sync(() => {
  const records = new Map<string, string>();
  return {
    read: (key) => Effect.sync(() => records.get(recordKey(key))),
    keys: (area) =>
      Effect.sync(() =>
        Array.from(records.keys()).flatMap((id) =>
          id.startsWith(`${area}/`) ? [id.slice(area.length + 1)] : [],
        ),
      ),
    write: (changes) =>
      Effect.sync(() => {
        for (const { area, key, value } of changes) {
          const id = recordKey({ area, key });
          if (value === undefined) records.delete(id);
          else records.set(id, value);
        }
      }),
  } satisfies StorageService;
});

export const makePretendSecureStorage = Effect.sync(() => {
  const credentials = new Map<SourceKind, Redacted.Redacted>();
  return {
    read: (source) => Effect.sync(() => credentials.get(source)),
    write: (source, value) =>
      Effect.sync(() => {
        if (value === undefined) credentials.delete(source);
        else credentials.set(source, value);
      }),
  } satisfies SecureStorageService;
});
