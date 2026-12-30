import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { type MadeUpBook, routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { followAddress, signInForShell } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no Web Audio, media controls or FLAC.",
);

const SECONDS = 120;
const audio = madeUpFlac(440, SECONDS);
const sound = { file: audio, contentType: "audio/flac" };
const slackWater: MadeUpBook = {
  id: "slack-water",
  libraryId: "main",
  title: "Slack Water",
  authors: ["Ana Núñez"],
  chapters: [
    { start: 0, title: "The pilot" },
    { start: 40, title: "The lock" },
  ],
  duration: SECONDS,
  audio: sound,
};
const library = {
  albums: [{ id: "cold", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" }],
  songs: ["Slipway", "Undertow"].map((title, index) => ({
    id: `${title}.flac`,
    title,
    artist: "Made Up",
    albumId: "cold",
    coverArt: "cover",
    duration: SECONDS,
    track: index + 1,
  })),
};

let server: AudioServer;
test.beforeEach(async ({ page }) => {
  server = await startAudioServer(
    Object.fromEntries(library.songs.map(({ id }) => [id, audio])),
    library,
  );
  await routeAudiobookshelf(page, [slackWater], sound);
  await page.goto("/");
  await signIn(page);
});
test.afterEach(() => server.close());

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const line = (page: Page, title: string) =>
  main(page).getByRole("listitem").filter({ hasText: title });
const lines = (page: Page) => main(page).getByRole("listitem").getByRole("heading");
const position = async (page: Page) =>
  Number(await page.getByRole("slider", { name: "Position" }).inputValue());
const goHome = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" }).click();

async function signIn(page: Page) {
  await signInForShell(page, server.address);
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("button", { name: /Audiobookshelf$/u }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
}

/** Plays from an item's page until something was heard, which makes it the current Medium. */
async function play(page: Page, path: string, title: string) {
  await followAddress(page, path);
  await main(page)
    .getByRole("button", { name: /^(Play|Resume)$/u })
    .first()
    .click();
  await expect(bar(page)).toContainText(title);
  const start = await position(page);
  await expect.poll(() => position(page), { intervals: [100] }).toBeGreaterThan(start);
}

/** Listens to a Book, an Episode and music, so that music is current and the others are Parked. */
async function listenToAll(page: Page) {
  await play(page, "/library/books/slack-water", "Slack Water");
  await play(page, "/library/episodes/fog", "Fog Signal");
  await play(page, "/library/albums/cold", "Slipway");
  await goHome(page);
}

test("Home shows the three lines, and each resumes and Dismisses with the keyboard", async ({
  page,
}) => {
  await goHome(page);
  await expect(page.getByRole("heading", { name: "Welcome to Soundfold" })).toBeVisible();
  await listenToAll(page);
  await expect(page.getByRole("heading", { name: "Welcome to Soundfold" })).toHaveCount(0);
  await expect(lines(page)).toHaveText(["Slipway", "Fog Signal", "Slack Water"]);
  await expect(line(page, "Slack Water")).toContainText("The pilot");
  await expect(line(page, "Fog Signal")).toContainText("The Harbour");
  await expect(line(page, "Fog Signal").locator("[data-slot=swells]").first()).toBeVisible();
  await expect(line(page, "Slack Water").locator("[data-slot=arches]").first()).toBeVisible();
  // Side by side, and the current one is the biggest.
  const boxes = await Promise.all(
    ["Slipway", "Fog Signal", "Slack Water"].map((title) => line(page, title).boundingBox()),
  );
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1);
  expect(boxes[0]?.width).toBeGreaterThan(boxes[1]?.width ?? Number.NaN);
  expect(boxes[1]?.width).toBeCloseTo(boxes[2]?.width ?? 0, 0);
  await expectNoAxeViolations(page);

  await line(page, "Slack Water")
    .getByRole("button", { name: "Resume Slack Water" })
    .press("Enter");
  await expect(bar(page)).toContainText("Slack Water");
  await expect(lines(page)).toHaveText(["Slack Water", "Slipway", "Fog Signal"]);
  await expect(line(page, "Slack Water").getByRole("button", { name: "Pause" })).toBeVisible();
  // Its button has gone, so the page has focus.
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
  // The current one goes on by its name too.
  await line(page, "Slack Water").getByRole("button", { name: "Pause" }).press("Enter");
  await line(page, "Slack Water")
    .getByRole("button", { name: "Resume Slack Water" })
    .press("Enter");
  await expect(line(page, "Slack Water").getByRole("button", { name: "Pause" })).toBeVisible();

  await button(page, "Dismiss Fog Signal").press("Enter");
  await expect(lines(page)).toHaveText(["Slack Water", "Slipway"]);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
  // Nothing else can Dismiss, so that it doesn't happen by accident.
  await expect(bar(page).getByRole("button", { name: /Dismiss/u })).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: /^Resume/u })).toHaveCount(1);
  // The Place stays, and playing it brings it back.
  await play(page, "/library/episodes/fog", "Fog Signal");
  expect(await position(page)).toBeGreaterThan(30);
  await goHome(page);
  await expect(lines(page)).toHaveText(["Fog Signal", "Slack Water", "Slipway"]);
});

