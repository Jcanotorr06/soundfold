// PROTOTYPE. Serves media/ on :8099 with range requests, and refuses requests without the header.
import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
const types = { '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.opus': 'audio/ogg', '.wav': 'audio/wav' }
createServer((q, r) => {
  const name = basename(new URL(q.url, 'http://x').pathname)
  const say = code => console.log(code, name, q.headers.range ?? '')
  if (q.headers.authorization !== 'Bearer proto') { say(401); return r.writeHead(401).end() }
  let size
  try { size = statSync(`media/${name}`).size } catch { say(404); return r.writeHead(404).end() }
  const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '')
  const from = m ? +m[1] : 0, to = m && m[2] ? +m[2] : size - 1
  say(m ? 206 : 200)
  r.writeHead(m ? 206 : 200, { 'content-type': types[extname(name)] ?? 'application/octet-stream',
    'content-length': to - from + 1, 'accept-ranges': 'bytes', ...(m && { 'content-range': `bytes ${from}-${to}/${size}` }) })
  createReadStream(`media/${name}`, { start: from, end: to }).pipe(r)
}).listen(8099, () => console.log('media on :8099'))
