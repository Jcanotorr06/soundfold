// PROTOTYPE. Generates test audio, so no real library is ever needed.
//
// "Gapless album": one continuous 441 Hz sine cut into Tracks at arbitrary samples. If playback is
// gapless, the recorded output is one unbroken sine; any gap or overlap shows as a phase jump.
// "Book": 4 files, each a different tone, so the part being heard is known from its pitch.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import ffmpeg from 'ffmpeg-static'
const RATE = 44100, OUT = 'media'
mkdirSync(OUT, { recursive: true })
function wav(path, frames, sample) {
  const b = Buffer.alloc(44 + frames * 4)
  b.write('RIFF', 0); b.writeUInt32LE(36 + frames * 4, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22)
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(frames * 4, 40)
  for (let i = 0; i < frames; i++) {
    const v = Math.round(sample(i) * 32767)
    b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4)
  }
  writeFileSync(path, b)
}
const enc = (src, name, args) =>
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', src, ...args, `${OUT}/${name}`])
// Odd lengths on purpose: not a multiple of any codec's frame size.
const lengths = [RATE * 4 + 317, RATE * 4 + 1009, RATE * 4 + 53]
let start = 0
lengths.forEach((n, t) => {
  const s = start
  const f = `${OUT}/gap-${t + 1}.wav`
  wav(f, n, i => 0.25 * Math.sin((2 * Math.PI * 441 * (s + i)) / RATE))
  enc(f, `gap-${t + 1}.flac`, [])
  enc(f, `gap-${t + 1}.mp3`, ['-c:a', 'libmp3lame', '-b:a', '320k'])
  enc(f, `gap-${t + 1}.m4a`, ['-c:a', 'aac', '-b:a', '256k'])
  enc(f, `gap-${t + 1}.opus`, ['-c:a', 'libopus', '-b:a', '160k'])
  start += n
})
;[300, 400, 500, 600].forEach((hz, p) => {
  const f = `${OUT}/book-${p + 1}.wav`
  wav(f, RATE * 60, i => 0.2 * Math.sin((2 * Math.PI * hz * i) / RATE))
  enc(f, `book-${p + 1}.mp3`, ['-c:a', 'libmp3lame', '-b:a', '64k'])
})
writeFileSync(`${OUT}/lengths.json`, JSON.stringify({ rate: RATE, lengths }))
