import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";

// PROTOTYPE. What the core will do for hours: timers, requests with a retry and a time limit, server
// data through Schema, a queue between two fibers, and a scope that closes what was opened.
class ServerFailed extends Data.TaggedError("ServerFailed")<{ readonly why: string }> {}
const Reply = Schema.Struct({ n: Schema.Number, note: Schema.String });

const get = (server: string) => (path: string) =>
  Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(`http://${server}:8099${path}`, { signal });
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as unknown;
    },
    catch: (error) => new ServerFailed({ why: String(error) }),
  });

export const program = (mode: string, server: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const ticks = yield* Queue.unbounded<{ n: number; at: number }>();
      yield* Effect.acquireRelease(Effect.log("probe opened"), () => Effect.log("probe closed"));
      let n = 0;
      let slow = 0;
      yield* Effect.forkScoped(
        Effect.gen(function* () {
          n += 1;
          yield* Queue.offer(ticks, { n, at: yield* Clock.currentTimeMillis });
        }).pipe(Effect.repeat(Schedule.fixed("2 seconds"))),
      );
      // Never answered, so this shows that a time limit still fires and cancels the request.
      yield* Effect.forkScoped(
        get(server)(`/hang?mode=${mode}`).pipe(
          Effect.timeout("3 seconds"),
          Effect.catch(() => Effect.sync(() => (slow += 1))),
          Effect.repeat(Schedule.spaced("5 seconds")),
        ),
      );
      while (true) {
        const tick = yield* Queue.take(ticks);
        // The server fails every fourth first try, so this also shows a retry.
        const reply = yield* get(server)(
          `/tick?mode=${mode}&n=${tick.n}&at=${tick.at}&slow=${slow}`,
        ).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Reply)),
          Effect.timeout("4 seconds"),
          Effect.retry({ schedule: Schedule.exponential("100 millis"), times: 5 }),
          Effect.catch((error) => Effect.succeed({ n: -1, note: String(error) })),
        );
        if (reply.n !== tick.n) yield* Effect.logWarning(`tick ${tick.n}: ${reply.note}`);
      }
    }),
  );
