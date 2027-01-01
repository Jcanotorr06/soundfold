import { expect, type Locator, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { DARK, LIGHT, NO_COLOR } from "./base-colors.ts";
import { enlargeText } from "./enlarge-text.ts";
import { pressTimes } from "./keyboard.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { followAddress, signInForShell } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no Web Audio, media controls or FLAC.",
);

const lengths = [65, 40, 3];
const albums = [
  { id: "album", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" },
  { id: "blue", name: "Long Wave", artist: "Made Up", coverArt: "blue-cover" },
  { id: "grey", name: "Fog Signal", artist: "Made Up", coverArt: "grey-cover" },
];
const songs = ["Slipway", "Undertow", "Ebb"].map((title, index) => ({
  id: `${title}.flac`,
  title,
  artist: "Made Up",
  albumId: "album",
  coverArt: "cover",
  duration: lengths[index],
  track: index + 1,
}));
const LONG_TITLE = "Undertow, as Heard From the Far End of the Breakwater on a Windless Night";
const otherSongs = ["blue", "grey"].map((albumId) => ({
  id: `${albumId}.flac`,
  title: albumId === "grey" ? LONG_TITLE : "Undertow",
  artist: "Made Up",
  albumId,
  coverArt: `${albumId}-cover`,
  duration: 40,
  track: 1,
}));
const files = Object.fromEntries(
  [...songs, ...otherSongs].map(({ id, duration }) => [id, madeUpFlac(440, duration ?? 0)]),
);

let server: AudioServer;
test.beforeEach(async () => {
  server = await startAudioServer(files, { albums, songs: [...songs, ...otherSongs] });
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

const row = (page: Page, title: string) =>
  page.getByRole("button", { name: title }).filter({ hasText: title });
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const line = (page: Page) => page.getByRole("slider", { name: "Position" });
const volume = (page: Page) => page.getByRole("slider", { name: "Volume" });
const wave = (page: Page) => page.locator("[data-slot=wave]").first();
const position = async (page: Page) => Number(await line(page).inputValue());
const untilPosition = (page: Page, from: number) =>
  expect.poll(() => position(page), { intervals: [100] }).toBeGreaterThanOrEqual(from);
/** Whether a click there would reach the page, and not what floats over it. */
const reachesPage = (page: Page, x: number, y: number) =>
  page.evaluate((at) => document.elementFromPoint(at.x, at.y)?.closest("main") !== null, { x, y });
/** For the card of a narrow window, which has no slider. */
const untilPlayed = (page: Page, pixels: number) =>
  expect
    .poll(async () => (await boxOf(page.locator("[data-slot=thin-line] > *"))).width)
    .toBeGreaterThan(pixels);
async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error("It is on the page.");
  return box;
}
const styleOf = (part: Locator, name: string) =>
  part.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), name);
/** Its red, green and blue. */
const colorOf = async (part: Locator, name: string) =>
  (await styleOf(part, name)).match(/[\d.]+/gu)?.map(Number) ?? [];
const fade = (page: Page) => page.locator("[data-slot=fade]");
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

