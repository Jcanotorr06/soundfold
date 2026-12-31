import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { answerAsNavidrome, makeLibrary } from "./made-up-library.ts";
import { openShell, routeNavidrome, signInForShell } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

const openDiagnostics = async (page: Page) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Settings" })
    .click();
  await page.getByRole("link", { name: "Diagnostics", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Diagnostics", exact: true })).toBeFocused();
};
const problems = (page: Page) =>
  page.getByRole("list", { name: "Recent problems" }).getByRole("listitem");

test("a problem is told by its title and time, kept after a reload, and cleared", async ({
  page,
}) => {
  await openShell(page, "/settings");
  await openDiagnostics(page);
  await expect(page.getByText("No problems in the last 7 days.")).toBeVisible();
  await expect(page.getByText("Connected.")).toBeVisible();

  const library = makeLibrary();
  await page.route("https://navidrome.test/rest/**", async (route) => {
    const url = new URL(route.request().url());
    // The one after it only takes long.
    if (url.pathname.includes("/rest/stream") && url.searchParams.get("id") === "album-01-1")
      await route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" } });
    else await answerAsNavidrome(route, library);
  });
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await page
    .getByRole("link", { name: /^Album 01/u })
    .first()
    .click();
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
  await openDiagnostics(page);
  const problem = problems(page).filter({ hasText: /^“.+” couldn't be played/u });
  await expect(problem).toHaveCount(1);
  await expect(problem).toContainText(/Today at \d/u);
  const title = /“(.+)”/u.exec(await problem.innerText())?.[1] ?? "";
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Technical entries" }).press("Enter");
  const entries = page.getByRole("list", { name: "Technical entries" });
  await expect(entries).toContainText("player.failed · PlayerFailure · media-missing");
  await expect(entries).not.toContainText(title);
  await expect(entries).not.toContainText("navidrome.test");
  await expectNoAxeViolations(page);

  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
  await page.setViewportSize(size);

  await waitUntilSaved(page);
  await page.reload();
  await signInForShell(page);
  await openDiagnostics(page);
  await expect(problem).toHaveCount(1);
  // A reload isn't a crash.
  await expect(page.getByText("closed unexpectedly")).toHaveCount(0);

  await page.getByRole("button", { name: "Clear" }).press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Cleared" })).toBeVisible();
  await expect(page.getByText("No problems in the last 7 days.")).toBeVisible();
});

test("a page that crashed is noted at the next start, but not one that was closed or taken over", async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName !== "chromium", "The other browsers have no command that crashes a page.");
  await openShell(page);
  await page.close();

  const second = await context.newPage();
  await openShell(second);
  await openDiagnostics(second);
  await expect(second.getByText("No problems in the last 7 days.")).toBeVisible();

  const third = await context.newPage();
  await routeNavidrome(third);
  await third.goto("/");
  await third.getByRole("button", { name: "Use it here" }).click();
  await signInForShell(third);
  await openDiagnostics(third);
  await expect(third.getByText("No problems in the last 7 days.")).toBeVisible();
  await second.close();

  const crashed = third.waitForEvent("crash");
  const devTools = await context.newCDPSession(third);
  devTools.send("Page.crash").catch(() => {});
  await crashed;
  const fourth = await context.newPage();
  await openShell(fourth);
  await openDiagnostics(fourth);
  await expect(problems(fourth)).toHaveCount(1);
  await expect(problems(fourth)).toContainText("Soundfold closed unexpectedly.");
});
