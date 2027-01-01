import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

// Serves made-up files as slowly as asked, and writes down what it was asked for.
// docs/measuring.md#downloads-in-the-background

export const DOWNLOAD_PORT = 14380;

/** Each file is different, so that a mixed-up one shows. */
function contentOf(name: string, begin: number, end: number) {
  const seed = createHash("md5").update(name).digest();
  const content = Buffer.alloc(end - begin);
  for (let place = begin; place < end; place++) {
    content[place - begin] = (seed[place % 16] ?? 0) ^ (place >> 4) ^ (place >> 12);
  }
  return content;
}

const PART = 64 * 1024;

function md5Of(name: string, bytes: number) {
  const hash = createHash("md5");
  for (let place = 0; place < bytes; place += PART) {
    hash.update(contentOf(name, place, Math.min(place + PART, bytes)));
  }
  return hash.digest("hex");
}

const say = (text: string) => console.log(`${new Date().toISOString()} ${text}`);

/** Sends the file from where the request asks, and at most up to `end`. */
async function sendFile(
  request: IncomingMessage,
  reply: ServerResponse,
  name: string,
  { bytes, seconds, end }: { bytes: number; seconds: number; end: number },
) {
  const version = `"${md5Of(name, 0)}-${name}-${String(bytes)}"`;
  const asked = Number(/^bytes=(\d+)-$/u.exec(request.headers.range ?? "")?.[1] ?? 0);
  const begin = request.headers["if-range"] === version ? asked : 0;
  reply.writeHead(begin > 0 ? 206 : 200, {
    "Content-Type": "audio/flac",
    "Content-Length": bytes - begin,
    ETag: version,
    ...(begin > 0 && { "Content-Range": `bytes ${begin}-${bytes - 1}/${bytes}` }),
  });
  const started = performance.now();
  // A slow file comes in small parts, so that the connection is never silent.
  const part = seconds > 0 ? Math.max(1, Math.min(PART, Math.ceil(bytes / seconds))) : PART;
  let place = begin;
  while (place < end && !reply.destroyed) {
    const next = Math.min(place + part, end);
    const isWritable = reply.write(contentOf(name, place, next));
    place = next;
    const due = started + ((place - begin) / bytes) * seconds * 1000;
    // oxlint-disable-next-line no-await-in-loop -- It sends one part after the other.
    await sleep(Math.max(isWritable ? 0 : 5, due - performance.now()));
  }
  // Everything that was written still arrives before the connection ends.
  if (end < bytes) request.socket.end();
  else reply.end();
  return { begin, place };
}

export function startDownloadServer(port: number): Promise<Server> {
  const beginnings = new Map<string, number[]>();
  const server = createServer((request, reply) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const [, kind, name = ""] = url.pathname.split("/");
    const bytes = Number(url.searchParams.get("bytes"));
    const seconds = Number(url.searchParams.get("seconds"));
    if (kind === "file") {
      void sendFile(request, reply, name, { bytes, seconds, end: bytes }).then(({ begin, place }) =>
        say(`${name}: sent ${begin} to ${place} of ${bytes}`),
      );
    } else if (kind === "lost-partway") {
      const before = beginnings.get(name) ?? [];
      beginnings.set(name, before);
      const end = before.length === 0 ? Math.floor(bytes / 2) : bytes;
      before.push(Number(/\d+/u.exec(request.headers.range ?? "")?.[0] ?? 0));
      void sendFile(request, reply, name, { bytes, seconds: 0, end });
    } else if (kind === "empty") {
      reply.writeHead(200, { "Content-Type": "audio/mpeg" }).end();
    } else if (kind === "beginnings") {
      reply.end(beginnings.get(name)?.join(","));
    } else if (kind === "log") {
      let lines = "";
      request.on("data", (part: Buffer) => (lines += part.toString()));
      request.on("end", () => {
        for (const line of lines.split("\n")) {
          const [, key, size, md5] = /finished (\S+) (\d+) (\S*)$/u.exec(line) ?? [];
          const verdict =
            key && (md5 === md5Of(key, Number(size)) ? ", the same as sent" : ", DAMAGED");
          say(`app: ${line}${verdict ?? ""}`);
        }
        reply.end();
      });
    } else {
      reply.writeHead(404).end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => resolve(server));
  });
}

const [action, port] = process.argv.slice(2);
if (action === "serve") {
  await startDownloadServer(Number(port ?? DOWNLOAD_PORT));
  say(`Serving on port ${port ?? DOWNLOAD_PORT}.`);
}
