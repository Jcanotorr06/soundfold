import { createServer as createHttpServer } from "node:http";
import { connect, createServer, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

import {
  decibels,
  longestQuietInside,
  measureJoin,
  milliseconds,
} from "@soundfold/web/recorded-sound";

import {
  adb,
  APP,
  findSound,
  open,
  phone,
  playLocked,
  press,
  readSession,
  record,
  requireUnlocked,
  takeButtons,
  untilState,
} from "./android-phone.ts";
import {
  measureInterruption,
  measureSeeking,
  measureSkips,
  measureSpeeds,
} from "./measure-android-spoken.ts";

// Measures the Android player on a connected phone, and prints tables to paste into the PR.
// docs/measuring.md#android-player

const NAVIDROME = 14533;
/** Where the app asks for a made-up newer Place. */
const PLACE = 8100;

/** Each is one tone of ten seconds, cut into two Tracks. */
const ALBUMS = {
  FLAC: "The Échoes 2",
  MP3: "The Échoes 10",
  Opus: "La Brújula 2",
  AAC: "La Brújula 10",
  "ALAC, converted": "A Méridian",
};
const TONE = 997;
const ALBUM_SECONDS = 10;
const JOIN_SECONDS = 246_000 / 48_000;

/** Plays every album in one list, so that a recording has all the joins. */
async function measureJoins() {
  const names = Object.keys(ALBUMS);
  const total = names.length * ALBUM_SECONDS;
  await requireUnlocked();
  // Once the phone is locked, the next list may not load, so that round comes last.
  for (const [gain, isLocked] of [
    ["track", false],
    ["album", true],
  ] as const) {
    const request = { album: Object.values(ALBUMS).join("|"), gain };
    // oxlint-disable-next-line no-await-in-loop -- The phone has one player.
    const recording = await record(total + 12, () =>
      isLocked ? playLocked(request) : open(request),
    );
    const { rate } = recording;
    const { first, last } = findSound(recording);
    console.log(
      `\nWith the ${gain}'s gain, ${isLocked ? "locked" : "unlocked"}: ${milliseconds((last - first) / rate)} long instead of ` +
        `${total} s, at most ${milliseconds(longestQuietInside(recording))} quiet anywhere\n`,
    );
    console.log("| Join | Quiet | Shift in the wave | Change in level |");
    console.log("| --- | --- | --- | --- |");
    for (const [place, name] of names.entries()) {
      const joinSeconds = first / rate + place * ALBUM_SECONDS + JOIN_SECONDS;
      const join = measureJoin(recording, { hertz: TONE, joinSeconds });
      const level = decibels(join.levelAfter / join.levelBefore);
      console.log(
        `| ${name} | ${milliseconds(join.quietSeconds)} | ${join.slipSamples.toFixed(2)} samples | ${level} |`,
      );
    }
  }
}

/**
 * Stands between the phone and Navidrome, sends sound no faster than it plays, and can be cut. Then it
 * either refuses every request at once, or takes them and stays silent.
 */
async function startConnection(isSilent: boolean) {
  const sockets = new Set<Socket>();
  let isCut = false;
  const server = createServer((socket) => {
    if (isCut && !isSilent) return void socket.destroy();
    if (isCut) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => sockets.delete(socket));
      return undefined;
    }
    const upstream = connect(NAVIDROME, "127.0.0.1");
    for (const end of [socket, upstream]) {
      sockets.add(end);
      end.on("error", () => {});
      end.on("close", () => {
        sockets.delete(end);
        socket.destroy();
        upstream.destroy();
      });
    }
    let isSound = false;
    socket.on("data", (chunk) => {
      isSound = chunk.toString("latin1").includes("/rest/stream");
      upstream.write(chunk);
    });
    upstream.on("data", (chunk) => {
      if (isCut) return;
      socket.write(chunk);
      if (!isSound) return;
      upstream.pause();
      setTimeout(() => upstream.resume(), (chunk.length / PACE) * 1000);
    });
  });
  server.listen(0, "127.0.0.1");
  await new Promise((done) => server.on("listening", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port to listen on.");
  await adb("reverse", `tcp:${NAVIDROME}`, `tcp:${address.port}`);
  return {
    cut: () => {
      isCut = true;
      if (!isSilent) for (const socket of sockets) socket.destroy();
    },
    restore: () => {
      isCut = false;
      // Those that were left waiting would never get an answer.
      for (const socket of sockets) socket.destroy();
    },
    close: async () => {
      await adb("reverse", `tcp:${NAVIDROME}`, `tcp:${NAVIDROME}`);
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
}
/** Bytes in a second. It is a little more than the FLAC album needs, so that a cut is soon heard. */
const PACE = 25_000;

/** Prints what the lock screen shows each time it changes. */
async function watch(seconds: number, isDone: (state: string) => boolean) {
  const start = Date.now();
  let shown = "";
  while (Date.now() - start < seconds * 1000) {
    // oxlint-disable-next-line no-await-in-loop -- It looks again until the time is over.
    const { state, words } = await readSession();
    const line = `${state}, ${words}`;
    if (line !== shown) console.log(`${((Date.now() - start) / 1000).toFixed(1)} s: ${line}`);
    shown = line;
    if (isDone(state)) return;
    // oxlint-disable-next-line no-await-in-loop -- As above.
    await sleep(250);
  }
}

/** Cuts the connection for a while, during playback or before the first sound. */
async function measureCut(seconds: number, isBeforeStart: boolean, isSilent: boolean) {
  const connection = await startConnection(isSilent);
  try {
    if (isBeforeStart) connection.cut();
    if (isBeforeStart) {
      await open({ album: ALBUMS.FLAC });
    } else {
      await playLocked({ album: ALBUMS.FLAC });
      connection.cut();
    }
    console.log(`Cut for ${seconds} seconds`);
    await watch(seconds, () => false);
    connection.restore();
    console.log("Restored");
    await watch(8, () => false);
    if ((await readSession()).state === "PLAYING") return;
    console.log("Play, as a headset sends it");
    await press("play");
    await watch(15, (state) => state === "PLAYING");
  } finally {
    await connection.close();
  }
}

/** Presses Play on a headset after Android has closed the app. */
async function measureColdStart() {
  const place = { album: ALBUMS.FLAC, index: 1, positionSeconds: 1 };
  const answerAfter = 700;
  let pressedAt = 0;
  const since = () => `${((Date.now() - pressedAt) / 1000).toFixed(2)} s`;
  const server = createHttpServer((_, response) => {
    console.log(`${since()}: the app asks for a newer Place`);
    setTimeout(() => {
      console.log(`${since()}: it gets one, in the second Track`);
      response.end(JSON.stringify(place));
    }, answerAfter);
  });
  server.listen(PLACE, "127.0.0.1");
  await adb("reverse", `tcp:${PLACE}`, `tcp:${PLACE}`);
  try {
    // Something else to go back to, if the app wrongly starts there.
    await open({ album: ALBUMS.MP3, at: "2", paused: "1" });
    await untilState("PAUSED", 15);
    await phone(`input keyevent KEYCODE_HOME; cmd activity stop-app ${APP}`);
    if ((await phone(`pidof ${APP} || true`)).trim() !== "") throw new Error("It still runs.");
    const recording = await record(20, async () => {
      pressedAt = Date.now();
      await press("play");
      await untilState("PLAYING", 15);
      console.log(`${since()}: it plays ${(await readSession()).words}`);
    });
    const { first, last } = findSound(recording);
    const left = ALBUM_SECONDS - JOIN_SECONDS - place.positionSeconds;
    console.log(
      `All that was heard: ${milliseconds((last - first) / recording.rate)}. ` +
        `From the newer Place to the end is ${milliseconds(left)}.`,
    );
  } finally {
    server.close();
    await adb("reverse", "--remove", `tcp:${PLACE}`);
  }
}

const [what, seconds, silent] = process.argv.slice(2);
await takeButtons({ album: ALBUMS.FLAC });
switch (what) {
  case "joins":
    await measureJoins();
    break;
  case "cut":
    await measureCut(Number(seconds ?? 60), false, silent === "silent");
    break;
  case "cut-before-start":
    await measureCut(Number(seconds ?? 20), true, silent === "silent");
    break;
  case "cold-start":
    await measureColdStart();
    break;
  case "seeking":
    await measureSeeking(seconds === "downloaded");
    break;
  case "speeds":
    await measureSpeeds(ALBUMS.FLAC);
    break;
  case "skips":
    await measureSkips();
    break;
  case "interruption":
    await measureInterruption(ALBUMS.FLAC, TONE);
    break;
  case undefined:
  default:
    throw new Error(
      "Pass joins, cut [seconds] [silent], cut-before-start [seconds] [silent], cold-start, " +
        "seeking [downloaded], speeds, skips or interruption.",
    );
}
