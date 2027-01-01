import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";

import { type Library, madeUpCover, navidromeReply } from "./made-up-library.ts";

const RATE = 16_000;
const BLOCK = 4096;

/** A tone with its loudest sample at half of what fits. */
function tone(hertz: number, seconds: number, rate = RATE) {
  return Int16Array.from({ length: Math.round(seconds * rate) }, (_, index) =>
    Math.round(16_384 * Math.sin((2 * Math.PI * hertz * index) / rate)),
  );
}

function crc(bytes: Uint8Array, polynomial: number, bits: 8 | 16) {
  const top = 1 << (bits - 1);
  const mask = (1 << bits) - 1;
  let value = 0;
  for (const byte of bytes) {
    value ^= byte << (bits - 8);
    for (let bit = 0; bit < 8; bit++)
      value = ((value << 1) ^ (value & top ? polynomial : 0)) & mask;
  }
  return value;
}

/** Sound that needs no encoder, because FLAC can also hold samples as they are. */
export function flacOf(samples: Int16Array, rate = RATE): Buffer {
  const info = Buffer.alloc(34);
  info.writeUInt16BE(BLOCK, 0);
  info.writeUInt16BE(BLOCK, 2);
  // One channel of 16 bits.
  info.writeUInt32BE(((rate << 12) | (15 << 4)) >>> 0, 10);
  info.writeUInt32BE(samples.length, 14);
  const parts = [Buffer.from("fLaC"), Buffer.from([0x80, 0, 0, info.length]), info];
  for (let start = 0; start < samples.length; start += BLOCK) {
    const block = samples.subarray(start, start + BLOCK);
    const number = start / BLOCK;
    const isWhole = block.length === BLOCK;
    const header = [
      0xff,
      0xf8,
      // The code for blocks of 4,096, or that the size comes later.
      isWhole ? 0xc0 : 0x70,
      0x08,
      ...(number < 0x80 ? [number] : [0xc0 | (number >> 6), 0x80 | (number & 63)]),
      ...(isWhole ? [] : [(block.length - 1) >> 8, (block.length - 1) & 255]),
    ];
    const frame = Buffer.alloc(header.length + 2 + block.length * 2);
    frame.set([...header, crc(Uint8Array.from(header), 0x07, 8), 0x02]);
    block.forEach((sample, index) => frame.writeInt16BE(sample, header.length + 2 + index * 2));
    const check = Buffer.alloc(2);
    check.writeUInt16BE(crc(frame, 0x8005, 16));
    parts.push(frame, check);
  }
  return Buffer.concat(parts);
}

export const madeUpFlac = (hertz: number, seconds: number, rate = RATE) =>
  flacOf(tone(hertz, seconds, rate), rate);

export function madeUpWav(hertz: number, seconds: number): Buffer {
  const samples = tone(hertz, seconds);
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + samples.length * 2, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.length * 2, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

/**
 * A server whose connection a test can cut, which a routed request can't do halfway. With a library, it
 * also answers as Navidrome does.
 */
export async function startAudioServer(
  files: Readonly<Record<string, Buffer>>,
  library: Library = { albums: [], songs: [] },
) {
  const shares = new Map<string, number>();
  const open = new Set<ServerResponse>();
  const requests: Array<string> = [];
  let isDown = false;
  let isRejecting = false;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://audio");
    const isNavidrome = url.pathname.startsWith("/rest/");
    const name = isNavidrome ? url.searchParams.get("id") : url.pathname.slice(1);
    if (isDown) {
      request.socket.destroy();
      return;
    }
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type,range",
    };
    if (request.method === "OPTIONS") {
      response.writeHead(204, cors).end();
      return;
    }
    const file = name === null ? undefined : files[name];
    // Navidrome answers a request for audio in the same way when the file is gone.
    if (isNavidrome && (isRejecting || (url.pathname === "/rest/stream" && !file))) {
      const reply = {
        status: "failed",
        type: "navidrome",
        serverVersion: "0.66.0",
        error: { code: isRejecting ? 44 : 0, message: "Made up" },
      };
      response.writeHead(200, { ...cors, "content-type": "application/json" });
      response.end(JSON.stringify({ "subsonic-response": reply }));
      return;
    }
    if (isNavidrome && url.pathname !== "/rest/stream") {
      const isCover = url.pathname === "/rest/getCoverArt";
      response.writeHead(200, {
        ...cors,
        "content-type": isCover ? "image/bmp" : "application/json",
      });
      void text(request).then((body) =>
        response.end(
          isCover ? madeUpCover(name) : JSON.stringify(navidromeReply(url, body, library)),
        ),
      );
      return;
    }
    if (name === null || !file) {
      response.writeHead(404, cors).end();
      return;
    }
    requests.push(name);
    const asked = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.range ?? "");
    const start = Number(asked?.[1] ?? 0);
    const end = asked?.[2] ? Number(asked[2]) + 1 : file.length;
    response.writeHead(asked ? 206 : 200, {
      ...cors,
      "accept-ranges": "bytes",
      "content-type": `audio/${name.split(".").at(-1)}`,
      "content-length": end - start,
      ...(asked && { "content-range": `bytes ${start}-${end - 1}/${file.length}` }),
    });
    open.add(response);
    response.on("close", () => open.delete(response));
    const last = Math.min(end, Math.floor(file.length * (shares.get(name) ?? 1)));
    if (last === end) response.end(file.subarray(start, end));
    else response.write(file.subarray(start, Math.max(start, last)));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- A server on a port always has one.
  const { port } = server.address() as AddressInfo;
  return {
    address: `http://127.0.0.1:${port}`,
    /** The files that were asked for, in order. */
    requests,
    /** Sends only this much of a file, and then nothing. */
    sendShare: (name: string, share: number) => void shares.set(name, share),
    cut: () => {
      isDown = true;
      for (const response of open) response.destroy();
    },
    restore: () => {
      isDown = false;
      shares.clear();
    },
    /** Navidrome refuses the key from now on. */
    rejectSignIn: () => {
      isRejecting = true;
    },
    acceptSignIn: () => {
      isRejecting = false;
    },
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

export type AudioServer = Awaited<ReturnType<typeof startAudioServer>>;
