import { setTimeout as sleep } from "node:timers/promises";

import {
  FIXTURE_SECONDS,
  FIXTURE_SWEEP,
  fixtureBook,
  LONG_SWEEP,
  THREE_HOURS,
  threeHourBook,
} from "@soundfold/web/long-books";
import { startAudioServer } from "@soundfold/web/made-up-audio";
import {
  decibels,
  measureSpeed,
  milliseconds,
  pitchAt,
  seekError,
  soundsIn,
  toneLevels,
} from "@soundfold/web/recorded-sound";
import { rising, RISING_SECONDS, risingFlac } from "@soundfold/web/rising-tone";

import {
  adb,
  change,
  findSound,
  open,
  phone,
  playLocked,
  pressPlay,
  readSession,
  record,
  untilState,
} from "./android-phone.ts";

// Books and Episodes on a connected phone: where a jump lands, how fast they play, how far headset
// buttons skip, and what happens when another app speaks.

/** Gives the phone files of this computer for as long as the work takes. */
async function withFiles(
  files: Readonly<Record<string, Buffer>>,
  work: (address: string) => Promise<void>,
) {
  const server = await startAudioServer(files);
  const port = `tcp:${new URL(server.address).port}`;
  await adb("reverse", port, port);
  try {
    await work(server.address);
  } finally {
    await adb("reverse", "--remove", port);
    await server.close();
  }
}

const press = (key: string) => phone(`cmd media_session dispatch ${key}`);
/** Long enough to compare with the original. */
const LISTEN = 2500;

async function listen() {
  await pressPlay();
  await untilState("PLAYING", 15);
  await sleep(LISTEN);
  await press("pause");
  await untilState("PAUSED", 5);
}

interface Jumps {
  readonly name: string;
  readonly request: Readonly<Record<string, string>>;
  /** How much higher the Book gets in each second, in hertz. */
  readonly sweep: number;
  /** The first one is where it resumes. */
  readonly places: ReadonlyArray<number>;
  /** After this many seconds, the sweep starts over. */
  readonly fileSeconds: number;
}

async function measureJumps({ name, request, sweep, places, fileSeconds }: Jumps) {
  const [resume = 0, ...others] = places;
  await open({ ...request, at: String(resume), paused: "1" });
  await untilState("PAUSED", 30);
  const recording = await record(6 + places.length * 6, async () => {
    await listen();
    for (const place of others) {
      // oxlint-disable-next-line no-await-in-loop -- The phone has one player.
      await change({ seek: String(place) });
      // oxlint-disable-next-line no-await-in-loop -- As above. It must also be quiet between two jumps.
      await sleep(1000);
      // oxlint-disable-next-line no-await-in-loop -- As above.
      await listen();
    }
  });
  const heard = soundsIn(recording, 0.5);
  if (heard.length !== places.length) {
    throw new Error(`${name}: ${places.length} places were played and ${heard.length} heard.`);
  }
  for (const [index, sound] of heard.entries()) {
    const place = places[index] ?? 0;
    const error = seekError(sound, place % fileSeconds, sweep);
    console.log(
      `| ${name} | ${index === 0 ? "Resume" : "Jump"} | ${place} s | ${milliseconds(error)} |`,
    );
  }
}

/** Compares what is heard after a jump with the original. */
export async function measureSeeking() {
  // Making it takes the longest, so the others are measured meanwhile.
  const making = threeHourBook();
  console.log("| Book | How | To | From the reference |");
  console.log("| --- | --- | --- | --- |");
  await measureJumps({
    name: "AAC, original",
    request: { title: "Brass Key" },
    sweep: FIXTURE_SWEEP,
    places: [40, 12, 50],
    fileSeconds: 60,
  });
  await measureJumps({
    name: "ALAC, converted",
    request: { title: "Copper Bell" },
    sweep: FIXTURE_SWEEP,
    places: [150, 250, 20],
    fileSeconds: 300,
  });
  await measureJumps({
    name: "12-minute VBR MP3",
    request: { title: "A Long Séjour" },
    sweep: FIXTURE_SWEEP,
    places: [605, 125, 336, 46],
    fileSeconds: FIXTURE_SECONDS,
  });
  await withFiles({ "short.mpeg": await fixtureBook() }, (address) =>
    measureJumps({
      name: "Two VBR MP3 files",
      request: {
        book: `${address}/short.mpeg|${address}/short.mpeg`,
        duration: `${FIXTURE_SECONDS}|${FIXTURE_SECONDS}`,
      },
      sweep: FIXTURE_SWEEP,
      places: [FIXTURE_SECONDS + 336, 125, FIXTURE_SECONDS + 46],
      fileSeconds: FIXTURE_SECONDS,
    }),
  );
  await withFiles({ "long.mpeg": await making }, (address) =>
    measureJumps({
      name: "Three-hour VBR MP3",
      request: { book: `${address}/long.mpeg`, duration: String(THREE_HOURS) },
      sweep: LONG_SWEEP,
      places: [5405, 10_405, 1505],
      fileSeconds: THREE_HOURS,
    }),
  );
}

