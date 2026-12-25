# TV interface

How Soundfold looks and moves on Android TV, with only a remote. The [prototype](https://github.com/Jcanotorr06/soundfold/tree/prototype/tv-interface/prototypes/tv-interface) shows it: open take D, "Decided". It ran only in a browser, so the [last section](#still-to-prove) lists what a real TV must confirm.

What each row, tap and player control does is the same as on [the other screens](screens.md), unless this guide says otherwise. The [accessibility rules](accessibility-and-text.md) apply here too. TV is always dark and has no light theme.

## Layout

Lay screens out on 960 × 540 dp, and keep text and controls at least 48 dp from the sides and 27 dp from the top and bottom, because some TVs cut off the edges.

Tabs run along the top: Home, Library, Search, what is playing, and Settings.

### Home

The [three Medium lines](screens.md#home) fill the first screen, and the focused one opens up. Pick up again and the other rows sit below.

A Parked Medium is put away only here: press Right from its line to reach the ×.

### Library

A grid of covers, with the Medium words and their views above it and letters down the right edge for jumping through long lists.

### Search

Soundfold draws its own letters, with results beside them that update after each one. Letters that lead to no result are dimmed.

Pressing OK on the search text or the microphone opens Android's own keyboard, which brings voice and typing from a phone. Soundfold has no speech code of its own.

### Player

The cover comes first. Chapters, the Queue, lyrics or Up Next open over the right side, from their button or by pressing Down from the bottom buttons.

- **Opening it.** Starting or resuming anything opens the player, and Back returns to where the listener was. Undo and the way back to what was playing before appear only here, just above the progress line.
- **Calm screen.** After a minute of playing without a press, only the cover, title and progress line stay. The next press just brings the buttons back, but the play/pause key works at once. The TV's screensaver may still take over.
- **Episode notes.** Times in the notes jump there. Web links show a QR code to open on a phone.
- **Large text.** At 200% the cover shrinks, then the screen scrolls. Home may no longer fit all three lines, so the focused one comes first.

## Focus

- **Its look.** Covers grow slightly inside a solid ring. Text and buttons turn solid in the text color. The background follows the cover in focus and never moves.
- **New screens** start on the main action: the focused line on Home, Play on an item's page, play/pause in the player, and the letters in Search.
- **Going back** returns to the exact item the listener left. If it is gone, focus goes to the nearest one in the same row. Closing a menu or list returns to the button that opened it.
- **Library tabs** switch as soon as they have focus. With TalkBack on, they wait for OK.

## Remote keys

| Key | What it does |
|---|---|
| Back | Undoes one step: a menu or list, then the page, then to Home, then to the top of Home, then out to the TV's home screen. Playback carries on. |
| OK, held | Opens a small menu for the item. It is only a shortcut: everything in it can also be reached without holding. |
| Play/pause | Works on every screen. |
| Next, previous | Changes Track in music. Skips by the listener's set lengths in Books and Episodes. |
| Left, Right on the progress line | Moves through the recording, faster while held. |

Google [requires](https://developer.android.com/docs/quality-guidelines/tv-app-quality) that Back always leads out to the TV's home screen in the end, that play/pause toggles playback, and that audio carries on in the background only with system media controls. Never depend on a Menu button, which many remotes lack.

**Reordering** a playlist, the Queue or Up Next: choose Move, press Up or Down, then OK to drop or Back to cancel. TalkBack says each new position.

## What TV leaves out

- **Downloads.** TV only streams.
- **Creating, renaming and deleting playlists.** Adding to a playlist, and moving or removing what is in one, all work.
- **Compact density.**
- **The full diagnostics export.** TV shows a [QR code with the summary](failures-and-diagnostics.md#what-an-export-holds).
- **Most admin actions.** Fetching an older Episode from its Show's page works, one at a time. Adding a Show, fetching several Episodes and switching off automatic fetching are left to the other apps.

## Navigation

The Android app uses [Expo Router](adr/0014-expo-router-with-our-own-focus-memory.md) on phone and TV. Both share the list of routes, and each draws its own screens.

Soundfold remembers the focused item itself, per screen and per tab. In [our test](https://github.com/Jcanotorr06/soundfold/tree/prototype/tv-interface/prototypes/tv-navigation), Android restored focus by itself when going back a page, but went to the first item after switching tabs. After closing a list over the player, no button reported getting focus back.

## Still to prove

At the start of the TV stage, on a real Google TV, before any screen is built:

- Focus behaves as it did in the emulator test. If it doesn't, reopen the choice of Expo Router.
- Holding a direction in a grid of 3,000 covers doesn't lose presses. In the emulator, 30 fast presses moved only 20 rows.
- The cover-lit background stays smooth while focus moves.

Then, with the first screens: TalkBack, text at 200%, and Android's keyboard with voice opening from Search.
