# Listening

How Soundfold keeps a listener's **Place** in each **Medium**, what plays next, and how listening follows them between devices. The [shared core](client-architecture.md#the-core) applies these rules on every client.

## Places and Parking

One Medium is current. The others stay Parked until the listener finishes, replaces or Dismisses them.

- Every unfinished Book and Episode keeps its own position, not only the last one played.
- The device saves the Place in a Book or an Episode as often as [that in the Queue](#the-queue). Resuming changes the Place only once something is heard. When the app opens again, the current Book or Episode is there, paused at its Place.
- Soundfold sends the latest saved Place in a Book or an Episode to Audiobookshelf during playback and on pause. If the Source cannot be reached, the latest Place stays pending on the device, including through an app restart.
- Up to two Mediums can be Parked at once, with no time limit. The device saves which ones, and which was played latest, so they are still there after the app was killed.
- Playing another Book replaces the one that is current or Parked, and an Episode does the same.
- A Queue that has ended is Parked at its start once something else plays, because nothing else brings it back. A finished Book or Episode isn't Parked.
- Dismissing hides the offer to resume and keeps the position. A Dismissed Queue becomes a [Recent Queue](#the-queue). Adding music then starts a new Queue.

**Where a Dismissal applies.** Dismissing a Book or Episode applies on every device, because Audiobookshelf stores it. It also leaves "continue listening" in Audiobookshelf's own apps, and playing it again brings it back. Audiobookshelf's `items-in-progress` call ignores this, so filter its results. Dismissing music applies to that device only.

A Dismissal made offline is sent later, unless the Book or Episode was played on another device since. Audiobookshelf counts a Dismissal as a change of the progress, with a new time. So a newer time counts as listening elsewhere only if the progress isn't Dismissed, or if its position or finished state also changed. The Place itself stays as old as it was before the Dismissal.

## The Queue

- Starting new music replaces the Queue without asking, and offers [**Undo**](screens.md#notices).
- Each device keeps the last 10 Queues that were replaced or Dismissed, with their Places, as Recent Queues.
- **Undo** and Recent Queues both bring back the whole Queue: its Tracks, Place, shuffle and repeat. The current Queue then becomes a Recent Queue in turn. After **Undo**, music plays only if it was playing before.
- Shuffle and repeat belong to the Queue. A new Queue starts with both off, apart from one started with **Shuffle**.
- Music skips by Track and plays at 1×. Previous on the first Track goes to its start.
- The device saves the Queue when it changes. It saves the Place on every change of Track, pause and seek, and after every 5 seconds of playing. Each save is a whole one, so the app can be killed after any of them. When it opens again, the Queue is there, paused at its Place. Resuming a saved Track continues the same pass for [counting plays](library-data.md#edits).
- A Queue that has ended is kept too, still ended, and Play starts it over.
- The Queue belongs to one account. It goes with that account's other data when the listener [disconnects it or uses another](connecting-sources.md#recovering-or-removing-a-source).

### What goes in the Queue

- **Playing a Track** queues the list it is in, starting at that Track: an album, a playlist, Favourites or the Tracks view. From search, it queues the rest of the Track's album.
- **Adding.** Tracks, albums and playlists offer **Play next**, which puts them right after the current Track even when shuffled, and **Add to Queue**, which puts them last. Neither starts playback. If music is Parked, they go into the Parked Queue. With no Queue, they make one, paused at its first Track.
- **At most 5,000 Tracks,** so that Navidrome can [always save it](library-data.md#edits). A longer list queues 5,000, starting at the chosen Track. Shuffling one queues 5,000 picked at random. Adding stops at the limit and says so.

### Changing the Queue

- **The current Track plays on** whatever changes around it, without a gap or a restart.
- **Removing the current Track** goes on with the next one. If it was the last, the Queue is paused at its first Track, or goes around if it repeats. Removing the only Track leaves no Queue.
- **Shuffle** keeps the current Track, puts it first and mixes the rest. Turning it off puts the Tracks back in the order they were added, where the current one plays on. A Track added while shuffled then comes after the Track it was put behind.
- **Repeat** goes from off to the whole Queue, to the current Track, and back to off. Next and Previous still change Track while one repeats. While the Queue repeats, Next on the last Track goes to the first.
- **After the Queue has ended,** a change leaves it paused at its first Track, or at the first one that was added. It is current again, so nothing is offered in its place any more.

### What the server no longer has

- **Tracks** leave the current Queue, the Parked one and the Recent Queues, once [their removal is certain](library-data.md#keeping-the-copy-up-to-date). A Queue without any Tracks left goes.
- **A Book or an Episode** is no longer Parked. If it was paused, the Parked Queue takes its place.
- **What is playing** isn't cut off. It leaves when it ends, or when it is paused. The saved Queue already lacks it, so it isn't there after a restart.
- **Places** stay on the device but are no longer sent, because the server has nothing to keep them for.

This isn't a change by the listener, so it never makes this device's Queue the latest one.

### Instant mix

An instant mix is a new Queue of about 50 Tracks similar to a Track, album, artist, playlist or genre. It replaces the Queue like any other new music, ends like any other Queue, and needs a connection.

Navidrome finds the similar Tracks through outside services, so its answer can be short, empty or slow. Its default service, Deezer, [may close its public API](https://github.com/navidrome/navidrome/releases/tag/v0.66.0) as early as January 2027. Fill a short mix with random Tracks of the same genre, or by the same artist when there is no genre. If those run out, leave it short.

## Episodes and Up Next

Up Next is lined up by hand from any Show. Episodes can be added first or last, reordered and removed, and leave when finished, also when that happened in another app. One that is added again after it was finished stays until it is finished again. Playing some other Episode leaves Up Next alone. The interrupted Episode keeps its position but isn't put back in the list.

Adding an Episode already in Up Next moves it to the chosen end of the list.

When Up Next is empty, auto-play moves to the next unfinished Episode of the same Show that the server holds, published after the one just heard. It is on by default and can be switched off per Show. That only stops the Show's own next Episode, and Up Next still plays. The setting belongs to the device and the account.

Marking the current Episode as finished counts as hearing it to the end. If it was playing, the next one plays. If it was paused, nothing starts, and the next one is offered.

When auto-play passes over Episodes the server doesn't hold, an admin sees a brief notice, such as "Skipped 2 Episodes not on your server". Other accounts get none, because Soundfold can't see the gap for them. The notice uses the [stored feed](subscribing-and-fetching.md#episodes-the-server-doesnt-hold) and never waits for a new one. With no stored feed there is no notice.

### Where Up Next is stored

[Up Next](adr/0002-up-next-as-audiobookshelf-playlist.md) is a playlist named "Up Next" with the marker "Managed by Soundfold" in its description. Devices look for the marker, so a listener's own playlist with the same name is left alone. If two devices each made one, merge them. If it was deleted elsewhere, Up Next is empty.

Within each podcast library, the oldest marked playlist keeps its order and receives any missing Episodes from the others. Soundfold removes each copied Episode from its duplicate, and Audiobookshelf deletes that playlist once it is empty. The Shows library and the player present one list across all podcast libraries.

On the phone, additions, removals and moves work offline. On reconnect, read the latest Up Next and apply the pending edits by Episode identity. Keep unrelated changes from other devices. A move only affects an Episode still in Up Next. If one of the Episodes it was moved beside has gone, use the other when it is still there. An Episode that finishes offline leaves Up Next under the same rules as one that finishes online.

## When something ends

| What ends | What happens |
| --- | --- |
| Queue | Stop, and offer the most recently Parked Medium, with the other a tap away |
| Episode | Play Up Next, then the Show's next newer Episode, then stop and offer what is Parked |
| Book | Mark it finished, stop, and offer the next Book in the series, if there is one, then what is Parked |
| Sleep timer | Pause. No auto-play and no offers, and the Medium stays current |

The next Book is the first unfinished one with a higher number than the one just heard. A Book without a number has none, and one that was Dismissed isn't offered. An Episode that would follow but didn't start, such as after one that was marked finished while paused, is offered first. What ended, and so what is offered, is still there after the app was closed or killed.

A Book or Episode is finished when it reaches the end, when Audiobookshelf says so, or when the listener marks it. Playing it again starts from the beginning. Soundfold checks whether Audiobookshelf has finished the current Book or Episode while it is paused, so a short pause can still resume right away. The menu of a Book or an Episode can also mark it unfinished, leaving it at the beginning.

What follows may not be Downloaded while its Source can't be reached. Then [playback stops there](downloads.md#playback-reaches-what-isnt-downloaded).

How the offers look is in [Screens](screens.md#when-playback-ends).

### Sleep timer

It works for all three Mediums, for a number of minutes or to the end of the chapter, Episode or Track. It is used up once it fires. A timer in minutes fades out over its last 30 seconds. A timer set to the end of a chapter, Episode or Track stops exactly there, at full volume.

The minute timer counts elapsed time from when it is set. It stays set through seeks, pauses and changes of Medium. A timer set to an end is for the current Chapter, Episode or Track. Choosing another item or seeking to or past the chosen end turns it off. A Book without a Chapter at the current Place only offers minutes.

The volume comes back for the next play. A sleep pause keeps its Place, including at the end of a Chapter, Episode or Track. It does not finish a Book or Episode or remove an Episode from Up Next. At the very end of a Book or Episode, this device keeps the exact Place and sends it one millisecond earlier so that another device also treats it as unfinished. An armed timer lasts only while the app is running.

## Resuming

Music resumes exactly where it was. Books and Episodes go back a little, and this can be switched off:

| Resuming after | Goes back |
| --- | --- |
| A pause under a minute | Nothing |
| A longer pause | 10 seconds |
| An hour, a sleep timer or a move to another device | 30 seconds |

### Checking for a newer Place

Resuming within a minute of pausing is instant, unless the listener [changed the Queue](#the-shared-queue) meanwhile. After a longer pause, check for a newer Place in the same Medium first and [show playback as loading](screens.md#player). If the server doesn't answer within about a second, play from the device's own Place. What the listener does during the check, such as a pause or a seek, wins over its answer.

The first Play after the app started, also from a headset after the app was killed, checks both servers, unless both answered in the last 30 seconds. It goes on with the Medium listened to most recently on any device. A Book or an Episode that the listener chose by its name plays whatever was last.

When a check moves the listener a noticeable distance, a quiet notice offers [the way back](screens.md#notices), whether or not something plays.

- **Noticeable** is another Queue, Track, Book or Episode in the same Medium, or 30 seconds or more within the same one. Only another Medium being shown isn't, because the one from before is Parked. Neither is a Place in something that wasn't begun on this device.
- **The way back** leads to where this device was before the first move, also after several moves. A Queue that gave way is a [Recent Queue](#the-queue) until then. Going back makes this device's Place the latest, so the next check doesn't move the listener again.

## Across devices

[The most recent listening wins](adr/0001-most-recent-listening-wins.md), for every Medium.

- **Opening another device.** If it isn't playing, it shows the Medium listened to most recently on any device, paused at its Place. It never starts by itself. It looks when it starts, when the app comes back, and when a Source can be reached again. Once both servers have answered, it waits at least 30 seconds before it asks again.
- **Finding the most recent Medium.** Compare the times the two servers give. Correct for a wrong server clock only where its current time can be read, from the `Date` header of its replies. Browsers hide that header from a page at another address. A mistake here only changes which Medium is shown first, because nothing starts by itself.
- **Finding the newest Place in one Medium.** If the server had everything that was heard here, anything it got from another device since is newer, whatever the clocks say, even if the server gives it an earlier time than before. For a Book or an Episode that was heard here without the server having it, [the order is unclear](#syncing-listening-after-reconnecting). For the Queue, the clocks decide then, where they can be read. What a device saw before something was played on it is older than that.
- **A device that is playing** is never changed by another.
- **Two devices playing the same Medium.** The one that started later saves. The other keeps playing but stops saving until the listener next uses it. For music, [the shared Queue](#the-shared-queue) says how devices notice each other.
- **Two devices playing the same Book or Episode.** Audiobookshelf doesn't say what plays where, so a device compares the server's Place with the one it saved last. If another device saved since, the one that started later goes on saving, and the other one stops. Playing, resuming, seeking and setting a sleep timer count as starting. A pause doesn't, so a device that stopped saving doesn't save on pause either. For 15 seconds after it starts, a device takes it that it was the later one, because the other one can still be sending a save. If it hadn't reached the server for a minute, also when it has just started, the order is unclear. A device that stopped saving asks the server as soon as the listener uses it again, and only counts as out of reach if that fails. If the order is unclear, its Place [stays on the device](#syncing-listening-after-reconnecting).

### The shared Queue

Only a playing device saves the shared Queue: when the Queue or Track changes, on pause or Park, and about every 30 seconds. To follow that rule, each device has to notice the others.

A change to a Queue that isn't playing, such as adding an album while a Book plays, stays on that device until music next plays there. If another device has played music since, its Queue wins and the changed one becomes a Recent Queue, with the usual notice and **Undo**.

- **Noticing that.** With the first change, the device notes when the server's Queue was last saved. Before the changed Queue plays, it reads that again, also within a minute of pausing, and waits up to a second. Without an answer, or when the system resumes it, its own Queue plays. If the server didn't answer at the first change, the device compares the save with its own time of that change.
- **A Track tapped in the changed Queue** plays at once, because the listener chose it from that Queue.
- **Taking over.** Playing, resuming, also by the system after a call, seeking, skipping, repeating, setting a sleep timer or changing the Queue makes a playing device the latest. Pausing doesn't: a device that had stopped saving saves its Place on pause only if no device that started later is still playing. A pause by the system or the sleep timer never takes over.
- Removing the last Track doesn't empty the shared Queue, because nothing plays any more.
- Each device saves under its own name, such as "Soundfold on Pixel 9", as the client name (`c`) of the requests that share the Queue. The listener can change it in Settings. A notice can then say "Continued from Pixel 9". Audiobookshelf doesn't say which device saved, so for Books and Episodes it says "Continued from another device". Devices with the same name can't notice each other.
- Save and read the Queue by index, with `savePlayQueueByIndex` and `getPlayQueueByIndex`, so that a Track that is in it twice keeps its Place.
- When it starts, resumes or changes the Queue, a device reads who saved last and when. A save by another Subsonic app counts like one from another device.
- While playing, it checks `getNowPlaying` instead, because reading a long Queue every 30 seconds is wasteful. Match entries by account (`username`) and device name (`playerName`). Navidrome assigns `playerId` from the entry's position in the response, so it can change between reads. It also lists what is paused, which doesn't count. [Navidrome response code](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/album_lists.go#L211-L236)
- A device says what it plays with `scrobble` and `submission=false`: when it takes over and when its Track or Place in it jumps. When it pauses or stops saving, it takes that back with `reportPlayback`, the state `stopped` and `ignoreScrobble=true`, which counts no play. So an entry from Soundfold that is new or has jumped means that the device there is the latest. Other apps report every Track, so for them only a new entry does.
- When two devices start within a moment of each other, neither knows of the other yet. So each saves first and then says what it plays, and looks again after 5 seconds. If the other is there by then, the last save on the server decides.
- A request that fails is tried again after 5 seconds, and then about every 30 while music plays. A failed save on pause is tried again until the server has it, also after a restart, but less and less often, down to every 5 minutes. It is tried at once when the connection returns. Another device can have played in the meantime, so each new try [compares first](#syncing-listening-after-reconnecting).
- Navidrome takes everything that comes with one API key for one player. Two devices that share a key have one entry between them, which is why each needs [its own](connecting-sources.md#signing-in).
- A Queue can read as empty while another device is saving it, so read again before believing it.
- A shuffled Queue is saved in its shuffled order. Another device sees an ordinary Queue, and only the original device can un-shuffle it.

Two clients on one account used different `c` values against Navidrome 0.65.0 and 0.66.0 in Docker. Each read the other's Queue save with `getPlayQueue`, which returned the writer's name in `changedBy`. After both sent `scrobble` with `submission=false`, each read two `getNowPlaying` entries with distinct `playerName` values, even when both played the same Track. This worked with a separate API key per client and with the same password using a fresh salt for each request. [Issue #184](https://github.com/Jcanotorr06/soundfold/issues/184)

## Syncing listening after reconnecting

The most recent listening wins here too. This section applies to any client that lost its connection while playing, though only the phone can start listening offline. Keep the device's Place, when the listening happened, and the last known server state. Read the current Place before writing any offline progress. When reliable evidence shows which listening was most recent, use that Place. A server write time can differ from the time someone listened. If the order is unclear, keep the server's Place as the shared Place and retain the device's Place for recovery. Reconnecting never changes audio that is already playing.

- **Music.** Compare offline listening with the latest Navidrome Queue before saving. Read a temporarily empty Queue again as above. The last save time is a server write time: that Queue can have been heard long before, but never after. So the device's Queue wins if the server still has the one that the device last saved or read, or if the server's was saved before the music here stopped. That last needs a server clock that [can be read](#across-devices). Without one, the server's Queue is never overwritten. Music that still plays on this device goes on sharing its Queue. The exception is when the listener last used it without a connection, and another device that plays now saved after that, or can't be ordered. Then this device plays on without saving. If the device loses the comparison, keep its Queue as a Recent Queue. Report offline plays independently of which Queue wins, using the original play times and the [rules for counting plays](library-data.md#edits).
- **Books and Episodes.** For each Book or Episode whose position on the device wins, send only its latest winning position and read the saved position and time back. [Testing Audiobookshelf](https://github.com/Jcanotorr06/soundfold/issues/29#issuecomment-8051537493) found that it can stamp the first offline progress with server time and can misread times on a server outside UTC. Sending one position avoids an earlier position taking that first write. The device's Place wins if the server still has the one that the device knew or sent. If the server has another one, and the device hadn't reached it for a minute, no clock settles the order, because the server's times can be off by hours. That is unclear, as is a saved position that doesn't read back although nothing else was saved. The device then keeps its Place without sending it, also through a restart, and shows and resumes the server's, until the listener plays on from either or marks the item finished. Moving in it while it is paused settles nothing yet, but playing then goes on from there. If the server gets another Place meanwhile, that one is shown and offered against, whatever time it has. Keep progress pending through connection failures and compare again on reconnect.
- **Recovery.** On an affected Book or Episode, offer [**Resume from this device**](failures-and-diagnostics.md#progress-cant-be-verified) and show both positions before the listener taps. A displaced Queue is available through Recent Queues. Resuming either one starts a new listening session under the usual sync rules. Resuming a Place that was finished on this device marks the item finished.

## Settings

| Setting | Belongs to | Starts as | Choices |
| --- | --- | --- | --- |
| Speed | Each Book and each Show, from one default for Books and one for Shows | 1× | 0.5× to 3×, in steps of 0.1 |
| Skip lengths | One back and forward pair for Books and one for Shows | 15 seconds back, 30 forward | 5, 10, 15, 30, 45 or 60 seconds |
| Going back when [resuming](#resuming) | Books and Episodes | On | On or off |
| [Auto-play](#episodes-and-up-next) | Each Show | On | On or off |
| [Automatic Downloads](downloads.md) | Each Show, on Android phone | Off | On or off |
| Sleep timer | The player | Off | 15, 30, 45 or 60 minutes, a custom time, or the end of the chapter, Episode or Track |
| ReplayGain | Music | Automatic | [Automatic](playback-engines.md#replaygain-on-every-client), always by album, always by Track, or off |
| [Hidden libraries](screens.md#hiding-a-servers-libraries) | The device | None | Any of a server's libraries but the last one of a Medium |
| Downloads over cellular | The device, on Android phone | Off | On or off |
| [Storage limit](downloads.md) for Downloads | The device, on Android phone | 10 GB | 1, 2, 5, 10, 20, 50, 100, 200 or 500 GB |
| Device name | The device | The model of the phone, or the browser and its system, such as "Firefox (Windows)" | Up to 60 characters |
| Volume | The player, in the browser and on Windows | 100% | 0% to 100% |

Soundfold syncs none of these between devices, nor shuffle and repeat.