test("a sleep timer can be changed or turned off and stops before the next Track", async ({
  page,
}) => {
  await openAlbum(page);
  await row(page, "Undertow").click();
  await page.getByRole("link", { name: "Open the player" }).click();
  await button(page, "Pause").click();
  const timer = button(page, "Sleep timer");
  await timer.press("Enter");
  const choices = page.getByRole("dialog", { name: "Sleep timer" });
  await expect(choices.getByRole("button", { name: "End of chapter" })).toHaveCount(0);
  await expect(choices.getByRole("button", { name: "End of Episode" })).toHaveCount(0);
  await choices.getByRole("button", { name: "15 minutes" }).press("Enter");
  await expect(timer).toHaveAccessibleDescription(/(?:minutes?|seconds?) left$/u);
  await expect(timer).toBeFocused();

  await timer.press("Enter");
  await choices.getByLabel("Custom time in minutes").fill("0");
  await expect(choices.getByLabel("Custom time in minutes")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await choices.getByLabel("Custom time in minutes").fill("2");
  await choices.getByRole("button", { name: "Set timer" }).press("Enter");
  await expect(timer).toHaveAccessibleDescription(/(?:1 minute .+|2 minutes) left/u);
  await timer.press("Enter");
  await choices.getByRole("button", { name: "Off", exact: true }).press("Enter");
  await expect(timer).not.toHaveAttribute("aria-describedby");

  // The third Track is another item in the same gapless FLAC buffer.
  await line(page).press("Home");
  await pressTimes(page, "ArrowRight", 7);
  await expect(line(page)).toHaveValue("35");
  await timer.press("Enter");
  await choices.getByRole("button", { name: "End of Track" }).press("Enter");
  await button(page, "Play").click();
  await expect(button(page, "Pause")).toBeVisible();
  await expect(button(page, "Play")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Undertow", { exact: true })).toBeVisible();
  await expect(line(page)).toHaveValue("40");
  await expect(timer).not.toHaveAttribute("aria-describedby");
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
  // Each save starts once the one before it is done, so that only one can be waited for at a time.
  await waitUntilSaved(page);
  await volume(page).press("ArrowDown");
  await expect(volume(page)).toHaveAttribute("aria-valuetext", "75%");
  await waitUntilSaved(page);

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
  await page.getByRole("link", { name: /^Appearance/u }).click();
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

test("only the player takes the color of what is playing", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);

  const lit = bar(page).locator("xpath=..");
  await expect(lit.locator("[data-slot=backdrop] img")).toHaveCount(1);
  expect(await styleOf(lit, "background-color")).not.toBe(LIGHT.background);
  const pause = bar(page).getByRole("button", { name: "Pause" });
  const [red = 0, green = 0, blue = 0] = await colorOf(pause, "background-color");
  expect(red - Math.max(green, blue)).toBeGreaterThan(30);

  for (const name of ["Home", "Library", "Search", "Settings"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One page at a time.
    await goTo(page, name);
    const heading = page.getByRole("heading", { level: 1 });
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(heading).toBeFocused();
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(heading).toHaveCSS("color", LIGHT.text);
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(page.locator("body")).toHaveCSS("background-color", LIGHT.background);
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expect(page.getByRole("link", { name })).toHaveCSS(
      "border-bottom-color",
      LIGHT.mainAction,
    );
  }
});

test("an album's page fades from its own cover, whatever is playing", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openAlbum(page);
  await button(page, "Play").click();
  await untilPosition(page, 1);

  await goTo(page, "Library");
  await page.getByRole("link", { name: "Long Wave" }).click();
  await expect(fade(page)).not.toHaveCSS("--fade", NO_COLOR);
  const play = page.getByRole("main").getByRole("button", { name: "Play" });
  await expect(play).not.toHaveCSS("background-color", LIGHT.mainAction);
  for (const [part, property] of [
    [fade(page), "--fade"],
    [play, "background-color"],
  ] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Read one after the other.
    const [red = 0, green = 0, blue = 0] = await colorOf(part, property);
    expect(blue - Math.max(red, green)).toBeGreaterThan(30);
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("color", LIGHT.text);
  // It is gone before the list.
  const [faded, list] = await Promise.all([
    fade(page).boundingBox(),
    page.getByRole("main").getByRole("list").boundingBox(),
  ]);
  if (!faded || !list) throw new Error("Both are on the page.");
  expect(faded.y + faded.height).toBeLessThanOrEqual(list.y);

  await page.emulateMedia({ contrast: "more" });
  await expect(fade(page)).toBeHidden();
  await expect(page.locator("[data-slot=backdrop]")).toBeHidden();
});

test("an album's page turns from light to dark at once", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await openAlbum(page);
  await expect(fade(page)).not.toHaveCSS("--fade", NO_COLOR);
  const light = await fade(page).getAttribute("style");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(fade(page)).not.toHaveAttribute("style", light ?? "");
  const [text, shown, chosen] = await page.evaluate(() => {
    const [heading, top] = [
      document.querySelector("h1"),
      document.querySelector("[data-slot=fade]"),
    ];
    if (!heading || !(top instanceof HTMLElement)) throw new Error("Both are on the page.");
    // As the page writes it, a browser may spell the same color in another way.
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = top.style.getPropertyValue("--fade");
    const { color } = getComputedStyle(probe);
    probe.remove();
    return [
      getComputedStyle(heading).color,
      getComputedStyle(top).getPropertyValue("--fade"),
      color,
    ];
  });
  expect(text).toBe(DARK.text);
  expect(shown).toBe(chosen);
});

test("the page of an album with a grey cover is neutral", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openAlbum(page);
  await goTo(page, "Library");
  await page.getByRole("link", { name: "Fog Signal" }).click();
  // The bar is lit from the same cover, so once it is, the page has its colors too.
  const play = page.getByRole("main").getByRole("button", { name: "Play" });
  await play.press("Enter");
  await expect(page.locator("[data-slot=backdrop] img")).toHaveCount(1);
  await expect(play).toHaveCSS("background-color", LIGHT.mainAction);
  await expect(fade(page)).toHaveCSS("--fade", NO_COLOR);
});

test("the open player's background is there at once and drifts, and the bar's never does", async ({
  page,
}) => {
  await openAlbum(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await button(page, "Play").click();
  await untilPosition(page, 1);
  // Without the wave, which moves in both.
  const moving = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .flatMap((one) => (one instanceof CSSAnimation ? [one.animationName] : []))
        .filter((name) => name !== "ripple"),
    );
  await expect(page.locator("[data-slot=backdrop] img")).toHaveCount(1);
  await expect.poll(moving).toEqual([]);
  await page.getByRole("link", { name: "Open the player" }).click();
  await expect(line(page)).toBeVisible();
  expect(await moving()).toEqual(["drift"]);
  await button(page, "Close the player").click();
  await expect(bar(page)).toBeVisible();
  expect(await moving()).toEqual([]);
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
  await button(page, "Sleep timer").press("Enter");
  await expect(page.getByRole("dialog", { name: "Sleep timer" })).toBeVisible();
  expect(await tooWide(page)).toBe(0);
  await expectNoAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(button(page, "Sleep timer")).toBeFocused();
});

test("a narrow window has a slim card that floats over the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await openAlbum(page);
  await goTo(page, "Library");
  await page.getByRole("link", { name: "Fog Signal" }).click();
  await page.getByRole("main").getByRole("button", { name: "Play" }).click();
  await untilPlayed(page, 1);
  await bar(page).getByRole("button", { name: "Pause" }).click();

  // Moving through the Track, and previous, are in the open player.
  await expect(line(page)).toHaveCount(0);
  await expect(volume(page)).toHaveCount(0);
  await expect(button(page, "Previous")).toHaveCount(0);
  await expect(button(page, "Next")).toBeVisible();

  const card = bar(page).locator("xpath=..");
  const navigation = page.getByRole("navigation", { name: "Main" });
  const title = bar(page).getByText(LONG_TITLE);
  const [cardBox, navigationBox, titleBox] = await Promise.all([
    boxOf(card),
    boxOf(navigation),
    boxOf(title),
  ]);
  expect(640 - cardBox.y).toBeGreaterThan(127);
  expect(640 - cardBox.y).toBeLessThan(131);
  expect(navigationBox.height).toBeLessThan(58);
  expect(titleBox.height).toBeLessThan(21);

  // The page is there beside the card, and its end can be scrolled clear of it.
  expect(await reachesPage(page, 4, cardBox.y + 30)).toBe(true);
  expect(await reachesPage(page, 100, cardBox.y + 30)).toBe(false);
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const last = await boxOf(page.getByRole("main").getByRole("listitem").last());
  expect(last.y + last.height).toBeLessThanOrEqual(cardBox.y);

  await enlargeText(page);
  await expect.poll(async () => (await boxOf(title)).height).toBeGreaterThan(80);
  expect(await tooWide(page)).toBe(0);
  // The link lies over the title.
  const larger = await boxOf(title);
  await page.mouse.click(larger.x + larger.width / 2, larger.y + larger.height / 2);
  await expect(page.getByRole("heading", { name: "Player" })).toBeFocused();
});

