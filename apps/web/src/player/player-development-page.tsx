import { type Album, albumItems, type RunningCore } from "@soundfold/core";
import { useLocation } from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import { useState, useSyncExternalStore } from "react";

import { Button } from "#components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { useMusicLibrary } from "../library/use-music-library.ts";
import { Page } from "../shell/page.tsx";
import { activeTab, settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { BookDevelopmentControls } from "./book-development-controls.tsx";

// Plays albums of the connected Navidrome with the real player, at /player-development. The journeys
// and the measuring tool use it, and it isn't part of the app.

const texts = {
  name: "player",
  album: "album",
  gain: "gain",
  tracks: "track",
  load: "load",
};
const noAlbums: ReadonlyArray<Album> = [];

export function PlayerDevelopmentPage() {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const search = useLocation({ select: (location) => location.searchStr });
  const query = new URLSearchParams(search);
  const book = query.get("book");
  const duration = Number(query.get("duration"));
  const resume = Number(query.get("resume"));
  const bookIsValid =
    book && /^https?:\/\//u.test(book) && Number.isFinite(duration) && duration > 0;
  if (tab.status !== "active") return null;
  const { core, developmentPlayer } = tab.running;
  return (
    <Page name={texts.name}>
      {bookIsValid && developmentPlayer ? (
        <BookDevelopmentControls
          key={search}
          player={developmentPlayer}
          address={book}
          duration={duration}
          resume={resume}
        />
      ) : (
        <Controls core={core} />
      )}
    </Page>
  );
}

function Controls({ core }: { readonly core: RunningCore }) {
  const run = useCommand();
  const albums = useMusicLibrary((library) => library.albums("name")) ?? noAlbums;
  const library = useMusicLibrary((running) => running);
  const { subscribe, getState } = core.state;
  const player = useSyncExternalStore(subscribe, () => getState().player);
  const failure = useSyncExternalStore(subscribe, () => getState().playbackFailure?.reason);
  const [chosen, choose] = useState<string>();
  const [gain, setGain] = useState(texts.album);
  const { play, pause, skip, jump, prepare } = core.commands.player;
  const albumId = chosen ?? albums[0]?.id ?? "";
  // The state shows what went wrong.
  const send =
    <Value, Failure>(command: Effect.Effect<Value, Failure>) =>
    () =>
      void run(command);
  const load = Effect.gen(function* () {
    if (!library) return;
    const items = yield* albumItems(library, albumId, gain === texts.album);
    if (!items) return;
    yield* prepare(items, { index: 0, positionSeconds: 0 });
  });

  return (
    <>
      <div className="mt-4 flex flex-wrap gap-4">
        <NativeSelect
          aria-label={texts.album}
          value={albumId}
          onChange={({ target }) => choose(target.value)}
        >
          {albums.map(({ id, title }) => (
            <NativeSelectOption key={id} value={id}>
              {title}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={texts.gain}
          value={gain}
          onChange={({ target }) => setGain(target.value)}
        >
          <NativeSelectOption>{texts.album}</NativeSelectOption>
          <NativeSelectOption>{texts.tracks}</NativeSelectOption>
        </NativeSelect>
        <Button onClick={send(load)}>{texts.load}</Button>
      </div>
      <dl className="mt-4">
        <dd data-testid="title">{player.item?.title}</dd>
        <dd data-testid="status">{player.status}</dd>
        <dd data-testid="position">{player.positionSeconds.toFixed(1)}</dd>
        <dd data-testid="failure">{failure}</dd>
      </dl>
      <div className="mt-4 flex flex-wrap gap-4">
        {Object.entries({
          previous: send(skip(-1)),
          back: send(jump(-10)),
          play: send(play),
          pause: send(pause),
          forward: send(jump(10)),
          next: send(skip(1)),
          quiet: send(settings.change({ volume: 0.25 })),
          loud: send(settings.change({ volume: 1 })),
        }).map(([name, onClick]) => (
          <Button key={name} variant="secondary" onClick={onClick}>
            {name}
          </Button>
        ))}
      </div>
    </>
  );
}
