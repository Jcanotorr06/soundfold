# Measuring

How to measure playback, loading and scrolling in a browser and on a phone.

The measuring tools record real output and measure gaps, ReplayGain and Book seeking. Run them in the browser when the web player changes. Run [those for Android](#android-player) on the Pixel 9 when the Android player, `react-native-audio-browser` or Media3 changes.

## Browser

For the browser, start the [Source fixtures](testing.md#sources) and run `pnpm --filter @soundfold/web measure`. It needs Edge installed. In Chromium, Edge and Firefox, it plays through `/player-development`, records what the page sends to the speakers, and prints a table to paste into the PR. It also measures how a made-up library of 50,000 Tracks loads, sorts, scrolls and is searched. That part needs no fixtures, so to run it alone, add `long-list`. All browsers run at once and slow each other down, so for steadier numbers also add one of them, such as `--project=Firefox`, and leave the PC alone meanwhile. For each join, the table has the quiet and how far the wave shifted. It also shows how loud each Track was compared with its own gain.

Add `spoken` to measure jumps in the AAC and the converted ALAC Book, and how fast and how high a rising tone sounds at 0.5× to 3×. Add `book-seek` to run just the MP3 measurements. These compare the decoded output with the original frequency sweeps in the 12-minute fixture and in a three-hour MP3 made with FFmpeg in Docker. For a cold seek near the end of the three-hour file, they time how long the seek takes to be ready and count the audio bytes read by the engine. The tool also checks that playback continues with limited seeking when the frame reader rejects the file or the browser cannot open an MP3 buffer.

After connecting a Source in a development build, open `/player-development?book=<encoded-audio-url>&duration=<seconds>` to try an MP3 Book. The audio URL must allow browser requests from the app's origin. Several addresses and lengths with `|` between them are one Book. Add `&resume=<seconds>` to start at a saved position, `&type=` for another type of audio, `&speed=` for the speed, and `&back=` and `&forward=` for the skip lengths in seconds. For a Book or an Episode of the connected Audiobookshelf, give its `title` instead of `book` and `duration`.

## Connecting the phone

Use USB with debugging enabled, or turn on **Wireless debugging** on the phone while it is on Wi-Fi. Wireless debugging also works over Tailscale. Use the phone's Tailscale address in place of the Wi-Fi address Android shows.

1. In **Pair device with pairing code**, use the address and port in `adb pair <address>:<pairing-port>` and enter the code shown on the phone.
2. Back on the main **Wireless debugging** screen, use its port in `adb connect <address>:<connection-port>`. The pairing and connection ports differ. Swapping them can give `protocol fault`.
3. Check `adb devices -l` for the phone in the `device` state.

If Windows Firewall blocks a local test server, get the owner's OK to run `tailscale serve --bg --tcp <port> tcp://localhost:<port>`. The phone can then reach the server at the PC's Tailscale address. Afterwards, `tailscale serve --tcp=<port> off` removes that forwarding rule.

For long locked-screen tests, [run the steps on the phone](https://github.com/Jcanotorr06/soundfold/blob/prototype/android-lock-test/apps/android/probe-tools/on-phone.sh) so they continue if adb disconnects.

## Android player

Build and install the app with `EXPO_PUBLIC_PLAYER_DEVELOPMENT=1` and the [Android journey command](journeys.md#android-app). Start the [Source fixtures](testing.md#sources), run `adb reverse tcp:14533 tcp:14533` and `adb reverse tcp:14378 tcp:14378`, and connect the app to Navidrome at `http://localhost:14533` and to Audiobookshelf at `http://localhost:14378`. Playing an album in the app uses the same player. To choose the start or the gain, play a made-up album with this link:

```sh
adb shell "am start -a android.intent.action.VIEW -d 'soundfold://player-development?album=The%20%C3%89choes%202&run=1'"
```

A new number for `run` starts again. `album` takes several titles with `%7C` between them. `gain=track` uses each Track's own gain, `index` and `at` choose the Track and the second to start from, and `paused=1` only loads it.

For a Book or an Episode, give its `title` instead of `album`. Or give the address of an MP3 as `book` and its length in seconds as `duration`; several with `%7C` between them are one Book. `downloaded=1` moves those files onto the phone first, and plays them from there. `at` and `paused` work here too, `speed` sets the speed, and `back` and `forward` set the skip lengths in seconds. With none of the three, `seek=<seconds>` and `speed=<number>` change what plays.

With `adb` and [scrcpy](https://github.com/Genymobile/scrcpy) on PATH, and Android 13 or later on the phone, run `pnpm --filter @soundfold/tools measure:android` with one of these:

| Word | What it measures |
| --- | --- |
| `joins` | Quiet, shift and change in level at the join of each album. It plays them once with each Track's own gain, and once with the album's gain and the screen locked |
| `cut 60` | What the lock screen is told while the connection is cut for that many seconds during playback, and after it returns. Try less and more than 2 minutes |
| `cut-before-start 20` | The same, with the connection cut before the first sound. Add `silent` to either one for a server that takes requests and never answers, as when it is out of reach |
| `cold-start` | Whether Play on a headset, after Android closed the app, looks for a newer Place before any sound |
| `seeking` | How far from the original a Book resumes and jumps: AAC, ALAC that Audiobookshelf converts, a 12-minute MP3, two MP3 files as one Book, and a three-hour MP3. With `seeking downloaded`, it first moves the MP3 files onto the phone, and plays them from there |
| `speeds` | How fast and how high a rising tone sounds at 0.5× to 3×, and that music after it plays at normal speed, also after a restart |
| `skips` | How far the buttons of a headset move a Book, with the screen locked |
| `interruption` | How loud music and a Book are while a notification sounds. Turn off Do Not Disturb first |

Unlock the phone before each one, because `joins` and `skips` lock it. A headset's buttons go to the app that last played, so the tool stops rather than press one in an app of the phone's owner.

It records what the app plays, before the phone's volume. The FLAC and Opus albums should change by 0 dB with the album's gain, and by 9 dB with each Track's own. The whole recording should last just under 50 seconds. If it is longer, something disturbed the phone, so measure again.

## Downloads in the background

This tries what Android allows, with made-up files and without a Source. Build the app with `EXPO_PUBLIC_DOWNLOADS_DEVELOPMENT=1`. On the computer, run `pnpm --filter @soundfold/tools downloads:serve`, which prints each request and what the app reports. It also says whether each file arrived undamaged. Then open this link, where `10.0.2.2` is the computer as an emulator sees it:

```sh
adb shell "am start -a android.intent.action.VIEW -d 'soundfold://downloads-development?server=http://10.0.2.2:14380&files=2&bytes=78000000&seconds=3900&run=1'"
```

| Part of the link | What it does |
| --- | --- |
| `files`, `bytes` | How many files, and how long each one is |
| `seconds` | How long the server takes over each file |
| `check` | Checks at least this many minutes apart while the app is closed. Each one adds a file. Without it there are none |
| `run` | Something new each time |

Give the phone the computer's own address, not one through `adb reverse`, which also works without a network. Then lock the screen and put the phone to sleep:

```sh
adb shell input keyevent SLEEP
adb shell dumpsys battery unplug
adb shell dumpsys deviceidle force-idle
```

Turning Wi-Fi off and on with `adb shell svc wifi disable` and `enable` loses the connection. An emulator only finds its Wi-Fi again once the screen is on. `adb shell am crash` with the app's package kills the app, and `am force-stop` does what **Force stop** does. Afterwards, run `adb shell dumpsys battery reset` and `adb shell dumpsys deviceidle unforce`.

### Checks for new Episodes

To see how often Android really checks, leave the released build overnight on a phone where a Show has automatic Downloads on. In the morning, before opening Soundfold, read when its jobs ran:

```sh
adb shell dumpsys jobscheduler io.github.jcanotorr06.soundfold
adb logcat -d -s BackgroundTaskWork BackgroundTaskScheduler
```

The first lists the next check, and the latest jobs with how long each took. The log can be too short to go back a whole night.

To try a check without the wait, lower `MINUTES_BETWEEN` in `apps/android/src/downloads/episode-checks.ts` for one build. Once that time has passed, Android can still hold the check back to run it together with other work. This runs it at once, and does nothing before then:

```sh
adb shell cmd jobscheduler run -s -n androidx.work.systemjobscheduler io.github.jcanotorr06.soundfold 1
```

The number is in the list of jobs, after `androidx.work.systemjobscheduler:`, and can differ.

## Android library

Start the [large library](testing.md#sources), and build with `EXPO_PUBLIC_LIBRARY_MEASUREMENTS=1`. Connect Navidrome, and wait for the progress line to go. Then open `soundfold://library-measurements` and select **measure**. To see how long a view waits when it first opens, do so right after starting the app. The results appear on the screen and in Android's log. To compare long lists, open it with `?list=flat-albums`, `legend-tracks` or `flat-tracks`, or open the library itself, and measure frames while scrolling.

To measure search, open it with `?list=search`. That uses a made-up library of 50,000 Tracks, 2,000 Books and 10,000 Episodes, so it needs no server. It types a name letter by letter, and writes to Android's log how long each letter took to find something and how long the app was held up at a time. Then it shows the search screen over the same library, to type in while measuring frames.

To measure the **Downloaded** filter, open it with `?list=downloaded`. In the same made-up library, one item in ten counts as Downloaded. It shows, and writes to Android's log, how long each view waits when the filter is turned on, and the albums again after one more Track has arrived.
