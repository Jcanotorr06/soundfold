# Browser playback prototype

This throwaway page compares an uncut recording, two preloaded audio elements switched on `ended`, and a single Media Source Extensions (MSE) buffer. It also checks ReplayGain changes and long MP3 Book seeks. The fixtures are built offline so the experiment tests playback and keeps repackaging out of the timed path.

## Prepare and run

Use Node.js and put FFmpeg and FFprobe on PATH, or set `FFMPEG_BIN` and `FFPROBE_BIN` to their executables. From this directory run the command below with a recording from your library that has at least 36 continuous seconds after the selected start time. Pick a start so the two cuts at 12 and 24 seconds fall where the music is clearly audible. The two Book inputs are optional.

```sh
node prepare.mjs /path/to/continuous-album-excerpt.wav 0 /path/to/book-chapter-1.mp3 /path/to/book-chapter-2.mp3
```

Open `index.html` and choose the generated `fixtures` folder for direct-output listening. For the join meter, ReplayGain, and HTTP range requests for Book seeks, serve the directory and open the localhost URL printed by the server.

```sh
npx --yes http-server . -a 127.0.0.1 -p 48196 -c-1
```

On Android use the same page over an available local HTTPS host, or serve it on a trusted network interface and open that address in the phone's browser. Enable **Use direct audio output for screen-off test** for both approaches. Start playback, lock before the first join, wait through both joins, and record what you heard. The direct output mode keeps the Web Audio measurement graph out of that check. To test the ReplayGain path while locked, repeat separately using a secure origin and Web Audio enabled.

## Compare

- Listen to the uncut reference first. Then compare both joins for each engine and format on the same browser with ReplayGain off. The meter reports the longest near-silent run within roughly 300 ms either side of the estimated join. It includes natural quiet in the recording. Use the reference and listen for skips or repeated audio too. Full buffered ranges establish timestamp coverage only.
- Turn ReplayGain on and repeat. The first Track plays at 0 dB, the second at +6 dB and the third at −6 dB. The page applies these known gains through Web Audio. It reports the observed gain before and after the estimated join. On the two-element path, the next element's gain is set before playback. On the MSE path, the test schedules gain against the audio clock from the first playing event. A stall or clock offset can misalign the gain change and the Track boundary. The printed offset is approximate.
- The page tries FLAC in fragmented MP4 and tries MP3 in fragmented MP4 where declared supported, with raw MP3 MSE as its alternative. In a supported browser, the high-resolution fixture exercises 24-bit, 96 kHz FLAC decoding. If the source is a lower-resolution recording, the fixture has been upsampled. The browser may resample the decoded audio again before output.
- Click each Book seek button with the Book paused. The book player seeks and a separate control offers a sequentially decoded reference from the same file. The waveform comparison searches from up to ten seconds before the requested time. Look at the 25-second measurement for a baseline that includes the browser audio-clock and buffering offset. The fixture can show multi-second VBR seek errors even when the player reports exactly the requested time. If the waveform has no clear match, compare the words by ear. Use the Book player at 1.5×, 2× and 3× with Preserve pitch selected to judge speech by ear.

Fixtures stay local. For a reproducible speech calibration, use the first two sections of [Nick Bulka's public-domain reading of Walden](https://librivox.org/walden-version-2-by-henry-david-thoreau/) as the Book inputs and the first section as the continuous recording at 154.75 seconds. This is a measurement check. A continuous album is needed to judge musical joins.
