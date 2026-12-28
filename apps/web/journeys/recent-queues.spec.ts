import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { signInForShell } from "./signed-in-shell.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no Web Audio, media controls or FLAC.",
);

const SECONDS = 40;
const albums = [
  { id: "cold", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" },
  { id: "long", name: "Long Wave", artist: "Made Up", coverArt: "blue-cover" },
  { id: "fog", name: "Fog Signal", artist: "Made Up", coverArt: "grey-cover" },
];
const titles = {
  cold: ["Slipway", "Undertow", "Ebb"],
  long: ["Carrier", "Sideband"],
  fog: ["Horn", "Bell"],
};
const songs = albums.flatMap(({ id, coverArt }) =>
  titles[id as keyof typeof titles].map((title, index) => ({
    id: `${title}.flac`,
    title,
    artist: "Made Up",
    albumId: id,
    coverArt,
    duration: SECONDS,
    track: index + 1,
  })),
);
const audio = madeUpFlac(440, SECONDS);

let server: AudioServer;
test.beforeEach(async () => {
  server = await startAudioServer(Object.fromEntries(songs.map(({ id }) => [id, audio])), {
    albums,
    songs,
  });
});
test.afterEach(() => server.close());

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const queue = (page: Page) => page.getByRole("region", { name: "Queue" });
const recent = (page: Page) => page.getByRole("region", { name: "Recent Queues" });
const line = (page: Page) => page.getByRole("slider", { name: "Position" });
const position = async (page: Page) => Number(await line(page).inputValue());
const goTo = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

async function openApp(page: Page) {
  await page.goto("/");
  await signInForShell(page, server.address);
}

/** Plays an album from one of its Tracks. */
async function play(page: Page, album: string, title: string) {
  await goTo(page, "Library");
  await page.getByRole("link", { name: album }).click();
  await page.getByRole("main").getByRole("button", { name: title }).first().click();
  await expect(bar(page)).toContainText(title);
}

async function remove(page: Page, title: string) {
  await queue(page)
    .getByRole("button", { name: `More for ${title}` })
    .click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
}

async function seekTo(page: Page, seconds: number) {
  await line(page).fill(String(seconds));
  await expect.poll(() => position(page)).toBeGreaterThanOrEqual(seconds);
}

test("Undo brings back the Queue, its Track, position, shuffle and repeat", async ({ page }) => {
  await openApp(page);
  await play(page, "Cold Harbour", "Undertow");
  await expect(button(page, "Undo")).toHaveCount(0);
  await button(page, "Queue").click();
  await queue(page).getByRole("button", { name: "Shuffle" }).click();
  await queue(page).getByRole("button", { name: "Repeat" }).click();
  await seekTo(page, 20);

  await play(page, "Long Wave", "Carrier");
  await expect(page.getByText("Queue replaced")).toBeVisible();
  await expect(queue(page).getByRole("button", { name: "Shuffle" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expectNoAxeViolations(page);
  await page.keyboard.press("F6");
  await page.keyboard.press("Enter");
  await expect(bar(page)).toContainText("Undertow");
  await expect(bar(page).getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(() => position(page)).toBeGreaterThanOrEqual(20);
  await expect(queue(page)).toContainText("3 Tracks");
  await expect(queue(page).getByRole("button", { name: "Shuffle" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Repeat the Queue")).toBeVisible();
  await expect(button(page, "Undo")).toHaveCount(0);
});

test("Recent Queues resume from the library and trade places, also after a reload", async ({
  page,
}) => {
  await openApp(page);
  await goTo(page, "Library");
  await expect(page.getByRole("link", { name: "Cold Harbour" })).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
  await play(page, "Cold Harbour", "Undertow");
  await seekTo(page, 15);
  await play(page, "Long Wave", "Carrier");
  await play(page, "Fog Signal", "Bell");
  await page.reload();
  await signInForShell(page, server.address);

  await goTo(page, "Library");
  const tiles = recent(page).getByRole("listitem");
  await expect(tiles).toHaveText([
    /Carrier\s*Made Up\s*Track 1 of 2/u,
    /Undertow\s*Made Up\s*Track 2 of 3/u,
  ]);
  await expectNoAxeViolations(page);
  await recent(page).getByRole("button", { name: "Undertow" }).press("Enter");
  await expect(bar(page)).toContainText("Undertow");
  await expect(bar(page).getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(() => position(page)).toBeGreaterThanOrEqual(15);
  await expect(tiles).toHaveText([/Bell/u, /Carrier/u]);
  // The tile has gone, so focus stays with the row.
  await expect(recent(page).getByRole("heading")).toBeFocused();
  await expect(button(page, "Undo")).toBeVisible();
});

test("the Queue list shows Recent Queues, in a wide and a narrow window", async ({ page }) => {
  await openApp(page);
  await play(page, "Cold Harbour", "Undertow");
  await button(page, "Queue").click();
  await expect(button(page, "Recent Queues")).toHaveCount(0);
  await play(page, "Long Wave", "Carrier");
  await button(page, "Recent Queues").click();
  await expect(recent(page).getByRole("listitem")).toHaveText([/Undertow/u]);
  await expectNoAxeViolations(page);
  await recent(page).getByRole("button", { name: "Undertow" }).click();
  await expect(bar(page)).toContainText("Undertow");
  await expect(queue(page)).toContainText("3 Tracks");
  await expect(queue(page).getByRole("heading", { name: "Queue" })).toBeFocused();

  await page.setViewportSize({ width: 390, height: 700 });
  await page.getByRole("link", { name: "Open the player" }).click();
  await button(page, "Queue").click();
  await button(page, "Recent Queues").click();
  await expect(recent(page).getByRole("listitem")).toHaveText([/Carrier/u]);
  await expectNoAxeViolations(page);
  await button(page, "Recent Queues").click();
  await expect(queue(page)).toContainText("3 Tracks");
});

test("without a Queue, the last Recent Queue still comes back", async ({ page }) => {
  await openApp(page);
  await play(page, "Cold Harbour", "Undertow");
  await play(page, "Long Wave", "Carrier");
  await button(page, "Queue").click();
  await remove(page, "Carrier");
  await remove(page, "Sideband");
  await expect(queue(page)).toContainText("Nothing is in the Queue.");
  await expect(bar(page)).toHaveCount(0);
  await goTo(page, "Library");
  // The row goes with its only Queue, and focus stays on the page.
  await recent(page).getByRole("button", { name: "Undertow" }).press("Enter");
  await expect(bar(page)).toContainText("Undertow");
  await expect(page.getByRole("heading", { name: "Library" })).toBeFocused();
});
