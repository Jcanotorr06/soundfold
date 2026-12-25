# Only Navidrome's public API

Soundfold talks to Navidrome only through its Subsonic API, including the OpenSubsonic additions. It doesn't use the private API behind Navidrome's own web page, even though that one can move a single **Track** in a playlist, edit smart-playlist rules and send live events.

The private API doesn't accept API keys, so Soundfold would have to keep the listener's password or a token made from it. It is undocumented, carries no promise of stability and has changed in ordinary releases. [Research](https://github.com/Jcanotorr06/soundfold/blob/research/navidrome-opensubsonic-api/docs/research/navidrome-opensubsonic-api.md#navidromes-native-api)

## Consequences

- Reordering a playlist sends the whole list again, after checking that nobody else has changed it.
- Smart playlists can be played but not edited.
- Changes on Navidrome are found by asking, not by being told.
- Navidrome is building a documented successor, API v1. Look at this again once it is declared ready and accepts API keys.
