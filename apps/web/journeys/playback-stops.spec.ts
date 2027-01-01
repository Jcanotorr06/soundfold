import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { type MadeUpBook, routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { followAddress, signInForShell, sourceCard, sourceRow } from "./signed-in-shell.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no FLAC.",
);

const sound = madeUpFlac(440, 120);
const albums = [
  { id: "album", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" },
  { id: "damaged", name: "Salt", artist: "Made Up", coverArt: "blue-cover" },
];
const songsOf = (albumId: string, titles: ReadonlyArray<string>) =>
  titles.map((title, index) => ({
    id: `${title}.flac`,
    title,
    artist: "Made Up",
    albumId,
    coverArt: "cover",
    duration: 120,
    track: index + 1,
  }));
const songs = [
  ...songsOf("album", ["Slipway", "Undertow", "Ebb"]),
  ...songsOf("damaged", ["Rust", "Mould", "Rot", "Tar"]),
];
const spareRope: MadeUpBook = {
  id: "spare-rope",
  libraryId: "main",
  title: "Spare Rope",
  authors: ["Ben Ode"],
  duration: 120,
  audio: { file: sound, contentType: "audio/flac" },
};

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const notice = (page: Page) => page.locator("[aria-live=polite][aria-atomic] > *");
const position = async (page: Page) =>
  Number(await page.getByRole("slider", { name: "Position" }).inputValue());
const untilPosition = (page: Page, from: number) =>
  expect
    .poll(() => position(page), { intervals: [100], timeout: 20_000 })
    .toBeGreaterThanOrEqual(from);

async function openMusic(page: Page, server: AudioServer, album: string) {
  await page.goto("/");
  await signInForShell(page, server.address);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await page.getByRole("link", { name: album }).click();
}

async function openSpoken(page: Page, server: AudioServer, path: string, soundOf = "Slipway.flac") {
  await routeAudiobookshelf(page, [spareRope], { file: sound, contentType: "audio/flac" });
  // Only a real connection can be cut halfway.
  await page.addInitScript((address) => {
    const send = globalThis.fetch;
    globalThis.fetch = (input, init) =>
      send(typeof input === "string" && input.includes("/public/session/") ? address : input, init);
  }, `${server.address}/${soundOf}`);
  await page.goto("/");
  await sourceCard(page, "Audiobookshelf").click();
  await signInForBooks(page);
  await expect(bar(page)).toBeVisible();
  await followAddress(page, path);
}

const mediums = [
  {
    medium: "a Track",
    title: "Slipway",
    by: "Made Up",
    open: (page: Page, server: AudioServer) => openMusic(page, server, "Cold Harbour"),
  },
  {
    medium: "a Book",
    title: "Spare Rope",
    by: "Ben Ode",
    open: (page: Page, server: AudioServer) =>
      openSpoken(page, server, "/library/books/spare-rope"),
  },
  {
    medium: "an Episode",
    title: "Ferry Bell",
    by: "The Harbour",
    open: (page: Page, server: AudioServer) => openSpoken(page, server, "/library/episodes/ferry"),
  },
] as const;

/** Shows that nothing plays later, and that the listener can carry on. */
async function expectToWaitForTryAgain(page: Page, server: AudioServer, title: string) {
  const at = await position(page);
  await expect(bar(page)).toContainText(`${title}Try again`);
  await expect(bar(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(notice(page)).toHaveCount(1);
  await expect(notice(page)).toContainText(title);

  server.restore();
  await page.clock.runFor(30_000);
  await expect(bar(page)).toContainText(`${title}Try again`);
  expect(await position(page)).toBe(at);

  await notice(page).getByRole("button", { name: "Try again" }).click();
  await untilPosition(page, at + 1);
  await expect(notice(page)).toHaveCount(0);
  await expect(bar(page)).not.toContainText("Try again");
}

for (const { medium, title, by, open } of mediums) {
  test.describe(`while the connection is down for ${medium}`, () => {
    let server: AudioServer;
    test.beforeEach(async ({ page }) => {
      server = await startAudioServer({ "Slipway.flac": sound }, { albums, songs });
      await page.clock.install();
      await open(page, server);
    });
    test.afterEach(() => server.close());

    /** Plays the first seconds, until nothing more arrives. */
    async function losePlaying(page: Page) {
      server.sendShare("Slipway.flac", 0.05);
      await main(page).getByRole("button", { name: "Play", exact: true }).click();
      // Before that, the bar can hold something else, further along.
      await expect(bar(page)).toContainText(title + by);
      await untilPosition(page, 2);
      server.cut();
      await expect(bar(page)).toContainText(`${title}Reconnecting…`, { timeout: 15_000 });
      await expect(bar(page).getByRole("button", { name: "Pause" })).toBeVisible();
      await expect(notice(page)).toHaveCount(0);
    }

    test("it carries on within 2 minutes", async ({ page }) => {
      await losePlaying(page);
      const at = await position(page);
      const artist = () => page.evaluate(() => navigator.mediaSession.metadata?.artist);
      expect(await artist()).toBe("Reconnecting…");
      await bar(page).getByRole("link", { name: "Open the player" }).click();
      await expect(main(page).getByText("Reconnecting…")).toBeVisible();
      await button(page, "Close the player").click();
      await page.clock.runFor(110_000);
      await expect(bar(page)).toContainText("Reconnecting…");
      server.restore();
      await untilPosition(page, at + 1);
      await expect(bar(page)).toContainText(title + by);
      expect(await artist()).toBe(by);
      await expect(notice(page)).toHaveCount(0);
    });

    test("it stops after 2 minutes and keeps the Place", async ({ page }) => {
      await losePlaying(page);
      await page.clock.runFor(121_000);
      await expectToWaitForTryAgain(page, server, title);
    });

    test("it stops after 12 seconds if it never started", async ({ page }) => {
      server.sendShare("Slipway.flac", 0);
      await main(page).getByRole("button", { name: "Play", exact: true }).click();
      await expect.poll(() => server.requests.length).toBeGreaterThan(0);
      server.cut();
      await expect(bar(page)).toContainText(`${title}Reconnecting…`);
      await page.clock.runFor(12_500);
      await expectToWaitForTryAgain(page, server, title);
    });
  });
}

test.describe("when one item is broken", () => {
  let server: AudioServer;
  test.beforeEach(async () => {
    // Undertow and the first three of the other album have no file.
    server = await startAudioServer(
      { "Slipway.flac": madeUpFlac(440, 3), "Ebb.flac": sound, "Tar.flac": sound },
      { albums, songs },
    );
  });
  test.afterEach(() => server.close());

  test("a Track is skipped, with a notice", async ({ page }) => {
    await openMusic(page, server, "Cold Harbour");
    await button(page, "Play").first().click();
    await expect(bar(page)).toContainText("Ebb", { timeout: 15_000 });
    await expect(notice(page)).toContainText("Skipped “Undertow”: the file can't be played");
    await untilPosition(page, 1);
    await expectNoAxeViolations(page);
  });

  test("three Tracks in a row stop the Queue, with one notice", async ({ page }) => {
    await openMusic(page, server, "Salt");
    await button(page, "Play").first().click();
    await expect(notice(page)).toContainText("several Tracks in a row can't be played");
    await expect(bar(page)).toContainText("RotTry again");
    await notice(page).getByRole("button", { name: "Dismiss" }).click();
    // There was one, and none was hidden behind it.
    await expect(notice(page)).toHaveCount(0);
    expect(server.requests).not.toContain("Tar.flac");
  });

  test("a rejected sign-in isn't a broken Track", async ({ page }) => {
    await openMusic(page, server, "Cold Harbour");
    server.rejectSignIn();
    await button(page, "Play").first().click();
    await expect(notice(page)).toContainText("Navidrome rejected the sign-in");
    await expect(notice(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(bar(page)).toContainText("SlipwayTry again");
    await notice(page).getByRole("button", { name: "Dismiss" }).click();
    await expect(notice(page)).toHaveCount(0);

    // Once the listener signs in again, it is offered and doesn't start by itself.
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Settings" })
      .click();
    await sourceRow(page, "Navidrome").click();
    await button(page, "Sign in again").click({ timeout: 15_000 });
    server.acceptSignIn();
    await signInForShell(page, server.address);
    await expect(notice(page)).toContainText("“Slipway” can go on");
    await notice(page).getByRole("button", { name: "Resume" }).click();
    await untilPosition(page, 1);
    await expect(notice(page)).toHaveCount(0);
  });

  for (const [medium, title, path] of [
    ["a Book", "Spare Rope", "/library/books/spare-rope"],
    ["an Episode", "Ferry Bell", "/library/episodes/ferry"],
  ] as const) {
    test(`${medium} stops, keeps its Place and says why`, async ({ page }) => {
      await openSpoken(page, server, path, "missing.flac");
      await main(page).getByRole("button", { name: "Play", exact: true }).click();
      await expect(notice(page)).toContainText(title);
      await expect(bar(page)).toContainText(`${title}Try again`);
      await expectNoAxeViolations(page);

      await bar(page).getByRole("link", { name: "Open the player" }).click();
      await expect(
        main(page)
          .getByRole("paragraph")
          .filter({ hasText: /^Try again$/u }),
      ).toBeVisible();
      // One plays and the other is on the notice.
      await expect(main(page).getByRole("button", { name: "Try again" })).toHaveCount(2);
      await expectNoAxeViolations(page);

      await followAddress(page, "/");
      const current = main(page).getByRole("listitem").filter({ hasText: title }).first();
      await expect(current).toContainText("Try again");
      await expect(current.getByRole("button", { name: "Try again" })).toBeVisible();
    });
  }
});
