import { readFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { answerAsNavidrome, makeLibrary } from "./made-up-library.ts";
import {
  followAddress,
  openShell,
  routeNavidrome,
  signInForShell,
  sourceRow,
} from "./signed-in-shell.ts";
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

const exported = (page: Page) => page.getByRole("region", { name: "What the file holds" });
const shownText = async (page: Page) => (await exported(page).textContent()) ?? "";

const playAlbum = async (page: Page) => {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await page
    .getByRole("link", { name: /^Album 01/u })
    .first()
    .click();
  await page.getByRole("button", { name: "Play", exact: true }).first().click();
};

test("the export is shown as it is saved and copied, without private details", async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openShell(page);
  await playAlbum(page);
  await openDiagnostics(page);
  await page.getByRole("button", { name: "Export diagnostics" }).press("Enter");
  await expect(exported(page)).toContainText("Navidrome server: ");
  await expect(exported(page)).toContainText("HTTPS, public address");
  await expect(exported(page)).toContainText("Current: Track ");
  await expect(exported(page)).toContainText("Queue of ");
  const text = await shownText(page);
  for (const hidden of ["navidrome.test", "made-up-key", "album-01", "Album 01"])
    expect(text).not.toContain(hidden);
  await expectNoAxeViolations(page);

  const saving = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save file" }).press("Enter");
  const file = await saving;
  expect(file.suggestedFilename()).toMatch(/^soundfold-diagnostics-[\d-]{10}\.txt$/u);
  expect(await readFile(await file.path(), "utf8")).toBe(text);

  await page.getByRole("button", { name: "Copy text" }).press("Enter");
  if (browserName === "chromium") {
    await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.replaceAll("\r\n", "\n")).toBe(text);
  }

  // As where the app has no secure address.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.getByRole("button", { name: "Copy text" }).press("Enter");
  await expect(page.locator("[aria-live=polite][aria-atomic=true]")).toContainText(
    "The browser didn't allow copying.",
  );
  await expect(page.getByRole("status").filter({ hasText: "Copied" })).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 640 });
  await enlargeText(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);

  const report = page.getByRole("link", { name: "Report a problem" });
  const address = new URL((await report.getAttribute("href")) ?? "");
  expect(Object.fromEntries(address.searchParams)).toEqual({
    template: "problem.yml",
    version: expect.stringMatching(/^\d+\.\d+\.\d+/u),
    app: "Browser",
  });
});

test("a page that stops working can be drawn again, and playback carries on", async ({ page }) => {
  // The page that can crash is only in the build with pages for development.
  await routeNavidrome(page);
  await page.goto("/notices/");
  await expect(page.getByRole("heading", { name: "notices" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Settings" })
    .click();
  await sourceRow(page, "Navidrome", "Not connected").click();
  await signInForShell(page);
  await playAlbum(page);
  const pause = page.getByRole("button", { name: "Pause", exact: true }).last();
  await expect(pause).toBeVisible();
  await followAddress(page, "/notices");
  await page.getByRole("button", { name: "crash" }).press("Enter");

  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeFocused();
  await expect(pause).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Export diagnostics" }).press("Enter");
  await expect(exported(page)).toContainText("screen.crashed · TypeError");
  expect(await shownText(page)).not.toContain("private.test");

  await page.getByRole("button", { name: "Reload" }).press("Enter");
  await expect(page.getByRole("heading", { name: "notices" })).toBeFocused();
  await expect(pause).toBeVisible();
  await openDiagnostics(page);
  await expect(problems(page).filter({ hasText: "A screen stopped working." })).toHaveCount(1);
});

const lostNotice = (page: Page) =>
  page.getByText("What Soundfold saved on this device was damaged.");

const deleteDatabase = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        indexedDB.deleteDatabase("soundfold").addEventListener("success", () => resolve());
      }),
  );

/** Saves a Place, and then loses the database while the app is closed, so that it can't save anything more. */
async function loseDatabase(page: Page) {
  await openShell(page);
  await playAlbum(page);
  await expect(page.getByRole("button", { name: "Pause", exact: true }).last()).toBeVisible();
  await waitUntilSaved(page);
  await page.route("**/blank", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>blank</title>" }),
  );
  await page.goto("/blank");
  await deleteDatabase(page);
}

test("a database that the browser lost is filled again, and a lost Place is told once", async ({
  page,
}) => {
  await loseDatabase(page);
  await openShell(page);
  await expect(lostNotice(page)).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Library" })
    .click();
  await expect(page.getByRole("link", { name: /^Album 01/u }).first()).toBeVisible();

  await page.reload();
  await signInForShell(page);
  await expect(lostNotice(page)).toHaveCount(0);
});

test("nothing is told when the listener clears the site's data", async ({ page }) => {
  await loseDatabase(page);
  await page.evaluate(() => localStorage.clear());
  await openShell(page);
  await expect(lostNotice(page)).toHaveCount(0);
});

test("a database that the browser lost while the app is open is told at the next save", async ({
  page,
}) => {
  await openShell(page);
  await playAlbum(page);
  const pause = page.getByRole("button", { name: "Pause", exact: true }).last();
  await expect(pause).toBeVisible();
  await waitUntilSaved(page);
  await deleteDatabase(page);
  await pause.click();
  await expect(lostNotice(page)).toBeVisible();
});
