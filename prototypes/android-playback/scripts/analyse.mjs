// PROTOTYPE. node scripts/analyse.mjs <file.pcm> <log.txt> [gains]
// Checks that recorded 16-bit stereo output is one unbroken 441 Hz sine across Track boundaries.
import { readFileSync } from 'node:fs'
const [file, logFile] = process.argv.slice(2)
const pcm = readFileSync(file), n = Math.floor(pcm.length / 4), x = new Float64Array(n)
for (let i = 0; i < n; i++) x[i] = pcm.readInt16LE(i * 4) / 32768
const flushes = [...readFileSync(logFile, 'utf8').matchAll(/rec flush frame=(\d+) rate=(\d+) at=(-?\d+) item=(\S+)/g)]
  .map(m => ({ frame: +m[1], rate: +m[2], item: m[4] }))
const rate = flushes.find(f => f.item !== 'null')?.rate ?? 44100
// Amplitude and phase of the tone in a window, by correlation over whole periods.
const w = (2 * Math.PI * 441) / rate, W = rate === 44100 ? 400 : Math.round(rate / 441 * 4)
const fit = at => {
  let c = 0, s = 0
  for (let i = 0; i < W; i++) { c += x[at + i] * Math.cos(w * (at + i)); s += x[at + i] * Math.sin(w * (at + i)) }
  return { amp: (2 * Math.hypot(c, s)) / W, ph: Math.atan2(c, s) }
}
const db = a => (20 * Math.log10(a / 0.25)).toFixed(2)
const samplesOf = d => { const r = Math.atan2(Math.sin(d), Math.cos(d)) / w; return r.toFixed(2) }
console.log(`${file}: ${n} frames, ${(n / rate).toFixed(3)} s at ${rate} Hz`)
const bounds = flushes.filter((f, i, a) => f.item !== 'null' && f.frame > 0 && f.frame < n && a.findIndex(g => g.frame === f.frame) === i)
for (const b of bounds) {
  const p = fit(b.frame - W - 2000), q = fit(b.frame + 2000)
  let worst = 0
  for (let i = b.frame - 1500; i < b.frame + 1500; i++) worst = Math.max(worst, Math.abs(x[i + 1] - 2 * Math.cos(w) * x[i] + x[i - 1]))
  let quiet = 0, run = 0
  for (let i = b.frame - 3000; i < b.frame + 3000; i++) { run = Math.abs(x[i]) < 0.002 ? run + 1 : 0; quiet = Math.max(quiet, run) }
  console.log(`  -> ${b.item} at frame ${b.frame}: phase slip ${samplesOf(q.ph - p.ph)} samples, longest silence ${quiet}, level ${db(p.amp)} -> ${db(q.amp)} dB, worst sample error ${worst.toFixed(4)}`)
  // Where the level changes, to the sample: the last frame that fits the old level.
  if (Math.abs(20 * Math.log10(p.amp / q.amp)) > 1) {
    const at = i => p.amp * Math.sin(w * i + p.ph)
    let sw = null
    for (let i = b.frame - 1500; i < b.frame + 1500; i++) if (Math.abs(x[i] - at(i)) > 0.01) { sw = i; break }
    console.log(`     level first differs at frame ${sw} (${sw - b.frame} from the boundary)`)
  }
}
