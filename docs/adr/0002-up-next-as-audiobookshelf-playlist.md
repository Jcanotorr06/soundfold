# Up Next is stored as an Audiobookshelf playlist

**Up Next** has to follow the listener between devices, Audiobookshelf has nothing meant for it, and Soundfold has no backend of its own. We keep it in a personal Audiobookshelf playlist, which any ordinary account can edit, rather than only on each device.

## Consequences

- The playlist is visible and editable in Audiobookshelf's own apps, so Soundfold must accept changes made there.
- An Audiobookshelf playlist covers one library. A listener with several podcast libraries gets one playlist for each, and the order between them stays on the device.
- Audiobookshelf deletes a playlist when its last item is removed and refuses to hold the same **Episode** twice, so Soundfold recreates the playlist when needed.
