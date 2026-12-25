import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function expectNoAxeViolations(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- One page can't show both at once.
    await page.emulateMedia({ colorScheme });
    // oxlint-disable-next-line eslint/no-await-in-loop -- As above.
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations, colorScheme).toEqual([]);
  }
}

test("opens a wrong address and gets home with only the keyboard", async ({
  browserName,
  page,
}) => {
  await page.goto("/nowhere");
  await expect(page.getByRole("heading", { name: "There is no page here" })).toBeVisible();
  await expectNoAxeViolations(page);

  const home = page.getByRole("link", { name: "Go to Home" });
  // Safari reaches links with Option+Tab, but no key does in Playwright's WebKit on Windows.
  if (browserName === "webkit") await home.focus();
  else await page.keyboard.press("Tab");
  await expect(home).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Welcome to Soundfold" })).toBeVisible();
  await expect(page).toHaveURL("/");
  // From packages/text, so this fails if Lingui's transform stops reaching it.
  await expect(page.getByRole("listitem")).toHaveText(["Music", "Audiobooks", "Podcasts"]);
  await expectNoAxeViolations(page);
});

interface Fiber {
  readonly return: { readonly updateQueue: { readonly memoCache?: object } | null };
}

// Nothing else shows it if an update turns the compiler off, and memoizing by hand isn't allowed.
test("React Compiler reaches the screens", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  const compiled = await page.getByRole("main").evaluate((element) => {
    // The mark that React DevTools reads to tell which components are compiled.
    const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$")) ?? "";
    const fiber = (element as unknown as Record<string, Fiber | undefined>)[key];
    return fiber?.return.updateQueue?.memoCache !== undefined;
  });
  expect(compiled).toBe(true);
});
