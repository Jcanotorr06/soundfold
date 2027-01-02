# Failures and diagnostics

What a listener sees when something fails, what they can do about it, and what they can look at or export when they report a problem. There is no telemetry: Soundfold never sends any of this itself.

The core reports each failure as a [named, typed error](code-rules.md#effect), and the apps turn it into words from [`packages/text`](accessibility-and-text.md#text).

## When a failure is shown

| Level | When | Where |
| --- | --- | --- |
| Silent | Soundfold is still retrying, and nothing the listener asked for is affected | The [diagnostics record](#the-diagnostics-record) only |
| Status | Something is out of date, waiting or paused | On the item or Source it affects, until it clears |
| Notice | Something the listener just asked for failed, or what is playing stopped | The strip above the bottom bar, with an action if there is one |

Failures never open a dialog. Only playback and Downloads use Android's own notifications.

### Notices

- Show one at a time, and one per cause. A dead server that fails ten requests gives one notice.
- Don't repeat a notice until its problem has cleared and come back.
- The newest shows first, but anything else waits until an **Undo** that is counting down has finished. A newer **Undo** replaces it at once. A notice that another one covered comes back after it.
- A notice that has focus or the pointer isn't swapped for another, so that a press never lands on the wrong one.
- With a screen reader on, an **Undo** doesn't count down, so nothing waits for it.
- A failure has no time limit. It stays until it is dismissed or its problem clears.
- When adding stops at [the limit of the Queue](listening.md#what-goes-in-the-queue), the notice says how many Tracks were left out. It stays until it is dismissed or another Queue starts.
- When the server no longer has what was current or Parked, the notice says so by its title. That isn't a failure, so the diagnostics record leaves it out.
- A notice never takes focus. Whatever it offers can also be done from the item or from Settings.
- Time limits and screen readers follow the [accessibility rules](accessibility-and-text.md#design-rules).
- TV has no bottom bar. There, the strip sits just above the progress line in the player, and along the bottom of other screens.

## A Source can't be reached

The [library copy](library-data.md#the-copy-on-each-device) keeps working, so this is a status.

- **On Home and in that Source's Libraries:** after about 10 seconds of failed attempts, one quiet line, such as "Can't reach Audiobookshelf. Showing your saved library."
- **In Settings,** [the server's row and page](screens.md#the-page-of-a-server) show its status. The page explains what is wrong, and has when it was last reached, how many edits and positions are waiting to be sent, and **Try again**. The last successful check is saved on the device. Waiting favourites, playlist changes, bookmarks, Up Next changes and Dismissals count as edits. Each Book or Episode with a position still to send counts once.
- **Retrying:** continue while the app is open, less and less often up to five minutes apart, and at once when the network returns. **Try again** checks that Source immediately. When it answers with a working sign-in, the line clears and that Source's waiting work can continue.

The wording separates what Soundfold can tell apart: this device is offline, the server isn't answering, the server has an error, its certificate isn't trusted, or its version is too old. A rejected sign-in is a different problem, with [its own recovery](connecting-sources.md#recovering-or-removing-a-source).

The server error status also covers a server that answers a connection check while its Library requests keep failing. It clears once the Library check succeeds.

A browser hides the reason for a failed request. There, the server's page lists the likely causes, including [Audiobookshelf's `allowedOrigins`](connecting-sources.md#server-access-from-the-browser-app).

## Playback stops

### The connection drops

1. Show "Reconnecting…" and carry on by itself if the connection returns in time. The limit is 12 seconds if the item never started, or 2 minutes of silence if it had been playing.
2. After that, pause, keep the Place and offer **Try again**. Playback never starts by itself later, even if the server comes back.

“Reconnecting…”, and after the limit “Try again”, stand in place of the artist, the author or the Show. That is so in the player, the bottom bar, the current item on Home, the lock screen, the browser's media controls and the car. A notice also says why it stopped and offers **Try again**, and the play button does the same. On the phone, a Track, a Book or an Episode that isn't Downloaded follows [its own rules](downloads.md#playback-reaches-what-isnt-downloaded) instead.

A Book or an Episode can take longer to start, because the player may first [read a long MP3 up to the Place](playback-engines.md#android-playback). While that arrives, the 12 seconds don't run.

Both players also show "Reconnecting…" after 3 seconds of silence, even if no request has failed yet.

On Android, `react-native-audio-browser` [tries again by itself](https://github.com/radio-garden/react-native-audio-browser/blob/main/website/guide/errors.md#automatic-retry), and our player keeps the limits. The library's own 12 seconds start only at the first failure, so a server that never answers got about 22. They don't count while the phone is offline, and it waits 2 minutes for the next Track after the current one has ended, which here counts as never started. The library retries nothing in a browser, so the web playback engine has its own version.

On the Pixel 9 with the screen locked, music that couldn't start offered “Try again” after 12 to 13 seconds, also with a server that never answered. After a cut of 25 seconds, it carried on by itself about 4 seconds after the connection returned. During a cut of 126 seconds, it paused after about 2 minutes. It stayed paused when the connection returned, and Play carried on in 2 seconds. The lock screen and Google's Desktop Head Unit showed “Reconnecting…” and then “Try again”. The [measuring tool](measuring.md#android-player) repeats this.

In Chromium and Firefox, a cut of 100 seconds during playback carried on from the same place about a second after the connection returned. After a cut of 130 seconds, the player had stopped at 122 seconds and stayed stopped. Pressing Play carried on from the same place. The [journeys](journeys.md#web-app) repeat this with a controlled clock, for both limits.

### One item is broken

The Source works, but this file is missing or can't be played.

- **Track:** skip it with a notice, such as "Skipped 'Title': the file can't be played". After three in a row, stop, because something bigger is wrong. One notice then replaces the others. A Track that breaks partway counts too. A broken last Track ends the Queue. A [sleep timer](listening.md#sleep-timer) that would have ended by then, or with that Track, still stops the music.
- **Book or Episode:** stop, keep the Place and say why. Never skip part of a story.

**Ask the Source before calling a Track broken.** Navidrome answers a failed stream with [HTTP 200 and an error document](https://github.com/navidrome/navidrome/blob/v0.66.0/server/subsonic/api.go), so a rejected key looks like audio that can't be played. Downloads need the same check, or the error document is saved as audio.

The check is a request with the account, and waits up to 10 seconds. If the Source rejects the sign-in, the notice says so, without **Try again**, because signing in comes first. After that, another notice offers **Resume**. If the Source doesn't answer properly, playback stops as for a lost connection. If the account works but the server refuses one file, that file counts as broken. A Downloaded Track has nothing to do with the Source, so nobody asks it, and the file counts as broken. The same check is made for a Book or an Episode, so that a problem with the Source isn't blamed on the file.

Something that only failed to load while it was paused gives no notice, and nothing is skipped until the listener plays it. If the phone slept during the check, playback stops instead of going on with the next Track much later.

While the Source is asked, usually for less than a second, the lock screen, the browser's media controls and the car already show “Try again”. The app waits for the answer.

## A Download stalls

A **Downloads** page, opened from Settings and from the **Downloaded** filter, gives each unfinished Download one state. The item's own page shows the same one.

| State | When | What happens |
| --- | --- | --- |
| Waiting | No allowed network, no space, or the Source is unreachable. The state says which | Continues by itself |
| Retrying | No data for a minute | Continues from where it stopped, if the server allows it |
| Failed | Five attempts failed with the Source reachable, or the file is gone | Offers **Try again** and **Remove** |

- **Whether the Source is reachable** is asked with the account after each attempt that failed. If it isn't, the attempt doesn't count, and everything from that Source waits.
- **A rejected sign-in** shows as waiting for the listener to sign in again. Downloads then continue by themselves.
- **An album, a playlist or a Book** has failed once nothing of it is left that could still arrive. What did arrive is kept, and **Try again** is only about the rest.
- **What has failed stays so,** also after a restart, until the listener chooses **Try again** or Downloads something else that needs the same file. Opening the app doesn't try it again.
- **What it waits for** is said as "Waiting for Wi-Fi", or "Waiting for a connection" while cellular is allowed. Without enough space, it says how much has to be freed, and whether that is for the [storage limit](downloads.md) or because the phone is low on storage.

A Download the listener started gives one notice if it fails or runs out of space. However many run out of space, they give one together, which goes once none of them waits for that any more. The one for a failure offers **Try again**. An album gives one for all its Tracks, and a file that several Downloads need gives one for all of them. It comes back after a restart until it is dismissed, because a Download can fail while the app is closed. An automatic one only shows its state.

## Progress can't be verified

This happens when [the order of listening is unclear, or the saved position doesn't read back as sent](listening.md#syncing-listening-after-reconnecting). It can happen on any client that lost its connection while playing, not only after offline listening on the phone.

- Offer **Resume from this device** on the Book's or Episode's page, and in the player when it is opened. Show both positions: "This device: 3:12:40. Server: 2:58:05."
- Leave it out while that item plays on this device.
- Give no notice, because the listener can't act on it until they return to that item.
- Drop the offer once they play on from either position or mark the item finished.
- Progress that is only waiting for a connection isn't a problem. It just counts towards what is waiting in Settings.

A Queue has no such offer, because the one that loses becomes a Recent Queue.

## Soundfold itself breaks

- **A screen crashes:** show "Something went wrong" with **Reload** and **Export diagnostics**, and note it in the record. The player and the bars around the screen stay, and playback carries on where it can. Reload draws the screen again and leaves the rest of the app alone, since a reloaded page would stop playback and forget the sign-in.
- **The whole app closed unexpectedly:** note it in the record at the next start, and show nothing.
- **Settings can't be saved:** they still take effect, and Settings says that they last until Soundfold closes. The message goes once a later change is saved, and that change takes the unsaved ones with it.
- **A Recent Queue can't be read:** one notice says so. If it was damaged, it also leaves the list.
- **The saved library is damaged:** rebuild it from the servers without asking. If Places or unsent edits were lost with it, show one notice, because the servers can't replace those. When several things were damaged at once, one notice speaks for all of them.
  - On Android, a damaged database file is begun again with everything that can still be read except the library. That happens at most once per start, so a device whose storage is failing isn't worn out.
  - A browser replaces a damaged database itself and says nothing. A mark in `localStorage` says that there were Places or unsent edits, so that Soundfold can tell. Clearing the site's data removes the mark too, and gives no notice.

## The diagnostics record

**Settings → Diagnostics** shows recent problems in plain words with their times, and each Source's state. The technical entries are one tap further.

- It is always on, with no "detailed" switch, because a problem may not happen twice.
- It stays on the device, survives a crash or restart, and holds the last 7 days or 5 MB, whichever is less.
- The same problem within 10 minutes becomes one entry, with its first and last time and how often it happened. A server that is away for a day would otherwise fill the record.
- The recent problems leave out what the listener can't use, such as a command that failed because of a request that is listed too. The technical entries hold everything.
- An app that is closed while it is on screen or playing, without a chance to say so, counts as closed unexpectedly. On Android, that includes a forced stop. Closing or reloading a page doesn't count, and neither does taking the app over in another tab.
- **Clear** empties it. **Disconnect** removes that Source's entries. An entry is a Source's if it was written while asking that server, is about an item from it, or comes from an operation that only its Mediums have. Until that Source is connected again, a request that was still under way adds none.

### What may be written to it

Keep private details out when writing, not only when exporting. One missed field would otherwise leak.

- An entry is made of fixed, named fields. The only free text is a library's own error message.
- It never holds credentials, titles, people's names, search words, playlist names or Episode notes.
- Items are stored by their server ID. The list of recent problems looks up the title in the library copy, so the listener reads "“Title” couldn't be played" while the record holds only the ID.
- Strip addresses, account names and file paths from those error messages first. Take out too much rather than too little: whatever follows the start of an address or a path goes too, and so does anything in quotes. Navidrome's stream and cover addresses contain the sign-in details, and playback errors often quote them.

### What an export holds

**Export diagnostics** shows the exact contents, then makes one readable text file: a short summary, then the technical entries. It is in English on every device, because it is for whoever looks into the problem. What a server sends, such as its version or a file's type, is only kept if it looks like one.

| Removed or replaced | Kept |
| --- | --- |
| Server addresses, shown as "Navidrome server" | HTTP or HTTPS, and whether the address is local or public |
| Account names and device names | Soundfold version, app, device model, and system or browser version |
| Item IDs, shown as "Track 1" or "Book 2", the same throughout one export | Medium, audio format, positions and lengths |
| What a Queue, playlist or Library contains | Its size, such as "Queue of 214 Tracks" |
| What was Downloaded | How many Downloads there are, how many are unfinished, and how large they are together |
| | Server versions, error names, status codes, times and the settings that matter |

There is no switch to include private details. A listener can type a title in their report if it matters.

| App | How it leaves the device |
| --- | --- |
| Android phone, also for Android Auto | Android's share menu, which can save it to a file |
| Browser and Windows | Save the file, or copy the text |
| Android TV | A QR code with the summary only, as plain text that a phone camera can read. The full record stays on the TV |

### Reporting a problem

**Report a problem** opens Soundfold's issue form on GitHub, with only the Soundfold version and the app filled in. TV shows the link as a QR code. The form is `.github/ISSUE_TEMPLATE/problem.yml`, and GitHub reads it from the default branch, so a change to it works once it is on `main`. The listener attaches the export themselves, and the form reminds them that everyone can read it.

## Still to prove

- **TV stage:** a phone camera reading the summary's QR code from a normal distance.
