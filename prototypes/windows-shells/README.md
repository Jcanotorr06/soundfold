# PROTOTYPE: Windows shells side by side

Throwaway code for [Windows shells side by side](https://github.com/Jcanotorr06/soundfold/issues/26). It asks whether trying both shells on the owner's PC confirms that Electron fits better than Tauri. It does.

One page (`player/index.html`) is packaged in Electron 45.8.2 and Tauri 2 (WebView2 159). Both were installed on Windows 11 on 24 December 2026.

## Results

| | Electron | Tauri |
| --- | --- | --- |
| Media controls app ID | `dev.soundfold.shelltest.electron`, resolves to the app | `msedgewebview2.exe`, resolves to no app |
| Volume mixer program | Shell Test Electron | Microsoft Edge WebView2 |
| Play, pause, next, previous from media controls | Work | Work |
| MP3, FLAC, Opus, 10-hour M4B: play and seek | Correct | Correct |
| ALAC (`canPlayType`) | Not supported | Not supported |
| Launch to first painted page, median of 8 (range) | 227 ms (222-260) | 330 ms (313-362) |
| Memory hidden and playing, private working set, all processes | 130 MB | 100 MB |
| The same after 37 minutes | 141 MB | 107 MB |
| Installer / installed size | 107.5 / 310 MB | 1.6 / 7 MB |
| Longest gap between Tracks, hidden (12 changes) | 11 ms | 16 ms |
| Latest 10 s timer, hidden and playing | 14 ms | 14 ms |
| 30-minute sleep timer, hidden and playing | 4 ms late | 4 ms late |

The owner confirmed the names shown in both Windows panels.

## Limits

- The long run was stopped at 37 minutes, at the owner's request. Hours of playback are untested, and so are timers and resuming after a long pause while hidden, which is where throttling would show.
- An earlier run was clean for 20 minutes, then disturbed by second copies of the apps. Its log is `results/soak-interrupted.ndjson`.
- Start-up was measured with program files already cached, not straight after a reboot.
- Files came from a local server without sign-in. Playing downloaded files was not tested.
- Neither app stops a second copy from opening. A real shell must.
- Both pages still report `document.hidden` as false when hidden in the tray.

## Run it

`npm install`, `node node_modules/ffmpeg-static/install.js`, then `npm run fixtures`. Copy `player/` to `electron/player/`, run `npm run build:electron` and `npm run build:tauri`, and install both. `npm run collector` serves the media and logs to `results/`. `tools/coldstart.mjs` times start-up, `tools/inspect.ps1` reads names and memory, `tools/soak.mjs` is the long run and `tools/summary.mjs` reads its log.