/** Plays the album that was loaded, and tells how long it took. */
async function timeMusic(load: () => Promise<void>) {
  const recording = await record(20, async () => {
    await load();
    await untilState("PAUSED", 15);
    await pressPlay();
  });
  const { first, last } = findSound(recording);
  return milliseconds((last - first) / recording.rate);
}

/** Plays a rising tone at each speed, and then music, which must be at normal speed again. */
export async function measureSpeeds(album: string, albumSeconds: number) {
  await withFiles({ "book.flac": risingFlac() }, async (address) => {
    const book = { book: `${address}/book.flac`, duration: String(RISING_SECONDS), at: "10" };
    console.log("| Asked for | Heard | Pitch |");
    console.log("| --- | --- | --- |");
    for (const speed of [0.5, 0.75, 1, 1.5, 2, 3]) {
      // oxlint-disable-next-line no-await-in-loop -- The phone has one player.
      const recording = await record(12, async () => {
        await playLocked({ ...book, speed: String(speed) });
        await sleep(5500);
        await press("pause");
      });
      const heard = measureSpeed(recording, rising, { from: 10, speed });
      console.log(
        `| ${speed}× | ${heard.speed.toFixed(2)}× | ${((heard.pitch - 1) * 100).toFixed(1)}% higher |`,
      );
    }
    const request = { album, paused: "1" };
    await open({ ...book, speed: "2" });
    await untilState("PLAYING", 15);
    const next = await timeMusic(async () => {
      await press("pause");
      await change(request);
      await sleep(2000);
    });
    await open({ ...book, speed: "2" });
    await untilState("PLAYING", 15);
    const restarted = await timeMusic(() => open(request));
    console.log(
      `${albumSeconds} s of music took ${next} after a Book at 2×, and ${restarted} after a restart too`,
    );
  });
}

/** Presses each button with the phone locked, and reads how far the place moved. */
export async function measureSkips() {
  await withFiles({ "book.flac": risingFlac() }, async (address) => {
    const book = { book: `${address}/book.flac`, duration: String(RISING_SECONDS) };
    await playLocked({ ...book, at: "20", back: "7", forward: "11" });
    console.log("| Button | Moved |");
    console.log("| --- | --- |");
    for (const key of ["fast-forward", "rewind", "next", "previous"]) {
      // oxlint-disable-next-line no-await-in-loop -- Each starts where the one before went.
      const before = await readSession();
      const pressedAt = Date.now();
      // oxlint-disable-next-line no-await-in-loop -- As above.
      await press(key);
      // oxlint-disable-next-line no-await-in-loop -- As above.
      await sleep(1000);
      // oxlint-disable-next-line no-await-in-loop -- As above.
      const { seconds } = await readSession();
      const moved = seconds - before.seconds - (Date.now() - pressedAt) / 1000;
      console.log(`| ${key} | ${moved.toFixed(1)} s |`);
    }
  });
}

/** Shows a notification with a sound, which asks others to be quieter just as spoken directions do. */
async function interrupt(request: Readonly<Record<string, string>>) {
  const recording = await record(16, async () => {
    await playLocked(request);
    await sleep(2500);
    await phone(`cmd notification post -t Soundfold measure-${Date.now()} Measuring`);
    await sleep(5000);
    await press("pause");
  });
  const { first, last } = findSound(recording);
  return { ...recording, samples: recording.samples.subarray(first, last) };
}

export async function measureInterruption(album: string, tone: number) {
  // The recording has the notification's own sound too, so this looks for the album's tone.
  const levels = toneLevels(await interrupt({ album }), tone);
  const [normal = 0] = levels.slice(1);
  console.log(`Music, each half second: ${levels.map((one) => decibels(one / normal)).join(", ")}`);
  await withFiles({ "book.flac": risingFlac() }, async (address) => {
    const sound = await interrupt({
      book: `${address}/book.flac`,
      duration: String(RISING_SECONDS),
    });
    const [before, after] = [1, sound.samples.length / sound.rate - 1];
    // The pitch tells the place.
    const [from, to] = [before, after].map(
      (moment) => (pitchAt(sound, moment) - rising.lowest) / rising.rise,
    );
    const paused = after - before - ((to ?? 0) - (from ?? 0));
    console.log(
      `Book: in ${(after - before).toFixed(1)} s, it went on by ${((to ?? 0) - (from ?? 0)).toFixed(1)} s, ` +
        `so it was paused for ${paused.toFixed(1)} s`,
    );
  });
}
