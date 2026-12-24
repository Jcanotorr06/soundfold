// PROTOTYPE. Near-silent test tones (-48 dBFS). The Book's pitch rises 5 Hz every minute,
// so the pitch heard after a seek says which minute it really landed in.
import { execFile } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
const out = new URL('../fixtures/', import.meta.url);
mkdirSync(out, { recursive: true });
process.chdir((await import('node:url')).fileURLToPath(out));
const exec = promisify(execFile);
const run = (...a) => exec(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const tone = (hz, seconds) => ['-f', 'lavfi', '-i', `aevalsrc=0.004*sin(2*PI*${hz}*t):s=48000:d=${seconds}`, '-ac', '2'];

await Promise.all([['electron', '0x0b7285'], ['tauri', '0xd9480f']].map(([name, colour]) =>
  run('-f', 'lavfi', '-i', `color=${colour}:s=1024x1024`, '-vf', 'drawbox=300:300:424:424:white:fill,format=rgba', '-frames:v', '1', `icon-${name}.png`)));
if (process.argv[2] === 'icons') process.exit();
const bookOnly = process.argv[2] === 'book';

if (!bookOnly) await Promise.all([
  run(...tone(400, 180), '-c:a', 'libmp3lame', '-b:a', '256k', 'track.mp3'),
  run(...tone(500, 180), '-c:a', 'flac', '-sample_fmt', 's16', 'track.flac'),
  run(...tone(600, 180), '-c:a', 'libopus', '-b:a', '128k', 'track.opus'),
  run('-f', 'lavfi', '-i', 'gradients=s=512x512:c0=0x7048e8:c1=0xf08c00:n=2', '-frames:v', '1', 'cover.png'),
]);

// Ten hours, encoded an hour at a time (six at once) and joined without re-encoding.
const hours = 10, chapterMinutes = 15;
const queue = Array.from({ length: hours }, (_, h) => h);
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let h; (h = queue.shift()) !== undefined;)
    await run('-f', 'lavfi', '-i', `aevalsrc=0.004*sin(2*PI*(200+5*(${h * 60}+floor(t/60)))*t):s=22050:d=3600`, '-c:a', 'aac', '-b:a', '48k', `part-${h}.m4a`);
}));
const chapters = Array.from({ length: hours * 60 / chapterMinutes }, (_, i) => ({
  title: `Chapter ${i + 1}`, start: i * chapterMinutes * 60, end: (i + 1) * chapterMinutes * 60 }));
writeFileSync('chapters.json', JSON.stringify(chapters));
writeFileSync('chapters.txt', ';FFMETADATA1\n' + chapters.map(c =>
  `[CHAPTER]\nTIMEBASE=1/1\nSTART=${c.start}\nEND=${c.end}\ntitle=${c.title}\n`).join(''));
writeFileSync('parts.txt', chapters.length && Array.from({ length: hours }, (_, h) => `file part-${h}.m4a\n`).join(''));
// No +faststart: the index stays at the end of the file, the harder case for streaming.
await run('-f', 'concat', '-i', 'parts.txt', '-i', 'chapters.txt', '-map_metadata', '1', '-map_chapters', '1', '-map', '0:a', '-c', 'copy', '-f', 'ipod', 'book.m4b');
for (let h = 0; h < hours; h++) rmSync(`part-${h}.m4a`);
