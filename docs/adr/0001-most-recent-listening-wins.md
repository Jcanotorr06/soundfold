# The most recent listening wins across devices

When two devices have moved on separately, Soundfold continues from the **Place** listened to most recently, for every **Medium**, and offers a quiet way back to the other one. Neither server detects conflicts: Navidrome replaces the whole **Queue** on every save, and Audiobookshelf overwrites progress during live playback without comparing times. So the rule has to live in the app.

## Considered options

- **Furthest position wins:** rejected because it undoes going back on purpose, such as replaying a chapter, and means nothing for a **Queue**.
- **Ask every time:** rejected because it interrupts listening for something that is usually obvious.

## Consequences

- An idle device checks for a newer **Place** before it plays, but starts from its own if the server doesn't answer within about a second.
- During live playback, only the playing device saves. If two play the same **Medium** at once, the one that started later saves, and the other keeps playing but stops saving until the listener next uses it. Without this, each would keep overwriting the other.
- A device that is playing is never changed by another.
- A **Queue** that loses becomes a **Recent Queue** on the device that held it.
- After listening without a connection, a device may save a pending **Place** on reconnect, even if the listener has stopped playback. If it cannot establish the order of listening, the server's **Place** stays shared and the device keeps its own for recovery. [Offline sync rules](../client-architecture.md#syncing-listening-after-reconnecting)
