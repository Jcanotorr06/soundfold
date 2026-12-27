import { expect, type Page, test } from "@playwright/test";

import { expectNoAxeViolations } from "./axe.ts";
import { LIGHT } from "./base-colors.ts";

// The colors themselves are checked in packages/design. This checks that a page uses them.

const backdrop = (page: Page) => page.locator("[data-slot=backdrop]");
const image = (page: Page) => backdrop(page).locator("img");
const choose = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const textColor = (page: Page) =>
  page.getByRole("heading").evaluate((heading) => getComputedStyle(heading).color);
const plainColor = (page: Page) =>
  page.locator("[data-colors]").evaluate((colors) => getComputedStyle(colors).backgroundColor);

/** Waits until a cover's own background is the only one, and gives its address. */
async function lightOf(page: Page, name: string) {
  const before = await image(page).last().getAttribute("src");
  await choose(page, name);
  await expect(image(page).last()).not.toHaveAttribute("src", before ?? "");
  await expect(image(page)).toHaveCount(1);
  return image(page).getAttribute("src");
}

test("a cover lights the page, and without one it is plain", async ({ page }) => {
  await page.goto("/cover-light/");
  await expect(image(page)).toHaveCount(1);
  await lightOf(page, "red");
  expect(await textColor(page)).not.toBe(LIGHT.text);
  await expectNoAxeViolations(page);

  await page.emulateMedia({ colorScheme: "light" });
  await choose(page, "none");
  await expect(image(page)).toHaveCount(0);
  expect(await textColor(page)).toBe(LIGHT.text);
  expect(await plainColor(page)).toBe(LIGHT.background);
});

test("covers side by side are whole and share one height", async ({ page }) => {
  await page.goto("/cover-light/");
  const covers = page.getByRole("listitem").getByRole("img");
  await expect(covers).toHaveCount(9);
  const shapes = await covers.evaluateAll((all) =>
    Promise.all(
      all.map(async (one) => {
        const cover = one as HTMLImageElement;
        await cover.decode();
        const { width, height } = cover.getBoundingClientRect();
        return { height, shape: width / height, own: cover.naturalWidth / cover.naturalHeight };
      }),
    ),
  );
  expect(new Set(shapes.map(({ height }) => height)).size).toBe(1);
  for (const { shape, own } of shapes) expect(shape).toBeCloseTo(own, 2);
  // Both square and tall ones.
  expect(new Set(shapes.map(({ own }) => own.toFixed(2)))).toEqual(new Set(["1.00", "0.67"]));
});

test("a cover whose colors can't be read is still shown", async ({ page }) => {
  // A browser shows an image from another server, but reads it only if that server allows it.
  const address = "https://covers.test/cover.svg";
  await page.route(address, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      // Playwright allows every page unless told otherwise.
      headers: { "access-control-allow-origin": "https://elsewhere.test" },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="red"/></svg>',
    }),
  );
  await page.goto(`/cover-light/?cover=${encodeURIComponent(address)}`);
  await expect(image(page)).toHaveCount(1);
  await choose(page, "added");

  await expect(image(page)).toHaveCount(0);
  expect(await textColor(page)).toBe(LIGHT.text);
  const shown = page.getByRole("img", { name: "added" });
  expect(await shown.evaluate((cover: HTMLImageElement) => cover.naturalWidth)).toBe(80);
  await expect(shown).toBeVisible();
});

const moving = (page: Page) =>
  page.evaluate(() =>
    document.getAnimations().flatMap((animation) => {
      if (animation.playState !== "running") return [];
      return animation instanceof CSSAnimation ? [animation.animationName] : ["melt"];
    }),
  );

test("the background drifts while playing, and colors melt", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/cover-light/");
  await expect.poll(() => moving(page)).toEqual(["drift"]);

  await choose(page, "red");
  await expect.poll(() => moving(page)).toEqual(expect.arrayContaining(["enter", "melt"]));
  await expect.poll(() => moving(page)).toEqual(["drift"]);

  await choose(page, "drifting");
  await expect.poll(() => moving(page)).toEqual([]);
  await choose(page, "drifting");
  await expect.poll(() => moving(page)).toEqual(["drift"]);

  // A plain background looks the same wherever it is, so moving it would only use power.
  await choose(page, "none");
  await expect.poll(() => moving(page)).toEqual([]);
});

test("light turns to dark at once", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.goto("/cover-light/");
  await expect.poll(() => moving(page)).toEqual(["drift"]);
  const light = await image(page).getAttribute("src");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(image(page).last()).not.toHaveAttribute("src", light ?? "");
  const [text, animations] = await Promise.all([textColor(page), moving(page)]);
  expect(animations).not.toContain("enter");
  await expect.poll(() => moving(page)).toEqual(["drift"]);
  expect(await textColor(page)).toBe(text);
});

test("nothing moves when the device asks for reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/cover-light/");
  await expect(image(page)).toHaveCount(1);
  // Notes every animation that starts from here on, however short.
  await page.evaluate(() => {
    const started: Array<string> = [];
    Object.assign(globalThis, { started });
    addEventListener("transitionrun", ({ propertyName }) => started.push(propertyName));
    addEventListener("animationstart", (event) => {
      const [animation] = document.getAnimations();
      if (animation) started.push(event.animationName);
    });
  });
  await lightOf(page, "red");
  expect(await moving(page)).toEqual([]);
  expect(
    await page.evaluate(() => (globalThis as unknown as { started: unknown }).started),
  ).toEqual([]);
});

test("a cover follows the theme and motion chosen in Settings", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.goto("/cover-light/");
  await expect.poll(() => moving(page)).toEqual(["drift"]);
  await choose(page, "still");
  await expect.poll(() => moving(page)).toEqual([]);

  const light = await image(page).getAttribute("src");
  await choose(page, "dark");
  await expect(image(page)).toHaveCount(1);
  await expect(image(page)).not.toHaveAttribute("src", light ?? "");
  expect(await moving(page)).toEqual([]);
  // Light text, as on a dark device.
  const chosen = await textColor(page);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await textColor(page)).toBe(chosen);
  await page.reload();
  await expect.poll(() => textColor(page)).toBe(chosen);
});

test("the background is plain when the device asks for more contrast", async ({ page }) => {
  await page.goto("/cover-light/");
  await expect(image(page)).toHaveCount(1);
  await expect(backdrop(page)).toBeVisible();
  await page.emulateMedia({ contrast: "more" });
  await expect(backdrop(page)).toBeHidden();
  await expectNoAxeViolations(page);

  await page.emulateMedia({ contrast: "no-preference", forcedColors: "active" });
  await expect(backdrop(page)).toBeHidden();
});
