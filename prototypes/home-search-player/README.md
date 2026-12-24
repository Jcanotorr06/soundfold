# Prototype: home, search and player

Throwaway. Three structurally different takes, and the design they led to, for the [Home, search and player design](https://github.com/Jcanotorr06/soundfold/issues/18) ticket, in the Fluid look settled in [Visual direction](https://github.com/Jcanotorr06/soundfold/issues/5). Not for merging, and not a starting point for the app's code.

**Run it:** open `index.html` in a browser. There is nothing to install. On a phone it fills the screen.

**Decided: D.** It keeps A's structure and opens by default. It adds the Pick up again row, a page for everything with contents, library views, a "more" menu, the strip for notices, the one-server states, and a browser window with a full-width bar and a side panel. A, B and C stay for reference.

| | A: Three lines | B: Deck | C: Thread |
|---|---|---|---|
| Home | All three Places at once, the current one biggest, then what is new | The player itself; scroll down for what is new | One upright line: left behind, playing, coming up, new |
| Parked Mediums | Full lines on home, small covers in the bottom bar and player | Swipe sideways | Stops on the line, just above what is playing |
| Library | One Library tab, switching Medium at the top | Three big words on the empty search page | A tab for each Medium |
| Search | One ranked list, with filters | Best match large, then a wall of covers | One row per Medium, best match first |
| Player | Cover first, with the list a tap away | Same screen as home | The Chapters, Queue or Up Next fill the screen, with the line inside the current row |
| Browser window | The three lines stand side by side | Parked covers either side of the current one | Navigation left, player always open on the right |

Controls: the bar at the bottom, or `1` to `4` and the arrow keys for the take. "Make it happen" triggers the end of playback, a jump made on another device and an empty first day. The small text in the bar shows the player's state, which follows the rules in [Playback model](https://github.com/Jcanotorr06/soundfold/issues/2).

**Not real:** speed, sleep timer, bookmarks, lyrics, notes, shuffle, repeat, downloads, reordering and most menu items do nothing. A playlist plays its first album, and an artist, author, series or Show plays one of its items.

**Sample content.** Books are real public domain titles with invented lengths. Everything else is invented. Artwork and fonts are described in the visual direction prototype's README; the covers of The Valley of Fear and Night and Day are drawn in code.
