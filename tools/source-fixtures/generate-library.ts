import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { albums, albumTracks, trackCounts } from "./music-fixtures.ts";

const albumSignal = "sine=frequency=997:sample_rate=48000:duration=10";
const albumSplit = 246_000;

function ffmpeg(output: string, args: string[]) {
  execFileSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-nostdin", "-filter_threads", "1", ...args, output],
    { stdio: "inherit" },
  );
}

function audio(
  output: string,
  input: string,
  codec: string,
  tags: Record<string, string>,
  args: string[] = [],
) {
  ffmpeg(output, [
    "-f",
    "lavfi",
    "-i",
    input,
    "-c:a",
    codec,
    ...args,
    ...Object.entries(tags).flatMap(([key, value]) => ["-metadata", `${key}=${value}`]),
  ]);
}

function cover(directory: string, size: string, color: string) {
  ffmpeg(join(directory, "cover.jpg"), [
    "-f",
    "lavfi",
    "-i",
    `color=${color}:s=${size},drawbox=x=24:y=24:w=112:h=112:color=white:t=fill`,
    "-frames:v",
    "1",
    "-threads",
    "1",
  ]);
}

function makeAlbums(root: string) {
  const reference = join(root, "reference");
  mkdirSync(reference);
  audio(join(reference, "gapless.flac"), albumSignal, "flac", {});
  for (const album of albums) {
    const directory = join(root, "music", "Les Étincelles", album.title);
    mkdirSync(directory, { recursive: true });
    cover(directory, "320x320", "teal");
    for (const track of albumTracks) {
      const title = track === 1 ? "The Départ 2" : "The Départ 10";
      const trim = track === 1 ? `end_sample=${albumSplit}` : `start_sample=${albumSplit}`;
      const date = album.year === undefined ? {} : { date: album.year };
      // Navidrome takes this apart into several genres.
      const genre = album.genres === undefined ? {} : { genre: album.genres.join("; ") };
      const gain = album.replayGain
        ? {
            REPLAYGAIN_TRACK_GAIN: track === 1 ? "-6.00 dB" : "+3.00 dB",
            REPLAYGAIN_TRACK_PEAK: "0.125000",
            REPLAYGAIN_ALBUM_GAIN: "-2.00 dB",
            REPLAYGAIN_ALBUM_PEAK: "0.125000",
          }
        : {};
      audio(
        join(directory, `${track} - ${title}.${album.format}`),
        albumSignal,
        album.codec,
        {
          title,
          artist: "Les Étincelles",
          album: album.title,
          track: String(track),
          ...date,
          ...genre,
          ...gain,
        },
        ["-af", `atrim=${trim},asetpts=PTS-STARTPTS`],
      );
    }
  }
}

function byteCount(value: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
}

function vorbisField(value: string) {
  const bytes = Buffer.from(value);
  return Buffer.concat([byteCount(bytes.length), bytes]);
}

function makeLargeMusic(root: string) {
  const template = join(root, "reference", "short.flac");
  audio(template, "anullsrc=r=44100:cl=mono:d=1", "flac", {});
  const flac = readFileSync(template);
  // Reuse STREAMINFO and encoded samples. Replace the other metadata blocks with unique tags.
  const streamInfo = flac.subarray(0, 8 + flac.readUIntBE(5, 3));
  let block = 4;
  let end = 4;
  do {
    block = end;
    end += 4 + flac.readUIntBE(block + 1, 3);
  } while ((flac.readUInt8(block) & 0x80) === 0);
  const frames = flac.subarray(end);

  const extraTracks = trackCounts.large - trackCounts.small;
  for (let index = 0; index < extraTracks; index++) {
    const albumNumber = Math.floor(index / 50) + 1;
    const track = (index % 50) + 1;
    const artist = `Les Résonances ${Math.floor((albumNumber - 1) / 10) + 1}`;
    const album = `The Éditions ${albumNumber}`;
    const title = `The Réplique ${index + 1}`;
    const directory = join(root, "music", artist, album);
    if (track === 1) mkdirSync(directory, { recursive: true });
    const tags = [
      `TITLE=${title}`,
      `ARTIST=${artist}`,
      `ALBUM=${album}`,
      `TRACKNUMBER=${track}`,
      `GENRE=${albumNumber % 2 === 0 ? "Electronic" : "Folk"}`,
    ];
    const comments = Buffer.concat([
      vorbisField("Soundfold"),
      byteCount(tags.length),
      ...tags.map(vorbisField),
    ]);
    const header = Buffer.from([0x84, 0, 0, 0]); // Last block, VORBIS_COMMENT.
    header.writeUIntBE(comments.length, 1, 3);
    writeFileSync(
      join(directory, `${String(track).padStart(2, "0")} - ${title}.flac`),
      Buffer.concat([streamInfo, header, comments, frames]),
    );
  }
}

function makeEbook(directory: string) {
  // A one-page PDF with a conventional cross-reference table.
  const text = "BT /F1 18 Tf 36 108 Td (Soundfold fixture ebook) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 288 180] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const entries = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `xref\n0 6\n0000000000 65535 f \n${entries.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  writeFileSync(join(directory, "The Atlas 10.pdf"), pdf);
}

