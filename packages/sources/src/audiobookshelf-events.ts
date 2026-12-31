import { type NetworkService, SourceFailure } from "@soundfold/core";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

const Opening = Schema.fromJsonString(
  Schema.Struct({ pingInterval: Schema.Finite, pingTimeout: Schema.Finite }),
);
/** Its name, then what it is about. */
const Event = Schema.fromJsonString(
  Schema.TupleWithRest(Schema.Tuple([Schema.String]), [Schema.Unknown]),
);

/** Everything else is about playing, tasks, or the lists of one listener. */
const LIBRARY_EVENT =
  /^(?:(?:library|items?|episode|authors?|series|collection)_(?:added|updated|removed)|backup_applied)$/u;

/** How long the server may say nothing until it has said how often it will. */
const OPENING_MILLIS = 15_000;

const fail = (reason: SourceFailure["reason"]) => Effect.fail(new SourceFailure({ reason }));

/**
 * Says when something in the libraries changes, for as long as the scope and the connection last. It is
 * ready once the server has accepted the sign-in. Audiobookshelf speaks version 4 of the Engine.IO and
 * version 5 of the Socket.IO protocol, of which this needs only a few text messages.
 */
export const watchLibraries = Effect.fnUntraced(function* (
  openSocket: NonNullable<NetworkService["openSocket"]>,
  address: string,
  token: string,
) {
  const url = `${address.replace(/^http/iu, "ws")}/socket.io/?EIO=4&transport=websocket`;
  const { receive, send } = yield* openSocket(Redacted.make(url)).pipe(
    Effect.mapError(({ reason }) => new SourceFailure({ reason })),
  );
  // One that wasn't looked at yet is as good as many.
  const changes = yield* Queue.sliding<void, SourceFailure>(1);
  const accepted = yield* Deferred.make<void, SourceFailure>();
  let silentFor = OPENING_MILLIS;

  const hear = Effect.fnUntraced(function* (message: string) {
    if (message.startsWith("0")) {
      const opening = Schema.decodeOption(Opening)(message.slice(1));
      if (Option.isNone(opening)) return yield* fail("invalid-reply");
      silentFor = opening.value.pingInterval + opening.value.pingTimeout;
      return yield* send("40");
    }
    if (message === "2") return yield* send("3");
    if (message.startsWith("40")) return yield* send(`42${JSON.stringify(["auth", token])}`);
    if (message.startsWith("44")) return yield* fail("refused");
    if (message === "1" || message.startsWith("41")) return yield* fail("unreachable");
    if (!message.startsWith("42")) return;
    const event = Schema.decodeOption(Event)(message.slice(2));
    if (Option.isNone(event)) return;
    const [name] = event.value;
    if (name === "auth_failed") return yield* fail("refused");
    if (name === "init") yield* Deferred.succeed(accepted, undefined);
    if (LIBRARY_EVENT.test(name)) yield* Queue.offer(changes, undefined);
  });

  yield* Effect.suspend(() =>
    receive.pipe(
      Effect.mapError(({ reason }) => new SourceFailure({ reason })),
      Effect.timeoutOrElse({ duration: silentFor, orElse: () => fail("unreachable") }),
    ),
  ).pipe(
    Effect.flatMap(hear),
    Effect.forever,
    Effect.catch((error) =>
      Effect.andThen(Deferred.fail(accepted, error), Queue.fail(changes, error)),
    ),
    Effect.forkScoped,
  );
  yield* Deferred.await(accepted);
  return Stream.fromQueue(changes);
});
