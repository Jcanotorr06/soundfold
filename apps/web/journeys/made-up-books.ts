import { expect, type Page, type Route } from "@playwright/test";
import * as Schema from "effect/Schema";

import { madeUpCover } from "./made-up-library.ts";
import {
  episodeNotes,
  heardEpisodes,
  heardOfPlayedShow,
  playedShow,
  showDetails,
  showLibraries,
} from "./made-up-shows.ts";
import { sourceRow } from "./signed-in-shell.ts";

const booksAddress = "https://audiobookshelf.test";
const DAY = Date.UTC(2025, 0, 1);

type Sound = { readonly file: Buffer; readonly contentType: string };

export interface MadeUpBook {
  readonly id: string;
  readonly libraryId: string;
  readonly title: string;
  readonly titleIgnorePrefix?: string;
  readonly authors: ReadonlyArray<string>;
  readonly narrators?: ReadonlyArray<string>;
  readonly sequence?: string;
  readonly year?: string;
  readonly chapters?: ReadonlyArray<{ readonly start: number; readonly title: string }>;
  /** One, unless it says otherwise. An ebook has none. */
  readonly numTracks?: number;
  /** Its sound, for one that a journey plays. */
  readonly audio?: Sound;
  /** In seconds. Two hours, unless it says otherwise. */
  readonly duration?: number;
  /** How far it was heard. */
  readonly currentTime?: number;
}

/** They are in the order that the server got them, in two of its libraries. */
const books: ReadonlyArray<MadeUpBook> = [
  {
    id: "night-tide",
    libraryId: "main",
    title: "Night Tide",
    authors: ["Ana Núñez", "Ben Ode"],
    narrators: ["Cleo Wren"],
    sequence: "10",
    year: "2011",
    chapters: [
      { start: 0, title: "Low water" },
      { start: 1800, title: "" },
      { start: 5400, title: "High water" },
    ],
  },
  {
    id: "first-light",
    libraryId: "more",
    title: "First Light",
    authors: ["Ana Núñez"],
    sequence: "2",
  },
  {
    id: "quiet-room",
    libraryId: "more",
    title: "A Quiet Room",
    titleIgnorePrefix: "Quiet Room, A",
    authors: ["Ben Ode"],
  },
  { id: "old-map", libraryId: "main", title: "Old Map", authors: ["Dora Lind"] },
  { id: "manual", libraryId: "main", title: "Manual", authors: ["Dora Lind"], numTracks: 0 },
];

const heard = (libraryItemId: string, currentTime: number, day: number, more: object = {}) => ({
  libraryItemId,
  episodeId: null,
  currentTime,
  isFinished: false,
  hideFromContinueListening: false,
  lastUpdate: DAY + day,
  ...more,
});
const mediaProgress = [
  heard("night-tide", 5400, 0),
  heard("first-light", 1800, 1),
  heard("quiet-room", 7200, 2, { isFinished: true }),
  heard("old-map", 60, 3, { hideFromContinueListening: true }),
];

const details = ({ numTracks = 1, duration = 7200, ...book }: MadeUpBook, index: number) => ({
  id: book.id,
  libraryId: book.libraryId,
  addedAt: DAY + index,
  updatedAt: DAY,
  media: {
    coverPath: "/cover.jpg",
    duration,
    numTracks,
    metadata: {
      title: book.title,
      titleIgnorePrefix: book.titleIgnorePrefix ?? book.title,
      publishedYear: book.year ?? null,
      authors: book.authors.map((name) => ({ name })),
      authorName: book.authors.join(", "),
      narrators: book.narrators ?? [],
      series: book.sequence ? [{ name: "The Voyages", sequence: book.sequence }] : [],
      seriesName: book.sequence ? `The Voyages #${book.sequence}` : "",
    },
    chapters: book.chapters ?? [],
    tracks: [{ duration }],
  },
});

const wholePage = (results: ReadonlyArray<unknown>) => ({ results, total: results.length });

