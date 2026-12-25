import { expect, type Locator, test } from "@playwright/test";
import { cn } from "cn";

import { expectNoAxeViolations } from "./axe.ts";

async function sizesOf(elements: Locator) {
  const sizes = await elements.evaluateAll((all) =>
    all.map((element) => element.getBoundingClientRect().toJSON() as DOMRect),
  );
  expect(sizes).not.toHaveLength(0);
  return sizes;
}

// Checks every component in every look, before any screen uses it.
test.beforeEach(async ({ page }) => {
  await page.goto("/component-sheet/");
  await expect(page.getByRole("button").first()).toBeVisible();
});

test("components pass axe, also under the pointer", async ({ page }) => {
  await expectNoAxeViolations(page);
  // One link per variant, with the button's classes. Its size doesn't change its colors.
  for (const link of await page.getByRole("link").all()) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- There is one pointer.
    await link.hover();
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expectNoAxeViolations(page, "a:hover");
  }
});

// axe lets a smaller button pass when there is space around it.
test("buttons are at least 24 pixels", async ({ page }) => {
  for (const { width, height } of await sizesOf(page.getByRole("button"))) {
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
  }
});

test("icon buttons stay round in a full row", async ({ page }) => {
  for (const { width, height } of await sizesOf(page.getByRole("button", { name: /^icon/u }))) {
    expect(width).toBe(height);
  }
});

// The order in the CSS file decides between two such classes, so the wrong one can win.
test("no class overrides another", async ({ page }) => {
  const elements = page.locator("#root [class]");
  const lists = await elements.evaluateAll((all) => all.map((one) => one.getAttribute("class")));
  expect(lists).not.toHaveLength(0);
  for (const list of lists) expect(cn(list)).toBe(list);
});
