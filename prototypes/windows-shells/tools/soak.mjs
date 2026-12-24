// PROTOTYPE. Hidden in the tray: 85 min of Tracks, 12 min paused, 8 min resumed. Runs the collector itself.
// Start both apps first. LOG names the log file in results/.
import './collector.mjs';
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
const minute = 60000, wait = ms => new Promise(r => setTimeout(r, ms));
const send = c => fetch('http://127.0.0.1:4717/cmd', { method: 'POST', body: JSON.stringify(c) }).then(async r => console.log(new Date().toISOString(), JSON.stringify(c), 'players:', await r.text()));
const out = fileURLToPath(new URL('../results/memory.txt', import.meta.url)), script = fileURLToPath(new URL('./inspect.ps1', import.meta.url));
const memory = async label => {
  const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, 'memory']);
  appendFileSync(out, `## ${label} ${new Date().toISOString()}\n${stdout.trim()}\n`); console.log(label, stdout.trim()); };
await wait(8000); // let the players connect
await memory('open, idle');
await send({ do: 'play' }); await wait(20000); await memory('open, playing');
await send({ do: 'hide' }); await wait(20000); await memory('hidden, playing');
await send({ do: 'sleep', minutes: 30 }); await send({ do: 'sleep', minutes: 80 });
await wait(85 * minute); await memory('hidden, after 85 min');
await send({ do: 'pause' }); await send({ do: 'sleep', minutes: 10 });
await wait(12 * minute); await memory('hidden, after 12 min paused');
await send({ do: 'resume' }); await wait(8 * minute);
console.log('soak finished'); process.exit();
