import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { followAddress, signInForShell } from "./signed-in-shell.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no Web Audio, media controls or FLAC.",
);

const lengths = [65, 40, 3];
const album = { id: "album", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" };
const songs = ["Slipway", "Undertow", "Ebb"].map((title, index) => ({
  id: `${title}.flac`,
  title,
  artist: "Made Up",
  albumId: "album",
  coverArt: "cover",
  duration: lengths[index],
  track: index + 1,
}));
const files = Object.fromEntries(
  songs.map(({ id }, index) => [id, madeUpFlac(440, lengths[index] ?? 0)]),
);

let server: AudioServer;
test.beforeEach(async () => {
  server = await startAudioServer(files, { albums: [album], songs });
});
test.afterEach(() => server.close());

const goTo = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

async function openAlbum(page: Page) {
  await page.goto("/");
  await signInForShell(page, server.address);
  await goTo(page, "Library");
  await page.getByRole("link", { name: "Cold Harbour" }).click();
}

const row = (page: Page, title: string) => page.getByRole("button", { name: title });
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const line = (page: Page) => page.getByRole("slider", { name: "Position" });
const volume = (page: Page) => page.getByRole("slider", { name: "Volume" });
const wave = (page: Page) => page.locator("[data-slot=wave]").first();
const position = async (page: Page) => Number(await line(page).inputValue());
const untilPosition = (page: Page, from: number) =>
  expect.poll(() => position(page), { intervals: [100] }).toBeGreaterThanOrEqual(from);
const tooWide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a Track plays its album from there, and stops at the end", async ({ page }) => {
  await openAlbum(page);
  await expect(bar(page)).toHaveCount(0);
  await row(page, "Undertow").click();
  await expect(bar(page)).toContainText("Undertow");
  await expect(button(page, "Pause")).toBeVisible();
  await expect(row(page, "Undertow")).toHaveAttribute("aria-current", "true");
  await untilPosition(page, 1);

  await button(page, "Next").focus();
  await page.keyboard.press("Enter");
  await expect(bar(page)).toContainText("Ebb");
  // Nothing talks over the music, and focus stays.
  await expect(button(page, "Next")).toBeFocused();
  await expect(button(page, "Next")).toHaveAttribute("aria-disabled", "true");
  const announced = page.locator("[aria-live], [role=status], [role=alert]");
  expect((await announced.allTextContents()).join("")).toBe("");

  await expect(button(page, "Play")).toHaveCount(2);
  await expect(bar(page)).toContainText("Ebb");
  // The button in the bar starts the Queue over.
  await bar(page).getByRole("button", { name: "Play" }).click();
  await expect(bar(page)).toContainText("Slipway");
  await untilPosition(page, 1);
});

test("Play starts the album from the first Track", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await expect(bar(page)).toContainText("Slipway");
  await untilPosition(page, 1);
});

test("the player seeks, skips and closes", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);
  await page.getByRole("link", { name: "Open the player" }).click();
  await expect(page.getByRole("heading", { name: "Player" })).toBeFocused();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(page.getByText("Slipway")).toBeVisible();
  await expect(page.locator("[data-slot=glow]")).toBeVisible();

  await button(page, "Pause").click();
  // Seeking by pointer, to the middle of the line.
  await line(page).click();
  await expect.poll(() => position(page)).toBeGreaterThan(30);
  await line(page).press("Home");
  await line(page).press("ArrowRight");
  await line(page).press("ArrowUp");
  await expect(line(page)).toHaveValue("10");
  await expect(line(page)).toHaveAttribute("aria-valuetext", "10 seconds of 1 minute 5 seconds");
  await button(page, "Play").click();
  await untilPosition(page, 12);

  await button(page, "Next").click();
  await expect(page.getByText("Undertow")).toBeVisible();
  await button(page, "Previous").click();
  await expect(page.getByText("Slipway")).toBeVisible();
  await button(page, "Close the player").click();
  await expect(page.getByRole("heading", { name: "Cold Harbour" })).toBeFocused();
});

test("a screen reader isn't told of each second", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);
  await line(page).focus();
  const said = await line(page).getAttribute("aria-valuetext");
  await untilPosition(page, 4);
  await expect(line(page)).toHaveAttribute("aria-valuetext", said ?? "");
  await line(page).blur();
  await expect(line(page)).not.toHaveAttribute("aria-valuetext", said ?? "");
  // The next Track's own Place, while the slider still has focus.
  await line(page).press("End");
  await expect(line(page)).toHaveAttribute("aria-valuetext", /^0 seconds of /u);
});

test("the Queue, its Place and the volume are there after a restart, paused", async ({ page }) => {
  await openAlbum(page);
  await row(page, "Undertow").click();
  await untilPosition(page, 1);
  await line(page).press("PageUp");
  await button(page, "Pause").click();
  const place = await position(page);
  expect(place).toBeGreaterThan(4);
  await volume(page).press("PageDown");
  await volume(page).press("ArrowDown");
  await expect(volume(page)).toHaveAttribute("aria-valuetext", "75%");

  await page.reload();
  await signInForShell(page, server.address);
  await expect(bar(page)).toContainText("Undertow");
  await expect(volume(page)).toHaveAttribute("aria-valuetext", "75%");
  expect(await position(page)).toBe(place);
  server.requests.length = 0;
  await bar(page).getByRole("button", { name: "Play" }).click();
  await untilPosition(page, place + 1);
  expect(server.requests[0]).toBe("Undertow.flac");
  await expect(bar(page)).toContainText("Undertow");
});

test("Space plays and pauses, unless a control uses it", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);
  await page.getByRole("heading", { name: "Cold Harbour" }).focus();
  await page.keyboard.press("Space");
  await expect(bar(page).getByRole("button", { name: "Play" })).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await line(page).press("Space");
  await expect(button(page, "Pause")).toBeVisible();
  // The button itself, once and not twice.
  await button(page, "Pause").press("Space");
  await expect(bar(page).getByRole("button", { name: "Play" })).toBeVisible();

  await goTo(page, "Settings");
  await page.getByRole("radio", { name: "Dark" }).press("Space");
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  await expect(button(page, "Play")).toBeVisible();
});

test("the wave ripples only while playing, and never with reduced motion", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);
  await expect(wave(page)).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(wave(page)).toHaveCSS("animation-name", "ripple");
  await expect(wave(page)).toHaveCSS("animation-play-state", "running");
  await button(page, "Pause").click();
  await expect(wave(page)).toHaveCSS("animation-play-state", "paused");
});

test("the bottom bar and the player read well, also at 200% text", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);
  await bar(page).getByRole("button", { name: "Pause" }).click();
  await expectNoAxeViolations(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  expect(await tooWide(page)).toBe(0);
  await expectNoAxeViolations(page);
  await page.getByRole("link", { name: "Open the player" }).click();
  expect(await tooWide(page)).toBe(0);
  await expectNoAxeViolations(page);
  await expect(button(page, "Next")).toBeVisible();
});

test("the player says when nothing has been played", async ({ page }) => {
  await page.goto("/");
  await signInForShell(page, server.address);
  await followAddress(page, "/player");
  await expect(page.getByText("Nothing has been played yet.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Library" }).click();
  await expect(page.getByRole("heading", { name: "Library" })).toBeFocused();
});
