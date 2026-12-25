# Subscribing and Fetching

How an admin adds a **Show** and brings in **Episodes** the server doesn't hold. Audiobookshelf allows this only for admin accounts, so nobody else sees any of these controls.

Both need a connection to the server and aren't queued while offline.

## Subscribing

- The Shows library has an **Add a Show** button. It searches the podcast directory and accepts a pasted feed address.
- When search doesn't find a Show, it offers "Look for this in the podcast directory".
- A directory result opens the Show's normal page, with its description, its full Episode list and a **Subscribe** button in place of play. Shows already on the server are marked, and tapping one opens it.
- With several podcast libraries, Subscribing asks which one to use and remembers the choice. With only one, it doesn't ask.

## Which Episodes arrive

Subscribing Fetches the latest Episode without asking, and turns on automatic Fetching of new ones.

- **Fetch the latest Episode before any older one.** Audiobookshelf looks for Episodes newer than the newest one it holds. Holding only an old one makes the next check bring in newer ones nobody asked for ([`runEpisodeCheck`](https://github.com/audiobookshelf/audiobookshelf/blob/v3.0.1/server/managers/PodcastManager.js#L341-L352)).
- **Leave the server's limit of three new Episodes per check as it is.** An admin can Fetch any that were missed.
- **Never turn on the server's option to delete old Episodes.** It also deletes every listener's progress on them.

## Episodes the server doesn't hold

Admins see them on the Show's page only, in the same list by date, with a **Fetch** button instead of play and [the artwork dimmed](accessibility-and-text.md#design-rules). They never appear on home, in search or in New Episodes.

The page opens at once with the Episodes the server holds and the last feed that was read, then reads the feed again.

- Fetching leaves the listener where they are. The row shows that the Episode is on its way, then becomes an ordinary one. If it fails, the row says so and offers **Fetch** again.
- An Episode on its way can't be played or added to Up Next. Nothing plays by itself when it arrives.
- Several can be selected and Fetched together, with "select all". Show the count first, with the total size where the feed gives it.

TV [leaves out](tv-interface.md#what-tv-leaves-out) most of this, and Android Auto all of it.

## Managing a Show

The Show's page has one admin control: **Fetch new Episodes**, on or off. It also shows when Audiobookshelf has turned this off after repeated feed failures.

Two things stay in Audiobookshelf's web page: importing a list of Shows from another app, and removing a Show. Removing affects everyone on the server, and most admin accounts can't do it by default.

## Still to prove

The ticket that builds Subscribing must prove the order of Fetching on a real server, because it comes only from reading the source. Fetch the latest Episode, then an older one, and check that the next automatic check brings in nothing else.
