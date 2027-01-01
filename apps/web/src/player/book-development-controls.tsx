import {
  bookItem,
  defaultSkips,
  episodeItem,
  type PlaybackFile,
  type PlaybackItem,
  type PlaybackPlan,
  type RunningCore,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "#components/ui/button.tsx";

import { useBooksLibrary } from "../library/use-books-library.ts";
import { useRunningLibrary } from "../library/use-library.ts";
import { useShowsLibrary } from "../library/use-shows-library.ts";
import { useCommand } from "../use-command.ts";
import { useListening } from "./use-player.ts";

// Plays a Book or an Episode of the connected Audiobookshelf at /player-development?title=<title>, or
// files at ?book=<address>&duration=<seconds>. Several of them, as in a|b and 60|60, are one Book.
// "resume", "speed", "back" and "forward" say where it starts and how it plays.

const names = { seconds: "seconds", speed: "speed", seek: "seek", change: "change" };
type Name = "seconds" | "speed";

type Request = {
  readonly item: PlaybackItem;
  readonly resolve?: PlaybackPlan["resolve"];
};

const listOf = (query: URLSearchParams, name: string) => query.get(name)?.split("|") ?? [];
const isAddress = (text: string) => /^https?:\/\//u.test(text);

/** Whether an address asks for something spoken. */
export const isSpokenRequest = (query: URLSearchParams) =>
  query.has("title") || (query.has("book") && listOf(query, "book").every(isAddress));

function howToPlay(query: URLSearchParams) {
  const { backSeconds, forwardSeconds } = defaultSkips;
  return {
    speed: Number(query.get("speed") ?? 1),
    skips: {
      backSeconds: Number(query.get("back") ?? backSeconds),
      forwardSeconds: Number(query.get("forward") ?? forwardSeconds),
    },
  };
}

function filesRequest(query: URLSearchParams): Request | undefined {
  const lengths = listOf(query, "duration").map(Number);
  const [first, ...others] = listOf(query, "book").map((address, index): PlaybackFile => ({
    url: Redacted.make(address),
    contentType: query.get("type") ?? "audio/mpeg",
    durationSeconds: lengths[index] ?? 0,
  }));
  if (!first || lengths.length !== others.length + 1 || !lengths.every((length) => length > 0))
    return undefined;
  const [one = 0, two, ...more] = lengths;
  const item: PlaybackItem = {
    ...howToPlay(query),
    ...(two === undefined ? {} : { parts: [one, two, ...more] }),
    id: "book",
    medium: "audiobook",
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- Title of the test fixture.
    title: "Book",
    durationSeconds: lengths.reduce((total, length) => total + length),
    gainDb: 0,
  };
  return { item, resolve: () => Effect.succeed({ files: [first, ...others] }) };
}

/** Finds what to play, once the library has it. */
function useRequest(query: URLSearchParams) {
  const title = query.get("title");
  const [books, shows] = [useRunningLibrary("books"), useRunningLibrary("shows")];
  const bookId = useBooksLibrary(
    (library) => library.books("name").find((book) => book.title === title)?.id,
  );
  const episodeId = useShowsLibrary(
    (library) =>
      library
        .shows("name")
        .flatMap(({ id }) => library.episodesOf(id))
        .find((episode) => episode.title === title)?.id,
  );
  if (title === null) return Effect.succeed(filesRequest(query));
  const settings = howToPlay(query);
  const found =
    books && bookId !== undefined
      ? bookItem(books, bookId, settings)
      : shows && episodeId !== undefined
        ? episodeItem(shows, episodeId, settings)
        : undefined;
  return found && Effect.map(found, (item): Request | undefined => item && { item });
}

export function BookDevelopmentControls({
  commands,
  search,
}: {
  readonly commands: RunningCore["commands"]["player"];
  readonly search: string;
}) {
  const query = new URLSearchParams(search);
  const run = useCommand();
  const [typed, setTyped] = useState<Readonly<Record<Name, string>>>({ seconds: "", speed: "" });
  const state = useListening((listening) => listening.player);
  const failure = useListening((listening) => listening.playbackFailure?.reason);
  const [readyAt, setReadyAt] = useState<number>();
  const [commandFailure, setCommandFailure] = useState<string>();
  const request = useRequest(query);
  const isFound = request !== undefined;
  const resume = Number(query.get("resume"));
  const { backSeconds, forwardSeconds } = howToPlay(query).skips;

  type Command = Effect.Effect<unknown, { readonly reason: string }>;
  const showing = (command: Command, ready?: number) =>
    command.pipe(
      Effect.tap(() => Effect.sync(() => ready !== undefined && setReadyAt(ready))),
      Effect.catch(({ reason }) => Effect.sync(() => setCommandFailure(reason))),
    );

  const load = useEffectEvent((signal: AbortSignal) => {
    if (!request) return;
    const prepare = Effect.flatMap(request, (found) =>
      found
        ? commands.prepare([found.item], { index: 0, positionSeconds: resume }, found.resolve)
        : Effect.void,
    );
    void run(showing(prepare, resume), signal);
  });
  useEffect(() => {
    if (!isFound) return;
    const scope = new AbortController();
    load(scope.signal);
    return () => scope.abort();
  }, [isFound]);

  const buttons: Readonly<Record<string, Command>> = {
    previous: commands.skip(-1),
    back: commands.jump(-backSeconds),
    play: commands.play,
    pause: commands.pause,
    forward: commands.jump(forwardSeconds),
    next: commands.skip(1),
  };
  const isReady = readyAt !== undefined;
  const field = (name: Name, action: string, press: (value: number) => void) => (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-2">
        {names[name]}
        <input
          className="w-24 rounded-xl border border-input bg-background px-2 py-1 text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          type="number"
          min={0}
          step="any"
          value={typed[name]}
          onChange={({ target }) => setTyped({ ...typed, [name]: target.value })}
        />
      </label>
      <Button disabled={!isReady || typed[name] === ""} onClick={() => press(Number(typed[name]))}>
        {action}
      </Button>
    </div>
  );

  return (
    <>
      <dl className="mt-4">
        <dd data-testid="title">{state?.item?.title}</dd>
        <dd data-testid="status">{state?.status}</dd>
        <dd data-testid="position">{state?.positionSeconds.toFixed(1)}</dd>
        <dd data-testid="speed">{state?.speed}</dd>
        <dd data-testid="ready-position">{readyAt}</dd>
        <dd data-testid="seeking-limited">{String(state?.seekingLimited ?? false)}</dd>
        <dd data-testid="failure">{commandFailure ?? failure}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-4">
        {Object.entries(buttons).map(([name, command]) => (
          <Button
            key={name}
            variant="secondary"
            disabled={!isReady}
            onClick={() => void run(showing(command))}
          >
            {name}
          </Button>
        ))}
        {field(
          "seconds",
          names.seek,
          (seconds) => void run(showing(commands.seek(seconds), seconds)),
        )}
        {field("speed", names.change, (speed) => void run(showing(commands.setSpeed(speed))))}
      </div>
    </>
  );
}
