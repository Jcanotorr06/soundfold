import type { Page, Route } from "@playwright/test";

const madeUp = { id: "artist", name: "Made Up" };
const guest = { id: "guest", name: "A Guest", coverArt: "blue-cover" };
const artists = [madeUp, guest];

/**
 * 60 albums, which take more than one screen. The newest by year was added first. Only the first three
 * have a genre, and "R&B / Soul" is harder to put in an address.
 */
const albums = Array.from({ length: 60 }, (_, index) => {
  const number = String(index + 1).padStart(2, "0");
  return {
    id: `album-${number}`,
    name: `Album ${number}`,
    artist: madeUp.name,
    artists: [madeUp],
    genres: index < 3 ? [{ name: index === 1 ? "R&B / Soul" : "Folk" }] : [],
    year: 2020 - index,
    created: new Date(Date.UTC(2020, 0, 1 + index)).toISOString(),
    coverArt: `cover-${number}`,
  };
});

const songs = albums.flatMap((album) =>
  [1, 2].map((track) => ({
    id: `${album.id}-${track}`,
    title: `Track ${track} of ${album.name}`,
    artist: track === 2 ? guest.name : album.artist,
    artists: track === 2 ? [guest, madeUp] : [madeUp],
    created: album.created,
    albumId: album.id,
    coverArt: album.coverArt,
    duration: 60 * track + 5,
    track,
  })),
);

export interface Library {
  readonly albums: ReadonlyArray<{ readonly id: string }>;
  readonly songs: ReadonlyArray<{ readonly id: string }>;
}

/** Blue, green and red, as a bitmap has them. Every other cover is red. */
const coverColors: Readonly<Record<string, readonly [number, number, number]>> = {
  "blue-cover": [200, 60, 30],
  "grey-cover": [120, 120, 120],
};

/** A picture of one color, which is small enough to write by hand. */
export function madeUpCover(id: string | null) {
  const bitmap = Buffer.alloc(58);
  bitmap.write("BM");
  bitmap.writeUInt32LE(58, 2);
  bitmap.writeUInt32LE(54, 10);
  bitmap.writeUInt32LE(40, 14);
  bitmap.writeInt32LE(1, 18);
  bitmap.writeInt32LE(1, 22);
  bitmap.writeUInt16LE(1, 26);
  bitmap.writeUInt16LE(24, 28);
  bitmap.set(coverColors[id ?? ""] ?? [30, 30, 200], 54);
  return bitmap;
}

function replyTo({ pathname, searchParams }: URL, asked: URLSearchParams, library: Library) {
  if (pathname.includes("/getScanStatus"))
    return {
      scanStatus: {
        scanning: false,
        count: library.songs.length,
        lastScan: "2026-01-01T00:00:00Z",
      },
    };
  if (pathname.includes("/getStarred2")) return { starred2: {} };
  if (pathname.includes("/getSong")) {
    const song = library.songs.find(({ id }) => id === asked.get("id"));
    return { song: { ...song, contentType: `audio/${song?.id.split(".").at(-1)}` } };
  }
  if (pathname.includes("/getTranscodeDecision")) {
    // The type of the made-up audio is at the end of its ID.
    const codec = searchParams.get("mediaId")?.split(".").at(-1) ?? "";
    const sourceStream = { container: codec, codec: codec === "wav" ? "pcm" : codec };
    return { transcodeDecision: { canDirectPlay: true, canTranscode: false, sourceStream } };
  }
  if (!pathname.includes("/search3")) return {};
  const page = <Item>(items: ReadonlyArray<Item>, kind: string) => {
    const offset = Number(asked.get(`${kind}Offset`) ?? 0);
    return items.slice(offset, offset + Number(asked.get(`${kind}Count`) ?? 20));
  };
  return {
    searchResult3: {
      artist: page(artists, "artist"),
      album: page(library.albums, "album"),
      song: page(library.songs, "song"),
    },
  };
}

/** What Navidrome says to a request with these parameters in its body. */
export const navidromeReply = (url: URL, body: string, library: Library) => ({
  "subsonic-response": {
    status: "ok",
    type: "navidrome",
    serverVersion: "0.66.0",
    tokenInfo: { username: "fixture" },
    ...replyTo(url, new URLSearchParams(body), library),
  },
});

/** Answers as Navidrome does, with a small library unless given another. */
export function answerAsNavidrome(route: Route, library: Library = { albums, songs }) {
  const url = new URL(route.request().url());
  const headers = { "access-control-allow-origin": "*" };
  if (url.pathname.includes("/getCoverArt"))
    return route.fulfill({
      body: madeUpCover(url.searchParams.get("id")),
      contentType: "image/bmp",
      headers,
    });
  const json = navidromeReply(url, route.request().postData() ?? "", library);
  return route.fulfill({ json, headers });
}

/** Holds back the replies that have the library until the returned function runs. */
export async function holdBackLibrary(page: Page) {
  const { promise: held, resolve: letGo } = Promise.withResolvers<void>();
  await page.route("**/rest/search3**", async (route) => {
    await held;
    await route.fallback();
  });
  return letGo;
}
