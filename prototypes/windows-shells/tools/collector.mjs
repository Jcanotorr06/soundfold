// PROTOTYPE. Stands in for a music server, records what each player reports, and relays commands.
import { createServer } from 'node:http';
import { appendFileSync, createReadStream, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, extname, join } from 'node:path';
const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(join(root, 'results'), { recursive: true });
const logFile = join(root, 'results', process.env.LOG || 'log.ndjson');
const types = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.opus': 'audio/ogg', '.m4b': 'audio/mp4', '.png': 'image/png', '.json': 'application/json' };
const players = new Set();
const record = entry => appendFileSync(logFile, JSON.stringify({ received: Date.now(), ...entry }) + '\n');
const body = async req => { let s = ''; for await (const c of req) s += c; return s; };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') return res.end();
  if (url.pathname.startsWith('/media/')) {
    const file = join(root, 'fixtures', basename(url.pathname));
    let size; try { size = statSync(file).size; } catch { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const start = m ? +m[1] : 0, end = m && m[2] ? +m[2] : size - 1;
    if (m) { res.statusCode = 206; res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`); }
    res.setHeader('Content-Length', end - start + 1);
    const stream = createReadStream(file, { start, end });
    res.on('close', () => stream.destroy());
    return stream.pipe(res);
  }
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    const player = { shell: url.searchParams.get('shell'), res };
    players.add(player); res.write(': hi\n\n');
    return res.on('close', () => players.delete(player));
  }
  if (url.pathname === '/log') { record(JSON.parse(await body(req))); return res.end(); }
  if (url.pathname === '/cmd') {
    const text = await body(req), to = url.searchParams.get('shell');
    let sent = 0;
    for (const p of players) if (!to || p.shell === to) { p.res.write(`data: ${text}\n\n`); sent++; }
    record({ shell: to || 'all', event: 'command', command: JSON.parse(text), sent });
    return res.end(String(sent));
  }
  res.statusCode = 404; res.end();
}).listen(4717, '127.0.0.1', () => console.log('collector on http://127.0.0.1:4717'));