test("the card has an edge and shows its progress in a Windows contrast theme", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await openAlbum(page);
  await page.getByRole("main").getByRole("button", { name: "Play" }).click();
  await untilPlayed(page, 1);
  await page.emulateMedia({ forcedColors: "active" });
  const card = bar(page).locator("xpath=..");
  const track = page.locator("[data-slot=thin-line]");
  const behind = await styleOf(card, "background-color");
  // Such a theme gives every background one color, and every border another.
  await expect(track).toHaveCSS("background-color", behind);
  await expect(track.locator("> *")).not.toHaveCSS("border-bottom-color", behind);
  await expect(track.locator("> *")).toHaveCSS("border-bottom-width", "3px");
  await expect(card).not.toHaveCSS("border-top-color", behind);
  await expect(card).toHaveCSS("border-top-width", "1px");
});

test("what has focus stays clear of a card that appears", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await openAlbum(page);
  const track = row(page, "Ebb");
  await page.getByRole("heading", { name: "Cold Harbour" }).focus();
  // Play, Shuffle, and the album's heart and menu, and then each Track with its heart and menu. That
  // scrolls it to just above the navigation, where the card will be.
  await pressTimes(page, "Tab", 11);
  await expect(track).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar(page)).toBeVisible();
  await expect
    .poll(async () => {
      const [focused, card] = await Promise.all([boxOf(track), boxOf(bar(page))]);
      return focused.y + focused.height <= card.y;
    })
    .toBe(true);
});

