import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { recordOutput } from "./record-output.ts";
import { wavesIn } from "./recorded-sound.ts";
import { signInForShell } from "./signed-in-shell.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no Web Audio, media controls or FLAC.",
);

const TONE = 500;
const SECONDS = 12;
const cold = ["Slipway", "Undertow", "Ebb", "Shoal"];
const long = ["Carrier", "Sideband"];
const albums = [
  { id: "cold", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" },
  { id: "long", name: "Long Wave", artist: "Made Up", coverArt: "blue-cover" },
  { id: "many", name: "Mooring", artist: "Made Up", coverArt: "grey-cover" },
];
const songsOf = (albumId: string, titles: ReadonlyArray<string>) =>
  titles.map((title, index) => ({
    id: `${title}.flac`,
    title,
    artist: "Made Up",
    albumId,
    coverArt: "cover",
    duration: SECONDS,
    track: index + 1,
  }));
/** Takes many screens. */
const many = Array.from({ length: 120 }, (_, index) => `Buoy ${index + 1}`);
const songs = [...songsOf("cold", cold), ...songsOf("long", long), ...songsOf("many", many)];
const audio = madeUpFlac(TONE, SECONDS);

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
const panel = (page: Page) => page.getByRole("complementary", { name: "Queue" });
const queue = (page: Page) => page.getByRole("region", { name: "Queue" });
const queued = (page: Page) => queue(page).getByRole("listitem");
const titles = async (page: Page) =>
  (await queued(page).allTextContents()).map((text) => /[A-Z][a-z]+?(?=Made Up)/u.exec(text)?.[0]);
const expectQueue = (page: Page, expected: ReadonlyArray<string>) =>
  expect.poll(() => titles(page)).toEqual(expected);
const goTo = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name }).click();

async function openLibrary(page: Page) {
  await page.goto("/");
  await signInForShell(page, server.address);
  await goTo(page, "Library");
}

async function openAlbum(page: Page, name = "Cold Harbour") {
  await openLibrary(page);
  await page.getByRole("link", { name }).click();
}

async function choose(page: Page, of: string, item: string) {
  await button(page, `More for ${of}`).last().click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

const handleOf = (page: Page, title: string) =>
  queued(page).filter({ hasText: title }).locator("[data-slot=context-menu-trigger] > span");

async function middleOf(page: Page, title: string) {
  const box = await handleOf(page, title).boundingBox();
  if (!box) throw new Error("It is on the page.");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, height: box.height };
}

async function dragToBottom(page: Page, title: string) {
  const from = await middleOf(page, title);
  const { height } = page.viewportSize() ?? { height: 0 };
  const barTop = (await bar(page).boundingBox())?.y ?? height;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, barTop - 10, { steps: 5 });
}

