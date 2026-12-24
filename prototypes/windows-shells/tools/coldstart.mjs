// PROTOTYPE. Time from launching the installed app to its first painted page, alternating shells.
// Each start is a new process tree; Windows may still have the program files cached in memory.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const local = process.env.LOCALAPPDATA;
const exes = {
  electron: join(local, 'Programs', 'shell-test-electron', 'Shell Test Electron.exe'),
  tauri: join(local, 'Shell Test Tauri', 'shell-test-tauri.exe'),
};
const logFile = join(fileURLToPath(new URL('..', import.meta.url)), 'results', process.env.LOG || 'log.ndjson');
const entries = () => existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
const wait = ms => new Promise(r => setTimeout(r, ms));
const quit = shell => fetch(`http://127.0.0.1:4717/cmd?shell=${shell}`, { method: 'POST', body: '{"do":"quit"}' });
const runs = Number(process.argv[2] || 8), times = { electron: [], tauri: [] };
for (let i = 0; i < runs; i++)
  for (const shell of i % 2 ? ['tauri', 'electron'] : ['electron', 'tauri']) {
    const start = Date.now();
    spawn(exes[shell], { detached: true, stdio: 'ignore' }).unref();
    let hit;
    while (!hit && Date.now() - start < 20000) { await wait(50); hit = entries().find(e => e.shell === shell && e.event === 'painted' && e.at >= start); }
    times[shell].push(hit ? { painted: hit.at - start, fcp: hit.fcpAt && Math.round(hit.fcpAt - start) } : null);
    await wait(700); await quit(shell); await wait(1300);
  }
for (const [shell, list] of Object.entries(times)) {
  const ok = list.filter(Boolean).map(x => x.painted).sort((a, b) => a - b);
  console.log(shell, 'first run', list[0]?.painted, 'median', ok[ok.length >> 1], 'range', ok[0], '-', ok.at(-1), 'failed', list.length - ok.length, JSON.stringify(list));
}