/** The server keeps the authors and series of each library apart. Only one of its two for Ana has a picture. */
function groupsOf(libraryId: string) {
  const own = books.filter((book) => book.libraryId === libraryId);
  return {
    authors: [...new Set(own.flatMap(({ authors }) => authors))].map((name) => ({
      id: `${libraryId}-${name.length}`,
      name,
      imagePath: name === "Ana Núñez" && libraryId === "more" ? "/ana.jpg" : null,
      updatedAt: DAY,
    })),
    series: wholePage([
      { id: `${libraryId}-voyages`, name: "The Voyages", nameIgnorePrefix: "Voyages, The" },
    ]),
    collections: wholePage(
      libraryId === "more"
        ? [{ id: "winter", name: "Winter", books: [{ id: "quiet-room" }, { id: "first-light" }] }]
        : [],
    ),
  };
}

const encode = (claims: object) => Buffer.from(JSON.stringify(claims)).toString("base64url");
const user = {
  username: "fixture",
  accessToken: `made.${encode({ iat: 0, exp: 86_400 })}.up`,
  refreshToken: "made-up",
};

function replyTo(
  { pathname, searchParams }: URL,
  body: string | null,
  more: ReadonlyArray<MadeUpBook>,
  episodeSound: Sound | undefined,
  progress: ReadonlyMap<string, object>,
): unknown {
  const allDetails = [
    ...[...books, ...more].map(details),
    ...showDetails,
    ...(episodeSound ? [playedShow] : []),
  ];
  const [, , kind, id, part, episodeId] = pathname.split("/");
  if (kind === "podcasts") return { id: pathname.split("/").at(-1), description: episodeNotes };
  if (pathname === "/status") return { app: "audiobookshelf", serverVersion: "3.0.1" };
  if (pathname === "/login" || pathname === "/auth/refresh" || kind === "authorize")
    return { user };
  if (kind === "me") return { mediaProgress: [...progress.values()] };
  if (part === "play") {
    const { duration = 7200, audio } = episodeId
      ? { duration: 120, audio: episodeSound }
      : (more.find((book) => book.id === id) ?? {});
    const audioTracks = [{ index: 1, duration, mimeType: audio?.contentType }];
    return { id: episodeId ?? id, playMethod: 0, duration, audioTracks };
  }
  if (kind === "items") {
    return { libraryItems: allDetails.filter(({ id: asked }) => body?.includes(`"${asked}"`)) };
  }
  if (id === undefined)
    return {
      libraries: [
        { id: "main", name: "Main shelf", mediaType: "book", lastScan: 1 },
        ...showLibraries.map((library) => ({
          id: library,
          name: library,
          mediaType: "podcast",
          lastScan: 1,
        })),
        { id: "more", name: "More Books", mediaType: "book", lastScan: 1 },
      ],
    };
  const groups = groupsOf(id);
  if (part === "authors") return { authors: groups.authors };
  if (part === "series" || part === "collections") return groups[part];
  if (part === "recent-episodes") {
    const shows = [...showDetails, ...(episodeSound ? [playedShow] : [])];
    const isFinished = (showId: string, episode: string) => {
      const known = progress.get(progressKey(showId, episode));
      return known !== undefined && "isFinished" in known && known.isFinished === true;
    };
    // The server leaves out what was finished.
    const episodes = shows
      .filter(({ libraryId }) => libraryId === id)
      .flatMap((show) => show.media.episodes.map((one) => ({ ...one, libraryItemId: show.id })))
      .filter((one) => !isFinished(one.libraryItemId, one.id))
      .toSorted((one, other) => (other.publishedAt ?? 0) - (one.publishedAt ?? 0));
    return { episodes: episodes.slice(0, Number(searchParams.get("limit"))) };
  }
  const listed = allDetails.filter(({ libraryId }) => libraryId === id);
  if (searchParams.get("desc") === "1") listed.sort((one, other) => other.addedAt - one.addedAt);
  const [page, limit] = [Number(searchParams.get("page")), Number(searchParams.get("limit"))];
  return { results: listed.slice(page * limit, (page + 1) * limit), total: listed.length };
}

