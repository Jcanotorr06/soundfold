import {
  albumItems,
  bookItem,
  defaultSkips,
  episodeItem,
  type PlaybackFile,
  type PlaybackItem,
  type PlaybackMedia,
  type PlaybackPlan,
  type RunningBooksLibrary,
  type RunningMusicLibrary,
  type RunningShowsLibrary,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { makeAndroidDownloader } from "../downloads/android-downloader.ts";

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

export type SpokenRequest = {
  /** Of a Book or an Episode of the connected Audiobookshelf. */
  readonly title?: string;
  /** Or the addresses of files, and their lengths, with "|" between them. Several are one Book. */
  readonly book?: string;
  readonly duration?: string;
  /** Moves those files onto the phone first, and plays them from there. */
  readonly downloaded?: string;
  readonly speed?: string;
  readonly back?: string;
  readonly forward?: string;
};

/** What a Download does, for files that no Source has. The app's own Downloads leave them alone. */
const moveToPhone = Effect.fnUntraced(function* (files: PlaybackMedia["files"]) {
  const downloader = yield* makeAndroidDownloader;
  const move = Effect.fnUntraced(function* (file: PlaybackFile, index: number) {
    const key = `measured-${index}`;
    yield* downloader.remove(key);
    return { ...file, url: yield* downloader.transfer(key, file) };
  });
  const [first, ...others] = files;
  return [
    yield* move(first, 0),
    ...(yield* Effect.forEach(others, (file, index) => move(file, index + 1))),
  ] as const;
}, Effect.scoped);

/** Finds something spoken, and its files when they aren't Audiobookshelf's. */
export const loadSpoken = Effect.fnUntraced(function* (
  libraries: { readonly books: RunningBooksLibrary; readonly shows: RunningShowsLibrary },
  { title, book, duration, downloaded, speed, back, forward }: SpokenRequest,
) {
  const settings = {
    speed: Number(speed ?? 1),
    skips: {
      backSeconds: Number(back ?? defaultSkips.backSeconds),
      forwardSeconds: Number(forward ?? defaultSkips.forwardSeconds),
    },
  };
  const [first, ...others] = (book?.split("|") ?? []).map((address, index) => ({
    url: Redacted.make(address),
    contentType: "audio/mpeg",
    durationSeconds: Number(duration?.split("|")[index]),
  }));
  if (first) {
    const [one = 0, two, ...more] = [first, ...others].map((file) => file.durationSeconds);
    const item: PlaybackItem = {
      ...settings,
      ...(two === undefined ? {} : { parts: [one, two, ...more] }),
      id: "book",
      medium: "audiobook",
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- Only in development builds.
      title: "Book",
      durationSeconds: [one, two ?? 0, ...more].reduce((total, length) => total + length),
      gainDb: 0,
    };
    const files = [first, ...others] as const;
    const played = downloaded === undefined ? files : yield* moveToPhone(files);
    const resolve: PlaybackPlan["resolve"] = () => Effect.succeed({ files: played });
    return { item, resolve };
  }
  const bookId = libraries.books.books("name").find((one) => one.title === title)?.id;
  const episodeId = libraries.shows
    .shows("name")
    .flatMap(({ id }) => libraries.shows.episodesOf(id))
    .find((episode) => episode.title === title)?.id;
  const item =
    bookId === undefined
      ? yield* episodeItem(libraries.shows, episodeId ?? "", settings)
      : yield* bookItem(libraries.books, bookId, settings);
  return item && { item };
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
