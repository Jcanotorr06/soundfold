import { albumItems, type RunningMusicLibrary } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

// What tools/measure-android-player.ts needs, in builds made with EXPO_PUBLIC_PLAYER_DEVELOPMENT=1.

const path = "/player-development";
// oxlint-disable-next-line lingui/no-unlocalized-strings -- Only in development builds.
const pageTitle = "Player development";
/** The car shows an app only if it has a page. */
export const developmentCar = {
  tabs: [{ path, title: pageTitle }],
  routes: { [path]: async () => ({ path, title: pageTitle, children: [] }) },
};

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
export const findPlace = Effect.fnUntraced(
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
    return items && { items, start };
  },
  Effect.timeout(1000),
  Effect.orElseSucceed(() => undefined),
);
