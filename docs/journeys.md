# Journeys

How to run the journeys that try the finished apps, and what they cover. [Testing](testing.md) says when they must run.

Both apps have a journey that adds Episodes to Up Next, changes the order with a menu and a drag handle, and removes Episodes from the player's list.

The browser journey for music changes and turns off the sleep timer, then sets it to the end of a Track. The shared Player checks also cover stopping at a Chapter boundary in a Book of two files.

## Web app

Playwright runs the sign-in journey from the keyboard. Others check the welcome with no account, one and two to sign in to again, an address without a scheme, and that large text breaks no word there. Start the [Source fixtures](testing.md#sources) and set `SOUNDFOLD_SOURCE_FIXTURES=1` to check sign-in against both servers and test Audiobookshelf's origin setting in Chromium. The shell journeys use a made-up server response. Removing and reordering in a playlist get journeys as those features arrive. Album pages and the library use a made-up library of 60 albums. The journeys so far open the app at a wrong address and get home, move between the pages with links, reload, the back button and Ctrl+K, and take the app over in a second tab. They also read on the Settings page what is set, open each page from it and go back, check its text at 200%, change settings, then reload, crash the browser, clear its storage, or have it refuse storage. In Diagnostics, they find a Track that couldn't be played, read its technical entry, clear the record, and check that only a crash counts as closing unexpectedly. They export it, check that the shown, saved and copied text are the same and hold nothing private, and look at what **Report a problem** fills in. They crash a page while music plays, and draw it again. They delete the database, and check that the library comes back and that one notice says what was lost. In the library, they check that the rows of tabs stay on one line in a narrow window with large text and bring the chosen or focused tab into view, that albums load behind the progress line, sort in each order, open from the keyboard, keep their place on the way back, are there at once after a reload, and show Greek, Cyrillic and accented titles in the app's own font. They open artists and genres and follow **Go to artist**. While albums and Tracks come and go on the server, they check that **Refresh** finds them, that what is on the screen stays where it is, that a removed album leaves the Queue with a notice, and that Settings can hide one of a server's libraries. With a made-up Audiobookshelf, they browse Books, authors, series and collections, open a Book, follow its menu, and check that neither library waits for the other's server. They resume a Book that was heard on another device, go to a Chapter and back, change its speed, skip, find it paused at its Place after a reload, and check that another Book kept its own Place and speed. When the server doesn't keep a Place, they find both positions on the Book's page and in the player, and resume from the device's. They also change the speed and the skip lengths of Books in Settings while one plays. They play Episodes from a row and from a page, each from its own Place, read the notes in the side panel and in the player, change the speed of a Show, change the speed and the skip lengths of the other Shows in Settings, and mark an Episode as finished, which every list follows at once. They browse Shows and new Episodes, leave out finished ones, scroll through a Show with hundreds, and open an Episode whose notes try to run scripts and break the page. In the table of Tracks, they sort by its columns, select with the pointer and the keyboard, use the menus and drag to the Queue. They play and shuffle playlists, sort one, and add to one from the menus of an album, a playlist and the player, from the selection bar, and from a Track with only the keyboard. They check that only the player takes the color of what plays, that an album's page takes the color of its own cover, and that light turns to dark at once. They play an album from **Play** and from a Track, use the bottom bar and the full player with a pointer and with the keyboard, check that the card of a narrow window leaves the end of the page and what has focus in reach, and keeps its edge and progress in a Windows contrast theme, and find the Queue paused at its Place after a reload. They name the browser in Settings and check that a playing Queue is saved for other devices under that name. They change the Queue from menus, from the keyboard and by dragging, also in a Queue of many screens, and record the sound to check that the current Track plays on without a gap. They replace a Queue, and bring it back with **Undo**, from the library and from the Queue list, also after a reload. They Park a Book and an Episode behind music, resume and Dismiss them on Home with the keyboard, resume them from the collapsed and the open player, check that a Dismissed one stays away after a reload and that music becomes a Recent Queue, and scroll a narrow Home until the collapsed player appears. They hear a Book to its end, find the next one of its series and what is Parked offered on Home, in the bottom bar and in the player, also after a reload, and go on with one from the keyboard. They let an Episode end, hear the next one start by itself, and switch that off for its Show. They find a Track with a typo in it and play it with the rest of its album, using only the keyboard, search every Medium at once and narrow it to one, find the same results on the way back, and search while the library still loads. On Home, they check what each section holds and in which order, open an item of each, pick up a Queue and a Book, play a new Episode, play an album while both libraries still load, and check that one server that never answers leaves the other's sections there.

They disconnect one Source and then the other, and look through what the browser stored for leftovers. They sign in to another server, which asks first, and to the same account, which keeps its library, and check that the question mentions an edit that wasn't sent.

They cut the connection while a Track, a Book and an Episode play, and check both [time limits](failures-and-diagnostics.md#the-connection-drops), what the bar, the player and the browser's media controls say, and that **Try again** carries on from the same place. They play broken files of each Medium, three broken Tracks in a row, and a Track after Navidrome has stopped accepting the key, and check that each cause gives one notice. After signing in again, they resume that Track.

They also open the component sheet, a page with every component in every variant and size that isn't part of the app. axe checks it in light and dark, and with the pointer over each variant. It also fails if a button is under 24 pixels, if an icon button loses its shape in a full row, or if one class overrides another. On a page lit by made-up covers, at `/cover-light/`, they check that covers stay whole, and what reduced motion and more contrast change. At `/notices/`, a page in the app's own frame, they show made-up notices and control the clock. The last checks load every icon that the page and its manifest name, and the licence of the [icons that the app draws](visual-design.md#icons).

At `/player-development`, a page for development, they play a made-up album with the real player. They record what it sends to the speakers, and check the gain around joins after a pause, a jump and a stall. They also check that addresses are looked up late, that the browser's media controls work, and what happens just below and above both [time limits](failures-and-diagnostics.md#the-connection-drops). To listen yourself, run `pnpm --filter @soundfold/web dev`, connect a Navidrome server and open that address from the browser's console with `history.pushState({}, "", "/player-development")` followed by `dispatchEvent(new PopStateEvent("popstate"))`. Reloading would forget the sign-in.

They run against the finished build. `pnpm --filter @soundfold/web journeys` builds the app and runs them in Chromium, and `journeys:every-browser` adds Firefox and WebKit. If Playwright says a browser is missing, run `pnpm --filter @soundfold/web exec playwright install`.

## Android app

An agent runs [the Maestro journeys that a PR affects](#which-journeys-to-run) on an emulator and puts the result in the PR. The journeys connect both fixture Sources through ADB port forwarding, check that Settings remembers them after restart, and disconnect Navidrome. CI has no emulator, because it is slow and would use up the build allowance. So far one journey opens the app, follows a wrong address and gets home, another moves between the screens, a third changes settings, names the device, kills the app, finds that in Diagnostics, opens the share menu with the export, and clears the record, a fourth browses albums and finds them there after a restart, a fifth plays an album to its end and finds the Queue there after a restart, a sixth adds to the Queue and changes it, a seventh brings back a Queue that was replaced, an eighth browses artists, genres and Tracks, a ninth plays playlists and adds a Track to one, a tenth browses Books and finds them there after a restart, an eleventh does the same with Shows and Episodes, reads an Episode's notes, and turns on automatic Downloads for a Show, which brings none of its older Episodes, a twelfth resumes a Book, goes to a Chapter and back, changes its speed, finds both the Place and the speed there after a restart, swipes the player away and opens it again from the notification, a thirteenth plays an Episode at its Show's speed, reads its notes in the player, and marks it finished and unfinished, a fourteenth Parks a Book, an Episode and music, resumes them on Home, in the collapsed player and in the open one, and Dismisses two of them, also when a Queue has ended and they are offered instead, a fifteenth checks what each section of Home holds and picks a Queue up again, a sixteenth lets an Episode go on to the next, switches that off, and hears a Book to its end and goes on with the next one of its series, a seventeenth searches for an artist, a Book and a Track, and plays the Track with the rest of its album, an eighteenth finds a new playlist by pulling down and hides one of a server's libraries, a nineteenth Downloads a Track, finds it there after a restart, plays it, removes it, and Downloads another from the player, a twentieth Downloads an album from its page and a playlist from its menu, finds both there after a restart, and removes them, a twenty-first does the same with a Book of two files and an Episode, plays the Book from its files, and finds why another Book only streams, and a twenty-second Downloads an album and one of its Tracks in airplane mode, finds both on the Downloads page, changes the storage limit and the use of cellular there, removes one, and sees the other finish once the network is back. A twenty-third Downloads a Track, a Book and an Episode, turns on the **Downloaded** filter in each library, and finds only those there and on their pages. A twenty-fourth turns on automatic Downloads for a Show, has the server publish an Episode, finds it Downloaded, and sees it go once it is marked finished. Airplane mode only stops Downloads. No journey takes the connection to the fixtures away, because it is ADB's.

With `ANDROID_HOME` set to the Android SDK, a JDK 17 or later available through `JAVA_HOME` or on PATH, and the [Maestro CLI](https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli) available, run `pnpm --filter @soundfold/android journeys`. Connect one test device, or set `ANDROID_SERIAL` to select one from `adb devices`. Journeys clear Soundfold's data on that device so they connect only to the fixtures. Keep Docker running for the [Source fixtures](testing.md#sources), which the command refreshes before each round.

With no options, for a release, the command generates the native project, builds and installs a release APK for the device's processor, and runs the journeys in light and dark at standard text size and in dark at 200% text. A failed round leaves the command with a failing exit status after the remaining rounds run. The command restores the device's theme, text size and port forwarding even when it stops early. It prints the folder for the results and screenshots. Look at both, since a journey can pass on a screen with no colors.

If the device has a temporary override of its scheduled theme, the command stops before changing the theme. Select a fixed theme on the test device before running the command.

To run one journey in the app already on the device:

```sh
pnpm --filter @soundfold/android journeys --journey open-the-app --look dark --skip-build
```

| Option | What it does |
| --- | --- |
| `--journey <name>` | Runs only the journey named by its YAML filename without `.yaml`. |
| `--look <look>` | Runs only `light`, `dark` or `text-200-percent`. |
| `--skip-build` | Uses the installed app. Set any `EXPO_PUBLIC_…` journey flags to match that build. |
| `--skip-prebuild` | Builds and installs an APK using the native project from an earlier run of this command. If native inputs or settings such as `EXPO_PUBLIC_CORE_CHECKS` have changed, run again without this option. |
| `--help` | Shows the available options. |

### Which journeys to run

For a PR, run only the journeys it affects. All of them in every look take over an hour, so run them all only [before a release](testing.md#before-a-release).

1. List the journeys whose own steps or screens the PR changes. Run each in every look.
2. Add the journeys that use shared code the PR changes, such as the player, the Queue, a menu or stored data. Run each in one look. If the change is to shared styling or layout, choose the look it is most likely to break.
3. Build once, with the first journey. Run the others with `--skip-build`. After a fix, build again and rerun only the journeys that the fix affects.
4. In the PR, name the journeys and looks that ran and those left out.

If a change could affect every journey, such as a new React Native version, choose one journey for each part of the app it touches. Tell the owner what that leaves untested, and let them decide whether to run the rest.

For example, for a PR that adds a button to the Book page and changes the player it shares with music:

```sh
pnpm --filter @soundfold/android journeys --journey resume-a-book
pnpm --filter @soundfold/android journeys --journey play-an-album --look dark --skip-build
```

### What the servers remember

Home shows what was [listened to most recently on any device](listening.md#across-devices), so what one journey played is there when the next one signs in. `flows/connect-navidrome.yaml` empties the Queue on the server first, and so does the sign-in journey of the browser app. Audiobookshelf always has a Book or an Episode to go on with, so after its sign-in Home shows that and not the welcome, and the collapsed player has a **Play** button of its own.

### Rows of tabs

A row of tabs scrolls sideways, so with large text the one a journey needs can be past its end. `flows/choose-tab.yaml` scrolls the row to it and taps it. Pass the row's ID, `mediums` or `views`, as `ROW` and the tab's name as `TAB`.

### Steps in the open player

The screen that the player was opened from stays below it, and Maestro finds what is on both. A button that both can have, such as **Pause**, needs `childOf`. Without it, Maestro may tap where the hidden one is.

```yaml
- tapOn:
    text: ^Pause$
    childOf:
      id: player
```

### Temporary emulator

In Android Studio's SDK Manager, install Android Emulator, Android SDK Platform-Tools, Android SDK Command-line Tools and a phone system image for your computer's architecture. Use the installed image's package ID. For example, with the Google Play x86-64 image for Android API 37.0, run:

```sh
pnpm --filter @soundfold/tools emulator:start 'system-images;android-37.0;google_apis_playstore;x86_64'
```

The command creates an Android Virtual Device (AVD) in the system's temporary directory, prints its generated name and log path, and starts it without a window on a free port. When Android finishes booting, it prints the serial, such as `emulator-5556`. Set `ANDROID_SERIAL` to that value in the terminal where you run the journeys. When you finish, pass the name printed at startup to the removal command:

```sh
pnpm --filter @soundfold/tools emulator:remove soundfold-avd-ABC123
```

The command stops the emulator with that name if it is running and removes the temporary AVD and its log. Keep the name to remove the temporary files if startup fails.

Google's Android 10 image gives each app only 16 MB of memory, far less than a phone does, and the player can then fail. Before running anything that plays there, raise it:

```sh
adb root
adb shell "setprop dalvik.vm.heapgrowthlimit 192m; stop; start"
```

### Cover light

Run the Android journey command with `EXPO_PUBLIC_COVER_LIGHT=1` to build a screen lit by made-up covers and run its journey too. Open `soundfold://cover-light` to see it. To measure how smoothly the phone draws it, leave it open and run `pnpm --filter @soundfold/tools measure:android-frames 20`.

### Notices

Run the Android journey command with `EXPO_PUBLIC_NOTICES=1` to build a screen that shows made-up notices and can crash, and run its journeys too. Open `soundfold://notices` to see it, such as to try it with TalkBack.
