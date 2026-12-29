import {
  idlePlayer,
  type PlaybackPlan,
  type PlayerService,
  type PlayerSnapshot,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { useEffect, useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";

const secondsLabel = "seconds";

function bookPlan(address: string, duration: number, resume: number): PlaybackPlan {
  const file = {
    url: Redacted.make(address),
    contentType: "audio/mpeg",
    durationSeconds: duration,
  };
  return {
    items: [
      {
        id: "book",
        medium: "audiobook",
        // oxlint-disable-next-line lingui/no-unlocalized-strings -- Title of the test fixture.
        title: "Book",
        durationSeconds: duration,
        speed: 1,
        gainDb: 0,
      },
    ],
    start: { index: 0, positionSeconds: resume },
    resolve: () => Effect.succeed({ files: [file] }),
  };
}

// Supplies one original file until the Audiobookshelf playback resolver is connected.
export function BookDevelopmentControls({
  player,
  address,
  duration,
  resume,
}: {
  readonly player: PlayerService;
  readonly address: string;
  readonly duration: number;
  readonly resume: number;
}) {
  const run = useCommand();
  const [target, setTarget] = useState("");
  const [state, setState] = useState<PlayerSnapshot>(idlePlayer);
  const [readyAt, setReadyAt] = useState<number>();
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    const scope = new AbortController();
    const plan = bookPlan(address, duration, resume);
    const session = Effect.gen(function* () {
      const events = yield* player.observe;
      yield* Stream.runForEach(events, (event) =>
        Effect.sync(() => {
          if (event.type === "state") setState(event.state);
          if (event.type === "failure") setFailure(event.error.reason);
        }),
      ).pipe(Effect.forkScoped);
      yield* player.prepare(plan);
      setReadyAt(resume);
      return yield* Effect.never;
    }).pipe(
      Effect.catch((error) => Effect.sync(() => setFailure(error.reason))),
      Effect.scoped,
      Effect.ensuring(Effect.ignore(player.pause)),
    );
    void run(session, scope.signal);
    return () => scope.abort();
  }, [address, duration, player, resume, run]);

  return (
    <>
      <dl className="mt-4">
        <dd data-testid="title">{state.item?.title}</dd>
        <dd data-testid="status">{state.status}</dd>
        <dd data-testid="position">{state.positionSeconds.toFixed(1)}</dd>
        <dd data-testid="ready-position">{readyAt}</dd>
        <dd data-testid="seeking-limited">{String(state.seekingLimited)}</dd>
        <dd data-testid="failure">{failure}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button disabled={readyAt === undefined} onClick={() => void run(player.play)}>
          {"play"}
        </Button>
        <Button disabled={readyAt === undefined} onClick={() => void run(player.pause)}>
          {"pause"}
        </Button>
        <input
          aria-label={secondsLabel}
          type="number"
          min={0}
          max={duration}
          step="any"
          value={target}
          onChange={({ target: input }) => setTarget(input.value)}
        />
        <Button
          disabled={readyAt === undefined || target === ""}
          onClick={() => {
            const seconds = Number(target);
            void run(
              player.seek(seconds).pipe(
                Effect.tap(() => Effect.sync(() => setReadyAt(seconds))),
                Effect.catch((error) => Effect.sync(() => setFailure(error.reason))),
              ),
            );
          }}
        >
          {"seek"}
        </Button>
      </div>
    </>
  );
}
