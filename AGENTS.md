## Branches

Start all work from `develop`, not the default branch: `main` holds only released code. Branch from `origin/develop` and open the PR with `--base develop`.

## Guides

Read every guide whose row matches the task, before you start it.

| Before you… | Read |
| --- | --- |
| Create a branch, commit, open or merge a PR, close a ticket, or prepare a release or hotfix | [`docs/branching-and-releases.md`](docs/branching-and-releases.md) |
| Write or review code, change a check or a Git hook, add or update a dependency, or copy or adapt code from another project | [`docs/code-rules.md`](docs/code-rules.md) |
| Write or change a test, change what CI runs, or prepare a release | [`docs/testing.md`](docs/testing.md) |
| Write, change or run a journey, or start an emulator | [`docs/journeys.md`](docs/journeys.md) |
| Measure playback, loading or scrolling, or connect the phone | [`docs/measuring.md`](docs/measuring.md) |
| Add or move code between apps and packages, change what the core offers or needs, or fill in the **Surfaces** section of a PR | [`docs/client-architecture.md`](docs/client-architecture.md) |
| Change what plays next, how a Place, the Queue or Up Next is kept, resuming, the sleep timer, or how listening syncs between devices | [`docs/listening.md`](docs/listening.md) |
| Read, store, refresh, search, sort or edit library data, playlists or favourites, or report a play | [`docs/library-data.md`](docs/library-data.md) |
| Change what is Downloaded, when, or how much space it uses | [`docs/downloads.md`](docs/downloads.md) |
| Change how audio is played: gapless, ReplayGain, seeking, or the Android library and its patch | [`docs/playback-engines.md`](docs/playback-engines.md) |
| Change sign-in, credentials, disconnecting, or how the browser app reaches a server | [`docs/connecting-sources.md`](docs/connecting-sources.md) |
| Add a Show, or bring in Episodes the server lacks | [`docs/subscribing-and-fetching.md`](docs/subscribing-and-fetching.md) |
| Build or change home, the library, search, the player, a notice, or what a tap does | [`docs/screens.md`](docs/screens.md) |
| Style anything, or change color, covers, progress lines, type or motion | [`docs/visual-design.md`](docs/visual-design.md) |
| Use an agent to design or style a Soundfold interface | [`docs/DESIGN.md`](docs/DESIGN.md) |
| Build or change a screen, a car or notification label, or any text, date or length a listener sees or hears | [`docs/accessibility-and-text.md`](docs/accessibility-and-text.md) |
| Build or change a TV screen, or how focus or a remote key behaves | [`docs/tv-interface.md`](docs/tv-interface.md) |
| Change what the car lists, plays by voice, or shows as a button or message | [`docs/android-auto.md`](docs/android-auto.md) |
| Handle a failure or a retry, show a notice, write a log entry, or change what an export contains | [`docs/failures-and-diagnostics.md`](docs/failures-and-diagnostics.md) |
| Change an installer, app signing, update checks, how the browser app is hosted, or an install guide | [`docs/installing-and-updating.md`](docs/installing-and-updating.md) |

All project docs live in `docs/`, never inside an app or package. How to use a package is explained in its code comments. A new guide gets a row here.

## Which document is right

| Document | Holds |
| --- | --- |
| [v1 spec](https://github.com/Jcanotorr06/soundfold/issues/62) | What each release contains, when a stage is done, and what v1 leaves out |
| Guide, `docs/*.md` | How v1 should work, whether or not it is built yet |
| Decision record, `docs/adr/` | Why a choice that is hard to reverse was made, and what was rejected |
| `GLOSSARY.md` | What words mean, never behavior |
| `README.md` | What Soundfold is, for visitors |
| `docs/setup/*.md` | How a listener installs and sets up Soundfold |
| `CONTRIBUTING.md` | How someone outside the project reports, suggests or changes something |
| `SECURITY.md` | How to report a vulnerability, and which versions get security fixes |
| Closed ticket | How a decision was reached, with evidence such as measurements |

- Each fact has one home. Everywhere else links to it.
- A guide beats a closed ticket.
- When a guide disagrees with a decision record or with the code, stop and ask the owner which is wrong.
- A PR that changes behavior updates the guide too. Reversing a decision record takes a new one.

## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, each named after its role. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.
