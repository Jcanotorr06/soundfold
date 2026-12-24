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

TypeScript and React in a monorepo, with React Native and Expo.

## Project docs

- [GLOSSARY.md](GLOSSARY.md): the words this project uses, and what they mean
- [Branches and releases](docs/branching-and-releases.md): how a change becomes a release
- [AGENTS.md](AGENTS.md): instructions for coding agents
