import { createReadStream, statSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { Transform, pipeline } from "node:stream";

const [directory] = process.argv.slice(2);
if (directory === undefined)
  throw new Error("Pass the Android playback prototype's generated media directory.");

// The Book fixture is a minute of uncompressed stereo PCM, long enough to exhaust
// the player's buffer while this server is withholding audio.
const retryFile = join(directory, "book-1.wav");
statSync(retryFile);
const types = new Map([
  ["flac", "audio/flac"],
  ["mp3", "audio/mpeg"],
  ["opus", "audio/ogg"],
  ["m4a", "audio/mp4"],
]);
const transfers = new Set<ServerResponse>();
let offline = false;
let newerPlace = false;

createServer((request, response) => {
  const route = request.url ?? "";
  if (request.method === "POST") {
    switch (route) {
      case "/offline":
        offline = true;
        for (const transfer of transfers) transfer.destroy();
        break;
      case "/online":
        offline = false;
        break;
      case "/newer-place":
        newerPlace = true;
        break;
      default:
        response.writeHead(404).end();
        return;
    }
    console.log(Date.now(), route);
    response.writeHead(204).end();
    return;
  }

  if (route === "/place") {
    if (!newerPlace) {
      response.writeHead(204).end();
      return;
    }
    newerPlace = false;
    console.log(Date.now(), "Returned a newer Book Place at 35 seconds");
    response.end("35");
    return;
  }

  const interrupted = route === "/retry.wav";
  const match = /^\/(gap-[1-3]\.(flac|mp3|opus|m4a))$/u.exec(route);
  const file = interrupted ? retryFile : match?.[1] && join(directory, match[1]);
  if (!file) {
    response.writeHead(404).end();
    return;
  }
  if (interrupted && offline) {
    console.log(Date.now(), 503, route, request.headers.range ?? "");
    response.writeHead(503).end();
    return;
  }
  const size = statSync(file).size;
  const range = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.range ?? "");
  const start = Number(range?.[1] ?? 0);
  const end = range?.[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) {
    response.writeHead(416, { "content-range": `bytes */${size}` }).end();
    return;
  }
  const status = range ? 206 : 200;
  response.writeHead(status, {
    "accept-ranges": "bytes",
    "content-type": interrupted
      ? "audio/wav"
      : (types.get(match?.[2] ?? "") ?? "application/octet-stream"),
    "content-length": end - start + 1,
    ...(range ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
  });
  console.log(Date.now(), status, route, request.headers.range ?? "");
  const stream = createReadStream(file, { start, end, highWaterMark: 44_100 });
  if (!interrupted) {
    pipeline(stream, response, () => {});
    return;
  }
  transfers.add(response);
  response.on("close", () => transfers.delete(response));
  // Deliver a little faster than real time so a cutoff can drain the buffer.
  const paced = new Transform({
    transform(chunk: Buffer, _encoding, forward) {
      setTimeout(() => forward(null, chunk), 200);
    },
  });
  pipeline(stream, paced, response, () => {});
}).listen(8100, "127.0.0.1", () => console.log("Android playback fixtures on port 8100"));