/** The part of a file that a player asks for. */
function sendAudio(route: Route, { file, contentType }: Sound) {
  const asked = /^bytes=(\d+)-(\d*)$/u.exec(route.request().headers()["range"] ?? "");
  const start = Number(asked?.[1] ?? 0);
  const end = asked?.[2] ? Number(asked[2]) + 1 : file.length;
  return route.fulfill({
    status: asked ? 206 : 200,
    body: file.subarray(start, end),
    contentType,
    headers: {
      "access-control-allow-origin": "*",
      "accept-ranges": "bytes",
      ...(asked && { "content-range": `bytes ${start}-${end - 1}/${file.length}` }),
    },
  });
}

/** What the app can write. The real one is checked in tools/source-fixtures. */
interface ProgressChange {
  readonly currentTime?: number;
  readonly isFinished?: boolean;
  readonly hideFromContinueListening?: boolean;
}
const progressKey = (id: string, episodeId?: string | null) => `${id}/${episodeId ?? ""}`;

const Items = Schema.Struct({
  items: Schema.Array(Schema.Struct({ libraryItemId: Schema.String, episodeId: Schema.String })),
});
const PlaylistBody = Schema.Struct({
  ...Items.fields,
  name: Schema.String,
  description: Schema.String,
  libraryId: Schema.String,
});

/** Playlist replies for the browser journey. The Source fixture tests cover the real endpoints. */
function madeUpPlaylists() {
  let nextId = 0;
  const playlists = new Map<
    string,
    typeof PlaylistBody.Type & { readonly id: string; readonly createdAt: number }
  >();
  return (route: Route, url: URL, headers: Record<string, string>) => {
    const request = route.request();
    const [, , , id, operation, , episodeId] = url.pathname.split("/");
    if (id === undefined && request.method() === "GET")
      return route.fulfill({ json: { playlists: [...playlists.values()] }, headers });
    if (id === undefined) {
      const asked = Schema.decodeUnknownSync(PlaylistBody)(request.postDataJSON());
      const createdAt = ++nextId;
      const playlist = { ...asked, id: String(createdAt), createdAt };
      playlists.set(playlist.id, playlist);
      return route.fulfill({ json: playlist, headers });
    }
    const playlist = playlists.get(id);
    if (!playlist) return route.fulfill({ status: 404, headers });
    if (request.method() === "GET") return route.fulfill({ json: playlist, headers });
    const asked =
      operation === "item"
        ? playlist.items.filter((item) => item.episodeId !== episodeId)
        : Schema.decodeUnknownSync(Items)(request.postDataJSON()).items;
    const items =
      operation === "batch"
        ? [
            ...playlist.items,
            ...asked.filter(
              (added) => !playlist.items.some((item) => item.episodeId === added.episodeId),
            ),
          ]
        : asked;
    const updated = { ...playlist, items };
    if (items.length) playlists.set(id, updated);
    else playlists.delete(id);
    return route.fulfill({ json: updated, headers });
  };
}

