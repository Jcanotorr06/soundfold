import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";

import { navidromeFixtureKey } from "./navidrome-fixture-key.ts";
import { trackCounts } from "./music-fixtures.ts";

// Docker's service names are the only destinations for fixture setup.
const navidrome = "http://navidrome:4533";
const audiobookshelf = "http://audiobookshelf";
const admin = { username: "fixture-admin", password: "soundfold-test" };
const listener = { username: "fixture", password: "soundfold-test" };
const size = process.argv[2];
assert(size === "small" || size === "large", "Expected small or large fixture library");
const trackCount = trackCounts[size];
const deadline = AbortSignal.timeout(size === "large" ? 300_000 : 90_000);
const resetJourneyData = process.env.SOUNDFOLD_RESET_JOURNEY_DATA === "1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
  assert(isRecord(value), "Expected an object from the fixture server");
  return value;
}

function rows(value: unknown): Record<string, unknown>[] {
  assert(Array.isArray(value), "Expected a list from the fixture server");
  return value.map(record);
}

function request(
  url: string,
  body?: object,
  headers: Record<string, string> = {},
  method = "POST",
) {
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(5000)]);
  return fetch(
    url,
    body === undefined
      ? { headers, signal, redirect: "error" }
      : {
          headers: { ...headers, "Content-Type": "application/json" },
          method,
          body: JSON.stringify(body),
          signal,
          redirect: "error",
        },
  );
}

async function check(response: Response) {
  if (!response.ok) {
    const url = new URL(response.url);
    await response.body?.cancel();
    throw new Error(`${url.hostname}${url.pathname} returned HTTP ${response.status}`);
  }
  return response;
}

async function json(response: Response) {
  return record(await (await check(response)).json());
}

async function until(description: string, condition: () => Promise<boolean>) {
  try {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Poll readiness one request at a time.
    while (!(await condition())) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Leave time for the server to make progress.
      await setTimeout(500, undefined, { signal: deadline });
    }
  } catch (error) {
    throw new Error(`Waiting for ${description} failed`, { cause: error });
  }
}

async function online(url: string) {
  await until(new URL(url).hostname, async () => {
    try {
      const response = await request(url);
      await response.body?.cancel();
      return response.ok;
    } catch {
      deadline.throwIfAborted();
      return false;
    }
  });
}

async function subsonic(
  endpoint: string,
  params: Record<string, string> = {},
  account = listener,
  songIds: ReadonlyArray<string> = [],
) {
  const query = new URLSearchParams({
    u: account.username,
    p: account.password,
    v: "1.16.1",
    c: "soundfold-fixtures",
    f: "json",
    ...params,
  });
  for (const id of songIds) query.append("songId", id);
  const response = await json(
    await request(`${navidrome}/rest/${endpoint}.view?${query.toString()}`),
  );
  return record(response["subsonic-response"]);
}

async function prepareNavidromeKey() {
  const tokenInfo = await request(
    `${navidrome}/rest/tokenInfo?f=json&v=1.16.1&c=soundfold-fixtures&apiKey=${navidromeFixtureKey}`,
  );
  const response = record((await json(tokenInfo))["subsonic-response"]);
  if (response.status === "ok") {
    assert.equal(record(response.tokenInfo).username, listener.username);
    return;
  }
  // The native admin routes are only used to prepare the disposable server, never by Soundfold.
  const { token } = await json(await request(`${navidrome}/auth/login`, listener));
  assert(typeof token === "string", "Navidrome fixture login did not return a token");
  const created = await check(
    await request(
      `${navidrome}/api/player`,
      { name: "Soundfold contract checks", apiKey: navidromeFixtureKey },
      { "X-ND-Authorization": `Bearer ${token}` },
    ),
  );
  await created.body?.cancel();
}

