import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { NO_COLOR } from "./base-colors.ts";
import { routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { followAddress } from "./signed-in-shell.ts";

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const row = (page: Page) => page.getByRole("region", { name: "Unfinished Episodes" });
/** What the view or the page lists, without the row of unfinished Episodes. */
const listed = (page: Page) =>
  page.locator("main li[aria-setsize]").getByRole("link", { name: /./u });
const view = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const sortBy = (page: Page) => page.getByRole("combobox", { name: "Sort by" });

/** Opens the Library of Shows, with Audiobookshelf as the only Source. */
async function openShows(page: Page) {
  await routeAudiobookshelf(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Connect Audiobookshelf" }).click();
  await signInForBooks(page);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await view(page, "Shows").first().click();
  await expect(listed(page).filter({ hasText: "The Signal" })).toBeVisible();
}

test("every library of Shows is one, which sorts, with its new Episodes beside it", async ({
  page,
}) => {
  await openShows(page);
  // By name without its article.
  await expect(listed(page)).toHaveText([
    /^Every DayCleo Wren$/u,
    /^Low TideBen Ode$/u,
    /^The SignalAna Núñez$/u,
  ]);
  await expectNoAxeViolations(page);
  await sortBy(page).selectOption("Recently played");
  await expect(listed(page)).toHaveText([/^Low Tide/u, /^The Signal/u, /^Every Day/u]);

  await view(page, "New Episodes").click();
  await expect(page).toHaveURL("/library?medium=podcast&view=new-episodes");
  // Not those that were begun, that have no date or that are older than 30 days.
  await expect(listed(page)).toHaveText([/^Episode 10The SignalYesterday · 1 h1 hour$/u]);
  await expect(sortBy(page)).toHaveValue("published");
  await expectNoAxeViolations(page);
  await sortBy(page).selectOption("Name");
  await expect(page).toHaveURL("/library?medium=podcast&view=new-episodes&sort=name");

  await page.getByRole("button", { name: "More for Episode 10" }).click();
  await page.getByRole("menuitem", { name: "Go to Show" }).click();
  await expect(heading(page, "The Signal")).toBeFocused();
  await page.goBack();
  await expect(view(page, "New Episodes")).toHaveAttribute("aria-selected", "true");
  await expect(sortBy(page)).toHaveValue("name");
});

test("an Episode's date moves on when the day ends", async ({ page }) => {
  await page.clock.install();
  await openShows(page);
  await view(page, "New Episodes").click();
  await expect(listed(page)).toHaveText([/Yesterday/u]);
  await page.clock.fastForward("24:00:00");
  await expect(listed(page)).toHaveText([/^Episode 10/u]);
  await expect(listed(page)).not.toHaveText([/Yesterday/u]);
});

test("the row at the top has the unfinished Episodes, with how far they are", async ({ page }) => {
  await openShows(page);
  // The latest first, without what is finished or Dismissed.
  await expect(row(page).getByRole("listitem")).toHaveText([/^Slack Water/u, /^Episode 9/u]);
  await expect(row(page).getByRole("link", { name: "Slack Water" })).toHaveAccessibleName(
    "Slack Water Low Tide 30 minutes left",
  );
  await row(page).getByRole("link", { name: "Slack Water" }).click();
  await expect(heading(page, "Slack Water")).toBeFocused();
});

test("a Show's page lists its Episodes, the newest first, and can leave out finished ones", async ({
  page,
}) => {
  await openShows(page);
  await listed(page).filter({ hasText: "The Signal" }).click();
  await expect(heading(page, "The Signal")).toBeFocused();
  await expect(page.getByRole("main")).toContainText("Ana Núñez5 Episodes");
  await expect(listed(page)).toHaveText([
    /^Episode 10Yesterday · 1 h/u,
    /^Episode 9.* · 45 min left/u,
    /^Episode 8.* · Finished$/u,
    /^Pilot.*2019 · 1 h/u,
    /^Bonus1 h/u,
  ]);
  await expect(page.locator("[data-slot=fade]")).not.toHaveCSS("--fade", NO_COLOR);
  await expectNoAxeViolations(page);

  await page.getByRole("checkbox", { name: "Unfinished only" }).check();
  await expect(listed(page)).toHaveText([/^Episode 10/u, /^Episode 9/u, /^Pilot/u, /^Bonus/u]);
  await listed(page).filter({ hasText: "Pilot" }).click();
  await expect(heading(page, "Pilot")).toBeFocused();
  // Going back finds the same list.
  await page.goBack();
  await expect(page.getByRole("checkbox", { name: "Unfinished only" })).toBeChecked();
  await expect(listed(page)).toHaveCount(4);
});

test("a Show with hundreds of Episodes draws only those near the window", async ({ page }) => {
  await openShows(page);
  await listed(page).filter({ hasText: "Every Day" }).click();
  await expect(listed(page).first()).toContainText("Day 600");
  expect(await listed(page).count()).toBeLessThan(60);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(listed(page).last()).toContainText("Day 1");
  await listed(page).filter({ hasText: "Day 12" }).first().click();
  await expect(heading(page, "Day 12")).toBeFocused();
  await page.goBack();
  await expect(
    listed(page)
      .filter({ hasText: /^Day 12/u })
      .first(),
  ).toBeInViewport();
});

test("an Episode shows its notes, which can't run anything or break the page", async ({ page }) => {
  await openShows(page);
  await listed(page).filter({ hasText: "The Signal" }).click();
  await listed(page).filter({ hasText: "Pilot" }).click();
  const notes = page.getByRole("region").or(page.locator("section")).filter({ hasText: "Notes" });
  await expect(notes).toContainText("Ana meets Ben. See the tides and this.");
  const links = notes.getByRole("link");
  await expect(links).toHaveText(["the tides"]);
  await expect(links).toHaveAttribute("href", "https://example.com/tides");
  await expect(links).toHaveAttribute("rel", "noopener noreferrer");
  await expect(notes.getByRole("listitem")).toHaveText([
    /^High water/u,
    "In the morning",
    "Low water",
  ]);
  await expect(page).not.toHaveTitle(/Broken into/u);
  await expect(page.locator("main script, main style, main img[src=x], [onclick]")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "nothing is wider than the window",
  ).toBe(true);
  await expectNoAxeViolations(page);

  // The Show's others are below, and each has notes of its own.
  await expect(listed(page)).toHaveText([/^Episode 10/u, /^Episode 9/u, /^Episode 8/u, /^Bonus/u]);
  await listed(page).filter({ hasText: "Bonus" }).click();
  await expect(heading(page, "Bonus")).toBeFocused();
  await expect(notes).toContainText("Ana meets Ben.");
  await page.getByRole("link", { name: "The Signal" }).click();
  await expect(heading(page, "The Signal")).toBeFocused();
});

test("notes that can't be loaded can be asked for again", async ({ page }) => {
  await openShows(page);
  let replies = 0;
  await page.route("**/api/podcasts/**", (route) => {
    replies += 1;
    if (replies === 1) return route.abort();
    return route.fulfill({
      json: { id: "slack", description: "" },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await row(page).getByRole("link", { name: "Slack Water" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Soundfold couldn't reach Audiobookshelf to load the notes.",
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Notes" })).toBeFocused();
  await expect(page.getByText("This Episode has no notes.")).toBeVisible();
});

test("a Show or an Episode that isn't there leads back to the library", async ({ page }) => {
  await openShows(page);
  await followAddress(page, "/library/shows/nothing");
  await expect(page.getByText("This Show isn't in your library.")).toBeVisible();
  await followAddress(page, "/library/episodes/nothing");
  await expect(page.getByText("This Episode isn't in your library.")).toBeVisible();
  await page.getByRole("link", { name: "Go to Library" }).click();
  await expect(heading(page, "Library")).toBeFocused();
});
