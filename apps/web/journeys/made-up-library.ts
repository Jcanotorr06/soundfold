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

interface MadeUpPlaylist {
  readonly id: string;
  readonly name: string;
  readonly owner?: string;
  readonly readonly?: boolean;
  readonly created: string;
  /** Changes when Tracks are added. */
  readonly songIds: Array<string>;
}

export interface Library {
  readonly albums: ReadonlyArray<{ readonly id: string }>;
  readonly songs: ReadonlyArray<{ readonly id: string; readonly albumId?: string | undefined }>;
  readonly playlists?: ReadonlyArray<MadeUpPlaylist>;
}

/** The small library, with one playlist of each sort: own, empty, smart and somebody else's. */
export const makeLibrary = () =>
  ({
    albums,
    songs,
    playlists: [
      {
        id: "morning",
        name: "Morning",
        created: "2025-03-01T00:00:00Z",
        // The first Track is in it twice.
        songIds: ["album-03-1", "album-01-2", "album-02-1", "album-03-1"],
      },
      { id: "empty", name: "Someday", created: "2025-02-01T00:00:00Z", songIds: [] },
      {
        id: "smart",
        name: "Never played",
        readonly: true,
        created: "2025-01-01T00:00:00Z",
        songIds: ["album-04-1", "album-05-1"],
      },
      {
        id: "shared",
        name: "Party",
        owner: "somebody",
        readonly: true,
        created: "2025-04-01T00:00:00Z",
        songIds: ["album-06-1"],
      },
    ],
  }) satisfies Library;

/** Blue, green and red, as a bitmap has them. Every other cover is red. */
const coverColors: Readonly<Record<string, readonly [number, number, number]>> = {
  "blue-cover": [200, 60, 30],
  "grey-cover": [120, 120, 120],
};

/** A picture of one color, which is small enough to write by hand. It can be taller than it is wide. */
export function madeUpCover(id: string | null, height = 1) {
  const bitmap = Buffer.alloc(54 + 4 * height);
  bitmap.write("BM");
  bitmap.writeUInt32LE(bitmap.length, 2);
  bitmap.writeUInt32LE(54, 10);
  bitmap.writeUInt32LE(40, 14);
  bitmap.writeInt32LE(1, 18);
  bitmap.writeInt32LE(height, 22);
  bitmap.writeUInt16LE(1, 26);
  bitmap.writeUInt16LE(24, 28);
  const color = coverColors[id ?? ""] ?? [30, 30, 200];
  for (let row = 0; row < height; row++) bitmap.set(color, 54 + 4 * row);
  return bitmap;
}

const describe = ({ songIds, owner = "fixture", ...playlist }: MadeUpPlaylist) => ({
  ...playlist,
  owner,
  public: owner !== "fixture",
  songCount: songIds.length,
  // Navidrome gives the time of the last change.
  changed: new Date(Date.UTC(2026, 0, 1, 0, songIds.length)).toISOString(),
  coverArt: `pl-${playlist.id}`,
});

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
  const playlists = library.playlists ?? [];
  if (pathname.includes("/getPlaylists"))
    return { playlists: { playlist: playlists.map(describe) } };
  if (pathname.includes("/getPlaylist")) {
    const found = playlists.find(({ id }) => id === asked.get("id"));
    if (!found) return { status: "failed", error: { code: 70 } };
    return { playlist: { ...describe(found), entry: found.songIds.map((id) => ({ id })) } };
  }
  if (pathname.includes("/updatePlaylist")) {
    const found = playlists.find(({ id }) => id === asked.get("playlistId"));
    found?.songIds.push(...asked.getAll("songIdToAdd"));
    return {};
  }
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
  if (pathname.includes("/getAlbumList2")) {
    const newest = library.albums.toReversed().slice(0, Number(asked.get("size") ?? 10));
    return { albumList2: { album: newest } };
  }
  if (pathname.includes("/getAlbum")) {
    const album = library.albums.find(({ id }) => id === asked.get("id"));
    if (!album) return { status: "failed", error: { code: 70 } };
    return {
      album: { ...album, song: library.songs.filter(({ albumId }) => albumId === album.id) },
    };
  }
  // No other device plays or has played.
  if (pathname.includes("/getNowPlaying")) return { nowPlaying: {} };
  if (pathname.includes("/getPlayQueueByIndex"))
    return { playQueueByIndex: { changed: "0001-01-01T00:00:00Z", changedBy: "" } };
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

/**
 * Answers as Navidrome does, with a small library unless given another. It has no sound, and a request for
 * that waits for ever, because a broken Track would be skipped.
 */
export async function answerAsNavidrome(route: Route, library: Library = makeLibrary()) {
  const url = new URL(route.request().url());
  if (url.pathname.includes("/rest/stream")) return undefined;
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