/** Answers as Audiobookshelf does, with four Books, an ebook and three Shows. */
export function routeAudiobookshelf(
  page: Page,
  more: ReadonlyArray<MadeUpBook> = [],
  /** With it, there is another Show, whose Episodes have this sound. */
  episodeSound?: Sound,
) {
  const begun = more.flatMap(({ id, currentTime }, at) =>
    currentTime === undefined ? [] : [heard(id, currentTime, at)],
  );
  const allProgress = new Map<string, object>(
    [
      ...mediaProgress,
      ...begun,
      ...heardEpisodes,
      ...(episodeSound ? [heardOfPlayedShow] : []),
    ].map((one) => [progressKey(one.libraryItemId, one.episodeId), one]),
  );
  const playlists = madeUpPlaylists();
  return page.route(`${booksAddress}/**`, (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers":
        "authorization, content-type, x-return-tokens, x-refresh-token",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (/^\/api\/playlists(?:\/|$)/u.test(url.pathname)) return playlists(route, url, headers);
    if (url.pathname === "/api/me/bookmarks")
      return route.fulfill({ json: { bookmarks: [] }, headers });
    const [, encoded, encodedEpisode] =
      /^\/api\/me\/progress\/([^/]+)(?:\/([^/]+))?$/u.exec(url.pathname) ?? [];
    if (encoded) {
      const id = decodeURIComponent(encoded);
      const episodeId = encodedEpisode === undefined ? null : decodeURIComponent(encodedEpisode);
      const key = progressKey(id, episodeId);
      if (request.method() === "PATCH") {
        const payload: unknown = request.postDataJSON();
        if (!payload || typeof payload !== "object") return route.fulfill({ status: 400, headers });
        const { currentTime, isFinished, hideFromContinueListening } = payload as ProgressChange;
        // A Dismissal comes without a position, and leaves the rest as it was.
        allProgress.set(key, {
          ...(allProgress.get(key) ?? heard(id, 0, 0, { episodeId })),
          ...(currentTime !== undefined && { currentTime, isFinished: isFinished === true }),
          hideFromContinueListening: hideFromContinueListening === true,
          lastUpdate: Date.now(),
        });
        return route.fulfill({ status: 200, headers });
      }
      const progress = allProgress.get(key);
      return progress
        ? route.fulfill({ json: progress, headers })
        : route.fulfill({ status: 404, headers });
    }
    const played = /^\/public\/session\/([^/]+)\//u.exec(url.pathname)?.[1];
    const isEpisode = playedShow.media.episodes.some(({ id }) => id === played);
    const audio = isEpisode ? episodeSound : more.find(({ id }) => id === played)?.audio;
    if (audio) return sendAudio(route, audio);
    // The one of Night Tide is grey, and twice as high as it is wide.
    if (/\/(cover|image)$/u.test(url.pathname))
      return route.fulfill({
        body: url.pathname.includes("night-tide")
          ? madeUpCover("grey-cover", 2)
          : madeUpCover("blue-cover"),
        contentType: "image/bmp",
        headers,
      });
    return route.fulfill({
      json: replyTo(url, request.postData(), more, episodeSound, allProgress),
      headers,
    });
  });
}

/** Holds back the replies that have the Books until the returned function runs. Route the server first. */
export async function holdBackBooks(page: Page) {
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  await page.route(`${booksAddress}/api/libraries**`, async (route) => {
    await held;
    await route.fallback();
  });
  return letGo;
}

const saveNothing = (route: Route) =>
  route.request().method() === "PATCH"
    ? route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" } })
    : route.fallback();

/** Says that it saved each Place but keeps none, until the returned function runs. Route the server first. */
export async function loseProgress(page: Page) {
  const progress = `${booksAddress}/api/me/progress/**`;
  await page.route(progress, saveNothing);
  return () => page.unroute(progress, saveNothing);
}

/** Fills in the form that is shown, which can already have the address and the name. */
/** Opens Settings, and there the form that connects Audiobookshelf or signs in to it again. */
export async function openBooksForm(page: Page) {
  await page.getByRole("link", { name: "Settings", exact: true }).first().click();
  const row = sourceRow(page, "Audiobookshelf");
  const isNew = (await row.innerText()).includes("Not connected");
  await row.click();
  if (!isNew) await page.getByRole("button", { name: "Sign in again" }).click();
}

/** Connects the made-up Audiobookshelf from Settings. */
export async function connectBooks(page: Page) {
  await openBooksForm(page);
  await signInForBooks(page);
  await expect(sourceRow(page, "Audiobookshelf", "Connected")).toBeVisible();
}

export async function signInForBooks(page: Page) {
  const server = page.getByRole("textbox", { name: "Server address" });
  await server.fill(booksAddress);
  await page.getByLabel("Username").fill("fixture");
  await page.getByLabel("Password", { exact: true }).fill("made-up");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
}
