import { expect, type Page, test } from "@playwright/test";

import { routeAudiobookshelf, signInForBooks } from "./made-up-books.ts";
import { type AudioServer, madeUpFlac, madeUpWav, startAudioServer } from "./made-up-audio.ts";
import {
  catchMediaKeys,
  load,
  openDevelopmentPage,
  openPlayer,
  play,
  press,
  seconds,
  shown,
  untilPosition,
} from "./player-page.ts";
import { wavesIn } from "./recorded-sound.ts";
import { recordOutput } from "./record-output.ts";
import { followAddress } from "./signed-in-shell.ts";

// Each waits for real sound, so they run side by side.
test.describe.configure({ mode: "parallel" });

// Playwright's WebKit for Windows can't record or control what it plays, and has no FLAC.
test.skip(
  ({ browserName }) => browserName === "webkit" && process.platform === "win32",
  "This WebKit has no Web Audio, media controls or FLAC.",
);

const minute = { flac: madeUpFlac(440, 60), wav: madeUpWav(440, 60) };

for (const [name, type] of [
  ["flac", "flac"],
  ["wav", "wav"],
  ["flac-book", "flac"],
  ["wav-book", "wav"],
] as const) {
  test(`the web player passes the shared Player checks with ${name}`, async ({ page }) => {
    // It gives up on a dropped connection twice, after 12 seconds each.
    test.setTimeout(90_000);
    const audio = await startAudioServer(
      Object.fromEntries(
        ["first", "next", "last", "replacement"].map((id) => [`${id}.${type}`, minute[type]]),
      ),
    );
    try {
      await page.goto(`/core-checks/?audio=${audio.address}`);
      await page.getByRole("button", { name, exact: true }).click();
      const result = page.getByRole("listitem");
      await expect(result).toHaveCount(1, { timeout: 80_000 });
      expect(await result.textContent()).toBe(`${name}: passed`);
    } finally {
      await audio.close();
    }
  });
}

const LOW = 500;
const HIGH = 1500;

for (const type of ["flac", "wav"] as const) {
  test(`each Track keeps its own gain across pauses, jumps and stalls, with ${type}`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const recording = await recordOutput(page);
    // The third is as low as the first, and has its gain.
    const tracks = [LOW, HIGH, LOW, HIGH].map((hertz, index) => ({
      id: `${index}.${type}`,
      hertz,
      seconds: 4,
      gainDb: hertz === LOW ? -12 : 6,
    }));
    const audio = await openPlayer(page, tracks);
    audio.sendShare(`2.${type}`, 0);
    await play(page);

    // Right before a join, where a gain that was planned for a moment would come too early.
    await untilPosition(page, 3.2);
    await press(page, "pause");
    await expect(shown(page, "status")).toHaveText("paused");
    await press(page, "play");
    await expect(shown(page, "title")).toHaveText("Track 2");

    // Back and forth over the join, and through it again.
    await untilPosition(page, 1);
    await press(page, "previous");
    await expect(shown(page, "title")).toHaveText("Track 1");
    await untilPosition(page, 1);
    await press(page, "next");
    await expect(shown(page, "title")).toHaveText("Track 2");
    await untilPosition(page, 1);
    await press(page, "previous");
    await expect(shown(page, "title")).toHaveText("Track 1");
    await expect(shown(page, "title")).toHaveText("Track 2", { timeout: 10_000 });

    // The third doesn't arrive until the connection is back.
    await expect(shown(page, "title")).toHaveText("Track 3", { timeout: 10_000 });
    await expect(shown(page, "status")).toHaveText("reconnecting");
    audio.cut();
    audio.restore();
    await expect(shown(page, "title")).toHaveText("Track 4", { timeout: 20_000 });
    await expect(shown(page, "status")).toHaveText("ended", { timeout: 10_000 });

    const waves = wavesIn(await recording());
    // Leaves out the waves that a pause or a join cuts short.
    const peaksOf = (tone: number) =>
      waves.filter(({ hertz }) => Math.abs(hertz / tone - 1) < 0.02).map(({ peak }) => peak);
    // The loudest sample in the files is 0.5.
    for (const [tone, gain] of [
      [LOW, 10 ** (-12 / 20)],
      [HIGH, 10 ** (6 / 20)],
    ] as const) {
      const levels = peaksOf(tone).map((peak) => peak / (0.5 * gain));
      expect(Math.max(...levels)).toBeLessThan(1.05);
      // Only around a join, a loud Track may be quieter for a moment.
      expect(levels.filter((level) => level > 0.95).length / levels.length).toBeGreaterThan(0.97);
    }
    await audio.close();
  });
}