test("with no Queue, an album and a Track make a paused one", async ({ page }) => {
  await openLibrary(page);
  await page.getByRole("link", { name: "Long Wave" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to Queue" }).click();
  await expect(bar(page)).toContainText("Carrier");
  await expect(bar(page).getByRole("button", { name: "Play" })).toBeVisible();
  await expect(page.getByText("Added to the Queue")).toBeAttached();

  await page.getByRole("link", { name: "Cold Harbour" }).click();
  await choose(page, "Ebb", "Play next");
  await choose(page, "Slipway", "Add to Queue");
  await expect(bar(page).getByRole("button", { name: "Play" })).toBeVisible();
  await button(page, "Queue").click();
  await expectQueue(page, ["Carrier", "Ebb", "Sideband", "Slipway"]);
});

test("the Queue stays open beside the pages, and closes with Escape", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await expect(button(page, "Queue")).toHaveAttribute("aria-expanded", "false");
  await button(page, "Queue").click();
  await expectQueue(page, cold);
  await expect(queue(page).getByRole("button", { name: "Slipway" }).first()).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expectNoAxeViolations(page);

  await goTo(page, "Settings");
  await expect(panel(page)).toBeVisible();
  // The page makes room for it.
  const [content, side] = await Promise.all([
    page.getByRole("link", { name: /^Appearance/u }).boundingBox(),
    panel(page).boundingBox(),
  ]);
  expect((content?.x ?? 0) + (content?.width ?? 0)).toBeLessThanOrEqual(side?.x ?? 0);

  await choose(page, "Ebb", "Go to album");
  await expect(page.getByRole("heading", { name: "Cold Harbour" })).toBeVisible();
  await expect(panel(page)).toBeVisible();

  await queue(page).getByRole("button", { name: "Ebb" }).first().click();
  await expect(bar(page)).toContainText("Ebb");
  // The first Escape closes the menu only.
  await queue(page).getByRole("button", { name: "More for Ebb" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page, "Queue")).toBeFocused();
});

test("Tracks move and go with the menu, from the keyboard", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await button(page, "Queue").click();
  const menuOf = (title: string) =>
    queue(page).getByRole("button", { name: `More for ${title}`, exact: true });
  async function press(title: string, item: string) {
    await menuOf(title).press("Enter");
    await expect(page.getByRole("menu")).toBeVisible();
    await page.getByRole("menuitem", { name: item, exact: true }).press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
  await press("Shoal", "Move up");
  await expectQueue(page, ["Slipway", "Undertow", "Shoal", "Ebb"]);
  await expect(page.getByText("Moved to 3 of 4")).toBeAttached();
  await expect(menuOf("Shoal")).toBeFocused();
  await press("Undertow", "Move down");
  await expectQueue(page, ["Slipway", "Shoal", "Undertow", "Ebb"]);
  await press("Ebb", "Play next");
  await expectQueue(page, ["Slipway", "Ebb", "Shoal", "Undertow"]);
  await press("Shoal", "Remove");
  await expectQueue(page, ["Slipway", "Ebb", "Undertow"]);
  await expect(page.getByText("Removed from the Queue")).toBeAttached();
  await expect(menuOf("Undertow")).toBeFocused();
  // Removing the current Track goes on with the next.
  await press("Slipway", "Remove");
  await expectQueue(page, ["Ebb", "Undertow"]);
  await expect(bar(page)).toContainText("Ebb");
  await expect(bar(page).getByRole("button", { name: "Pause" })).toBeVisible();
  await press("Undertow", "Remove");
  await press("Ebb", "Remove");
  await expect(queue(page)).toContainText("Nothing is in the Queue.");
  await expect(queue(page).getByRole("heading", { name: "Queue" })).toBeFocused();
});

test("a Track moves by dragging its handle, and Escape leaves it", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Play").click();
  await button(page, "Queue").click();
  await expectQueue(page, cold);
  const from = await middleOf(page, "Shoal");
  const to = await middleOf(page, "Undertow");
  const drag = async () => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y - to.height / 4, { steps: 5 });
    await expect(queue(page).locator("ol > li[aria-hidden]")).toBeVisible();
  };
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel(page)).toBeVisible();
  await expectQueue(page, cold);

  await drag();
  await page.mouse.up();
  await expectQueue(page, ["Slipway", "Shoal", "Undertow", "Ebb"]);
});

test("a long Queue opens at its current Track, and scrolls while one is dragged", async ({
  page,
}) => {
  await openAlbum(page, "Mooring");
  await page.getByRole("main").getByRole("button", { name: "Buoy 60" }).first().click();
  await button(page, "Queue").click();
  const current = page.locator("[aria-current=true]");
  await expect(queue(page).locator(current)).toBeInViewport();
  await expect(queued(page).filter({ has: current })).toHaveAttribute("aria-posinset", "60");
  expect(await queued(page).count()).toBeLessThan(40);

  await dragToBottom(page, "Buoy 62");
  await expect(queued(page).filter({ hasText: "Buoy 120" })).toBeInViewport({ timeout: 15_000 });
  await page.mouse.up();
  const moved = queued(page).filter({ hasText: "Buoy 62" });
  await expect(moved).toBeInViewport();
  expect(Number(await moved.getAttribute("aria-posinset"))).toBeGreaterThan(80);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("");
  // The Track that plays is the same one.
  await expect(bar(page)).toContainText("Buoy 60");

  // One that moves out of sight takes the focus along.
  const menu = queue(page).getByRole("button", { name: "More for Buoy 115", exact: true });
  await menu.press("Enter");
  await page.getByRole("menuitem", { name: "Play next" }).press("Enter");
  await expect(page.getByText(/^Moved to 61 of 120$/u)).toBeAttached();
  await expect(menu).toBeFocused();
  await expect(menu).toBeInViewport();
});

test("a drag scrolls as fast on a computer that draws slowly", async ({ page }) => {
  await page.addInitScript(() => {
    const request = globalThis.requestAnimationFrame.bind(globalThis);
    const after = (frames: number, draw: FrameRequestCallback): number =>
      request((now) => (frames > 1 ? after(frames - 1, draw) : draw(now)));
    globalThis.requestAnimationFrame = (draw) => after(6, draw);
  });
  await openAlbum(page, "Mooring");
  await button(page, "Play").click();
  await button(page, "Queue").click();
  await dragToBottom(page, "Buoy 2");
  // 60 rows away, which takes 4 seconds at full speed and 25 at one step for each drawing.
  await expect(queued(page).filter({ hasText: "Buoy 120" })).toBeInViewport({ timeout: 15_000 });
  await page.mouse.up();
});

