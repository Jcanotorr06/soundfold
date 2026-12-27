import { expect, type Page, test } from "@playwright/test";

import { startAudioServer } from "../journeys/made-up-audio.ts";
import {
  catchMediaKeys,
  load,
  openDevelopmentPage,
  openPlayer,
  play,
  press,
  shown,
  untilPosition,
} from "../journeys/player-page.ts";
import { recordOutput } from "../journeys/record-output.ts";
import {
  decibels,
  longestQuietInside,
  measureJoin,
  milliseconds,
  type Recording,
  soundEnds,
  wavesIn,
} from "../journeys/recorded-sound.ts";

// Measures what the browser sends to the speakers. Start the Source fixtures first.

const NAVIDROME = "http://127.0.0.1:14533";
const AUDIOBOOKSHELF = "http://127.0.0.1:14378";
/** The key of the disposable fixture account, in tools/source-fixtures/navidrome-fixture-key.ts. */
const NAVIDROME_KEY = "nds_0123456789ABCDabcdefgh";

const report = (description: string) => {
  test.info().annotations.push({ type: "result", description });
};

/** Compares a tone that was cut into Tracks with the original. */
function reportJoin(
  recording: Recording,
  { hertz, joinSeconds, seconds }: { hertz: number; joinSeconds: number; seconds: number },
) {
  const { rate } = recording;
  const { first, last } = soundEnds(recording);
  const { quietSeconds, slipSamples } = measureJoin(recording, {
    hertz,
    joinSeconds: first / rate + joinSeconds,
  });
  report(
    `${milliseconds(quietSeconds)} quiet at the join, ${slipSamples.toFixed(2)} samples of phase slip, ` +
      `${milliseconds((last - first) / rate)} long instead of ${seconds} s`,
  );
  const anywhere = longestQuietInside(recording);
  if (anywhere > quietSeconds) report(`${milliseconds(anywhere)} quiet elsewhere`);
}

for (const [format, album] of Object.entries({
  FLAC: "The Échoes 2",
  MP3: "The Échoes 10",
  Opus: "La Brújula 2",
  AAC: "La Brújula 10",
  "ALAC, converted": "A Méridian",
})) {
  test(`Join: ${format}`, async ({ page }) => {
    const recording = await recordOutput(page);
    await openDevelopmentPage(page, NAVIDROME, NAVIDROME_KEY);
    await page.getByLabel("album").selectOption(album);
    await press(page, "load");
    await expect(shown(page, "title")).toHaveText("The Départ 2");
    await press(page, "play");
    await expect(shown(page, "status")).toHaveText("ended", { timeout: 30_000 });
    // Each album is one tone, cut in two at sample 246,000 of 480,000.
    reportJoin(await recording(), { hertz: 997, joinSeconds: 246_000 / 48_000, seconds: 10 });
  });
}

test("Join: FLAC at 44.1, 96 and 48 kHz", async ({ page }) => {
  const recording = await recordOutput(page);
  // Whole seconds hold whole waves, so the tone goes on across each join.
  const tracks = [44_100, 96_000, 48_000].map((rate, index) => ({
    id: `${index}.flac`,
    hertz: 1000,
    seconds: 3,
    rate,
  }));
  const audio = await openPlayer(page, tracks);
  await play(page);
  await expect(shown(page, "status")).toHaveText("ended", { timeout: 30_000 });
  const heard = await recording();
  reportJoin(heard, { hertz: 1000, joinSeconds: 3, seconds: 9 });
  reportJoin(heard, { hertz: 1000, joinSeconds: 6, seconds: 9 });
  await audio.close();
});

const LOUD = { hertz: 1500, gainDb: 6 };
const QUIET = { hertz: 500, gainDb: -12 };
const tracksOf = (tones: ReadonlyArray<typeof LOUD>) =>
  tones.map(({ hertz, gainDb }, index) => ({ id: `${index}.flac`, seconds: 3, hertz, gainDb }));

/** Says how far the gain change was from each join, and whether a Track was ever too loud. */
function reportGains(recording: Recording) {
  const waves = wavesIn(recording);
  const heard = [LOUD, QUIET].flatMap((tone) =>
    waves
      .filter(({ hertz }) => Math.abs(hertz / tone.hertz - 1) < 0.02)
      .map(({ at, peak }) => ({ at, tone, level: peak / (0.5 * 10 ** (tone.gainDb / 20)) })),
  );
  const inOrder = heard.toSorted((a, b) => a.at - b.at);
  const loudest = Math.max(...heard.map(({ level }) => level));
  // The quieter gain counts for a moment on both sides of a join.
  const low = inOrder.filter(({ tone, level }) => tone === LOUD && level < 0.95);
  const stretches: Array<{ readonly from: number; to: number }> = [];
  for (const { at } of low) {
    const last = stretches.at(-1);
    if (last && at - last.to < 0.01) last.to = at;
    else stretches.push({ from: at, to: at });
  }
  const lengths = stretches.map(({ from, to }) => milliseconds(to - from));
  report(`loudest ${decibels(loudest)} from its own gain`);
  report(`the louder Track is too quiet at each join for ${lengths.join(", ")}`);
}

