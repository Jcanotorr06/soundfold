<p align="center">
  <img src="apps/web/public/icon.svg" alt="" width="112">
</p>

<h1 align="center">Soundfold</h1>

<p align="center">
  Your music, audiobooks and podcasts, from your own servers, in one place.
</p>

<p align="center">
  <a href="https://github.com/Jcanotorr06/soundfold/releases/latest">Download</a> ·
  <a href="docs/setup/browser.md">Browser setup</a> ·
  <a href="https://github.com/Jcanotorr06/soundfold/issues/62">What's planned</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img src="docs/images/home.webp" width="24%" alt="Home on a phone: a podcast episode to resume, with an audiobook and an album track waiting below it, each at its own position.">
  <img src="docs/images/player.webp" width="24%" alt="The player with a podcast episode, in colors taken from its cover. Small covers at the top lead back to the waiting audiobook and music.">
  <img src="docs/images/album.webp" width="24%" alt="An album's page, with buttons to play, shuffle and favourite it above its tracks.">
  <img src="docs/images/library.webp" width="24%" alt="The library showing podcasts, with unfinished episodes first and buttons to switch to music or books.">
</p>

Soundfold is a single place to listen to the music, audiobooks and podcasts on your own servers. It connects to [Navidrome](https://www.navidrome.org/) for music and [Audiobookshelf](https://www.audiobookshelf.org/) for audiobooks and podcasts, and treats all three as equally important.

> **Status: early.** The apps for Android phone and browser are on [GitHub Releases](https://github.com/Jcanotorr06/soundfold/releases). The [v1 spec](https://github.com/Jcanotorr06/soundfold/issues/62) sets out what each release contains.

## Why

Music apps tend to treat audiobooks and podcasts as odd-shaped albums, with weak progress sync, chapters and speed control. Audiobookshelf apps don't play music. Soundfold aims to replace both with one consistent experience on phone, desktop and TV.

## How it should feel

- **One home and one search** cover music, audiobooks and podcasts together, and each also has a library area shaped to suit it.
- **One player remembers your place in each.** Put on an album halfway through a book, and the book waits exactly where you left it. When the music ends, Soundfold offers to continue the book.
- **Your listening follows you.** Start on one device and resume on another at the same position, including your music queue.

## Planned for v1

- **Music:** gapless playback, ReplayGain, playlists and playlist editing, favourites, scrobbling through Navidrome, lyrics, and instant mix.
- **Audiobooks and podcasts:** progress sync with Audiobookshelf, chapters, speed remembered per book and per show, a sleep timer, configurable skip buttons, and automatic play of the next episode.
- **Audiobooks:** bookmarks, series and collections.
- **Podcasts:** subscribing to new shows, for Audiobookshelf admin accounts.
- **Offline:** downloads of all three on Android phones, with progress synced on reconnect.

### Platforms

v1 is released in stages:

1. Android phone and browser
2. Android Auto
3. Windows
4. Android TV

### Servers

Soundfold works with a current Navidrome release, Audiobookshelf v3 or later, or both. Each install connects to at most one of each.

It has no backend of its own. Your servers remain the source of truth, and anything they can't store stays on your device. Server administration, apart from subscribing to shows, stays in the servers' own web interfaces.

See the [browser setup guide](docs/setup/browser.md) to host Soundfold and connect your servers.

## Built with

TypeScript and React in a monorepo. Browser and Windows share a React DOM interface. Android uses React Native and Expo.

## Project docs

- [GLOSSARY.md](GLOSSARY.md): the words this project uses, and what they mean
- [AGENTS.md](AGENTS.md#guides): the list of guides, by what you are about to do
- [CONTRIBUTING.md](CONTRIBUTING.md): how to report a problem, suggest something or send a change
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): how we treat each other
- [SECURITY.md](SECURITY.md): how to report a vulnerability
- [Decision records](docs/adr): why the choices that are hard to undo were made

## Licence

Copyright © 2026 the Soundfold contributors.

Soundfold is free software under the [GNU General Public License](LICENSE), version 3 or, at your option, any later version. You may use, change, share and sell it, but if you give anyone a changed version, you must offer them its source under the same terms. It comes without any warranty.

**App Store exception.** As an additional permission under section 7 of the GNU General Public License version 3, you may convey Soundfold in non-source form through the Apple App Store, even though the store's terms add restrictions that the licence would otherwise forbid, provided that you meet the licence's requirements in every other respect, including offering the source. This does not cover files marked as borrowed under a copyleft licence.

**Name and icon.** The licence covers the code. The Soundfold name and icon identify the official builds, so please publish a fork under a different name and icon.

**Screenshots.** The covers in them belong to their owners, and the licence doesn't cover them.
