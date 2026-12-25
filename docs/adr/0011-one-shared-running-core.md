# One shared running core

One TypeScript core runs the listening on every client: it Parks and resumes, checks for a newer **Place**, saves progress and holds edits until a server accepts them. Each app plugs in a player and storage, then draws the core's state and sends it commands. The core contains no React, although every interface is written in it.

These are the hardest rules in Soundfold, and they are mostly about timing: another device saving, a lost connection, an app that was killed. Running them once means they can't drift apart between Android and the browser. The hard cases can be tested without a phone or a browser. Android Auto also needs all of this to work with no screen open.

## Considered options

- **Shared rules only:** shared code answers questions such as "which **Place** is newer?", and each app does the running. Simpler to start, but the hard part would be written twice.
- **The core feeds the player one item at a time:** simpler players, but every join would depend on our TypeScript waking up in time, which is risky for gapless playback with the phone locked. The player gets the whole list instead.

## Consequences

- The interfaces between the core and the apps need designing before the first feature.
- Only one core may use a device's stored data, so the browser allows one active tab.

The [client architecture guide](../client-architecture.md#repo-layout-and-module-boundaries) records the packages and interfaces.
