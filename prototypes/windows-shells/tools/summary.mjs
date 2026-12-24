// PROTOTYPE. node tools/summary.mjs results/soak.ndjson
import { readFileSync } from 'node:fs';
const log = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => JSON.parse(l));
const stat = v => { const s = [...v].sort((a, b) => a - b); return s.length ? `n=${s.length} median=${s[s.length >> 1]} max=${s.at(-1)}` : 'none'; };
const hiddenAt = log.find(e => e.event === 'command' && e.command.do === 'hide')?.received ?? Infinity;
for (const shell of ['electron', 'tauri']) {
  const mine = log.filter(e => e.shell === shell), of = n => mine.filter(e => e.event === n), sync = of('sync');
  console.log(`== ${shell}: ${((mine.at(-1).received - mine[0].received) / 60000).toFixed(1)} min logged`);
  for (const paused of [false, true]) {
    const s = sync.filter(e => e.paused === paused && e.received > hiddenAt);
    console.log(paused ? ' paused ' : ' playing', 'sync late ms', stat(s.map(e => e.late)), '| 1 s tick late ms', stat(s.map(e => e.tickLate)));
  }
  console.log(' visibility values while run:', [...new Set(sync.map(e => 'hidden=' + e.hidden))].join(','));
  console.log(' track change gap ms', stat(of('track-change').map(e => e.gap)));
  console.log(' sleep timers', of('sleep-timer').map(e => `${e.minutes} min late ${e.late} ms`).join('; ') || 'none yet');
  console.log(' resumed', of('resumed').map(e => e.pos).join() || 'not yet', '| media keys', of('media-key').map(e => e.key).join() || 'none');
  console.log(' trouble', mine.filter(e => /error|stalled|failed/.test(e.event)).map(e => e.event).join() || 'none');
}
