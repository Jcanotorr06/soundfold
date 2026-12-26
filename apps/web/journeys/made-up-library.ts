import type { Page, Route } from "@playwright/test";

/** 60 albums, which take more than one screen. The newest by year was added first. */
const albums = Array.from({ length: 60 }, (_, index) => {
  const number = String(index + 1).padStart(2, "0");
  return {
    id: `album-${number}`,
    name: `Album ${number}`,
    artist: "Made Up",
    year: 2020 - index,
    created: new Date(Date.UTC(2020, 0, 1 + index)).toISOString(),
    coverArt: `cover-${number}`,
  };
});

const songs = albums.flatMap((album) =>
  [1, 2].map((track) => ({
    id: `${album.id}-${track}`,
    title: `Track ${track} of ${album.name}`,
    artist: track === 2 ? "A Guest" : album.artist,
    albumId: album.id,
    coverArt: album.coverArt,
    duration: 60 * track + 5,
    track,
  })),
);

const artists = [{ id: "artist", name: "Made Up" }];

/** A picture of one color, which is small enough to write by hand. */
export function madeUpCover() {
  const bitmap = Buffer.alloc(58);
  bitmap.write("BM");
  bitmap.writeUInt32LE(58, 2);
  bitmap.writeUInt32LE(54, 10);
  bitmap.writeUInt32LE(40, 14);
  bitmap.writeInt32LE(1, 18);
  bitmap.writeInt32LE(1, 22);
  bitmap.writeUInt16LE(1, 26);
  bitmap.writeUInt16LE(24, 28);
  bitmap.set([30, 30, 200], 54);
  return bitmap;
}

function replyTo({ pathname }: URL, asked: URLSearchParams) {
  if (pathname.includes("/getScanStatus"))
    return {
      scanStatus: { scanning: false, count: songs.length, lastScan: "2026-01-01T00:00:00Z" },
    };
  if (!pathname.includes("/search3")) return {};
  const page = <Item>(items: ReadonlyArray<Item>, kind: string) => {
    const offset = Number(asked.get(`${kind}Offset`) ?? 0);
    return items.slice(offset, offset + Number(asked.get(`${kind}Count`) ?? 20));
  };
  return {
    searchResult3: {
      artist: page(artists, "artist"),
      album: page(albums, "album"),
      song: page(songs, "song"),
    },
  };
}

/** Answers as Navidrome does, with a small library. */
export function answerAsNavidrome(route: Route) {
  const url = new URL(route.request().url());
  const headers = { "access-control-allow-origin": "*" };
  if (url.pathname.includes("/getCoverArt"))
    return route.fulfill({ body: madeUpCover(), contentType: "image/bmp", headers });
  return route.fulfill({
    json: {
      "subsonic-response": {
        status: "ok",
        type: "navidrome",
        serverVersion: "0.66.0",
        tokenInfo: { username: "fixture" },
        ...replyTo(url, new URLSearchParams(route.request().postData() ?? "")),
      },
    },
    headers,
  });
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
