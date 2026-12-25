# Prototype: TV interface

Throwaway. Three structurally different takes, and the design they led to, for home, library, search and the player for a TV driven by a remote, for the [TV interface](https://github.com/Jcanotorr06/soundfold/issues/33) ticket. The look comes from [Visual direction](https://github.com/Jcanotorr06/soundfold/issues/5) and the contents from [Home, search and player design](https://github.com/Jcanotorr06/soundfold/issues/18). Not for merging, and not a starting point for the app's code.

**Run it:** open `index.html` in a browser. There is nothing to install. Press `F` to fill the window. To judge size and contrast, connect the computer to a TV and sit where you normally would.

**Remote:** arrows, `Enter` for OK, hold `Enter` for the menu, `Backspace` for Back, `Space` for the play/pause key. `1` to `4` switch take.

**Decided: D.** It opens by default. It is A, with B's letters for search. OK on the search text or the microphone opens Android's keyboard, and pressing Down from the player's last row opens the list. Not shown: "Move" as one action, seeking faster while held, and notes with links. A, B and C stay for reference.

| | A: Three lines | B: Stage and shelf | C: One room |
|---|---|---|---|
| Home | The three lines fill the first screen; the focused one opens up. Rows below | One shelf at a time, with a stage above showing whatever has focus | Home is the player. Scroll down for everything else |
| Getting around | Tabs along the top | A rail on the left that opens when focused, with Music, Books and Shows in it | Words along the top |
| Library | Covers in a grid, letters down the right edge | Views on the left, grid on the right, letters along the top | A shelf for each letter |
| Search | Android's own keyboard, results above it | Our own letters, results beside them; letters that lead nowhere are dimmed | One line of letters that drops those that lead nowhere |
| Player | Cover first. The list opens over the right side | The list is always there on the right | Same screen as home. The list is the first row down |

"Make it happen" triggers the end of playback, a jump made on another device, the calm screen after the remote is put down, a first day, one server only, and an admin's Show page.

**Not real:** speech, lyrics, shuffle, repeat, bookmarks, reordering, settings and most menu items do nothing. Android's keyboard is drawn. Focus here is our own code; on a TV, Android moves it.

**Sample content.** As in the [earlier prototype](https://github.com/Jcanotorr06/soundfold/tree/prototype/home-search-player/prototypes/home-search-player), plus more public domain Books with invented lengths and drawn covers, and invented albums, so that the library is long enough to test letters.
