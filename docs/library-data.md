# Library data

How each device holds, refreshes, searches and changes what is in a **Library**.

## What is shared and what stays separate

Tracks, albums, Books, Shows and Episodes each keep their own types, fields and rules. Where Mediums mix, as in home, search and Parked covers, they share only a small summary: Medium, title, second line, cover, dates and what a tap does. Only the code that talks to a server knows that server's formats. The rules are shared TypeScript, and each app supplies storage and network access.

- **One Library per Medium.** Merge a server's separate libraries of the same kind. A [setting on each device](screens.md#hiding-a-servers-libraries) can hide one of them from browsing, search and home.
- **Ebooks.** Leave out Audiobookshelf items that have no audio.
- **Other people's playlists.** Show Navidrome playlists that others made public, with the owner's name. They can be played but not edited, and don't appear on home. Navidrome also sends an administrator everybody's private playlists. Leave those out.

## The copy on each device

Every client keeps a [copy of the library list](adr/0009-library-copy-on-every-device.md), and search, sorting and home use it. It holds Episode titles, dates and durations. Episode notes load when the Episode is opened. The browser's copy survives a reload and is used again after signing in to the same account.

While the app runs, the core holds the list in memory, and storage only saves and loads it. Playback never waits for the list to load, so that the car starts quickly.

