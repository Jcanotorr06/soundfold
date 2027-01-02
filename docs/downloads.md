# Downloads

Downloads are on Android phone only in v1.

- **What to Download.** Offer individual Tracks, albums, playlists, full Books and individual Episodes that the Source holds. Download from the item's page or the player's more menu. An album or playlist Download takes the Tracks listed when the listener starts it, and one added later isn't Downloaded. It isn't offered until the library has arrived the first time, because Tracks could be missing. Keep the original audio, and a Track's lyrics with it. A Track the phone [can't play as it is](playback-engines.md#original-or-converted-audio) is Downloaded converted. Such a Book or Episode only streams, and its page says why it can't be Downloaded. Until the library knows what kind of audio it is, the page says neither. A Book is available offline when all its audio files are ready.
- **In several Downloads.** A Track that is in more than one, such as an album and a playlist, is stored once. Removing one of them keeps its file until no other needs it. A Track's own menu is about a Download of its own: for a Track that is only there with its album, it offers **Download**, which keeps the Track when the album's Download is removed.
- **A Book or an Episode** is Downloaded from Audiobookshelf file by file, as the server has it, and without opening a playback session. So it never stops what streams, and the server doesn't take it for listening. Audiobookshelf allows this only for accounts that may download, which its admin decides.
- **A Book that has changed.** Its Download is kept with the number of files that it had. If the library's Book has other files by now, in number or by more than a second in length, it streams, because its Chapters and its Place would be wrong in the old ones.
- **Playing one.** Whatever is Downloaded plays from its file, and the server isn't asked first. That also holds while the Source can't be reached or has rejected the sign-in.
- **When the app is killed.** A Download is saved before its file is asked for, and forgotten before its file is removed. Only a file that has arrived whole counts as Downloaded. So at the next start, what is missing is moved again, half a file is carried on, and a file that no Download asks for is removed. Nothing is removed while the saved Downloads can't be read. If they are damaged or lost, the whole files say what was Downloaded, each as a Track, a Book or an Episode of its own, and as the listener's.
- **Gone from the server.** Once the server [has confirmed](library-data.md#keeping-the-copy-up-to-date) that it no longer has something, its Download goes without a notice, after any playback of it ends.
  - **An album or a playlist** loses only the Tracks that are gone.
  - **An album that is gone while its Tracks are still there,** as after its tags changed, leaves each of them as a Download of its own. The server still has the audio.
  - **A playlist that is gone** takes its Download with it, apart from Tracks that another one needs.
  - **While the library copy is new,** as after a damaged one was rebuilt, it can't tell a Download that it never listed from one in a library whose disk is missing. Older Downloads that it lacks then stay for as long as one of the server's libraries is empty.
  - **Hiding a library** removes nothing.
- **A file that has disappeared** from the phone no longer counts as Downloaded, so it streams, and it is moved again. Soundfold notices when it is played, and when the app is opened or returned to.
- **One after the other.** Files are moved one at a time, those of both Sources together. The notification counts them all.
- **Files of an unknown size.** A server doesn't say how large a conversion gets. Its Download begins if there is any space left, and stops about a second after it goes over the limit. What arrived of it is then removed, and it waits until at least that much fits.
- **Network.** Downloads [continue in the background](#in-the-background). Use Wi-Fi by default. On cellular, start or resume transfers only when **Downloads over cellular** is enabled in Settings. Pause pending transfers when the network stops meeting that setting and resume when it meets it again.
- **Automatic Downloads.** Downloads start in manual mode. The listener can opt in per Show, which belongs to the device and the account. While the app is closed, [checks](#checks-while-the-app-is-closed) look for new Episodes of these Shows.
  - **What comes.** Download Episodes published after opt-in once the Source has Fetched them, by the date in their feed. Leave out one without a date, one dated more than an hour ahead, one that is finished already, and one that only streams. Older Episodes can be Downloaded on request.
  - **What goes.** Remove an automatic Download when the listener finishes the Episode, on any device, but not before it stops playing on this one, nor while its page offers to [**Resume from this device**](failures-and-diagnostics.md#progress-cant-be-verified). Keep unfinished Episodes and manual Downloads until the listener removes them, unless the Source confirms that the audio is gone.
  - **Keep Download** makes an automatic one the listener's own, so that it stays once it is finished. It is on the Episode's page and in its menu.
  - **No second time.** One that was removed, by the listener or once finished, isn't Downloaded again by itself, also if it then counts as unfinished.
  - **Turned off,** nothing new is Downloaded. What is there stays until it is finished or removed. Turned on again, it starts anew from then.
  - **No notice.** The listener didn't ask for that Episode, so a failed or waiting one [only shows its state](failures-and-diagnostics.md#a-download-stalls).
- **Storage.** Use private app storage with a limit of 10 GB, which [Settings](screens.md#the-downloads-page) can change from 1 to 500 GB. Settings also shows how much space Downloads use, unfinished files included. If a Download would exceed the limit or Android reports low storage, it waits and shows how much has to be freed, at least. Other Downloads that fit go on. An album, a playlist or a Book begins with the files that fit, because the server says how large each is only when its turn comes, and waits as a whole once one doesn't. Freeing space or raising the limit lets it continue by itself. Lowering the limit removes nothing. When something other than Soundfold frees space on the phone, Soundfold notices within a minute while it runs, and otherwise once it is opened. [Stalled and failed Downloads](failures-and-diagnostics.md#a-download-stalls) each show a state.
- **While a Source is unreachable.** Keep cached Library results visible, mark playable Downloads, and keep the [**Downloaded** filter](screens.md#only-what-is-downloaded) one tap away in each Library. A failed refresh keeps the Downloads. Playback [stops at what isn't Downloaded](#playback-reaches-what-isnt-downloaded).

## Playback reaches what isn't Downloaded

When a Source can't be reached, playback stops at the first Track, Book or Episode that isn't Downloaded. That goes for the Queue, Up Next and a Show's next Episode. The Queue and Up Next keep their order, and nothing is skipped or called broken.

- **Whether it can be reached.** The Source itself is asked, whatever the phone says about its network, because a server at home can answer without the internet. If it answers, playback goes on as a stream.
- **What the listener sees.** "Not Downloaded" stands in place of the artist, the author or the Show, also on the lock screen and in the car. A notice says "'Title' isn't Downloaded, and Navidrome can't be reached."
- **The offer.** The notice has **Play next Downloaded** if something that would have followed is Downloaded. It follows the Queue as it is, so also shuffled, and around to the start if the Queue repeats. For Episodes it looks through Up Next, then the Show's later Episodes if [auto-play](listening.md#episodes-and-up-next) is on. If nothing is found, as always after a Book, the notice has **Try again**.
- **Play in the app** tries the same one again.
- **Play on a headset, the lock screen or in the car** can't show an offer. It asks the Source for up to 3 seconds and goes on from where it stopped if that answers. Otherwise it plays the next Downloaded one, or does nothing if there is none.
- **When the connection returns,** nothing starts by itself. Play goes on from where it stopped.
- **A [sleep timer](listening.md#sleep-timer)** that ends meanwhile still counts, so nothing starts after it.

If the connection went only just before, the phone may first try for as long as [for any lost connection](failures-and-diagnostics.md#the-connection-drops). The lock screen and the car then say "Try again", and everything else is the same.

## In the background

[Our own Kotlin](adr/0017-own-kotlin-moves-downloads.md) moves the files, in the way that Android allows at that moment:

| | Android 14 and later | Android 10 to 13 |
| --- | --- | --- |
| Started while the app is open | Goes on with the screen locked and the app closed, for hours | The same |
| Started by a check while the app is closed | In turns of about 10 minutes | The same on 12 and 13. As long as it takes on 10 and 11 |
| After the allowed network was gone | Carries on once it is back | The same. On 12 and 13 in turns of about 10 minutes, until the app is opened |
| After Android killed the app | Android starts the app again, which carries on | The same |
| After the listener's **Force stop** | Nothing happens until they open the app, which then carries on | The same |

- **Carrying on** means from the last byte that arrived. Navidrome and Audiobookshelf both allow it for original files, and say when a file has changed, which then begins again. Navidrome can't do it the first time it converts a Track, so that begins again too.
- **Only on an allowed network.** When Wi-Fi goes and cellular isn't allowed, the transfer stops at once, also when music keeps the app running. It then waits, and doesn't count attempts as failed until there is an allowed network again.
- **Notification.** While Downloads that began in the open app are under way, one silent notification shows "Downloading 3 of 12" and a progress bar. It names no titles, because it can show on the lock screen. A tap opens Soundfold. Downloads that a check began have none, except on Android 10 and 11, where the service needs it.
- **Permission.** From Android 13, showing it needs the listener's permission. Ask once, at the first Download or when automatic Downloads are turned on for a Show, and start that Download without waiting for the answer. One that comes by itself never asks. Without the permission everything works the same, and Android still lists Soundfold among its active apps.

### Checks while the app is closed

- **How often.** Soundfold asks for a check 3 hours after the one before it ended. Android decides when it really runs: never sooner, often some minutes later, much later while the phone sleeps, and less often for an app that is rarely opened. If Soundfold is open just then, Android asks again within an hour.
- **Only for automatic Downloads.** Android starts nothing while no Show has them on.
- **What a check does.** It starts the app without a screen. Within 4 minutes, it asks Audiobookshelf what the listener has finished and which of these Shows have changed, and reads only those. The rest of the library waits until [the app is opened](library-data.md#keeping-the-copy-up-to-date). Then it removes what was finished and begins to Download what is new. It never touches the player.
- **How long the app stays.** Once a check is done, the app stays while anything Downloads, and for as long as Android lets it after something was played, so that a headset can go on with it. Otherwise it ends. Android stops a check after 10 minutes and starts it again, which then ends at once.
- **The app itself** starts as it always does. So it also checks the sign-in of both Sources, and sends Places and edits that were waiting.
- **Network.** Android waits for any connection. Without one that the setting for Downloads allows, a check ends before it looks at any Show.
- **When it fails,** nothing is shown, and the next check tries again. [Diagnostics](failures-and-diagnostics.md#the-diagnostics-record) has an entry. A rejected sign-in shows once the app is opened. A check waits until a renewed sign-in is saved before it ends.
- **What stops them.** After a **Force stop**, none runs until the app is opened. Android's **Restricted** battery setting for the app can stop them too. Restarting the phone or swiping the app away doesn't.

### Measured

On January 1, 2027, on emulators with Android 10 and 17, with the screen locked, on battery and in deep sleep:

| | Android 10 | Android 17 |
| --- | --- | --- |
| 65 minutes for one file | Finished over one connection, the same as sent | The same |
| App killed partway | Running again after 2 seconds, from the same byte | The same |
| Wi-Fi gone for 45 seconds, cellular there | Nothing over cellular, then from the same byte | The same |
| Check with the app closed, which began a transfer | Yes | Yes |

Checks were tried on January 2, 2027, on an emulator with Android 17, with the app ended and a few minutes between checks. A transfer of 30 seconds finished before the app ended. Play on a headset went on after the check. A sign-in renewed by a check still worked in the app. A check stayed planned after a restart of the phone. Both switching it off and a Force stop removed it.

Android 12 and 13 weren't tried. What the table says about them follows from Android's documentation.

The same on the Pixel 9, with and without music, and how often checks run overnight, is still to be measured. [Measuring](measuring.md#downloads-in-the-background) says how.
