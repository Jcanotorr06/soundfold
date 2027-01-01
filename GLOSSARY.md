# Soundfold

Soundfold is a single place to listen to music, audiobooks and podcasts held on a listener's own servers, treating all three as equally important.

## Language

### Listening

**Medium**:
One of the three kinds of listening: music, audiobook or podcast.
_Avoid_: Mode, content type, media type

**Place**:
Where a **Medium** was left: for audiobooks and podcasts, the **Book** or **Episode** last played and the position in it; for music, the whole **Queue**, its current **Track** and the position in that.
_Avoid_: State, progress, bookmark

**Park**:
To set a **Medium** aside with its **Place** intact while another **Medium** plays.
_Avoid_: Pause, stop, suspend

**Dismiss**:
To stop being offered something to resume, while keeping its **Place**.
_Avoid_: Hide, put away, remove

**Queue**:
The ordered **Tracks** that music is playing through. Only music has one.
_Avoid_: Playlist, now playing, play queue

**Recent Queue**:
A **Queue** that was **Dismissed** or that another one replaced, kept with its **Place** so it can be brought back on the same device.
_Avoid_: History, previous queue

**Instant mix**:
A new **Queue** of **Tracks** similar to a chosen **Track**, album, artist, playlist or genre.
_Avoid_: Radio, station

**Up Next**:
The **Episodes** a listener has lined up by hand to play next, from any **Show**.
_Avoid_: Queue, episode queue, playlist

### Library

**Source**:
A listener's connected account on a Navidrome or Audiobookshelf server.
_Avoid_: Provider, backend

**Library**:
Everything a **Source** holds for one **Medium**, as a single collection even when the server divides it.
_Avoid_: Catalogue, collection, folder

**Track**:
A single playable piece of music.
_Avoid_: Song, title, item

**Book**:
A single audiobook, played as one continuous work however many files it is made of.
_Avoid_: Title, item, album

**Show**:
A podcast as a whole, made up of **Episodes**.
_Avoid_: Podcast (for a single show), feed, series

**Episode**:
A single playable instalment of a **Show**.
_Avoid_: Item, track

**Subscribe**:
To add a **Show** to an Audiobookshelf **Source** so that it **Fetches** the **Show**'s new **Episodes**.
_Avoid_: Follow, add podcast

**Fetch**:
To have an Audiobookshelf **Source** bring in an **Episode** it doesn't hold yet.
_Avoid_: Get, download, import

**Download**:
To keep a copy of something from a **Source** on the device, for listening offline.
_Avoid_: Fetch, save, sync
