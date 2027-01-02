# Android Auto

What a listener can browse, ask for and press in the car. Android Auto draws every screen, so Soundfold only supplies lists, names, icons and buttons. It never starts playing by itself.

Google allows [four tabs](https://developer.android.com/training/cars/media/create-media-browser/content-hierarchy) and advises [at most three levels](https://developers.google.com/cars/design/create-apps/media-apps/browsing-views) below them.

## Browsing

The tabs are **Home, Music, Books and Shows**. A Medium with no Source loses its tab.

### Home

| Section | Shows | As |
| --- | --- | --- |
| Continue | The current Medium, then up to two Parked ones | Rows |
| Pick up again | First 5 | Rows |
| New Episodes | First 5 | Rows |
| Just added | First 6 | Covers |
| Playlists | First 6 | Covers |

All but Continue end with a "view more" row. Empty sections disappear. What belongs in each section follows [the phone's home](screens.md#home).

### The Medium tabs

| Tab | First | Then |
| --- | --- | --- |
| Music | Playlists, Favourites, Albums, Artists, Genres | Recent Queues |
| Books | Unfinished Books | All, Series, Authors, Collections |
| Shows | Unfinished Episodes | Up Next, New Episodes, All Shows |

The unfinished sections show 5 and a "view more" row.

### What a tap does

- **Books, Episodes and everything under Continue** play from their Place. A Recent Queue comes back with its Place.
- **Albums, playlists, artists and Shows** open. Tapping a Track plays the album or playlist from there.
- **Albums, playlists and artists** have "Shuffle" as their first row.

### Rows

- **Progress is in words** on the second line, as in "Book · 3 h 12 min left". The library can't draw Android Auto's progress bar, and that isn't worth more Kotlin or a bigger patch.
- **Long lists open on letters.** A list sorted by name with more than 100 entries shows its letters first, then the entries under the chosen one. An artist's albums then sit one level deeper than Google advises, which is better than scrolling through hundreds.

## Search and voice

**The search box** shows the app's [one ranked list](library-data.md#search), with each row naming its Medium. Taps work as above.

**A voice request** plays one result without asking anything back. Android can say that a request is for an artist, album, genre or playlist, but [has no way to say](https://github.com/radio-garden/react-native-audio-browser/blob/main/android/src/main/java/com/audiobrowser/util/SearchParamsFactory.kt) Book or Show, so choose in this order:

1. A Medium named in the words wins: "the book Dune", "the podcast Dune".
2. A request Android marks as an artist, album, genre or playlist is music.
3. Otherwise the app's search ranking decides.
4. If still tied, something unfinished wins, then the current Medium, then music, Books, Shows.

| Asked for | Plays |
| --- | --- |
| Track | That Track, then the rest of its album |
| Album or playlist | In order, from the start |
| Artist or genre | Shuffled |
| Book or Episode | From its Place |
| Series | The unfinished Book in it, or else the next unread one |
| Author | Their most recently played unfinished Book, or else their first by title |
| Show | Its most recent unfinished Episode, or else the newest unplayed one |
| Nothing in particular | The current Medium, from its Place |
| Something that can't be found | Nothing. It says so and leaves playback alone |

"Play Soundfold" and "play some music" can both arrive as an empty request, so an empty one resumes the current Medium even when that is a Book. If "music", "my book" or "my podcast" does arrive, resume that Medium.

## Playing

| Medium | Main pair | Extra buttons, most important first |
| --- | --- | --- |
| Music | Previous, next | Favourite, shuffle, repeat |
| Book | Skip back, skip forward | Speed, bookmark, previous chapter, next chapter |
| Episode | Skip back, skip forward | Speed, next Episode |

- **Steering wheel:** previous and next change Track in music, and skip by the set lengths in Books and Episodes.
- **Speed** steps through 1×, 1.2×, 1.5×, 1.8× and 2×, then back to 1×, and is saved for that Book or Show. Android has a ready-made icon for each of these. From any other speed, go to the next step up, or back to 1× from anything faster than 2×.
- **Bookmark** saves the spot at once, named after its chapter and time. Its icon fills briefly to confirm.
- **The Queue button,** which Android Auto adds itself, shows the Queue for music, and the current Episode followed by Up Next. Picking another Track there plays it, even when music was paused. A Book has no Chapters list in the car.

### Carrying on

- **When something ends** with nothing to follow, the playing screen changes to the first thing [the phone would offer](listening.md#when-something-ends): the next Book in the series after a Book, or else the most recently Parked Medium. It is paused, so one press of play starts it. The other offers come first on Home.
- **When the car connects,** it shows the current Medium, paused. Android Auto's own setting for resuming media counts as the listener pressing play.

## When something is wrong

Reconnecting and broken files follow [Failures and diagnostics](failures-and-diagnostics.md#playback-stops).

| Situation | What the car shows |
| --- | --- |
| A Source can't be reached | Only Downloads in its lists, under "Can't reach Navidrome. Showing Downloads only." The other Source's lists don't change |
| Voice finds something that can't play for that reason | "'Title' isn't Downloaded, and Navidrome can't be reached" |
| Playback reaches what isn't Downloaded | "Not Downloaded" in place of the artist, the author or the Show. Play [goes on with the next that is](downloads.md#playback-reaches-what-isnt-downloaded) |
| No Source connected | "Connect a server in Soundfold on your phone, once you're parked" |
| Sign-in rejected | "Sign in again on your phone, once you're parked", above that Source's Downloads |
| Library loading for the first time | "Still loading your library", with whatever has arrived |

Lists switch to Downloads, and back, when next opened, so a short tunnel changes nothing on screen. The phone keeps showing everything, but in the car a short list that plays is better than a full one that mostly fails.

Any message that mentions the phone must [say to wait until it is safe](https://developer.android.com/docs/quality-guidelines/car-app-quality).

## What the car leaves out

- Dismissing a Parked Medium
- Undo and the way back after a jump. A replaced Queue is under Recent Queues
- Editing Up Next, the Queue or playlists
- Downloading, Subscribing and Fetching
- Sleep timer, lyrics, Episode notes and instant mix
- The Tracks view, which is too long to be useful there
- Suggestions on the car's own home screen, which the library doesn't support

## Building it on the library

- **Turn off `androidControllerOfflineError`.** It is on by default and replaces every list with an error when the phone is offline, which would hide the Downloads.
- **Return voice results as playable items, in the order to play them.** If the first result is a page, the library opens it and queues what is inside, in the page's order. That is wrong for an artist or genre, which are shuffled.
- **Use `handleTrackLoad` for taps,** so that the core starts playback under the usual rules for Parking and for checking for a newer Place.

## Still to prove

In the first Android Auto build ticket:

- "Play X on Soundfold" works with both Gemini and Google Assistant for an app installed outside the Play Store. Google doesn't say. If it doesn't work, the search box is the only way to search.
- How many rows a real car shows while moving. That settles the limit of 100.
- Which extra buttons stay visible, and which move into the "more" menu.