test("a Dismissed Medium stays away after a reload, and music becomes a Recent Queue", async ({
  page,
}) => {
  await listenToAll(page);
  await line(page, "Slack Water").getByRole("button", { name: "Resume Slack Water" }).click();
  await expect(lines(page)).toHaveText(["Slack Water", "Slipway", "Fog Signal"]);
  const saved = page.waitForRequest(
    (request) =>
      request.method() === "PATCH" &&
      request.url().endsWith("/harbour/fog") &&
      (request.postData() ?? "").includes('"hideFromContinueListening":true'),
  );
  await button(page, "Dismiss Fog Signal").click();
  expect((await saved).postDataJSON()).not.toHaveProperty("currentTime");
  await expect(lines(page)).toHaveText(["Slack Water", "Slipway"]);
  // Any sooner, it would be a double tap.
  const heard = await position(page);
  await expect.poll(() => position(page)).toBeGreaterThan(heard + 1);
  await button(page, "Dismiss Slipway").click();
  await expect(lines(page)).toHaveText(["Slack Water"]);
  await waitUntilSaved(page);
  await page.reload();
  await signIn(page);
  await goHome(page);
  await expect(lines(page)).toHaveText(["Slack Water"]);
  await page.getByRole("link", { name: "Library" }).first().click();
  await page.getByRole("region", { name: "Recent Queues" }).getByRole("button").click();
  await expect(bar(page)).toContainText("Slipway");
});

test("Parked covers resume with one tap from the collapsed and the open player", async ({
  page,
}) => {
  await listenToAll(page);
  await page.setViewportSize({ width: 390, height: 500 });
  // The lines say it all until they have scrolled away.
  await expect(line(page, "Slipway")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await expect(bar(page)).toBeVisible();

  // With two Mediums Parked, next gives way.
  await expect(bar(page).getByRole("button", { name: "Next" })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await bar(page).getByRole("button", { name: "Resume Slack Water" }).click();
  await expect(bar(page)).toContainText("Slack Water");
  await expect(bar(page).getByRole("button", { name: /^Resume/u })).toHaveCount(2);

  await page.getByRole("link", { name: "Open the player" }).click();
  await expectNoAxeViolations(page);
  await button(page, "Resume Fog Signal").press("Enter");
  await expect(main(page).getByText("Fog Signal", { exact: true })).toBeVisible();
  await expect(button(page, "Pause")).toBeVisible();
  await expect(button(page, "Resume Slack Water")).toBeVisible();
  // Focus stays on the spot, where there is another one now.
  await expect(button(page, "Resume Slipway")).toBeFocused();
});

test("on a narrow Home, the collapsed player appears once the lines have scrolled away", async ({
  page,
}) => {
  await listenToAll(page);
  await page.setViewportSize({ width: 390, height: 500 });
  await expect(bar(page)).toHaveCount(0);
  // Nothing else is on Home yet that is long enough to scroll.
  await main(page).evaluate((element) => {
    element.style.paddingBlockEnd = "100vh";
  });
  await page.mouse.move(100, 200);
  await page.mouse.wheel(0, 2000);
  await expect(line(page, "Slipway")).not.toBeInViewport();
  await expect(bar(page)).toContainText("Slipway");
  await page.mouse.wheel(0, -2000);
  await expect(bar(page)).toHaveCount(0);

  await enlargeText(page);
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBe(0);
  await button(page, "Dismiss Slack Water").click();
  await expect(lines(page)).toHaveText(["Slipway", "Fog Signal"]);
});