test("shuffle and repeat belong to the Queue", async ({ page }) => {
  await openAlbum(page);
  await button(page, "Shuffle").click();
  await expect(bar(page).getByRole("button", { name: "Pause" })).toBeVisible();
  await button(page, "Queue").click();
  const shuffle = queue(page).getByRole("button", { name: "Shuffle" });
  const repeat = queue(page).getByRole("button", { name: /^Repeat/u });
  await expect(shuffle).toHaveAttribute("aria-pressed", "true");
  await shuffle.click();
  await expectQueue(page, cold);
  await expect(shuffle).toHaveAttribute("aria-pressed", "false");

  await expect(repeat).toHaveAttribute("aria-pressed", "false");
  await repeat.click();
  await expect(repeat).toHaveAccessibleName("Repeat the Queue");
  await expect(repeat).toHaveAttribute("aria-pressed", "true");
  // The last Track goes on with the first.
  await queue(page).getByRole("button", { name: "Shoal" }).first().click();
  await button(page, "Next").click();
  await expect(bar(page)).toContainText("Slipway");
  await repeat.click();
  await expect(repeat).toHaveAccessibleName("Repeat this Track");

  // A new Queue starts without either.
  await button(page, "Play").first().click();
  await expect(repeat).toHaveAccessibleName("Repeat");
});

test("a narrow window has the Queue in the open player", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openAlbum(page);
  await button(page, "Play").click();
  await expect(button(page, "Queue")).toHaveCount(0);
  await page.getByRole("link", { name: "Open the player" }).click();
  await button(page, "Queue").click();
  await expectQueue(page, cold);
  await expectNoAxeViolations(page);
  await choose(page, "Undertow", "Remove");
  await expectQueue(page, ["Slipway", "Ebb", "Shoal"]);
  await button(page, "Queue").click();
  await expect(queue(page)).toHaveCount(0);
});

test("a drag at the bottom of a narrow window scrolls the Queue", async ({ page }) => {
  await openAlbum(page, "Mooring");
  await button(page, "Play").click();
  await page.setViewportSize({ width: 390, height: 700 });
  await page.getByRole("link", { name: "Open the player" }).click();
  await button(page, "Queue").click();
  const handle = await middleOf(page, "Buoy 2");
  // The list goes on below the window.
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x, 690, { steps: 5 });
  await expect(queued(page).filter({ hasText: "Buoy 120" })).toBeAttached({ timeout: 15_000 });
  await page.mouse.up();
});

test("changing the Queue leaves the current Track without a gap or a restart", async ({ page }) => {
  test.setTimeout(60_000);
  const recording = await recordOutput(page);
  await openAlbum(page);
  await button(page, "Queue").waitFor({ state: "detached" });
  await button(page, "Play").click();
  await button(page, "Queue").click();
  const shuffle = queue(page).getByRole("button", { name: "Shuffle" });
  await choose(page, "Shoal", "Move up");
  await choose(page, "Undertow", "Remove");
  await shuffle.click();
  await shuffle.click();
  await queue(page)
    .getByRole("button", { name: /^Repeat/u })
    .click();
  await choose(page, "Ebb", "Play next");
  await expectQueue(page, ["Slipway", "Ebb", "Shoal"]);
  await expect(bar(page)).toContainText("Slipway");
  await expect(bar(page)).toContainText("Ebb", { timeout: 20_000 });
  // Also right after a join.
  await choose(page, "Slipway", "Remove");
  await expect(bar(page)).toContainText("Shoal", { timeout: 20_000 });

  const waves = wavesIn(await recording());
  // The first loud one ends the silence before the first Track. A browser that changes the sample rate
  // can put a ripple before it, far too soft to hear.
  const start = waves.findIndex(({ peak }) => peak > 0.25);
  const lengths = waves.slice(start + 1).map(({ hertz }) => 1 / hertz);
  expect(lengths.length).toBeGreaterThan(2 * SECONDS * TONE - 6);
  expect(Math.max(...lengths)).toBeLessThan(1.05 / TONE);
  expect(Math.min(...lengths)).toBeGreaterThan(0.95 / TONE);
});

test("Space selects in the table of Tracks, and the music goes on", async ({ page }) => {
  await openLibrary(page);
  await page.getByRole("tab", { name: "Tracks" }).click();
  // The first row has the headings.
  await page.getByRole("row").nth(1).click();
  await expect(button(page, "Pause")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect(page.getByRole("row", { selected: true })).toHaveCount(1);
  await expect(button(page, "Pause")).toBeVisible();
  // Outside the table, it pauses as everywhere else.
  await page.getByRole("heading", { level: 1 }).focus();
  await page.keyboard.press("Space");
  await expect(button(page, "Pause")).toHaveCount(0);
});
