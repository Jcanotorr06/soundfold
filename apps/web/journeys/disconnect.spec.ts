import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { connectBooks, routeAudiobookshelf } from "./made-up-books.ts";
import { answerAsNavidrome } from "./made-up-library.ts";
import { fact, openShell, signInForShell, sourceRow } from "./signed-in-shell.ts";
import { waitUntilSaved } from "./wait-until-saved.ts";

const link = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Everything that the browser keeps, as one text for each record or cover. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const covers = await caches.keys();
    const records = await new Promise<Array<string>>((resolve, reject) => {
      const opening = indexedDB.open("soundfold");
      opening.addEventListener("error", () => reject(opening.error ?? new Error("No database.")));
      opening.addEventListener("success", () => {
        const database = opening.result;
        const store = database.transaction("records").objectStore("records");
        const keys = store.getAllKeys();
        const values = store.getAll();
        values.addEventListener("success", () => {
          database.close();
          resolve(
            keys.result.map(
              (key, at) => `${JSON.stringify(key)} ${JSON.stringify(values.result[at])}`,
            ),
          );
        });
      });
    });
    return [...covers, ...records];
  });
/** What is kept of the server at this address. */
const keptOf = async (page: Page, server: string) => {
  await waitUntilSaved(page);
  return (await kept(page)).filter((record) => record.includes(server));
};

test("disconnects one Source, and then the other", async ({ page }) => {
  await routeAudiobookshelf(page);
  await openShell(page, "/settings");
  await connectBooks(page);
  await link(page, "Library").click();
  await expect(page.getByRole("tab", { name: "Books" })).toBeVisible();
  await expect.poll(() => keptOf(page, "navidrome.test")).not.toHaveLength(0);
  await expect.poll(() => keptOf(page, "audiobookshelf.test")).not.toHaveLength(0);

  await link(page, "Settings").click();
  await sourceRow(page, "Navidrome").click();
  const dialog = page.getByRole("alertdialog", { name: "Disconnect Navidrome?" });
  await button(page, "Disconnect Navidrome").press("Enter");
  await expect(dialog).toContainText("Nothing on your server changes.");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button(page, "Disconnect Navidrome")).toBeVisible();

  await button(page, "Disconnect Navidrome").press("Enter");
  await dialog.getByRole("button", { name: "Disconnect Navidrome" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeFocused();
  await expect(sourceRow(page, "Navidrome", "Not connected")).toBeVisible();
  // Only what the connected Source plays still has settings.
  await expect(page.getByRole("link", { name: /^Music/u })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Books/u })).toBeVisible();
  await expect(page.getByText("Disconnected Navidrome")).toBeAttached();
  expect(await keptOf(page, "navidrome.test")).toEqual([]);
  expect(await keptOf(page, "audiobookshelf.test")).not.toHaveLength(0);
  await link(page, "Library").click();
  await expect(page.getByRole("tab", { name: "Books" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Music" })).toHaveCount(0);

  await link(page, "Settings").click();
  await sourceRow(page, "Audiobookshelf").click();
  await button(page, "Disconnect Audiobookshelf").click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Disconnect Audiobookshelf" })
    .click();
  await expect(page.getByRole("heading", { name: "All your audio, together." })).toBeFocused();
  expect(await keptOf(page, "audiobookshelf.test")).toEqual([]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "All your audio, together." })).toBeVisible();
});

test("another server asks before it takes the place of the first", async ({ page }) => {
  await page.route("https://other.test/rest/**", (route) => answerAsNavidrome(route));
  await openShell(page, "/library");
  await expect.poll(() => keptOf(page, "navidrome.test")).not.toHaveLength(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in again to Navidrome" })).toBeVisible();
  await page.getByRole("textbox", { name: "Server address" }).fill("https://other.test");
  await page.getByLabel("API key", { exact: true }).fill("made-up-key");
  await button(page, "Connect").click();
  const dialog = page.getByRole("alertdialog", { name: "Use another Navidrome account?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(button(page, "Connect")).toBeFocused();
  expect(await keptOf(page, "navidrome.test")).not.toHaveLength(0);

  await button(page, "Connect").click();
  await dialog.getByRole("button", { name: "Use another account" }).click();
  await expect(link(page, "Library")).toBeVisible();
  expect(await keptOf(page, "navidrome.test")).toEqual([]);
  await expect.poll(() => keptOf(page, "other.test")).not.toHaveLength(0);
});

test("the same account keeps its library", async ({ page }) => {
  await openShell(page, "/library");
  await expect.poll(() => keptOf(page, "navidrome.test")).not.toHaveLength(0);
  const before = (await keptOf(page, "navidrome.test")).length;
  await page.reload();
  await signInForShell(page);
  expect((await keptOf(page, "navidrome.test")).length).toBeGreaterThanOrEqual(before);
});

test("says that an edit hasn't been sent", async ({ page }) => {
  await openShell(page, "/library");
  await page.route("**/rest/star**", (route) => route.abort());
  await page
    .getByRole("link", { name: /^Album /u })
    .first()
    .click();
  await page
    .getByRole("button", { name: /^Favourite/u })
    .first()
    .click();
  await link(page, "Settings").click();
  await sourceRow(page, "Navidrome").click();
  await expect(fact(page, "Edits waiting")).toHaveText("1");
  await button(page, "Disconnect Navidrome").click();
  await expect(page.getByRole("alertdialog")).toContainText(
    "1 edit hasn't been sent to your server and will be lost.",
  );
});