[Measured](measuring.md#android-library) with 50,000 Tracks in 1,005 albums on December 26, 2026:

| | Pixel 9 | Chromium on a PC |
| --- | --- | --- |
| Everything arrives from the server | 23 s, over Tailscale | 5 s, from the same PC |
| The app starts | 0.14 to 0.4 s | Not measured |
| Stored albums can be used after that | 0.2 s | Under 0.1 s after signing in |
| Everything stored can be used | 4.9 s | Not measured |
| Reading the stored Tracks and checking them with Schema | 2.3 s, against 0.1 s for only reading the JSON | Not measured |
| Sorting the Tracks when their view first opens, on December 28 | 0.4 s by name, then 0.1 s for another order | 0.1 to 0.3 s |
| Memory | 190 MB for the whole app | 68 MB of JavaScript memory |

Stored Tracks are checked with Schema even though it takes most of 2.3 seconds. The albums can already be used by then, and the check finds a damaged record before it reaches the screen. The TV stage measures a TV.

On a new device, fill home first with a few quick requests so that something can be played, then load the rest behind a thin progress line. They ask for the 20 newest albums and Books, the newest Episodes, and whatever was begun. After 10 seconds without an answer, or if one fails, the library loads without them. Search covers what has arrived and says that it is still loading. One slow server never holds up the other's results.

Cache covers by the server's cover ID or the item's last change, not by address. Password sign-in to Navidrome puts a new salt in every address. Covers of another account are dropped when a different one connects. Each Source keeps its covers apart, so that connecting one never drops the other's.

## Keeping the copy up to date

Show stored data at once and update it in place, without a spinner. Check when the app is opened or returned to. Pulling down, or a refresh button, [forces a full check](screens.md#refreshing), which asks for everything in the table without waiting for its time. Books and Shows are still compared first, and only those that changed are read in full. One that an older app stored, without the kinds of audio that its files are, counts as changed once. An app that was started without a screen leaves the lists of music, Books and Shows until it is opened, and [checks for new Episodes](downloads.md#checks-while-the-app-is-closed) read only the Shows with automatic Downloads turned on.

| Data | When it is read again |
| --- | --- |
| Progress, bookmarks, favourites, the Queue, Up Next and playlists | Every time the app is opened or returned to |
| The Tracks of a playlist | When its `changed` date differs. Whenever the app is opened or returned to for the listener's own smart playlist, which gets a new date each time it is read, and for a playlist that lists fewer Tracks than it counts |
| The music list | When Navidrome's `getScanStatus` shows that a new scan has finished |
| The Books and Shows lists | At most once an hour, comparing each item's `updatedAt`, unless a live event says that something changed |

While the app is open and visible, listen to Audiobookshelf's live events and ask Navidrome every 3 minutes whether a scan has finished. Events can be missed, so treat them only as a prompt to check, and still check once an hour. Events come in bursts: check 10 seconds after the first, and at most about once a minute while they go on. Audiobookshelf tells only the account that changed a collection, so other accounts see that change at the hourly check. Read a Show's Episodes again only when the Show itself has changed.

Add and update items as each part of the list arrives. What the listener looks at stays where it is on the screen. At the top of a list, what is new appears there. Remove what is missing only after reading the whole list, and only if the server finished no scan meanwhile. An item that couldn't be read keeps its last good version.

Never treat a failed or unexpectedly empty reply as "everything was deleted". That also goes for a single one of a server's libraries: if it had something and is suddenly empty, its disk is probably missing, so everything in it stays until the library has something again or is itself removed. Navidrome's search hides its own errors, so at the end of each list ask for the last item again and the one after it. Its order of artist roles changes between reads, so sort those before comparing.

When something is gone from the server, it quietly leaves lists, [Queues](listening.md#what-the-server-no-longer-has) and home. If it was current or Parked, a short notice says so. Confirmed removals also [remove the Download](downloads.md) after any ongoing playback finishes. Don't match it to a similar item: [Tracks keep their IDs](https://github.com/Jcanotorr06/soundfold/issues/29#issuecomment-8051537493) through renames, title and Track number edits, and moves.

## Search

One ranked list for all three Mediums, ignoring capitals and accents. No Medium gets a head start.

1. The exact name, then names that start with the words, then names that contain them, then near misses for small typos.
2. Within each step, a match on the item's own name beats one on its artist, author, narrator or series.
3. Between equals, recently played or favourited items come first. After that, artists, albums, Books and Shows come before single Tracks and Episodes.

- **What it finds.** Artists, albums, Tracks, playlists and genres. Books, authors, series and collections. Shows and Episodes. Episodes match by title only, not by their notes.
- **Names.** Punctuation doesn't matter either: "acdc" and "ac dc" both find "AC/DC". "The" counts as part of a name, so "The Beatles" contains "beatles" but doesn't start with it.
- **Several words.** Each has to be found, in any order. They can be spread over an item's own name and those of its artist, author, narrator or series.
- **Small typos.** One letter that is wrong, missing or too many, or two neighbors that changed places, in a word of 4 letters or more. Two of those in a word of 8 or more. The first letter has to be right, and so does a word with a number in it. The last word can still be unfinished.
- **Recently played.** The latest play comes first. Then come favourites that were never played, and then the rest. What plays meanwhile changes the order only when Search opens again or its box is cleared, so results don't move while somebody types or reads.
- **At most 200 results.** When there are more, the list says that these are the best ones.

The core notes every name once, when Search first opens, and again when a library has changed, but at most once a second. Playing something doesn't count as a change. It then looks only at names with a word that fits, and stops once it has more than 200 of the better matches. It works in turns of about 6 ms in a browser and 12 ms on Android, so that the app can draw and handle touches in between. Each letter interrupts the search for the letters before it.

[Measured](measuring.md#android-library) on December 30, 2026 over a made-up library of 50,000 Tracks and 2,000 Books, with 10,000 Episodes on the phone and 600 in the browsers:

| | Pixel 9 | Browsers on a PC |
| --- | --- | --- |
| Results for the first letter | 2.9 to 3.6 s, with noting every name. That begins when Search opens | 0.1 to 0.4 s, some seconds after Search opened |
| Results for each letter after that | 0.01 to 0.25 s | 0.03 to 0.13 s |
| The longest time that touches wait | 0.12 s once, while names are noted, then 0.04 s | Not measured |
| Frames that came late while typing | 2 to 5%. 99% took at most 31 ms | None in Chromium and Edge, 0 to 6 of about 85 in Firefox |

## Artists and genres

- **Artists** come from the server's own list. Those without an album aren't shown, because Navidrome also lists people who only wrote or produced something. A Track or album names its artists by ID, so a page can find every artist of a duet.
- **Genres** come from the albums, and a genre's name is also its ID. Navidrome gives an album the genres of its Tracks.
- **Their dates** are the latest of their albums. An artist's last play also counts Tracks on somebody else's album.

## Authors, series and collections

- **Authors and series** are those that the Books name. Audiobookshelf keeps them apart for each of its libraries, so Soundfold joins them by name, ignoring capitals. If only one of them has a picture, that one is shown.
- **Collections** keep their own IDs, so two with the same name stay apart. Their Books stay in the order that the server gives.
- None is shown without a Book to hear. Their dates are the latest of their Books.
- Renaming an author, a narrator or a series doesn't always change the `updatedAt` of its Books. The check therefore also compares the names that the server lists with each Book.
- **Unfinished Books** are those begun and neither finished nor Dismissed, the latest first, using the Book's [Place](listening.md#places-and-parking) even while it is waiting to be sent. The "Recently played" sort goes by the time that Audiobookshelf last saved progress.

## Shows and Episodes

- **When a Show is read again.** When its `updatedAt` or its number of Episodes differs from what the device has. During a scan, Audiobookshelf can save the date before the new Episodes are there, so the number is compared too. A Show's Episodes always arrive together with it.
- **Edits to an Episode.** Changing its title or date in Audiobookshelf doesn't change the Show's `updatedAt`. The device sees such an edit once the Show changes for another reason. Its notes are always the latest, because they are read each time.
- **New Episodes** were published in the last 30 days and haven't been started. One without a date isn't known to be new, and one dated in the future isn't new yet. An Episode counts as started once it has any progress, or was marked as finished.
- **Unfinished Episodes** follow the same rule as unfinished Books. New Episodes and **Unfinished only** also go by the [Place](listening.md#places-and-parking) on the device, so all three change as soon as an Episode is played or marked. **Unfinished only**, on a Show's page, hides only what is finished, so it also keeps Episodes that weren't started.
- **Titles.** An Episode without one goes by its file's name.
- **Notes** can hold HTML that anybody wrote. `packages/core` turns them into paragraphs, lists, links, bold and italic, and the apps draw only those. They never put a Source's HTML on a page. Only web and email addresses become links, and pictures are left out. Only the first 100,000 characters are read.

## Sorting

The core sorts every view, so the order is the same on every device.

By year, date published, recently added or recently played, the newest comes first. In the browser's table, each column of Tracks can also be turned round. Items without a value come last either way. Equals are in order of name. By album, the Tracks of each one are in the order on the record. On the page of a series, its Books go by their number in it, and those without a number come last.

### Names

Sort by the name the server supplies for sorting, so that its own choice of ignored words stands. The two servers differ:

| Server | Field | Leading words ignored by default |
| --- | --- | --- |
| Navidrome | `sortName` | The El La Los Las Le Les Os As O A |
| Audiobookshelf | `titleIgnorePrefix`, or `nameIgnorePrefix` for a series | The A |

So "La Bamba" sorts under B in music and under L in Books. Audiobookshelf may write the name as "Good Book, The". Where a server supplies none, ignore a leading "The", "A" or "An".

Ignore capitals and accents, and compare numbers by value, so that "Track 2" comes before "Track 10". The order is the same on every device, whatever its language, because Soundfold compares names itself instead of asking the browser or phone.

## Edits

An edit shows at once and is stored on the device until the server accepts it, even if the app closes. If the server refuses it, undo it and show a short notice. Retry after a failed connection, never after a refusal.

Book bookmarks are kept with the listener's Audiobookshelf account. Saving, renaming and deleting one all use the edit queue. A refresh brings in changes made on other devices while keeping the edits that are still waiting to be sent.

Soundfold saves a pending edit before sending it. It keeps the server's last confirmed state and pending edits in one atomic record per account, and applies the pending edits on top of each refresh. A restart restores the pending edits with the confirmed state. On a lost reply, an edit that sets a value checks the server before sending again.

- **Playlists.** Adding Tracks can wait for a connection. Removing or reordering them, and deleting a playlist, need one, because Navidrome removes Tracks by position and a late removal could hit the wrong one. Check that the playlist hasn't changed just before writing. Smart playlists play but can't be edited, because Soundfold uses [only Navidrome's public API](adr/0010-public-navidrome-api-only.md).
- **Adding to a playlist.** Added Tracks go at its end, and the same one can be added again. After sending, read the playlist back, because Navidrome leaves out Tracks it doesn't have and still answers "ok". If nothing was added, that is a refusal. After a lost reply, also read the playlist before sending again. The Tracks have arrived if they are next to each other more often than when it was last read. If another device added the same Tracks in the meantime, Soundfold takes those for its own rather than add them twice. A playlist that can't be read keeps its last good version and holds up no other.
- **Favourites.** Tracks, albums and artists can be favourites. Audiobookshelf has none for Books and Shows. Star ratings aren't used. Navidrome can accept a request for a missing item without saving it, so Soundfold reads favourites back before treating the change as accepted.
- **Long lists.** Navidrome takes just under 10,000 Tracks in one request, and none of a longer one. Soundfold adds to a playlist in parts of 5,000, each sent once the one before is confirmed. A Queue has to go in one request, which is why [its length is limited](listening.md#what-goes-in-the-queue).
- **Plays.** A Track counts once each time through after half its length or four minutes of audio heard, whichever comes first. A seek adds no listening time. The Track, its album, artists and genres move in **Recently played** as soon as the play is saved on the device, including when the Source is unreachable. That order uses the latest of the device's plays and the dates in its copy of the library. The device keeps the last play of each album, and of the 2,000 Tracks played most recently.
- **Sending plays.** Keep unsent plays with their original times. Navidrome counts a repeated report twice and can answer "ok" without saving it. Save that a submission was attempted before sending it. Check the Track's last-played time after an "ok" or a lost reply. An unchanged older time means that the server didn't save the play. After an "ok", that is a refusal. After a lost reply, the submission most likely never arrived, so check the time once more and send it again, up to five times in all. If the reply was lost and a newer time hides the answer, leave the play in the device's history and end the attempt.