test("plays on without a pause when the sample rate changes", async ({ page }) => {
  const recording = await recordOutput(page);
  const tracks = [44_100, 96_000, 44_100].map((rate, index) => ({
    id: `${index}.flac`,
    hertz: LOW,
    seconds: 3,
    rate,
  }));
  const audio = await openPlayer(page, tracks);
  await play(page);
  await expect(shown(page, "status")).toHaveText("ended", { timeout: 20_000 });
  const lengths = wavesIn(await recording()).map(({ hertz }) => 1 / hertz);
  expect(lengths.length).toBeGreaterThan(9 * LOW - 100);
  // The first one ends the silence before the first Track.
  expect(Math.max(...lengths.slice(1))).toBeLessThan(0.3);
  await audio.close();
});

test("plays a Track from its very start after the sound output was closed", async ({ page }) => {
  const recording = await recordOutput(page);
  const audio = await openPlayer(page, [{ id: "0.flac", hertz: LOW, seconds: 2 }]);
  const waves = async () =>
    wavesIn(await recording()).filter(({ hertz }) => Math.abs(hertz / LOW - 1) < 0.02).length;
  const playToTheEnd = async () => {
    await play(page);
    await expect(shown(page, "status")).toHaveText("playing");
    await expect(shown(page, "status")).toHaveText("ended");
    await expect.poll(() => page.evaluate(() => globalThis.recorded.state)).toBe("suspended");
    return waves();
  };
  const first = await playToTheEnd();
  const both = await playToTheEnd();
  expect(first).toBeGreaterThan(2 * LOW - 5);
  expect(both - first).toBeGreaterThan(2 * LOW - 5);
  await audio.close();
});

test("asks for each Track as it is, shortly before it is needed", async ({ page }) => {
  const audio = await openPlayer(page, [
    { id: "0.flac", hertz: LOW, seconds: 50 },
    { id: "1.wav", hertz: HIGH, seconds: 50 },
    { id: "2.flac", hertz: LOW, seconds: 50 },
  ]);
  const formats: Array<string | null> = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/stream")) formats.push(url.searchParams.get("format"));
  });
  await play(page);
  await untilPosition(page, 0);
  await expect.poll(() => new Set(audio.requests)).toEqual(new Set(["0.flac", "1.wav"]));
  await press(page, "next");
  await expect(shown(page, "title")).toHaveText("Track 2");
  await expect.poll(() => audio.requests).toContain("2.flac");
  expect(new Set(formats)).toEqual(new Set(["raw"]));
  await audio.close();
});

test("the browser's own controls show and control the Track", async ({ page }) => {
  const pressKey = await catchMediaKeys(page);
  const audio = await openPlayer(page, [
    { id: "0.flac", hertz: LOW, seconds: 20 },
    { id: "1.flac", hertz: HIGH, seconds: 20 },
  ]);
  await play(page);
  await untilPosition(page, 0);
  await pressKey("pause");
  await expect(shown(page, "status")).toHaveText("paused");
  await pressKey("nexttrack");
  await expect(shown(page, "title")).toHaveText("Track 2");
  await pressKey("seekto", 12);
  await expect(shown(page, "position")).toHaveText("12.0");
  await pressKey("play");
  await untilPosition(page, 12);
  const session = await page.evaluate(() => {
    const { metadata, playbackState } = navigator.mediaSession;
    const { title, artist, artwork } = metadata ?? {};
    return { title, artist, covers: artwork?.length, playbackState };
  });
  expect(session).toEqual({
    title: "Track 2",
    artist: "Made Up",
    covers: 1,
    playbackState: "playing",
  });
  await pressKey("previoustrack");
  await expect(shown(page, "title")).toHaveText("Track 1");
  await audio.close();
});

