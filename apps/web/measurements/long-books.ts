import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// The long MP3s that both players are measured with. Each is a sweep from 220 Hz.

const AUDIOBOOKSHELF = "http://127.0.0.1:14378";
export const FIXTURE_SECONDS = 720;
/** How much higher it gets in each second, in hertz. */
export const FIXTURE_SWEEP = 0.8;
export const THREE_HOURS = 3 * 60 * 60;
export const LONG_SWEEP = 0.3;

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
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The fixture's server is pinned.
  return reply as Reply;
}

/** The long Book of the Audiobookshelf fixture, which is an MP3 with a variable bitrate. */
export async function fixtureBook() {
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

/** A sweep with different amounts of hard-to-compress noise across the file. */
export async function threeHourBook() {
  const directory = await mkdtemp(join(tmpdir(), "soundfold-book-"));
  const compose = fileURLToPath(
    new URL("../../../tools/source-fixtures/compose.yaml", import.meta.url),
  );
  try {
    await promisify(execFile)("docker", [
      "compose",
      "-f",
      compose,
      "run",
      "--rm",
      "--no-deps",
      "-T",
      "--volume",
      `${directory}:/measure`,
      "--entrypoint",
      "ffmpeg",
      "fixtures",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      String.raw`aevalsrc=0.12*sin(2*PI*(220*t+${LONG_SWEEP / 2}*t*t))+0.10*lt(mod(t\,900)\,150)*lt(mod(t\,10)\,2)*(2*random(0)-1):s=22050:d=${THREE_HOURS}`,
      "-c:a",
      "libmp3lame",
      "-q:a",
      "4",
      "/measure/book.mp3",
    ]);
    return await readFile(join(directory, "book.mp3"));
  } finally {
    await rm(join(directory, "book.mp3"), { force: true });
    await rmdir(directory);
  }
}
