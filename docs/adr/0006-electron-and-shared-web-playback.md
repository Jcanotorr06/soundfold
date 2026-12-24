# Electron and shared web playback

Use Electron for Windows and run the same React DOM player and web playback engine in Windows and the browser. Electron displayed Soundfold's own name in the Windows media controls and volume mixer during the side-by-side test, and the owner accepted the larger installer and higher memory use. The shared engine carries the same playback requirements into both clients, with Windows integrations in the shell. [Windows shell comparison](https://github.com/Jcanotorr06/soundfold/issues/26#issuecomment-8047464310)

The [client architecture guide](../client-architecture.md#browser-and-windows-playback) records the playback requirements and verification cases.
