import { expect, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { enlargeText } from "./enlarge-text.ts";
import { routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { routeNavidrome, signInForShell, sourceCard } from "./signed-in-shell.ts";

const address = "http://127.0.0.1:14533";

test("signs in to Navidrome from the keyboard and asks again after reload", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1",
    "Start the Docker fixture to run this journey.",
  );
  // Home would show the Queue that an earlier check left on the server. This saves an empty one.
  const emptied = await request.get(`${address}/rest/savePlayQueueByIndex`, {
    params: { u: "fixture", p: "soundfold-test", v: "1.16.1", c: "journeys", f: "json" },
  });
  expect(await emptied.json()).toMatchObject({ "subsonic-response": { status: "ok" } });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "All your audio, together." })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sourceCard(page, "Navidrome")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Connect Navidrome" })).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Server address" })).toBeFocused();
  await page.keyboard.type(address);
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Password" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Username")).toBeFocused();
  await page.keyboard.type("fixture");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  await page.keyboard.type("soundfold-test");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("checkbox", { name: /confirm that http:/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: /confirm that http:/i })).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Welcome to Soundfold" })).toBeFocused();
  await page.getByRole("link", { name: "Settings" }).press("Enter");
  await expect(page.getByText("Navidrome · fixture")).toBeVisible();
  await expect(page.getByText(address, { exact: true })).toBeVisible();
  await page.reload();

  await expect(page.getByRole("heading", { name: "Sign in again to Navidrome" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Server address" })).toHaveValue(address);
  await expect(page.getByLabel("API key", { exact: true })).toHaveValue("");
  await page.getByRole("radio", { name: "Password" }).click();
  await expect(page.getByLabel("Username")).toHaveValue("fixture");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
});

test("offers both servers, and only an account to sign in to again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await routeNavidrome(page);
  await routeAudiobookshelf(page);
  await page.goto("/");
  await expect(sourceCard(page, "Navidrome")).toContainText("Music");
  await expect(sourceCard(page, "Audiobookshelf")).toContainText("Audiobooks & podcasts");
  await expectNoAxeViolations(page);
  await sourceCard(page, "Audiobookshelf").click();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Back to Sources" }).click();
  await expect(page.getByRole("heading", { name: "All your audio, together." })).toBeFocused();

  await signInForShell(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in again to Navidrome" })).toBeFocused();
  await signInForShell(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Connect Audiobookshelf" }).click();
  await signInForBooks(page);
  await expect(page.getByText("Audiobookshelf · fixture")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeFocused();
  await expect(sourceCard(page, "Audiobookshelf")).toContainText("fixture");
  await expectNoAxeViolations(page);
  await sourceCard(page, "Audiobookshelf").click();
  await expect(page.getByLabel("Username")).toHaveValue("fixture");
});

test("takes an address without a scheme as HTTPS, and says how to reach a local server", async ({
  page,
}) => {
  const asked: Array<string> = [];
  await page.route("**/rest/**", (route) => {
    asked.push(new URL(route.request().url()).origin);
    return route.abort();
  });
  await page.goto("/");
  await sourceCard(page, "Navidrome").click();
  await page.getByRole("textbox", { name: "Server address" }).fill("nas:4533");
  await page.getByLabel("API key", { exact: true }).fill("made-up-key");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("start its address with http://");
  expect(new Set(asked)).toEqual(new Set(["https://nas:4533"]));
  await expectNoAxeViolations(page);

  await page.getByRole("textbox", { name: "Server address" }).fill("https://nas:4533");
  await expect(alert).toBeEmpty();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(alert).toContainText("couldn't reach Navidrome");
  await expect(alert).not.toContainText("http://");
});

test("large text breaks no name on the welcome and the form", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await enlargeText(page);
  /** Each word that doesn't fit on one line. */
  const broken = () =>
    page.locator("main").evaluate((main) => {
      const texts = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      const found: Array<string> = [];
      while (texts.nextNode()) {
        const node = texts.currentNode;
        for (const { 0: word, index } of (node.textContent ?? "").matchAll(/\S+/gu)) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
          if (lines.size > 1) found.push(word);
        }
      }
      return found;
    });
  expect(await broken()).toEqual([]);
  await sourceCard(page, "Audiobookshelf").click();
  expect(await broken()).toEqual([]);
  await page.getByRole("button", { name: "Back to Sources" }).click();
  await sourceCard(page, "Navidrome").click();
  expect(await broken()).toEqual([]);
});
