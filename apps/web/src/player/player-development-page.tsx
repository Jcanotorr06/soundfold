import {
  type Album,
  type AlbumWithTracks,
  type PlaybackItem,
  replayGainDb,
  type RunningMusicLibrary,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "#components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { useMusicLibrary } from "../library/use-music-library.ts";
import { Page } from "../shell/page.tsx";
import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import type { PlayerDevelopment } from "./player-development.ts";
import { browserCapabilities } from "./web-player.ts";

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
  const run = useCommand();
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const start = tab.status === "active" ? tab.running.playerDevelopment : undefined;
  const [demo, setDemo] = useState<PlayerDevelopment>();
  useEffect(() => {
    if (start)
      void run(start).then((result) => {
        if (Result.isSuccess(result)) setDemo(result.success);
      });
  }, [run, start]);
  return <Page name={texts.name}>{demo && <Controls demo={demo} />}</Page>;
}

/** What to play, with the album's gain or each Track's own. */
const itemsOf = (
  { album, tracks }: AlbumWithTracks,
  covers: RunningMusicLibrary["covers"],
  inAlbumOrder: boolean,
) =>
  Effect.map(
    album.coverId === undefined
      ? Effect.undefined
      : Effect.orElseSucceed(covers.load(album.coverId), () => undefined),
    (cover) =>
      tracks.map((track): PlaybackItem => ({
        id: track.id,
        medium: "music",
        title: track.title,
        secondLine: track.artist,
        ...(cover === undefined ? {} : { cover: Redacted.make(cover) }),
        durationSeconds: track.durationSeconds,
        gainDb: replayGainDb(track, inAlbumOrder),
        speed: 1,
      })),
  );

function Controls({ demo: { core, setVolume } }: { readonly demo: PlayerDevelopment }) {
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
    const album = library?.album(albumId);
    if (!library || !album) return;
    const items = yield* itemsOf(album, library.covers, gain === texts.album);
    yield* prepare(items, { index: 0, positionSeconds: 0 }, browserCapabilities());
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
          previous: skip(-1),
          back: jump(-10),
          play,
          pause,
          forward: jump(10),
          next: skip(1),
          quiet: setVolume(0.25),
          loud: setVolume(1),
        }).map(([name, command]) => (
          <Button key={name} variant="secondary" onClick={send(command)}>
            {name}
          </Button>
        ))}
      </div>
    </>
  );
}
