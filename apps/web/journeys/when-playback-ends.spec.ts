import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { type AudioServer, madeUpFlac, startAudioServer } from "./made-up-audio.ts";
import { type MadeUpBook, routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { followAddress, signInForShell } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no FLAC.",
);

const SECONDS = 120;
const audio = madeUpFlac(440, SECONDS);
const sound = { file: audio, contentType: "audio/flac" };
const inSeries = (id: string, title: string, sequence: string): MadeUpBook => ({
  id,
  libraryId: "main",
  title,
  authors: ["Ana Núñez"],
  sequence,
  duration: SECONDS,
  audio: sound,
});
const library = {
  albums: [{ id: "cold", name: "Cold Harbour", artist: "Made Up", coverArt: "cover" }],
  songs: [
    {
      id: "Slipway.flac",
      title: "Slipway",
      artist: "Made Up",
      albumId: "cold",
      coverArt: "cover",
      duration: SECONDS,
      track: 1,
    },
  ],
};

let server: AudioServer;
test.beforeEach(async ({ page }) => {
  server = await startAudioServer({ "Slipway.flac": audio }, library);
  await routeAudiobookshelf(
    page,
    [inSeries("ebb-line", "Ebb Line", "21"), inSeries("slack-water", "Slack Water", "20")],
    sound,
  );
  await page.goto("/");
  await signIn(page);
});
test.afterEach(() => server.close());

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const main = (page: Page) => page.getByRole("main");
const bar = (page: Page) => page.getByRole("region", { name: "Player" });
const slider = (page: Page) => page.getByRole("slider", { name: "Position" });
const position = async (page: Page) => Number(await slider(page).inputValue());
const lines = (page: Page) => main(page).getByRole("listitem").getByRole("heading");
const goHome = (page: Page) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" }).click();

async function signIn(page: Page) {
  await signInForShell(page, server.address);
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByRole("button", { name: /(?:Connect|again to) Audiobookshelf$/u }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();
}

/** Waits until something was heard. */
async function untilHeard(page: Page, title: string) {
  await expect(bar(page)).toContainText(title);
  const start = await position(page);
  await expect.poll(() => position(page), { intervals: [100] }).toBeGreaterThan(start);
}
async function play(page: Page, path: string, title: string) {
  await followAddress(page, path);
  await main(page)
    .getByRole("button", { name: /^(Play|Resume)$/u })
    .first()
    .click();
  await untilHeard(page, title);
}
const hearOut = (page: Page) => slider(page).fill(String(SECONDS - 1));

test("a finished Book offers the next in its series and what is Parked, everywhere", async ({
  page,
}) => {
  await play(page, "/library/episodes/fog", "Fog Signal");
  await play(page, "/library/albums/cold", "Slipway");
  await play(page, "/library/books/slack-water", "Slack Water");
  await goHome(page);
  await bar(page).getByRole("button", { name: "Pause" }).focus();
  await hearOut(page);
  await expect(main(page)).toContainText("Slack Water has ended");
  // What had focus has gone, so the page has it.
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
  await expect(lines(page)).toHaveText(["Ebb Line", "Slipway", "Fog Signal"]);
  await expect(main(page)).toContainText("Next in The Voyages");
  await expect(page.getByRole("button", { name: /^Dismiss/u })).toHaveCount(0);
  await expect(bar(page)).toContainText("Slack Water has endedCarry on with");
  await expect(bar(page).getByRole("listitem")).toHaveText([
    /Ebb Line.*Next in The Voyages/u,
    /Slipway/u,
    /Fog Signal/u,
  ]);
  await expectNoAxeViolations(page);

  // They are still there after a reload.
  await waitUntilSaved(page);
  await page.reload();
  await signIn(page);
  await goHome(page);
  await expect(lines(page)).toHaveText(["Ebb Line", "Slipway", "Fog Signal"]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bar(page)).toHaveCount(0);
  await expectNoAxeViolations(page);
  await followAddress(page, "/library");
  await expect(bar(page).getByRole("button")).toHaveCount(3);
  await expectNoAxeViolations(page);
  await enlargeText(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);

  await page.getByRole("link", { name: "Open the player" }).click();
  await expect(main(page)).toContainText("Slack Water has endedCarry on with");
  await expect(main(page).getByRole("listitem")).toHaveCount(3);
  await expectNoAxeViolations(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoAxeViolations(page);
  await button(page, "Play Ebb Line").press("Enter");
  await expect(button(page, "Pause")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Player" })).toBeFocused();
  // What wasn't chosen is Parked as before.
  await expect(button(page, "Resume Slipway")).toBeVisible();
  await expect(button(page, "Resume Fog Signal")).toBeVisible();
});

test("the next Episode plays by itself, until that is switched off for its Show", async ({
  page,
}) => {
  await play(page, "/library/albums/cold", "Slipway");
  await play(page, "/library/episodes/ferry", "Ferry Bell");
  await hearOut(page);
  await untilHeard(page, "Fog Signal");

  await followAddress(page, "/library/shows/harbour");
  const autoPlay = page.getByRole("checkbox", { name: "Auto-play the next Episode" });
  await expect(autoPlay).toBeChecked();
  await autoPlay.press("Space");
  await expect(autoPlay).not.toBeChecked();
  await expectNoAxeViolations(page);
  await play(page, "/library/episodes/ferry", "Ferry Bell");
  await hearOut(page);
  await expect(bar(page)).toContainText("Ferry Bell has ended");
  await bar(page).getByRole("button", { name: "Resume Slipway" }).click();
  await untilHeard(page, "Slipway");
});