const byDefault = async () => {};
for (const [name, disturb] of Object.entries({
  "Gain: plain joins": byDefault,
  "Gain: a pause before the join": async (page: Page) => {
    await untilPosition(page, 2.6);
    await press(page, "pause");
    await expect(shown(page, "status")).toHaveText("paused");
    await press(page, "play");
  },
  "Gain: a jump ahead to a louder Track": async (page: Page) => {
    await untilPosition(page, 1);
    await press(page, "next");
  },
  "Gain: a jump back over the join": async (page: Page) => {
    await expect(shown(page, "title")).toHaveText("Track 2");
    await untilPosition(page, 0.5);
    await press(page, "previous");
  },
})) {
  test(name, async ({ page }) => {
    const recording = await recordOutput(page);
    const audio = await openPlayer(page, tracksOf([QUIET, LOUD, QUIET, LOUD]));
    await play(page);
    await disturb(page);
    await expect(shown(page, "status")).toHaveText("ended", { timeout: 30_000 });
    reportGains(await recording());
    await audio.close();
  });
}

test("Gain: a stall at the join", async ({ page }) => {
  const recording = await recordOutput(page);
  const audio = await openPlayer(page, tracksOf([QUIET, LOUD, QUIET]));
  audio.sendShare("1.flac", 0);
  await play(page);
  await expect(shown(page, "title")).toHaveText("Track 2", { timeout: 15_000 });
  audio.cut();
  audio.restore();
  await expect(shown(page, "status")).toHaveText("ended", { timeout: 30_000 });
  reportGains(await recording());
  await audio.close();
});

interface BookItem {
  readonly id: string;
  readonly media: {
    readonly metadata: { readonly title: string };
    readonly audioFiles: ReadonlyArray<{ readonly ino: string }>;
  };
}

async function askAudiobookshelf(path: string, options?: RequestInit) {
  const reply = await fetch(`${AUDIOBOOKSHELF}${path}`, options);
  if (!reply.ok) throw new Error(`Audiobookshelf answered ${reply.status}.`);
  return reply;
}

async function askForJson<Reply>(path: string, options: RequestInit): Promise<Reply> {
  const reply: unknown = await (await askAudiobookshelf(path, options)).json();
  return reply as Reply;
}

/** The long Book of the Audiobookshelf fixture, which is an MP3 with a variable bitrate. */
async function longBook() {
  const { user } = await askForJson<{ user: { accessToken: string } }>("/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "fixture", password: "soundfold-test" }),
  });
  const options = { headers: { authorization: `Bearer ${user.accessToken}` } };
  const { libraries } = await askForJson<{ libraries: Array<{ id: string; mediaType: string }> }>(
    "/api/libraries",
    options,
  );
  const library = libraries.find(({ mediaType }) => mediaType === "book");
  const { results } = await askForJson<{ results: Array<BookItem> }>(
    `/api/libraries/${library?.id}/items`,
    options,
  );
  const id = results.find(({ media }) => media.metadata.title === "A Long Séjour")?.id;
  const { media } = await askForJson<BookItem>(`/api/items/${id}`, options);
  const file = await askAudiobookshelf(
    `/api/items/${id}/file/${media.audioFiles[0]?.ino}`,
    options,
  );
  return Buffer.from(await file.arrayBuffer());
}

// Each is after the noise that starts every ten seconds.
for (const target of [605, 125, 336, 46]) {
  test(`Seek: to ${target} s in a long MP3 with a variable bitrate`, async ({ page }) => {
    const recording = await recordOutput(page);
    const pressKey = await catchMediaKeys(page);
    const library = {
      albums: [{ id: "album", name: "Book", artist: "Made Up" }],
      songs: [{ id: "book.mpeg", title: "Track 1", albumId: "album", duration: 720, track: 1 }],
    };
    const audio = await startAudioServer({ "book.mpeg": await longBook() }, library);
    await openDevelopmentPage(page, audio.address);
    await expect(page.getByLabel("album")).toHaveValue("album");
    await load(page);
    await pressKey("seekto", target);
    await expect(shown(page, "position")).toHaveText(`${target}.0`);
    await press(page, "play");
    await untilPosition(page, target + 1.7);
    const waves = wavesIn(await recording());
    const start = waves.find(({ peak }) => peak > 0.05)?.at ?? 0;
    const part = waves.filter(({ at }) => at > start + 0.3 && at < start + 1.3);
    const [first, last] = [part.at(0), part.at(-1)];
    if (!first || !last) throw new Error("Nothing was heard.");
    // The tone starts at 220 Hz and rises 0.8 Hz each second.
    const hertz = (part.length - 1) / (last.at - first.at);
    const heardAt = (hertz - 220) / 0.8 - ((first.at + last.at) / 2 - start);
    report(`${milliseconds(heardAt - target)} from the place asked for`);
    await audio.close();
  });
}
