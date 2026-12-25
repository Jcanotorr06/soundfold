import { createHash, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { connectSource } from "./sources.ts";

const navidrome = "http://127.0.0.1:14533";
const audiobookshelf = "http://127.0.0.1:14378";
const name = "soundfold-test";
const accountsFile = new URL("./test-accounts.local.json", import.meta.url);

async function waitForServer(address) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(address, { signal: AbortSignal.timeout(1_000) }).catch(() => null);
    if (response?.ok) {
      await response.body?.cancel();
      return;
    }
    await delay(500);
  }
  throw new Error(`Test server did not start at ${address}`);
}

async function post(url, headers, body) {
  const response = await fetch(url, {
    method: "POST", redirect: "error", headers, body, signal: AbortSignal.timeout(8_000),
  });
  return { status: response.status, body: await response.json().catch(() => undefined) };
}

function json(url, body, extraHeaders = {}) {
  return post(url, { "Content-Type": "application/json", ...extraHeaders }, JSON.stringify(body));
}

async function createAccounts() {
  const nav = { username: name, password: randomBytes(12).toString("hex") };
  const abs = { username: name, password: randomBytes(12).toString("hex") };
  const key = `nds_${randomBytes(11).toString("hex")}`;

  await Promise.all([waitForServer(`${navidrome}/ping`), waitForServer(`${audiobookshelf}/`)]);

  const initialNav = await json(`${navidrome}/auth/createAdmin`, nav);
  if (initialNav.status !== 200 || typeof initialNav.body?.token !== "string") {
    throw new Error(`Navidrome test account setup returned HTTP ${initialNav.status}`);
  }

  const player = await json(
    `${navidrome}/api/player`,
    { name: "Soundfold test TV", apiKey: key },
    { "X-ND-Authorization": `Bearer ${initialNav.body.token}` },
  );
  if (player.status !== 201 && player.status !== 200) {
    throw new Error(`Navidrome test API key setup returned HTTP ${player.status}`);
  }

  const initialAbs = await json(`${audiobookshelf}/init`, { newRoot: abs });
  if (initialAbs.status !== 200) {
    throw new Error(`Audiobookshelf test account setup returned HTTP ${initialAbs.status}`);
  }
  return { navidrome: { ...nav, key }, audiobookshelf: abs };
}

async function navidromePasswordProof(password) {
  const salt = randomBytes(16).toString("hex");
  const token = createHash("md5").update(password + salt).digest("hex");
  return { token, salt };
}

try {
  const accounts = await createAccounts();
  const cases = [
    [{ method: "navidrome-key", key: accounts.navidrome.key }, "connected"],
    [{ method: "navidrome-password", ...accounts.navidrome }, "connected"],
    [{ method: "audiobookshelf-password", ...accounts.audiobookshelf }, "connected"],
    [{ method: "audiobookshelf-password", username: name, password: randomBytes(12).toString("hex") }, "rejected"],
  ];
  for (const [signIn, expected] of cases) {
    const result = await connectSource(signIn, post, navidromePasswordProof);
    if (result !== expected) throw new Error(`${signIn.method} returned ${result}, expected ${expected}`);
    console.log(`${signIn.method} ${result}`);
  }
  await writeFile(accountsFile, `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600 });
  console.log("Disposable sign-in details are in test-accounts.local.json");
} catch (error) {
  // Setup errors above contain only fixed text and HTTP status codes.
  const message = error instanceof Error && !error.cause ? error.message : "Couldn’t set up the disposable test Sources.";
  console.error(message);
  process.exitCode = 1;
}
