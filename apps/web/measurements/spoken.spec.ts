import { expect, type Page, test } from "@playwright/test";

import { fillSignIn, openFixtureSettings } from "../journeys/audiobookshelf-fixture.ts";
import { startAudioServer } from "../journeys/made-up-audio.ts";
import { openDevelopmentPage, press, untilPosition } from "../journeys/player-page.ts";
import { recordOutput } from "../journeys/record-output.ts";
import { measureSpeed, milliseconds, seekError } from "../journeys/recorded-sound.ts";
import { followAddress } from "../journeys/signed-in-shell.ts";
import { FIXTURE_SWEEP } from "./long-books.ts";
import { rising, risingFlac } from "./rising-tone.ts";
import { hearFrom, seek } from "./seek-error.ts";

// Books and Episodes as Audiobookshelf sends them, and at other speeds. Start the Source fixtures first.

const report = (description: string) =>
  test.info().annotations.push({ type: "result", description });

async function openTitle(page: Page, title: string, resume: number) {
  await page.goto("/player-development/");
  await page.getByRole("button", { name: "Connect Audiobookshelf" }).click();
  await fillSignIn(page);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  const query = new URLSearchParams({ title, resume: String(resume) });
  await followAddress(page, `/player-development?${query}`);
  await expect(page.getByTestId("ready-position")).toHaveText(String(resume), { timeout: 30_000 });
}

test.beforeAll(async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext();
  const { allowOrigins } = await openFixtureSettings(request);
  // The server is disposable, and every worker sets the same one.
  await allowOrigins([new URL(baseURL ?? "").origin]);
  await request.dispose();
});

for (const { title, kind, resume, there } of [
  { title: "Brass Key", kind: "an AAC Book", resume: 40, there: [12, 50] as const },
  { title: "Copper Bell", kind: "a converted ALAC Book", resume: 200, there: [250, 20] as const },
]) {
  test(`Seek: ${kind} from Audiobookshelf`, async ({ page }) => {
    const recording = await recordOutput(page);
    const audio = page.waitForRequest(/\/(?:track|hls)\//u);
    await openTitle(page, title, resume);
    report((await audio).url().includes("/hls/") ? "converted" : "the original");
    await expect(page.getByTestId("seeking-limited")).toHaveText("false");
    const hear = async (target: number) =>
      seekError(await hearFrom(page, target, recording), target, FIXTURE_SWEEP);
    const jump = async (target: number) => {
      await seek(page, target);
      return hear(target);
    };
    const heard = [await hear(resume), await jump(there[0]), await jump(there[1])];
    report(`${heard.map(milliseconds).join(", ")} from the reference`);
    for (const error of heard) expect(Math.abs(error)).toBeLessThanOrEqual(1);
  });
}

for (const speed of [0.5, 0.75, 1.5, 2, 3]) {
  test(`Speed: ${speed}×`, async ({ page }) => {
    const recording = await recordOutput(page);
    const audio = await startAudioServer({ "book.flac": risingFlac() });
    try {
      await openDevelopmentPage(page, audio.address);
      const query = new URLSearchParams({
        book: `${audio.address}/book.flac`,
        type: "audio/flac",
        duration: "60",
        resume: "10",
        speed: String(speed),
      });
      await followAddress(page, `/player-development?${query}`);
      await expect(page.getByTestId("ready-position")).toHaveText("10");
      await press(page, "play");
      await untilPosition(page, 10 + 5 * speed);
      const { speed: measured, pitch } = measureSpeed(await recording(), rising, {
        from: 10,
        speed,
      });
      report(
        `${measured.toFixed(2)}× as fast, with ${((pitch - 1) * 100).toFixed(1)}% higher pitch`,
      );
      expect(Math.abs(measured / speed - 1)).toBeLessThan(0.05);
      expect(Math.abs(pitch - 1)).toBeLessThan(0.02);
    } finally {
      await audio.close();
    }
  });
}
