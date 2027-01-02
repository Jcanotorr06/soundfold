# Screens

What home, the library, search and the player show, and what a tap does, on the phone, in the browser and on Windows. The [prototype](https://github.com/Jcanotorr06/soundfold/tree/prototype/home-search-player/prototypes/home-search-player) shows it: open take D.

[TV interface](tv-interface.md) and [Android Auto](android-auto.md) set what those two do differently. How it all looks is in [Visual design](visual-design.md).

## Home

1. **Three lines.** The current Medium, biggest, then up to two Parked ones. Each has its cover, title, artist, author or Show, Place and progress line, and a Book also its Chapter. The play button of the current one resumes it, and its cover opens the player. A tap anywhere on a Parked one resumes it, and × Dismisses it. While playback has a problem, [other words](failures-and-diagnostics.md#playback-stops) stand in place of the artist, author or Show, here and in both players.
2. **Pick up again.** Other unfinished Books and Episodes from any device, mixed with this device's Recent Queues, latest first. It goes by when each was last heard.
3. **New Episodes.** Episodes published in the last 30 days that haven't been started, newest first. It goes by the date an Episode was published, so an old one that was just Fetched doesn't appear.
4. **Just added.** The 20 newest albums and Books together, by the date the server got them. A large import can fill the row for a while.
5. **Playlists.** The listener's own, in order of name.

Below the lines, each section is one sideways row of covers, so that a long one doesn't push the next out of reach. Empty sections disappear. Before anything has been played, a short welcome takes the place of the lines.

A Parked Medium can be Dismissed only on home, so it can't happen by accident.

## Getting around

On the phone, the bottom bar holds Home, Library and Search, each an icon with its name below. It is attached to the edge, and the collapsed player floats just above it as a card. The page shows around the card. Neither hides on scrolling. [Settings](#settings) opens from the gear in the top corner of Home.

### Long names

On the phone, a title gets one line in lists, in rows of covers and on Home, and so does the name of who made it. A long one is cut off, so that it doesn't change the layout. In a row of covers of several Mediums, the name goes below the Medium instead of beside it, because there is no room for both. The whole title is on the item's page, or at the top of its menu for a Track. [At larger text sizes](accessibility-and-text.md#design-rules) they wrap.

Names that can't be read elsewhere, such as Chapters and bookmarks, always wrap. So do the headings of pages and the title in the open player.

### Open player

On the phone, the player slides up over the screen it was opened from. Three things close it and return there: swiping down, the button at its top, and Android's back button. A swipe first scrolls what has been scrolled down, and closes the player only when it starts at the top. On the progress line, only a sideways drag seeks. Closing it doesn't stop playback.

A tap on the playback notification opens the player, also when the app was closed. Home is then behind it.

### Collapsed player

One row, 64 dp high: the cover, title and artist, play, next, and a small cover for each Parked Medium. A Book or Episode has forward in place of next, and a Book shows its Chapter in place of the artist.

- Tapping the cover or the title opens the player. One tap on a Parked cover resumes it.
- The circle of the play button is drawn smaller than the area that responds to a tap, and its icon a little smaller than next, so that neither button outweighs the other. Forward is larger, so that its seconds can be read.
- With two Mediums Parked, next gives way, so that the title keeps its room.
- [Once something has ended](#when-playback-ends), the card says so and has a small cover for each offer instead of its controls and its progress line.
- Progress is a thin, straight line along the card's edge. It can't be dragged, and screen readers skip it. Moving through a recording, and previous, are in the player.
- Title and artist get one line each, and a long one is cut off. [At larger text sizes](accessibility-and-text.md#design-rules) they wrap and the card grows.
- A thin border keeps the card's edge visible where the page has the same color, as in dark mode without a cover, or in a Windows contrast theme.
- What has focus stays clear of the card, also when the card or a notice appears. While a screen reader is on, the phone's screens end above the card, because the app can't tell what the reader moves to.
- On home, the card appears once the three lines have scrolled away.

In the browser and on Windows, navigation is at the top, with Settings in it, and the three lines sit side by side. A full-width bar at the bottom has every control, with the [progress line](visual-design.md#progress-line) and the Parked covers. Its list button opens a side panel that can stay open while browsing. A window narrower than 768 pixels uses the phone's layout. That limit grows with the browser's text size. Until the bar has room for all of it in one row, it has two.

Closing the Windows app saves the Place and quits. There is no tray icon.

## What a tap does

- Anything with contents opens its page: album, playlist, artist, Book, author, series, collection or Show. Only a Track or a play button plays. A Track [brings its list into the Queue](listening.md#what-goes-in-the-queue).
- An Episode opens its notes. Its row has a play button and an Up Next button. The Up Next button on the row and page offers to add the Episode first or last. On home, the play button is on its cover, and Up Next is in its menu.
- A Parked line, Pick up again, Recent Queues and Parked covers resume straight away.
- A double-click or double tap that starts music, resumes something, or Dismisses a Parked Medium, counts as one tap.

## Pages

Every page has the same shape: cover, title, a line or two about it, the main buttons, then what is in it.

| Page | Buttons | Then |
| --- | --- | --- |
| Album | Play, Shuffle, Favourite, Download | Its Tracks |
| Playlist | Play, Shuffle, Download | Its Tracks |
| Artist | Instant mix, Favourite | Their albums |
| Genre | Instant mix | Its albums |
| Book | Play or Resume, Download | Chapters |
| Author, series, collection | | Its Books |
| Show | Speed, auto-play, automatic Downloads, and an "Unfinished only" filter | Its Episodes, newest first |
| Episode | Play or Resume, Up Next, Download | Its notes, then the Show's other Episodes |

An artist's albums are those by them and those with a Track by them, the newest year first. A genre's albums are in order of name. An author's Books are in order of name too, a series lists its Books [by number](library-data.md#sorting), and a collection keeps [its own order](library-data.md#authors-series-and-collections).

Below its buttons, a Book or an Episode can offer to [**Resume from this device**](failures-and-diagnostics.md#progress-cant-be-verified). The player has that offer below the title.

A Book's page names its authors, who reads it, its year and its length. A button for each series says which Book of it this is, and opens the series. Each Chapter shows how long it is. One without a name is called by its number.

Download and automatic Downloads are on Android phone only. Once something has a Download, **Remove Download** takes its place, in the menu and on the page, also while it is still under way. One that has failed also has **Try again**, which menus call **Try Download again**. An [automatic one](downloads.md) also has **Keep Download**. Below the buttons, the page of an album or a playlist says how far it is, such as "Downloaded 3 of 12", and then "Downloaded". The page of a Book or an Episode gives the share, such as "Downloaded 40%", because its files are few and large. Both say "Waiting to Download" before anything arrives, and [what it waits for, that it is retrying, or that it has failed](failures-and-diagnostics.md#a-download-stalls) when it stalls. One that [only streams](downloads.md) has no Download button, and says why there instead. Its menus leave Download out. A Track's row shows a clock while its Download waits, an arrow in a circle while it is under way, two turning arrows while it is retrying, an exclamation mark once it has failed, and a filled circle with an arrow once it is Downloaded. A Book and an Episode have the same mark, in rows, in search and in the corner of their covers, and so do the covers of Pick up again and the rows of the Queue. A screen reader says it in words. Admins get [more on a Show's page](subscribing-and-fetching.md#managing-a-show).

### Menus

Each item has a menu button. Holding the item, or right-clicking it in the browser and on Windows, opens the same menu as a shortcut. A menu leaves out what doesn't apply.

| Item | Menu |
| --- | --- |
| Track, album, playlist | Play next, Add to Queue, Add to playlist, Start an instant mix, Go to album, Go to artist, Download |
| Book | Mark as finished or unfinished, Go to Book, Go to author, Download |
| Episode | Add to Up Next, first or last, Mark as finished or unfinished, Go to Show, Download |
| Artist, genre | Start an instant mix |
| In the Queue or Up Next | Move, and Remove. In the Queue, also Play next and Go to album |

A playlist's menu in the Playlists view starts with Play and Shuffle. **Add to playlist** lists the playlists that the listener can edit, except the one whose own menu it is, and is left out when there are none.

A Track or album by several artists has **Go to** with the name of each. On an artist's own page, the menus leave that artist out. Books do the same with their authors. **Go to Book** isn't in the menu of the Book's own page, and **Go to Show** isn't on the page of the Show or of one of its Episodes.

A playlist the listener owns can also be renamed and deleted.

## Library

One tab, switching between Music, Books and Shows at the top. It reopens on the Medium last browsed.

A row of tabs or pills stays on one line. When it doesn't fit, it scrolls sideways to the edges of the screen, like a row of covers, and a cut-off tab shows that there is more. Choosing a tab, or going back to one, brings all of it into view, unless it is wider than the screen. In the browser and on Windows, a tab that gets keyboard focus does the same, and the row has no scrollbar. The filters in [Search](#search) work the same way.

| Library | Row at the top | Views |
| --- | --- | --- |
| Music | Recent Queues | Albums, Artists, Tracks, Playlists, Genres, Favourites |
| Books | Unfinished Books | All, Authors, Series, Collections |
| Shows | Unfinished Episodes | Shows, New Episodes, Up Next |

The Favourites view has separate lists for Tracks, albums and artists. Its Tracks play in the order shown. The heart is available on a Track row and in the player, and on the tile and page of an album or artist.

A playlist by somebody else shows whose it is, in the view and on its page. An empty playlist, whoever owns it, has no menu and no Play.

An artist or genre is shown by its own picture, or else by the cover of its first album. An author, series or collection is shown in the same way, with its first Book.

Each unfinished Book or Episode in the row shows its progress as a line, and how much is left.

An Episode in a list shows when it was published, then how long it is, how much is left, or that it is finished. It also names its Show, except on the page of that Show or of one of its Episodes. An Episode's own page has a button that opens its Show.

Views sort by name, recently added or recently played, in [the same order everywhere](library-data.md#sorting). Albums also sort by year. New Episodes start with the latest published, and also sort by name or recently added. Up Next keeps its own order.

One button, **Sort by**, chooses the order. It is an outlined pill with ⇅ and the current order, such as "⇅ Name", which keeps it apart from the filled pills that switch what is shown. On the phone, a screen reader says "Sort by, Name". It is at the end of its own line, below the views. On Android phone, the [**Downloaded** filter](#only-what-is-downloaded) is at the start of that line. In Favourites it shares the line with Tracks, Albums and Artists when there is room, and otherwise drops below them. On Android phone it is always below them. On the phone it opens a sheet like an item's menu, with the current order checked, and in the browser and on Windows the browser's own list.

In the browser and on Windows, the address holds the Medium, the view and its order, so that going back finds all three. With only one Medium, it leaves that out. On a Show's page, it holds **Unfinished only**.

### The table of Tracks

In the browser and on Windows, the Tracks view and playlists are a table. Selecting a heading sorts by that column, and selecting it again turns the order round. When there is no room for every column, the dates go first, then the album, then the artist, which moves below the title. **Sort by** still offers each order.

A playlist starts in its own order, which only **Sort by** brings back. Play and a click play the Tracks in the order shown.

- A click or Enter plays from that Track. It never selects.
- Ctrl+click, the box in front of a Track, or Space selects it or lets it go. Shift+click and Shift with the arrows select everything in between. Ctrl+A selects all, and Escape lets all go.
- The arrows, Page Up, Page Down, Home and End move between Tracks. Tab goes on to the buttons of the current one.
- While something is selected, a bar offers Play next, Add to Queue and Add to playlist for all of it. So does the menu of any selected Track. The menu of another Track is for that one, and lets the selection go.
- Dragging a selected Track takes all that is selected to the Queue's panel or its button, which adds them at the end. Without a Queue, nothing can be dragged. Everything that dragging does is in the menu too.

### Only what is Downloaded

On Android phone, each library has a **Downloaded** filter: a filled pill below the views, which a screen reader calls "Downloaded only". It is one switch for Music, Books and Shows, and stays as it is until the app closes.

- **In every view and order,** it leaves what is Downloaded, and each album, playlist, artist, genre, author, series, collection or Show with something Downloaded in it. How it was Downloaded doesn't matter: an album with one Track that is there for a playlist is shown. A Book counts once all its files are there.
- **Inside,** only what is Downloaded is listed and counted. Play, Shuffle, Play next, Add to Queue and Add to playlist take only that. **Download** is still for the whole album or playlist.
- **Orders are those of the whole library.** An artist or a Show that was played last is first, also when what was played isn't Downloaded.
- **The pages that open from there** have the same filter on, and the pill to take it off for that page, which says "Downloaded only" there. A page that was opened from Home, Search or the player has neither, and shows everything. A Book's page has no pill either, because there is nothing to leave out.
- **The rows at the top** follow it too. Recent Queues are those that go on with a Downloaded Track, and resuming one brings back all of it. Up Next lists its Downloaded Episodes, in its own order.
- **What plays after an Episode** doesn't follow the filter.
- **With nothing Downloaded,** the screen says "Nothing here is Downloaded."
- **The [Downloads page](#the-downloads-page)** is one tap away below the filter while it is on, with how much space Downloads use and how many are unfinished. The back button returns to the library.

### Refreshing

On the phone, pulling down the library or Home looks for changes. In the browser and on Windows, a **Refresh** button does the same, beside the library's heading and at the end of Home. In the library it asks the server of the Medium that is shown, and on Home both. [What is read](library-data.md#keeping-the-copy-up-to-date) is the same either way. Nothing else changes until something new arrives, and a server that doesn't answer is reported in [its usual line](failures-and-diagnostics.md#a-source-cant-be-reached).

### Hiding a server's libraries

When a server has several libraries for one Medium, the server's page in [Settings](#settings) lists them, each with a checkbox. An unchecked one is left out of the library, Search and Home on this device. The last checked one can't be unchecked. Something from a hidden library still opens and plays from a Queue, a playlist or a Parked line.

## Search

One [ranked list](library-data.md#search), best match first whatever its Medium. Each result [names its Medium](accessibility-and-text.md#design-rules), and filters narrow the list to Music, Books or Shows. With only one Medium there are no filters.

- **A tap** plays a Track and queues the rest of its album from there. Anything else opens its page. Each result has the heart, the buttons and the menu that it has elsewhere.
- **How much was found** is above the results, and a screen reader says it. While a library is still loading, it also says that search covers what has arrived so far.
- **Going back** finds the same words, filter and results, until the app closes. On the phone, a page opened from a result stays in Search, so the back button returns there.
- **Ctrl+K** puts focus in the search box and selects its words, so that typing replaces them. A link to Search puts focus on the heading, like any other page.

## Player

One cover-first layout for all three. Only the buttons and the list change, and the list is always last.

| Medium | Main controls | Buttons |
| --- | --- | --- |
| Track | Previous, play, next | Favourite, sleep timer, lyrics, Queue |
| Book | Back, play, forward | Speed, sleep timer, bookmark, Chapters |
| Episode | Back, play, forward | Speed, sleep timer, notes, Up Next |

While Play [waits to hear about a newer Place](listening.md#checking-for-a-newer-place), its button turns a ring, here, in the collapsed player and on home. It is already the pause button then, and pressing it stops the wait.

The open player's **Sleep timer** shows the time left while it is active. Open it to choose a different time, enter custom minutes, or turn it **Off**. The available choices follow [Listening](listening.md#sleep-timer).

- **The Queue** opens at the current Track. Tapping a Track plays it. Each one has a handle to drag it by, and its menu moves it up or down without dragging.
- **Up Next** shows the same ordered list in the Shows library and the Episode player. Each row has a drag handle and a menu to move the Episode up or down or remove it.
- **Lyrics** open where the Queue list does. Timed ones follow the music, and tapping a line jumps there. Plain ones just scroll. The button is hidden when Navidrome has no lyrics for the Track. It reads them from the listener's own files and looks for none online. Word-by-word timing and translations aren't shown.
- Shuffle, repeat and Recent Queues are in the Queue list.
- **Add bookmark** captures the current spot in the Book and suggests a title using the Chapter and time. Change the title or accept it, then save. Saved bookmarks appear above the Chapters in time order. Tap one to jump there, or use its menu to rename or delete it. Books without Chapters have a Bookmarks list of their own.
- **Recent Queues** take the place of the Tracks in the Queue list while their button is on. A Queue has no name, so each one shows the cover, title and artist of the Track it goes on with, and which one that is, such as "Track 3 of 12".
- Bookmarks are for Books only. Audiobookshelf can't tell which Episode a bookmark belongs to.
- Parked covers sit at the top, beside a "more" menu for the rest: add to playlist, instant mix, Download, mark as finished, and go to the album, artist, Book, author or Show.

## When playback ends

The ended item steps aside, and what to carry on with is offered in [the agreed order](listening.md#when-something-ends). Each place says what has ended. On home the first offer takes the big line, the player shows the offers as covers, and the bottom bar shows them small. A next Book says which series it is from. With nothing to offer, the ended item stays, and Play starts it over.

Nothing plays by itself. The offers stay until something is played or Tracks are [added to the Queue](listening.md#the-queue) that ended. They can't be Dismissed. Parked Mediums not chosen then become ordinary lines again. In the browser, Space scrolls the page while there are offers, and an open side panel waits until something plays.

## Notices

One small strip just above the bottom bar, or above the collapsed player when there is one, on every screen. In the full-screen player it sits across the bottom edge of the cover, or above the offers when something has ended.

- **Undo**, after a Queue is replaced: 10 seconds.
- **The way back**, after [a jump from another device](listening.md#checking-for-a-newer-place) or a tap on a Chapter or bookmark: until a minute has been listened to.

[Failures and diagnostics](failures-and-diagnostics.md#notices) covers failure notices and which notice waits for which. Every notice also has a button that dismisses it. Time limits pause under the [accessibility rules](accessibility-and-text.md#design-rules).

## Settings

Settings is one short list that says how each server is doing and what is set now. A row opens a page of its own, a change takes effect at once, and nothing needs saving.

| Group | Rows |
| --- | --- |
| Sources | Navidrome and Audiobookshelf, each with [its status](#the-page-of-a-server) |
| This device | Appearance, with the theme and whether motion is reduced, and Device name. On Android phone also [Downloads](#the-downloads-page), with the space they use and how many are unfinished |
| Playback | Music, with ReplayGain. Books and Shows, each with its speed and skip lengths. A switch for going back a little when resuming |
| Support | Diagnostics, and About with the version |

- **Only what can be used.** The rows under Playback for the Mediums of a Source that isn't connected are left out. Their values are kept for when it is.
- **Going back.** Every page of Settings has an arrow before its title. Settings itself has one where it opens from Home, and not where it is in the navigation.
- **In a wide window,** Settings is one centered column.
- **Appearance** shows System, Light and Dark as cards with a small picture of each theme, and [Reduce motion](accessibility-and-text.md#design-rules) as a list.

[What each setting starts as](listening.md#settings) is listed with the playback rules. TV keeps its own layout, which is still to be designed.

### The Downloads page

On Android phone only. At the top are the [storage limit](downloads.md), with how much space Downloads use, and **Downloads over cellular**. Below, it lists every unfinished Download, those of music first and then the oldest first, with its cover, title, kind and [state](failures-and-diagnostics.md#a-download-stalls), in the same words as the item's own page. A tap opens that page, and for a Track its album. The back button returns to the list. Each has **Remove**, and one that has failed also has **Try again**. Something that has left the library is still listed, without its title, so that it can be removed.

### The page of a server

| Status | Color | When |
| --- | --- | --- |
| Connected | Teal | The last check was answered |
| Checking… | Grey | The app has just opened, or the listener asked for a check |
| Offline, Can't be reached | Grey | The network or the server is away, which usually passes by itself |
| Sign in again, Needs attention | Red | Only the listener can solve it |
| Not connected | No dot | The row opens the [sign-in form](connecting-sources.md#signing-in) |

A colored dot repeats the words and never stands alone. While something is wrong, the row also says how many changes are waiting, as in "Can't be reached · 2 changes waiting".

The page has the server's name once, with its status. Below it are [what is wrong](failures-and-diagnostics.md#a-source-cant-be-reached) and one button: **Check connection**, **Try again** or **Sign in again**. Then come the account, the server address and when it was last reached, what is waiting to be sent, and [its libraries](#hiding-a-servers-libraries). [**Disconnect**](connecting-sources.md#recovering-or-removing-a-source) is last, by itself.

## With only one Source

Mediums without a Source disappear completely: no line, library, filter or prompt to connect the other server outside Settings.
