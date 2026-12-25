# A copy of the library list on every device

Every client keeps its own copy of each **Library**'s list: names, creators, durations and dates, but no audio. Search, sorting and home work from that copy with one set of shared rules, instead of asking the servers for each screen.

The two servers search and sort differently, and Audiobookshelf only searches one of its own libraries at a time, so ranking all three **Mediums** together has to happen in the app anyway. With a copy, that ranking is instant and still works when a server is slow or down. On Android the copy is also the base for offline listening. In the browser and on TV it is a cache that can be lost and loaded again.

## Considered options

- **Ask the servers each time:** nothing to keep in step, but every screen waits, search still has to be re-ranked in the app, and Android would need a copy regardless.
- **A copy on Android only:** two ways of working to build and test.

## Consequences

- Neither server says what changed, so finding out means reading the whole list again and comparing. The guide sets [when that happens](../client-architecture.md#keeping-the-copy-up-to-date).
- The design is meant for up to roughly 50,000 **Tracks**. In our [test](https://github.com/Jcanotorr06/soundfold/issues/29#issuecomment-8051537493), 12,000 made-up Tracks took about 0.7 seconds and 11 MB over a local connection. Measure before promising more, especially on TV.
