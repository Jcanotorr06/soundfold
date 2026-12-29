import { expect, type Page } from "@playwright/test";

import { press, untilPosition } from "../journeys/player-page.ts";
import type { Recording } from "../journeys/recorded-sound.ts";

export async function seek(page: Page, target: number) {
  await page.getByLabel("seconds").fill(String(target));
  await press(page, "seek");
  await expect(page.getByTestId("ready-position")).toHaveText(String(target));
}

/** Plays a moment of a Book from where it is, and gives only that sound. */
export async function hearFrom(page: Page, target: number, recording: () => Promise<Recording>) {
  await page.evaluate(() => globalThis.recorded.blocks.splice(0));
  await press(page, "play");
  await untilPosition(page, target + 1.7);
  await press(page, "pause");
  return recording();
}