test("the player says when nothing has been played", async ({ page }) => {
  await page.goto("/");
  await signInForShell(page, server.address);
  await followAddress(page, "/player");
  await expect(page.getByText("Nothing has been played yet.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Library" }).click();
  await expect(page.getByRole("heading", { name: "Library" })).toBeFocused();
});

test("what plays is saved for other devices under the name from Settings", async ({ page }) => {
  await page.goto("/");
  await signInForShell(page, server.address);
  await goTo(page, "Settings");
  await page.getByRole("link", { name: /^Device name/u }).click();
  const name = page.getByRole("textbox", { name: "Device name" });
  await expect(name).toHaveValue(/^\w+ \(\w+\)$/u);
  await name.fill("  Küche ");
  await name.press("Enter");
  await expect(name).toHaveValue("Küche");
  await waitUntilSaved(page);
  await page.reload();
  await signInForShell(page, server.address);
  await expect(name).toHaveValue("Küche");

  await goTo(page, "Library");
  await page.getByRole("link", { name: "Cold Harbour" }).click();
  const saving = page.waitForRequest(/\/savePlayQueueByIndex/u);
  await button(page, "Play").first().click();
  const saved = new URLSearchParams((await saving).postData() ?? "");
  expect(saved.get("c")).toBe("Soundfold on Küche");
  expect(saved.getAll("id")).toEqual(songs.map(({ id }) => id));
  expect(saved.get("currentIndex")).toBe("0");

  // Without a name, it has the usual one again.
  await goTo(page, "Settings");
  await page.getByRole("link", { name: "Device name Küche" }).click();
  await name.fill("");
  await name.blur();
  await expect(name).toHaveValue(/^\w+ \(\w+\)$/u);
});