/** Shows that nothing plays later, and that the listener can carry on. */
async function expectToStayPaused(page: Page, audio: AudioServer, at: number) {
  await expect(shown(page, "status")).toHaveText("failed");
  await expect(shown(page, "failure")).toHaveText("connection");
  audio.restore();
  await page.clock.runFor(30_000);
  await expect(shown(page, "status")).toHaveText("failed");
  expect(await seconds(page)).toBeCloseTo(at, 0);
  await press(page, "play");
  await untilPosition(page, at);
  await expect(shown(page, "status")).toHaveText("playing");
}

for (const type of ["flac", "wav"] as const) {
  const tracks = [{ id: `0.${type}`, hertz: LOW, seconds: 40 }];

  /** Starts when nothing has arrived and the connection is gone. */
  async function loseBeforeStart(page: Page): Promise<AudioServer> {
    await page.clock.install();
    const audio = await openPlayer(page, tracks);
    audio.sendShare(`0.${type}`, 0);
    await load(page);
    audio.cut();
    await press(page, "play");
    await expect(shown(page, "status")).toHaveText("reconnecting");
    return audio;
  }

  /** Plays the first seconds, until nothing more arrives and the connection is gone. */
  async function losePlaying(page: Page): Promise<{ audio: AudioServer; at: number }> {
    await page.clock.install();
    const audio = await openPlayer(page, tracks);
    audio.sendShare(`0.${type}`, 0.35);
    await play(page);
    await untilPosition(page, 0);
    await press(page, "forward");
    await untilPosition(page, 11);
    audio.cut();
    await expect(shown(page, "status")).toHaveText("reconnecting", { timeout: 15_000 });
    return { audio, at: await seconds(page) };
  }

  test(`waits 12 seconds for a first start, with ${type}`, async ({ page }) => {
    const audio = await loseBeforeStart(page);
    await page.clock.runFor(9000);
    await expect(shown(page, "status")).toHaveText("reconnecting");
    audio.restore();
    await untilPosition(page, 0);
    await audio.close();
  });

  test(`gives up a first start after 12 seconds, with ${type}`, async ({ page }) => {
    const audio = await loseBeforeStart(page);
    await page.clock.runFor(12_500);
    await expectToStayPaused(page, audio, 0);
    await audio.close();
  });

  test(`carries on within 2 minutes of silence, with ${type}`, async ({ page }) => {
    const { audio, at: before } = await losePlaying(page);
    // Going somewhere else in the same Track doesn't make it one that never started.
    await press(page, "forward");
    await untilPosition(page, before + 5);
    const at = await seconds(page);
    await page.clock.runFor(110_000);
    await expect(shown(page, "status")).toHaveText("reconnecting");
    audio.restore();
    await untilPosition(page, at + 0.5);
    await audio.close();
  });

  test(`pauses after 2 minutes of silence, with ${type}`, async ({ page }) => {
    const { audio, at } = await losePlaying(page);
    await page.clock.runFor(121_000);
    await expectToStayPaused(page, audio, at);
    await audio.close();
  });
}

/** Opens a Book of several files on the development page. */
async function openBook(
  page: Page,
  audio: AudioServer,
  files: ReadonlyArray<string>,
  how: Readonly<Record<string, string>> = {},
) {
  await openDevelopmentPage(page, audio.address);
  const query = new URLSearchParams({
    type: `audio/${files[0]?.split(".").at(-1)}`,
    book: files.map((file) => `${audio.address}/${file}`).join("|"),
    duration: files.map(() => "60").join("|"),
    ...how,
  });
  await followAddress(page, `/player-development?${query}`);
  await expect(page.getByTestId("ready-position")).toHaveText(how["resume"] ?? "0");
}

