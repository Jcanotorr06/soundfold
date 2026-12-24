import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [recording, start = '0', ...books] = process.argv.slice(2);
if (!recording || !Number.isFinite(Number(start)) || Number(start) < 0) {
  console.error('Usage: node prepare.mjs continuous-recording.wav start-seconds [book1.mp3 ...]');
  process.exit(1);
}

const out = fileURLToPath(new URL('./fixtures/', import.meta.url));
mkdirSync(out, { recursive: true });
const output = name => resolve(out, name);
const ffmpeg = (...args) => execFileSync(process.env.FFMPEG_BIN || 'ffmpeg',
  ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const probe = (file, ...args) => JSON.parse(execFileSync(process.env.FFPROBE_BIN || 'ffprobe',
  ['-v', 'error', '-of', 'json', ...args, file], { encoding: 'utf8' }));

const seconds = 12;
const master = output('reference.flac');
ffmpeg('-ss', start, '-i', recording, '-t', String(3 * seconds), '-vn',
  '-ac', '2', '-ar', '96000', '-af', 'volume=0.45', '-c:a', 'flac',
  '-sample_fmt', 's32', '-bits_per_raw_sample', '24', master);
const duration = Number(probe(master, '-show_format').format.duration);
if (duration < 3 * seconds) throw new Error('Choose a starting point with at least 36 seconds remaining.');

const formats = {
  flac: { extension: 'flac', codec: 'flac', samples: 's16', rate: '48000', types: ['audio/mp4; codecs="flac"', 'audio/mp4; codecs="fLaC"'] },
  'flac-96': { extension: 'flac', codec: 'flac', samples: 's32', rate: '96000', types: ['audio/mp4; codecs="flac"', 'audio/mp4; codecs="fLaC"'] },
  mp3: { extension: 'mp3', codec: 'libmp3lame', samples: 's16p', rate: '48000', types: ['audio/mp4; codecs="mp4a.6B"', 'audio/mpeg'] },
};

for (const [name, format] of Object.entries(formats)) {
  format.tracks = [];
  for (let index = 0; index < 3; index += 1) {
    const base = name + '-' + (index + 1);
    const direct = base + '.' + format.extension;
    const fragmented = base + '.mp4';
    // Each encoder receives a contiguous slice with no fade or added silence.
    ffmpeg('-i', master, '-af', 'atrim=start=' + (index * seconds) + ':duration=' + seconds,
      '-ar', format.rate, '-sample_fmt', format.samples, '-c:a', format.codec,
      ...(name === 'flac-96' ? ['-bits_per_raw_sample', '24'] : []),
      ...(name === 'mp3' ? ['-q:a', '2'] : []), output(direct));
    ffmpeg('-i', output(direct), '-c:a', 'copy', '-strict', 'experimental', '-use_editlist', '0',
      '-movflags', '+empty_moov+default_base_moof+frag_keyframe', '-frag_duration', '1000000',
      output(fragmented));
    const delay = name === 'mp3'
      ? (probe(output(direct), '-show_packets', '-read_intervals', '%+#1').packets[0]
        .side_data_list?.find(data => data.side_data_type === 'Skip Samples')?.skip_samples ?? 0)
      : 0;
    format.tracks.push({ direct, fragmented, seconds, delay: delay / Number(format.rate) });
  }
}

let book;
if (books.length) {
  const bookParts = books.map((path, index) => {
    const normalized = output('book-source-' + index + '.wav');
    ffmpeg('-i', path, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', normalized);
    return normalized;
  });
  const chapters = [];
  let offset = 0;
  for (const file of bookParts) {
    chapters.push(offset);
    offset += Number(probe(file, '-show_format').format.duration);
  }
  const list = output('book-inputs.txt');
  writeFileSync(list, bookParts.map(file => "file '" + file.replaceAll("'", "'\\''") + "'").join('\n'));
  ffmpeg('-f', 'concat', '-safe', '0', '-i', list, '-c:a', 'libmp3lame', '-q:a', '4', output('book.mp3'));
  const points = [...new Set([
    Math.min(25, offset / 4), Math.min(90, offset / 2),
    ...chapters.slice(1), Math.max(0, offset - 10),
  ])].sort((a, b) => a - b);
  const cues = points.map((time, index) => {
    const reference = 'book-cue-' + (index + 1) + '.wav';
    const start = Math.max(0, time - 10);
    // Decode from the beginning so the comparison is independent of browser seeking.
    ffmpeg('-i', output('book.mp3'), '-af', 'atrim=start=' + start + ':duration=22',
      '-c:a', 'pcm_s16le', output(reference));
    return { time, reference, start };
  });
  book = { file: 'book.mp3', cues };
}

writeFileSync(output('manifest.json'), JSON.stringify({ formats, book }, null, 2));
console.log('Prepared three contiguous Tracks in FLAC, 24-bit FLAC at 96 kHz, and MP3' +
  (book ? ', plus a variable-bitrate MP3 Book.' : '.'));
