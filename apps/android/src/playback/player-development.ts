import {
  albumItems,
  LastListening,
  makePretendServer,
  MusicSource,
  type MusicSourceService,
  Player,
  type RunningMusicLibrary,
  startCore,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { androidCapabilities, makeAndroidPlayer } from "./android-player.ts";

// Real music from Navidrome in the real player, in builds made with EXPO_PUBLIC_PLAYER_DEVELOPMENT=1.
// Playing an album in the app itself comes later.

/** Where tools/measure-android-player.ts answers. */
const TOOL = "http://localhost:8100";

const Place = Schema.fromJsonString(
  Schema.Struct({ album: Schema.String, index: Schema.Finite, positionSeconds: Schema.Finite }),
);

/** Finds an album by its title, because its id is different on every server. */
export const loadAlbum = Effect.fnUntraced(function* (
  library: RunningMusicLibrary,
  title: string,
  inAlbumOrder: boolean,
) {
  const album = library.albums("name").find((one) => one.title === title);
  return album && (yield* albumItems(library, album.id, inAlbumOrder));
});

/** Asks the tool for a made-up newer Place, as another device would have left on the server. */
const findPlace = Effect.fnUntraced(
  function* (library: RunningMusicLibrary) {
    // Without the tool there is no Place.
    const reply = yield* Effect.promise((signal) =>
      fetch(`${TOOL}/place`, { signal }).then(
        (response) => (response.ok ? response.text() : undefined),
        () => undefined,
      ),
    );
    if (reply === undefined) return undefined;
    const { album, ...start } = yield* Schema.decodeEffect(Place)(reply);
    const items = yield* loadAlbum(library, album, true);
    return items && { items, start, capabilities: androidCapabilities };
  },
  Effect.timeout(3000),
  Effect.orElseSucceed(() => undefined),
);

/** A made-up server stands in for what Navidrome's Source can't do yet, such as the shared Queue. */
export const startPlayerDevelopment = Effect.fnUntraced(function* (
  navidrome: Pick<MusicSourceService, "resolveTrack">,
  library: RunningMusicLibrary,
) {
  const server = yield* makePretendServer;
  const path = "/player-development";
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- Only in development builds.
  const title = "Player development";
  // The library sets up nothing without a page for the car.
  const page = { path, title, children: [] };
  const { player } = yield* makeAndroidPlayer({
    tabs: [{ path, title }],
    routes: { [path]: async () => page },
  });
  const core = yield* startCore.pipe(
    Effect.provideService(Player, player),
    Effect.provideService(MusicSource, { ...server.music(), ...navidrome }),
    Effect.provideService(LastListening, { find: findPlace(library) }),
  );
  return { core };
});

export type PlayerDevelopment = Effect.Success<ReturnType<typeof startPlayerDevelopment>>;
