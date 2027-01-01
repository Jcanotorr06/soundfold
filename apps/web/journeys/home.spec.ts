import { expect, type Page, type Route, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import {
  connectBooks,
  holdBackBooks,
  type MadeUpBook,
  routeAudiobookshelf,
} from "./made-up-books.ts";
import { holdBackLibrary, makeLibrary } from "./made-up-library.ts";
import {
  fact,
  followAddress,
  openShell,
  routeNavidrome,
  signInForShell,
  sourceRow,
} from "./signed-in-shell.ts";

test.describe.configure({ mode: "parallel" });

const main = (page: Page) => page.getByRole("main");
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const section = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const items = (page: Page, name: string) => section(page, name).getByRole("listitem");
const position = async (page: Page) =>
  Number(await page.getByRole("slider", { name: "Position" }).inputValue());
async function expectMoving(page: Page) {
  const start = await position(page);
  await expect.poll(() => position(page), { intervals: [100] }).toBeGreaterThan(start);
}
const goHome = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" }).click();
const abortRoute = (route: Route) => route.abort();

async function queueSpokenChanges(page: Page) {
  await section(page, "New Episodes").getByRole("button", { name: "More for Episode 10" }).click();
  await page.getByRole("menuitem", { name: "Add last in Up Next" }).click();
  await page.getByRole("button", { name: "More for First Light" }).first().press("Enter");
  await page.getByRole("menuitem", { name: "Mark as finished" }).press("Enter");
}

test("Home lists what to go on with, what is new, what was just added and own playlists", async ({
  page,
}) => {
  await routeAudiobookshelf(page);
  await openShell(page);
  await connectBooks(page);
  await goHome(page);

  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText([
    // What was played last on any device is ready to go on, paused.
    "Slack Water",
    "Pick up again",
    "New Episodes",
    "Just added",
    "Playlists",
  ]);
  await expect(main(page).getByRole("button", { name: "Resume Slack Water" })).toBeVisible();
  // The latest first, whatever the Medium, and each says which it is.
  await expect(items(page, "Pick up again")).toHaveText([
    /Episode 9.*Episode · The Signal.*45 min left/u,
    /First Light.*Book · Ana Núñez.*1 h 30 min left/u,
    /Night Tide.*Book · Ana Núñez, Ben Ode.*30 min left/u,
  ]);
  await expect(items(page, "New Episodes")).toHaveText([
    /Episode 10.*The Signal.*Yesterday · 1 h/u,
  ]);
  const added = items(page, "Just added");
  await expect(added).toHaveCount(20);
  await expect(added.nth(0)).toContainText("Old Map");
  await expect(added.nth(0)).toContainText("Book · Dora Lind");
  await expect(added.nth(4)).toContainText("Album 60");
  await expect(added.nth(4)).toContainText("Album · Made Up");
  // Somebody else's isn't there.
  await expect(items(page, "Playlists")).toHaveText([/^Morning/u, /^Never played/u, /^Someday/u]);

  const shapes = section(page, "Pick up again").locator("[data-slot=mark]");
  await expect(shapes).toHaveCount(3);
  await expect(shapes.first()).toHaveAttribute("data-medium", "podcast");
  await expect(shapes.last()).toHaveAttribute("data-medium", "audiobook");
  await expectNoAxeViolations(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoAxeViolations(page);
  await enlargeText(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});

test("an item of each section opens its page, and one that was finished goes", async ({ page }) => {
  await routeAudiobookshelf(page);
  await openShell(page);
  await connectBooks(page);
  const heading = (name: string) => page.getByRole("heading", { level: 1, name });
  await goHome(page);
  await section(page, "New Episodes")
    .getByRole("link", { name: /^Episode 10/u })
    .press("Enter");
  await expect(heading("Episode 10")).toBeFocused();
  await goHome(page);
  await section(page, "Just added")
    .getByRole("link", { name: /^Old Map/u })
    .click();
  await expect(heading("Old Map")).toBeVisible();
  await goHome(page);
  await section(page, "Playlists")
    .getByRole("link", { name: /^Morning/u })
    .click();
  await expect(heading("Morning")).toBeVisible();

  await goHome(page);
  await section(page, "New Episodes").getByRole("button", { name: "More for Episode 10" }).click();
  await page.getByRole("menuitem", { name: "Add last in Up Next" }).click();
  await expect(page.getByText("Added Episode 10 to Up Next")).toBeAttached();
  await page.getByRole("button", { name: "More for First Light" }).first().press("Enter");
  await page.getByRole("menuitem", { name: "Mark as finished" }).press("Enter");
  await expect(items(page, "Pick up again")).toHaveCount(2);
  await expect(section(page, "Pick up again")).not.toContainText("First Light");
  await expect(heading("Home")).toBeFocused();
});

test("a Library server error leaves the other Source's Home sections working", async ({ page }) => {
  await page.clock.install();
  await routeAudiobookshelf(page);
  await routeNavidrome(page);
  await page.route(/\/rest\/(getAlbumList2|search3|getPlaylists)/u, (route) =>
    route.fulfill({ status: 503, headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto("/");
  await signInForShell(page);
  await connectBooks(page);
  await goHome(page);
  await expect(items(page, "Pick up again")).toHaveCount(3);
  await expect(items(page, "Just added")).toHaveCount(4);
  await expect(section(page, "Playlists")).toHaveCount(0);
  await page.clock.runFor(10_000);
  await expect(
    page.getByText("Navidrome reported a server error. Showing your saved library."),
  ).toBeVisible();
});

test("a Source outage stays quiet, shows waiting work and clears when the network returns", async ({
  page,
}) => {
  await page.clock.install();
  await routeAudiobookshelf(page);
  await openShell(page);
  await connectBooks(page);
  await goHome(page);
  await expect(items(page, "Pick up again")).toContainText([/First Light/u]);
  await expect(section(page, "Just added").getByRole("link", { name: /^Album 60/u })).toBeVisible();

  const books = "https://audiobookshelf.test/**";
  await page.route(books, abortRoute);
  await queueSpokenChanges(page);

  const navigation = page.getByRole("navigation", { name: "Main" });
  const settings = navigation.getByRole("link", { name: "Settings" });
  await settings.click();
  await sourceRow(page, "Audiobookshelf").press("Enter");
  await page.getByRole("button", { name: /^(?:Check connection|Try again)$/u }).press("Enter");
  await expect(
    page.getByText(/The browser couldn't reach Audiobookshelf.*allowedOrigins/u),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(fact(page, "Edits waiting")).toHaveText("1");
  await expect(fact(page, "Positions waiting")).toHaveText("1");
  await expect(fact(page, "Last reached")).toHaveText(/^Today at \d/u);
  await page.getByRole("link", { name: "Back to Settings" }).press("Enter");
  await expect(
    sourceRow(page, "Audiobookshelf", "Can't be reached · 2 changes waiting$"),
  ).toBeVisible();
  await expect(sourceRow(page, "Navidrome", "Connected$")).toBeVisible();

  await goHome(page);
  const status = page.getByText("Can't reach Audiobookshelf. Showing your saved library.");
  await expect(status).toHaveCount(0);
  await page.clock.runFor(10_000);
  await expect(status).toHaveCount(1);
  await expect(section(page, "Just added").getByRole("link", { name: /^Old Map/u })).toBeVisible();
  await expect(section(page, "Just added").getByRole("link", { name: /^Album 60/u })).toBeVisible();

  await navigation.getByRole("link", { name: "Library" }).click();
  await page.getByRole("tab", { name: "Music", exact: true }).click();
  await expect(status).toHaveCount(0);
  await page.getByRole("tab", { name: "Books", exact: true }).click();
  await expect(status).toHaveCount(1);
  await page.getByRole("tab", { name: "Shows", exact: true }).click();
  await expect(status).toHaveCount(1);

  await page.unroute(books, abortRoute);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(status).toHaveCount(0);
  await settings.click();
  await sourceRow(page, "Audiobookshelf", "Connected$").click();
  await expect(fact(page, "Edits waiting")).toHaveText("0");
  await expect(fact(page, "Positions waiting")).toHaveText("0");
});

test("Settings keeps saved waiting work and offers recovery when the only sign-in is rejected", async ({
  page,
}) => {
  await routeAudiobookshelf(page);
  await openShell(page);
  await connectBooks(page);
  await goHome(page);
  await expect(items(page, "Pick up again")).toContainText([/First Light/u]);
  await page.route("https://audiobookshelf.test/**", abortRoute);
  await queueSpokenChanges(page);
  const settings = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Settings" });
  await settings.click();
  await sourceRow(page, "Audiobookshelf").click();
  const edits = fact(page, "Edits waiting");
  const positions = fact(page, "Positions waiting");
  await expect(edits).toHaveText("1");
  await expect(positions).toHaveText("1");
  await page.reload();
  await signInForShell(page);
  await expect(edits).toHaveText("1");
  await expect(positions).toHaveText("1");
  await expect(page.getByRole("button", { name: "Sign in again" })).toBeVisible();
  await page.getByRole("link", { name: "Back to Settings" }).click();
  await sourceRow(page, "Navidrome", "Connected$").click();
  await page.route("https://navidrome.test/rest/ping", (route) =>
    route.fulfill({ status: 401, headers: { "access-control-allow-origin": "*" } }),
  );
  await page.getByRole("button", { name: "Check connection" }).press("Enter");
  await expect(
    page.getByText("Navidrome rejected the sign-in. Sign in again to reconnect."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in again" })).toBeFocused();
  await page.getByRole("link", { name: "Back to Settings" }).click();
  await expect(sourceRow(page, "Navidrome", "Sign in again$")).toBeVisible();
  await expect(
    sourceRow(page, "Audiobookshelf", "Sign in again · 2 changes waiting$"),
  ).toBeVisible();
  await goHome(page);
  await expect(
    page.getByText("Navidrome rejected the sign-in. Sign in again in Settings."),
  ).toBeVisible();
});

test.describe("with sound", () => {
  // Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
  test.skip(
    ({ browserName }) => browserName === "webkit" && process.platform === "win32",
    "This WebKit has no Web Audio, media controls or FLAC.",
  );

  const SECONDS = 120;
  const audio = madeUpFlac(440, SECONDS);
  const sound = { file: audio, contentType: "audio/flac" };
  const pilotBook: MadeUpBook = {
    id: "pilot-book",
    libraryId: "main",
    title: "The Pilot's Book",
    authors: ["Ana Núñez"],
    duration: SECONDS,
    audio: sound,
    // On another device, so it goes back 30 seconds.
    currentTime: 65,
  };
  const { albums, songs, playlists } = makeLibrary();
  const library = {
    albums,
    songs: songs.map((song) =>
      Object.assign({}, song, { id: `${song.id}.flac`, duration: SECONDS }),
    ),
    playlists: playlists.map((one) =>
      Object.assign({}, one, { songIds: one.songIds.map((id) => `${id}.flac`) }),
    ),
  };
  let server: AudioServer;
  test.beforeEach(async () => {
    server = await startAudioServer(
      Object.fromEntries(library.songs.map(({ id }) => [id, audio])),
      library,
    );
  });
  test.afterEach(() => server.close());

  test("a new device has something to play while its libraries still load", async ({ page }) => {
    await routeAudiobookshelf(page, [], sound);
    const letBooksGo = await holdBackBooks(page);
    const letGo = await holdBackLibrary(page);
    await page.goto("/");
    await signInForShell(page, server.address);
    await expect(items(page, "Just added").first()).toContainText("Album 60");
    await expect(items(page, "Just added")).toHaveCount(20);
    await expect(
      main(page).getByRole("progressbar", { name: "Loading your library" }),
    ).toBeVisible();
    await section(page, "Just added")
      .getByRole("link", { name: /^Album 60/u })
      .click();
    await main(page).getByRole("button", { name: "Play", exact: true }).first().click();
    await expect(bar(page)).toContainText("Track 1 of Album 60");
    await expectMoving(page);
    await goHome(page);
    letGo();
    letBooksGo();
    await expect(main(page).getByRole("progressbar")).toHaveCount(0);
    await expect(items(page, "Playlists")).toHaveCount(3);
  });

  test("Pick up again resumes with one tap or two, and gives back the Queue that it replaces", async ({
    page,
  }) => {
    await routeAudiobookshelf(page, [pilotBook], sound);
    await page.goto("/");
    await signInForShell(page, server.address);
    await connectBooks(page);
    await followAddress(page, "/library/albums/album-60");
    await main(page).getByRole("button", { name: "Play", exact: true }).first().click();
    await expect(bar(page)).toContainText("Track 1 of Album 60");
    await expectMoving(page);
    await followAddress(page, "/library/albums/album-59");
    await main(page).getByRole("button", { name: "Play", exact: true }).first().click();
    await expect(bar(page)).toContainText("Track 1 of Album 59");
    await expectMoving(page);
    await goHome(page);

    const first = items(page, "Pick up again").first();
    await expect(first).toContainText("Track 1 of Album 60");
    await expect(first).toContainText("Queue · Made Up");
    await expect(first).toContainText("Track 1 of 2");
    await first.getByRole("button", { name: /^Resume Track 1 of Album 60/u }).press("Enter");
    await expect(bar(page)).toContainText("Track 1 of Album 60");
    // Its button has gone, so the page has focus.
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
    await expect(first).toContainText("Track 1 of Album 59");
    await expectMoving(page);

    await section(page, "Pick up again")
      .getByRole("button", { name: /^Resume The Pilot's Book/u })
      .dblclick();
    await expect(bar(page)).toContainText("The Pilot's Book");
    await expect(page.getByRole("button", { name: "Pause" }).first()).toBeVisible();
    await expectMoving(page);
    expect(await position(page)).toBeGreaterThan(20);
    // It is one of the three lines now, and what played is Parked.
    await expect(section(page, "Pick up again")).not.toContainText("The Pilot's Book");
    await expect(
      main(page).getByRole("button", { name: "Dismiss Track 1 of Album 60" }),
    ).toBeVisible();

    await section(page, "New Episodes").getByRole("button", { name: "Play Ferry Bell" }).click();
    await expect(bar(page)).toContainText("Ferry Bell");
    await expectMoving(page);
    await expect(section(page, "New Episodes")).not.toContainText("Ferry Bell");
  });
});
