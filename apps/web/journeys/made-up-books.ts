import type { Page, Route } from "@playwright/test";

import { madeUpCover } from "./made-up-library.ts";
import { episodeNotes, heardEpisodes, showDetails, showLibraries } from "./made-up-shows.ts";

const booksAddress = "https://audiobookshelf.test";
const DAY = Date.UTC(2025, 0, 1);

interface MadeUpBook {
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
}

/** Each lasts two hours. They are in the order that the server got them, in two of its libraries. */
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
  ...heardEpisodes,
];

const details = ({ numTracks = 1, ...book }: MadeUpBook, index: number) => ({
  id: book.id,
  libraryId: book.libraryId,
  addedAt: DAY + index,
  updatedAt: DAY,
  media: {
    coverPath: "/cover.jpg",
    duration: 7200,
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
    tracks: [{ duration: 7200 }],
  },
});
const allDetails = [...books.map(details), ...showDetails];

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

function replyTo({ pathname, searchParams }: URL, body: string | null): unknown {
  const [, , kind, id, part] = pathname.split("/");
  if (kind === "podcasts") return { id: pathname.split("/").at(-1), description: episodeNotes };
  if (pathname === "/status") return { app: "audiobookshelf", serverVersion: "3.0.1" };
  if (pathname === "/login" || pathname === "/auth/refresh" || kind === "authorize")
    return { user };
  if (kind === "me") return { mediaProgress };
  if (kind === "items") {
    return { libraryItems: allDetails.filter(({ id: asked }) => body?.includes(`"${asked}"`)) };
  }
  if (id === undefined)
    return {
      libraries: [
        { id: "main", mediaType: "book", lastScan: 1 },
        ...showLibraries.map((library) => ({ id: library, mediaType: "podcast", lastScan: 1 })),
        { id: "more", mediaType: "book", lastScan: 1 },
      ],
    };
  const groups = groupsOf(id);
  if (part === "authors") return { authors: groups.authors };
  if (part === "series" || part === "collections") return groups[part];
  const listed = allDetails.filter(({ libraryId }) => libraryId === id);
  const [page, limit] = [Number(searchParams.get("page")), Number(searchParams.get("limit"))];
  return { results: listed.slice(page * limit, (page + 1) * limit), total: listed.length };
}

/** Answers as Audiobookshelf does, with four Books, an ebook and three Shows. */
export const routeAudiobookshelf = (page: Page) =>
  page.route(`${booksAddress}/**`, (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers":
        "authorization, content-type, x-return-tokens, x-refresh-token",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    // The one of Night Tide is grey, and twice as high as it is wide.
    if (/\/(cover|image)$/u.test(url.pathname))
      return route.fulfill({
        body: url.pathname.includes("night-tide")
          ? madeUpCover("grey-cover", 2)
          : madeUpCover("blue-cover"),
        contentType: "image/bmp",
        headers,
      });
    return route.fulfill({ json: replyTo(url, request.postData()), headers });
  });

/** Holds back the replies that have the Books until the returned function runs. Route the server first. */
export async function holdBackBooks(page: Page) {
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  await page.route(`${booksAddress}/api/libraries**`, async (route) => {
    await held;
    await route.fallback();
  });
  return letGo;
}

/** Fills in the form that is shown, which can already have the address and the name. */
export async function signInForBooks(page: Page) {
  const server = page.getByRole("textbox", { name: "Server address" });
  await server.fill(booksAddress);
  await page.getByLabel("Username").fill("fixture");
  await page.getByLabel("Password", { exact: true }).fill("made-up");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
}
