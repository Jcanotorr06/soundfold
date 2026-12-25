# Soundfold

Soundfold is a single place to listen to the music, audiobooks and podcasts on your own servers. It connects to [Navidrome](https://www.navidrome.org/) for music and [Audiobookshelf](https://www.audiobookshelf.org/) for audiobooks and podcasts, and treats all three as equally important.

> **Status: planning.** There is no app to install yet. Open decisions are tracked on the [v1 map](https://github.com/Jcanotorr06/soundfold/issues/1).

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

## Built with

TypeScript and React in a monorepo. Browser and Windows share a React DOM interface. Android uses React Native and Expo.

## Project docs

- [GLOSSARY.md](GLOSSARY.md): the words this project uses, and what they mean
- [Branches and releases](docs/branching-and-releases.md): how a change becomes a release
- [Client architecture and parity](docs/client-architecture.md): what the apps share and how changes reach each surface
- [Accessibility and text](docs/accessibility-and-text.md): what every screen must do for all listeners, and how its words are written
- [Code rules](docs/code-rules.md): the standards code meets, and what checks them
- [Testing](docs/testing.md): what is tested where, and what CI runs
- [AGENTS.md](AGENTS.md): instructions for coding agents

## Licence

Copyright © 2026 the Soundfold contributors.

Soundfold is free software under the [GNU General Public License](LICENSE), version 3 or, at your option, any later version. You may use, change, share and sell it, but if you give anyone a changed version, you must offer them its source under the same terms. It comes without any warranty.

**App Store exception.** As an additional permission under section 7 of the GNU General Public License version 3, you may convey Soundfold in non-source form through the Apple App Store, even though the store's terms add restrictions that the licence would otherwise forbid, provided that you meet the licence's requirements in every other respect, including offering the source. This does not cover files marked as borrowed under a copyleft licence.

**Contributing.** By contributing, you agree to license your work under these terms, including the App Store exception. You keep your copyright, and there is nothing to sign.

**Name and icon.** The licence covers the code. The Soundfold name and icon identify the official builds, so please publish a fork under a different name and icon.
