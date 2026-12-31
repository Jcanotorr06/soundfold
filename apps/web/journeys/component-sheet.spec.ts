import { expect, type Locator, test } from "@playwright/test";
import { cn } from "cn";

import { expectNoAxeViolations, expectNoAxeViolationsInCurrentScheme } from "./axe.ts";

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

test("components pass axe in light and dark", async ({ page }) => {
  await expectNoAxeViolations(page);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`every link variant passes axe under the pointer in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const hovered = "a:hover";
    // One link per variant, with the button's classes. Its size doesn't change its colors.
    const links = await page.getByRole("link").all();
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- There is one pointer.
      await link.hover();
      // oxlint-disable-next-line eslint/no-await-in-loop -- Check that axe will scan this link.
      await expect(link.and(page.locator(hovered))).toHaveCount(1);
      // oxlint-disable-next-line eslint/no-await-in-loop -- Scan before moving the pointer again.
      await expectNoAxeViolationsInCurrentScheme(page, hovered);
    }
  });
}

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

for (const [kind, mouseButton] of [
  ["dropdown", "left"],
  ["context", "right"],
] as const) {
  test(`the ${kind} menu passes axe, and stays still under Reduce motion`, async ({ page }) => {
    const menu = page.getByRole("menu");
    const duration = () => menu.evaluate((one) => getComputedStyle(one).animationDuration);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator(`[data-slot=${kind}-menu-trigger]`).click({ button: mouseButton });
    expect(await duration()).toBe("0.1s");
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await duration()).toBe("0s");
    await page.keyboard.press("ArrowDown");
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    await expectNoAxeViolations(page, "[role=menu]");
    await expectNoOverrides(menu.locator("xpath=descendant-or-self::*[@class]"));
  });
}

// The order in the CSS file decides between two such classes, so the wrong one can win.
async function expectNoOverrides(elements: Locator) {
  const lists = await elements.evaluateAll((all) => all.map((one) => one.getAttribute("class")));
  expect(lists).not.toHaveLength(0);
  for (const list of lists) expect(cn(list)).toBe(list);
}

test("no class overrides another", async ({ page }) => {
  await expectNoOverrides(page.locator("#root [class]"));
});
