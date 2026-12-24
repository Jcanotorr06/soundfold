// PROTOTYPE. Library, queues and buttons for the playback test.
import { DeviceEventEmitter, Linking } from 'react-native'
import * as AB from 'react-native-audio-browser'

const boot = Date.now()
export const log = (...a) => console.log('SFJS', `+${Date.now() - boot}`, ...a)
log('js start')

// `adb reverse tcp:8099 tcp:8099` makes the PC's media server reachable as localhost.
const url = f => `http://localhost:8099/${f}`
const S = 60000

const album = (ext, gains) => [1, 2, 3].map((n, i) => ({
  id: `gap-${ext}-${n}`, src: url(`gap-${n}.${ext}`), title: `Tone ${n} (${ext})`, artist: 'Gapless test', album: ext,
  duration: 4, request: gains && { headers: { 'x-sf-gain-db': String(gains[i]) } }
}))
const parts = [1, 2, 3, 4].map(n => ({ src: url(`book-${n}.mp3`), ms: S }))
export const book = {
  id: 'book-one', src: url('book-1.mp3'), title: 'One Book, four files', artist: 'Test narrator', duration: 240,
  request: { headers: { 'x-sf-parts': JSON.stringify(parts), 'x-sf-buttons': 'speed,bookmark' } }
}
const bookFiles = parts.map((p, i) => ({ id: `bookfile-${i + 1}`, src: p.src, title: `File ${i + 1} of 4`, artist: 'Book as separate files', duration: 60 }))

const page = (path, title, children) => ({ path, title, children })
AB.configureBrowser({
  tabs: [
    { title: 'Home', path: '/home' }, { title: 'Music', path: '/music' },
    { title: 'Books', path: '/books' }, { title: 'Shows', path: '/shows' }
  ],
  routes: {
    '/home': async () => page('/home', 'Home', [book, ...album('flac')]),
    '/music': async () => page('/music', 'Music', [...album('flac'), ...album('mp3', [0, -6, -12])]),
    '/books': async () => page('/books', 'Books', [book, ...bookFiles]),
    '/shows': async () => page('/shows', 'Shows', bookFiles.slice(0, 2))
  },
  search: async p => { log('search', JSON.stringify(p)); return [book, ...album('flac')] },
  media: { headers: { Authorization: 'Bearer proto' } }
})

const ready = AB.setupPlayer({
  restore: true,
  options: {
    capabilities: { jumpForward: true, jumpBackward: true },
    forwardJumpInterval: 30, backwardJumpInterval: 10,
    android: { remoteButtonLayout: { back: 'jump-backward', forward: 'jump-forward', overflow: ['skip-to-next'] } }
  }
}).then(() => log('player ready'), e => log('setup failed', String(e)))

AB.handleRemoteJumpForward(({ interval }) => AB.seekBy(interval))
AB.handleRemoteJumpBackward(({ interval }) => AB.seekBy(-interval))
AB.onPlaybackChanged.addListener(p => log('state', p.state, p.error ? JSON.stringify(p.error) : ''))
AB.onActiveTrackChanged.addListener(e => log('track', e.track?.id))
DeviceEventEmitter.addListener('soundfoldButton', id => {
  log('button', id)
  if (id === 'sf:speed') AB.setRate(AB.getRate() >= 2 ? 1 : AB.getRate() + 0.5)
})

export const runs = {
  flac: () => AB.setQueue(album('flac')),
  mp3: () => AB.setQueue(album('mp3')),
  m4a: () => AB.setQueue(album('m4a')),
  opus: () => AB.setQueue(album('opus')),
  mixed: () => AB.setQueue([album('flac')[0], album('mp3')[1], album('flac')[2]]),
  gain: () => AB.setQueue(album('flac', [0, -6, -12])),
  book: () => AB.setQueue([book]),
  bookfiles: () => AB.setQueue(bookFiles)
}
export async function run(name) {
  await ready
  log('run', name)
  if (runs[name]) { runs[name](); AB.play() }
  else if (name.startsWith('seek-')) AB.seekTo(Number(name.slice(5)))
  else if (name.startsWith('rate-')) AB.setRate(Number(name.slice(5)))
  else if (name === 'progress') log('progress', JSON.stringify(AB.getProgress()), 'rate', AB.getRate())
  else if (name === 'pause') AB.pause()
}
const open = u => u?.startsWith('sfproto://') && run(u.slice(10).replace(/\/$/, ''))
Linking.addEventListener('url', e => open(e.url))
Linking.getInitialURL().then(open)