/** One playlist of the listener's own, a smart one, and one of somebody else's that is public. */
async function preparePlaylists() {
  const { song } = record(
    (await subsonic("search3", { query: "", artistCount: "0", albumCount: "0", songCount: "3" }))
      .searchResult3,
  );
  const songIds = rows(song).map(({ id }) => String(id));
  const { playlist = [] } = record((await subsonic("getPlaylists")).playlists);
  const playlists = rows(playlist);
  const names = new Set(playlists.map(({ name }) => name));
  const own = playlists.find(({ name }) => name === "Fixture Own");

  if (own === undefined || resetJourneyData) {
    const params: Record<string, string> = { name: "Fixture Own" };
    if (own !== undefined) {
      assert(typeof own.id === "string", "Fixture Own is missing a playlist ID");
      params.playlistId = own.id;
    }
    const { status } = await subsonic("createPlaylist", params, listener, songIds);
    assert.equal(status, "ok", "Navidrome did not set up the listener's playlist");
  }
  if (!names.has("Fixture Shared")) {
    const { playlist: created } = await subsonic(
      "createPlaylist",
      { name: "Fixture Shared" },
      admin,
      songIds,
    );
    const playlistId = String(record(created).id);
    const { status } = await subsonic("updatePlaylist", { playlistId, public: "true" }, admin);
    assert.equal(status, "ok", "Navidrome did not make a playlist public");
  }
  if (!names.has("Fixture Smart")) {
    const { token } = await json(await request(`${navidrome}/auth/login`, listener));
    // Navidrome makes smart playlists only through its own app or a file.
    const created = await check(
      await request(
        `${navidrome}/api/playlist`,
        { name: "Fixture Smart", rules: { all: [{ gt: { duration: 0 } }], sort: "title" } },
        { "X-ND-Authorization": `Bearer ${String(token)}` },
      ),
    );
    await created.body?.cancel();
  }
}

async function clearJourneyFavourites() {
  const result = await subsonic("getStarred2");
  assert.equal(result.status, "ok", "Navidrome did not list fixture favourites");
  const starred = record(result.starred2);
  await Promise.all(
    (
      [
        ["song", "id"],
        ["album", "albumId"],
        ["artist", "artistId"],
      ] as const
    ).flatMap(([kind, parameter]) =>
      rows(starred[kind] ?? []).map(async ({ id }) => {
        assert(typeof id === "string", "Fixture favourite is missing an ID");
        const { status } = await subsonic("unstar", { [parameter]: id });
        assert.equal(status, "ok", "Navidrome did not clear a fixture favourite");
      }),
    ),
  );
}

async function prepareNavidrome() {
  await online(`${navidrome}/ping`);
  let response = await request(`${navidrome}/auth/login`, admin);
  if (response.status === 401) {
    await response.body?.cancel();
    response = await request(`${navidrome}/auth/createAdmin`, admin);
  }
  const { token } = await json(response);
  assert(typeof token === "string", "Navidrome admin login did not return a token");
  const headers = { "X-ND-Authorization": `Bearer ${token}` };
  const users = await check(await request(`${navidrome}/api/user`, undefined, headers));
  if (!rows(await users.json()).some((user) => user.userName === listener.username)) {
    const created = await check(
      await request(
        `${navidrome}/api/user`,
        {
          userName: listener.username,
          name: "Soundfold Fixture",
          password: listener.password,
          isAdmin: false,
        },
        headers,
      ),
    );
    await created.body?.cancel();
  }
  assert.equal((await subsonic("ping")).status, "ok", "Navidrome fixture account cannot sign in");
  await prepareNavidromeKey();
  await until(`Navidrome to index ${trackCount} Tracks`, async () => {
    const status = await subsonic("getScanStatus");
    assert.equal(status.status, "ok", "Navidrome getScanStatus failed");
    const scan = record(status.scanStatus);
    assert(!scan.error, "Navidrome reported a scan error");
    return scan.scanning === false && scan.count === trackCount;
  });
  const search = record(
    (await subsonic("search3", { query: "", artistCount: "0", albumCount: "0", songCount: "1" }))
      .searchResult3,
  );
  assert(rows(search.song).length > 0, "Navidrome fixture account cannot read Tracks");
  await preparePlaylists();
  if (resetJourneyData) await clearJourneyFavourites();
  console.log(`Navidrome is ready with ${trackCount} Tracks`);
}