test("skips in a Book go as far as the core says, also across its files", async ({ page }) => {
  const pressKey = await catchMediaKeys(page);
  const audio = await startAudioServer({ "1.flac": minute.flac, "2.flac": minute.flac });
  try {
    await openBook(page, audio, ["1.flac", "2.flac"], { resume: "55", back: "10", forward: "20" });
    const position = shown(page, "position");
    await pressKey("seekforward");
    await expect(position).toHaveText("75.0");
    await pressKey("seekbackward");
    await expect(position).toHaveText("65.0");
    // Many headsets have only these two.
    await pressKey("nexttrack");
    await expect(position).toHaveText("85.0");
    await pressKey("previoustrack");
    await pressKey("previoustrack");
    await pressKey("previoustrack");
    await expect(position).toHaveText("55.0");
    await press(page, "forward");
    await expect(position).toHaveText("75.0");
  } finally {
    await audio.close();
  }
});

test("the speed of a Book can change while it plays, and the controls show it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const { mediaSession } = navigator;
    const set = mediaSession.setPositionState.bind(mediaSession);
    mediaSession.setPositionState = (state) => {
      document.documentElement.dataset.rate = String(state?.playbackRate);
      set(state);
    };
  });
  const audio = await startAudioServer({ "1.flac": minute.flac });
  try {
    await openBook(page, audio, ["1.flac"], { speed: "1.5" });
    await expect(page.getByTestId("speed")).toHaveText("1.5");
    await press(page, "play");
    await untilPosition(page, 1);
    await page.getByLabel("speed").fill("3");
    await press(page, "change");
    await expect(page.getByTestId("speed")).toHaveText("3");
    await expect(page.locator("html")).toHaveAttribute("data-rate", "3");
    await untilPosition(page, 8);
  } finally {
    await audio.close();
  }
});

test("a Book plays on when the server has ended the session that its files came from", async ({
  page,
}) => {
  const file = madeUpFlac(440, 90);
  const cors = { "access-control-allow-origin": "*" };
  const asked: Array<string> = [];
  let sessions = 0;
  await routeAudiobookshelf(page);
  await page.route("**/api/items/night-tide/play", (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    sessions += 1;
    const track = { duration: 90, mimeType: "audio/flac", codec: "flac" };
    return route.fulfill({
      headers: cors,
      json: {
        id: `session-${sessions}`,
        playMethod: 0,
        duration: 180,
        audioTracks: [
          { ...track, index: 1 },
          { ...track, index: 2 },
        ],
      },
    });
  });
  await page.route("**/public/session/**", (route) => {
    const { pathname } = new URL(route.request().url());
    asked.push(pathname.replace("/public/session/", ""));
    const isOpen = sessions === 1 || pathname.includes("session-2");
    return route.fulfill(
      isOpen && asked.length !== 2
        ? { headers: cors, contentType: "audio/flac", body: file }
        : { headers: cors, status: 404 },
    );
  });
  await page.goto("/player-development/");
  await page.getByRole("button", { name: "Connect Audiobookshelf" }).click();
  await signInForBooks(page);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await followAddress(page, "/player-development?title=Night+Tide");
  await expect(page.getByTestId("ready-position")).toHaveText("0");

  await page.getByRole("spinbutton", { name: "seconds" }).fill("100");
  await press(page, "seek");
  await expect(page.getByTestId("ready-position")).toHaveText("100");
  await press(page, "play");
  await untilPosition(page, 101);
  // It asked once more, for the file that it needed. Firefox reads that one in two parts.
  expect([...new Set(asked)]).toEqual([
    "session-1/track/1",
    "session-1/track/2",
    "session-2/track/2",
  ]);
});
