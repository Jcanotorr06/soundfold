import type { PlaybackPlan, RunningCore } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { useEffect, useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { useListening } from "./use-player.ts";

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
  commands,
  address,
  duration,
  resume,
}: {
  readonly commands: RunningCore["commands"]["player"];
  readonly address: string;
  readonly duration: number;
  readonly resume: number;
}) {
  const run = useCommand();
  const [target, setTarget] = useState("");
  const state = useListening((listening) => listening.player);
  const failure = useListening((listening) => listening.playbackFailure?.reason);
  const [readyAt, setReadyAt] = useState<number>();
  const [commandFailure, setCommandFailure] = useState<string>();

  useEffect(() => {
    const scope = new AbortController();
    const plan = bookPlan(address, duration, resume);
    const load = commands.prepare(plan.items, plan.start, plan.resolve).pipe(
      Effect.tap(() => Effect.sync(() => setReadyAt(resume))),
      Effect.catch((error) => Effect.sync(() => setCommandFailure(error.reason))),
    );
    void run(load, scope.signal);
    return () => scope.abort();
  }, [address, commands, duration, resume, run]);

  return (
    <>
      <dl className="mt-4">
        <dd data-testid="title">{state?.item?.title}</dd>
        <dd data-testid="status">{state?.status}</dd>
        <dd data-testid="position">{state?.positionSeconds.toFixed(1)}</dd>
        <dd data-testid="ready-position">{readyAt}</dd>
        <dd data-testid="seeking-limited">{String(state?.seekingLimited ?? false)}</dd>
        <dd data-testid="failure">{commandFailure ?? failure}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button disabled={readyAt === undefined} onClick={() => void run(commands.play)}>
          {"play"}
        </Button>
        <Button disabled={readyAt === undefined} onClick={() => void run(commands.pause)}>
          {"pause"}
        </Button>
        <label className="flex items-center gap-2">
          {secondsLabel}
          <input
            className="w-24 rounded-xl border border-input bg-background px-2 py-1 text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            type="number"
            min={0}
            max={duration}
            step="any"
            value={target}
            onChange={({ target: input }) => setTarget(input.value)}
          />
        </label>
        <Button
          disabled={readyAt === undefined || target === ""}
          onClick={() => {
            const seconds = Number(target);
            void run(
              commands.seek(seconds).pipe(
                Effect.tap(() => Effect.sync(() => setReadyAt(seconds))),
                Effect.catch((error) => Effect.sync(() => setCommandFailure(error.reason))),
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
