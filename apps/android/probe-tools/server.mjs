// PROTOTYPE. Notes when each request arrives, so the phone's own clock isn't trusted.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
const failed = new Set();
const log = process.argv[2];
createServer((request, response) => {
  const url = new URL(request.url, "http://x");
  const q = Object.fromEntries(url.searchParams);
  const note = (more) =>
    appendFileSync(
      log,
      JSON.stringify({ path: url.pathname, got: Date.now(), ...q, ...more }) + "\n",
    );
  if (url.pathname === "/hang") {
    note({});
    request.on("close", () => {});
    response.on("close", () => note({ path: "/hang-closed" }));
    return;
  }
  const key = `${q.mode}:${q.n}`;
  if (Number(q.n) % 4 === 0 && !failed.has(key)) {
    failed.add(key);
    note({ failed: true });
    response.writeHead(500).end();
    return;
  }
  note({});
  response
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify({ n: Number(q.n), note: "ok", extra: 1 }));
}).listen(8099, "0.0.0.0");
