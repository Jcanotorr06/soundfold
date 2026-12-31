import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export async function expectNoAxeViolationsInCurrentScheme(
  page: Page,
  part: string,
  message?: string,
) {
  const { violations } = await new AxeBuilder({ page }).include(part).analyze();
  expect(violations, message).toEqual([]);
}

/** Checks the page in light and in dark, or only the part that a CSS selector finds. */
export async function expectNoAxeViolations(page: Page, part = "html") {
  for (const colorScheme of ["light", "dark"] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One page can't show both at once.
    await page.emulateMedia({ colorScheme });
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    await expectNoAxeViolationsInCurrentScheme(page, part, colorScheme);
  }
}