async function bookshelfLogin(credentials: typeof admin) {
  const { user } = await json(await request(`${audiobookshelf}/login`, credentials));
  const { accessToken } = record(user);
  assert(typeof accessToken === "string", "Audiobookshelf login did not return an access token");
  return { Authorization: `Bearer ${accessToken}` };
}

const media = (items: ReadonlyArray<Record<string, unknown>>) =>
  items.map((item) => record(item.media));

async function prepareAudiobookshelf() {
  await online(`${audiobookshelf}/status`);
  const status = await json(await request(`${audiobookshelf}/status`));
  if (status.isInit === false) {
    const response = await check(await request(`${audiobookshelf}/init`, { newRoot: admin }));
    await response.body?.cancel();
  }
  const headers = await bookshelfLogin(admin);
  const api = `${audiobookshelf}/api`;
  const { users } = await json(await request(`${api}/users`, undefined, headers));
  if (!rows(users).some((user) => user.username === listener.username)) {
    const created = await check(
      await request(`${api}/users`, { ...listener, type: "user", isActive: true }, headers),
    );
    await created.body?.cancel();
  }
  const listenerHeaders = await bookshelfLogin(listener);
  const { libraries } = await json(await request(`${api}/libraries`, undefined, headers));
  async function prepareLibrary(
    name: string,
    mediaType: "book" | "podcast",
    folder: string,
    count: number,
  ) {
    const library =
      rows(libraries).find((row) => row.name === name) ??
      (await json(
        await request(
          `${api}/libraries`,
          { name, mediaType, folders: [{ path: `/fixtures/library/${folder}` }] },
          headers,
        ),
      ));
    assert(typeof library.id === "string", `${name} is missing a library ID`);
    const url = `${api}/libraries/${library.id}`;
    const items = () => request(`${url}/items?minified=1`, undefined, listenerHeaders).then(json);
    let result = await items();
    if (result.total !== count) {
      const scan = await check(await request(`${url}/scan`, {}, headers));
      await scan.body?.cancel();
      await until(`Audiobookshelf to index ${name}`, async () => {
        result = await items();
        return result.total === count;
      });
    }
    return { id: library.id, items: rows(result.results) };
  }
  const first = await prepareLibrary("Fixture Books", "book", "books", 3);
  const books = media(first.items);
  assert.deepEqual(
    new Set(books.map((book) => book.numAudioFiles)),
    new Set([0, 1, 2]),
    "Audiobookshelf should index an ebook, a single-file Book and a two-file Book",
  );
  const more = await prepareLibrary("Fixture More Books", "book", "more-books", 5);
  const idOf = (library: typeof more, title: string) => {
    const found = library.items.find((item) => record(record(item.media).metadata).title === title);
    assert(typeof found?.id === "string", `Audiobookshelf should have ${title}`);
    return found.id;
  };

  // Against the order of their names, so that a collection shows its own.
  const { results: collections } = await json(
    await request(`${api}/libraries/${more.id}/collections`, undefined, headers),
  );
  if (rows(collections).length === 0) {
    const collection = {
      libraryId: more.id,
      name: "Fixture Collection",
      books: [idOf(more, "Night Tide"), idOf(more, "A Quiet Room")],
    };
    const created = await check(await request(`${api}/collections`, collection, headers));
    await created.body?.cancel();
  }

  const signal = await prepareLibrary("Fixture Shows", "podcast", "podcasts", 1);
  const tide = await prepareLibrary("Fixture More Shows", "podcast", "more-podcasts", 1);
  const { episodes } = record(
    (await json(await request(`${api}/items/${idOf(signal, "The Signal 2")}`, undefined, headers)))
      .media,
  );
  const latest = rows(episodes).find(({ title }) => title === "Épisode 10");
  assert.equal(rows(episodes).length, 2, "Audiobookshelf should index both Episodes");
  assert(typeof latest?.id === "string", "Audiobookshelf should have Épisode 10");
  const published = await check(
    await request(
      `${api}/podcasts/${idOf(signal, "The Signal 2")}/episode/${latest.id}`,
      {
        publishedAt: Date.now() - 24 * 60 * 60 * 1000,
        description:
          '<p>Ana meets <b>Ben Ode</b>. See <a href="https://example.com/tides">the tides</a>.</p><ul><li>High water</li><li>Low water</li></ul>',
      },
      headers,
      "PATCH",
    ),
  );
  await published.body?.cancel();

  if (resetJourneyData) {
    const { playlists } = await json(await request(`${api}/playlists`, undefined, listenerHeaders));
    await Promise.all(
      rows(playlists)
        .filter(({ description }) => description === "Managed by Soundfold")
        .map(async ({ id }) => {
          assert(typeof id === "string");
          const removed = await check(
            await request(
              `${api}/playlists/${encodeURIComponent(id)}`,
              {},
              listenerHeaders,
              "DELETE",
            ),
          );
          await removed.body?.cancel();
        }),
    );
  }
  const { mediaProgress } = await json(await request(`${api}/me`, undefined, listenerHeaders));
  // Journeys play these. The next round and the tests need them as new as they were.
  const played = new Set([
    idOf(first, "A Long Séjour"),
    idOf(more, "First Light"),
    idOf(more, "Night Tide"),
    ...rows(episodes).map(({ id }) => id),
  ]);
  for (const { id, libraryItemId, episodeId } of rows(mediaProgress)) {
    if (!played.has(episodeId ?? libraryItemId)) continue;
    // Without a body it would be a GET.
    // oxlint-disable-next-line eslint/no-await-in-loop -- There are five at most.
    const removed = await request(
      `${api}/me/progress/${String(id)}`,
      {},
      listenerHeaders,
      "DELETE",
    );
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await (await check(removed)).body?.cancel();
  }
  const low = idOf(tide, "Low Tide");
  const { media: lowTide } = await json(await request(`${api}/items/${low}`, undefined, headers));
  const slackWater = rows(record(lowTide).episodes)[0]?.id;
  assert(typeof slackWater === "string", "Audiobookshelf should have an Episode of Low Tide");
  for (const { itemId, path, currentTime, duration } of [
    { itemId: idOf(first, "The Atlas 2"), path: "", currentTime: 60, duration: 90 },
    { itemId: low, path: `/${slackWater}`, currentTime: 5, duration: 20 },
  ]) {
    const kept = rows(mediaProgress).find(({ libraryItemId }) => libraryItemId === itemId);
    // A journey can leave one Dismissed or back at its beginning, and the tests need both begun.
    const isBegun = kept?.hideFromContinueListening === false && Number(kept.currentTime) > 0;
    if (isBegun && !resetJourneyData) continue;
    const progressUrl = `${api}/me/progress/${itemId}${path}`;
    if (kept?.isFinished === true) {
      // Audiobookshelf resets currentTime when unfinishing, even if the PATCH supplies a position.
      // oxlint-disable-next-line eslint/no-await-in-loop -- Reset this item's flag before seeding its Place.
      const unfinished = await request(
        progressUrl,
        { isFinished: false },
        listenerHeaders,
        "PATCH",
      ).then(check);
      // oxlint-disable-next-line eslint/no-await-in-loop -- Release the response before the next write.
      await unfinished.body?.cancel();
    } else if (kept) {
      // Audiobookshelf leaves out a save that changes nothing, and this has to count as played now.
      // oxlint-disable-next-line eslint/no-await-in-loop -- The order decides which was played last.
      const moved = await request(
        progressUrl,
        { currentTime: currentTime - 1 },
        listenerHeaders,
        "PATCH",
      ).then(check);
      // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
      await moved.body?.cancel();
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- The order decides which was played last.
    const saved = await request(
      progressUrl,
      { currentTime, duration, progress: currentTime / duration, hideFromContinueListening: false },
      listenerHeaders,
      "PATCH",
    );
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await (await check(saved)).body?.cancel();
  }
  console.log("Audiobookshelf is ready with 7 Books, 1 ebook and 2 Shows");
}

await Promise.all([prepareNavidrome(), prepareAudiobookshelf()]);