function makeBooks(root: string) {
  const author = join(root, "books", "Ana Núñez");
  const chapters = join(author, "The Atlas 2");
  const longBook = join(author, "A Long Séjour");
  const ebook = join(author, "The Atlas 10");
  for (const directory of [chapters, longBook, ebook]) {
    mkdirSync(directory, { recursive: true });
    cover(directory, "240x360", "purple");
  }
  for (const track of [1, 2]) {
    audio(
      join(chapters, `0${track} - Chapter ${track}.mp3`),
      `sine=frequency=${200 + 50 * track}:duration=45`,
      "libmp3lame",
      {
        title: `Chapter ${track}`,
        track: String(track),
        album: "The Atlas 2",
        artist: "Ana Núñez",
      },
    );
  }
  // The sweep identifies playback time. Bursts of noise exercise the VBR seek table.
  audio(
    join(longBook, "A Long Séjour.mp3"),
    String.raw`aevalsrc=0.12*sin(2*PI*(220*t+0.4*t*t))+0.10*lt(mod(t\,10)\,2)*(2*random(0)-1):s=22050:d=720`,
    "libmp3lame",
    { title: "A Long Séjour", album: "A Long Séjour", artist: "Ana Núñez" },
    ["-q:a", "4"],
  );
  makeEbook(ebook);
}

/** A second library, with an author who is also in the first one, a series, and two kinds of M4A. */
function makeMoreBooks(root: string) {
  for (const { author, folder, title, narrator } of [
    { author: "Ana Núñez", folder: "The Voyages/Vol 2 - First Light", title: "First Light" },
    { author: "Ana Núñez", folder: "The Voyages/Vol 10 - Night Tide", title: "Night Tide" },
    { author: "Ben Ode", folder: "A Quiet Room", title: "A Quiet Room", narrator: "Cleo Wren" },
  ]) {
    const directory = join(root, "more-books", author, folder);
    mkdirSync(directory, { recursive: true });
    // One has no cover.
    if (title !== "Night Tide") cover(directory, "320x320", "orange");
    audio(join(directory, `${title}.mp3`), "sine=frequency=330:duration=20", "libmp3lame", {
      title,
      album: title,
      artist: author,
      date: "2011",
      ...(narrator === undefined ? {} : { composer: narrator }),
    });
  }
}

/**
 * Audiobookshelf gives both the same type, though most browsers play only the AAC. The sweep goes on
 * through all files and tells the place, also once the server has made one stream of them.
 */
function makeM4aBooks(root: string) {
  for (const { title, extension, codec, seconds, files } of [
    { title: "Brass Key", extension: "m4b", codec: "aac", seconds: 60, files: 1 },
    { title: "Copper Bell", extension: "m4a", codec: "alac", seconds: 150, files: 2 },
  ]) {
    const directory = join(root, "more-books", "Ben Ode", title);
    mkdirSync(directory, { recursive: true });
    cover(directory, "320x320", "gray");
    for (let file = 0; file < files; file++) {
      const at = `(t+${file * seconds})`;
      audio(
        join(directory, `${title}${files > 1 ? ` ${file + 1}` : ""}.${extension}`),
        `aevalsrc=0.12*sin(2*PI*(220*${at}+0.4*${at}*${at})):s=22050:d=${seconds}`,
        codec,
        { title, album: title, artist: "Ben Ode", track: String(file + 1) },
      );
    }
  }
}

/** Shows in two libraries. The date of the other Episode is set each time, so that it stays new. */
function makeShows(root: string) {
  for (const { folder, author, title, episode, date } of [
    { folder: "podcasts", author: "Ana Núñez", title: "The Signal 2", episode: "Épisode 10" },
    {
      folder: "podcasts",
      author: "Ana Núñez",
      title: "The Signal 2",
      episode: "Épisode 2",
      date: "2019-03-12",
    },
    {
      folder: "more-podcasts",
      author: "Ben Ode",
      title: "Low Tide",
      episode: "Slack Water",
      date: "2020-06-01",
    },
  ]) {
    const directory = join(root, folder, title);
    if (!existsSync(directory)) {
      mkdirSync(directory, { recursive: true });
      cover(directory, "320x320", folder === "podcasts" ? "navy" : "olive");
    }
    audio(
      join(directory, `${episode}.mp3`),
      `sine=frequency=${400 + episode.length}:duration=20`,
      "libmp3lame",
      { title: episode, album: title, artist: author, ...(date === undefined ? {} : { date }) },
    );
  }
}

const [size, destination] = process.argv.slice(2);
if ((size !== "small" && size !== "large") || !destination || process.argv.length !== 4) {
  throw new Error("Usage: node generate-library.ts <small|large> <new output directory>");
}
const output = resolve(destination);
if (existsSync(output)) throw new Error(`Fixture output already exists: ${output}`);
mkdirSync(dirname(output), { recursive: true });
const staging = mkdtempSync(join(dirname(output), ".source-fixtures-"));
try {
  makeAlbums(staging);
  makeBooks(staging);
  makeMoreBooks(staging);
  makeM4aBooks(staging);
  makeShows(staging);
  if (size === "large") makeLargeMusic(staging);
  renameSync(staging, output);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
console.log(`Generated the ${size} fixture library at ${output}`);
