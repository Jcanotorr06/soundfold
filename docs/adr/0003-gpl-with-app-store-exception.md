# GPL-3.0-or-later, with an App Store exception

Soundfold is licensed under GPL-3.0-or-later. A changed version that someone publishes must stay open, and code can be borrowed from the GPL clients around it, such as Feishin and the Audiobookshelf app. Apple's store terms have clashed with the GPL before, so an additional permission allows the App Store. That keeps iOS possible.

## Considered options

- **MIT or Apache 2.0:** rejected because they allow closed forks and rule out borrowing from GPL clients.
- **AGPL-3.0:** adds a duty to offer the source of a changed version that people use over a network. Rejected in favour of the plain GPL that Navidrome, Audiobookshelf and most of their clients use. The accepted gap: whether serving the browser app to someone counts as giving them a copy is disputed, so someone hosting a changed version might claim they owe no source.
- **A contributor agreement:** rejected as a barrier to contributing. Without one, relicensing beyond "or later" needs the consent of everyone whose code remains.

## Consequences

- Only a copyright holder can grant the App Store exception, so it can't cover borrowed GPL code. That code stays in its own marked files, which an iOS app would have to replace or get permission for.
- Borrowing AGPL code would bring its network clause to the combined app, so it needs the owner's approval.
- Every app shows its licence and a link to its source.
- Dependencies must be compatible with GPL-3.0. That rules out `react-native-track-player` v5, whose licence forbids sharing it.
