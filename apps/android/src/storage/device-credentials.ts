import { SecureStorageFailure, type SecureStorageService } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as SecureStore from "expo-secure-store";

const unavailable = () => new SecureStorageFailure({ reason: "unavailable" });

/** Expo SecureStore encrypts values with Android Keystore keys. The adapter handles only credentials. */
export function makeDeviceCredentials(prefix: string): SecureStorageService {
  return {
    read: (kind) =>
      Effect.tryPromise({
        try: () => SecureStore.getItemAsync(`${prefix}.${kind}`),
        catch: unavailable,
      }).pipe(Effect.map((stored) => (stored === null ? undefined : Redacted.make(stored)))),
    write: (kind, credential) =>
      Effect.tryPromise({
        try: () =>
          credential === undefined
            ? SecureStore.deleteItemAsync(`${prefix}.${kind}`)
            : SecureStore.setItemAsync(`${prefix}.${kind}`, Redacted.value(credential)),
        catch: unavailable,
      }),
  };
}
