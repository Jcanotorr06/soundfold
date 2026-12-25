## Branches and releases

Start all work from `develop`, not the default branch: `main` holds only released code. Branch from `origin/develop` and open the PR with `--base develop`.

Read `docs/branching-and-releases.md` before you create a branch, commit, open or merge a PR, close a ticket, or prepare a release or hotfix.

## Writing code

Read `docs/code-rules.md` before you write or review code, change a check or a Git hook, or add or update a dependency.

Read `docs/accessibility-and-text.md` before you build or change a screen, a car or notification label, or any text, date or length a listener sees or hears.

Read `docs/tv-interface.md` before you build or change a TV screen, or how focus or a remote key behaves.

Read `docs/android-auto.md` before you build or change what the car lists, plays by voice, or shows as a button or message.

Read `docs/failures-and-diagnostics.md` before you handle a failure or a retry, show a notice, write a log entry, or change what an export contains.

Read `docs/testing.md` before you write or change a test, change what CI runs, or prepare a release.

## Borrowing code

Soundfold is GPL-3.0-or-later. Before copying or adapting code from another project, check its licence:

- **MIT, Apache 2.0, MPL 2.0 and similar:** borrow it, and keep its copyright and licence notices.
- **GPL-3.0, or GPL-2.0-or-later:** borrow it into files of its own. Start each file with the source URL, its copyright and licence, and the line `Borrowed under a copyleft licence: not covered by the App Store exception.`
- **AGPL-3.0:** ask the owner first, because its network clause would then apply to Soundfold.
- **Anything else, including no licence:** learn from it, and write your own.

The reasons are in `docs/adr/0003-gpl-with-app-store-exception.md`.

## Agent skills

### Issue tracker

Issues and specs live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, each named after its role. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` plus `docs/adr/`. See `docs/agents/domain.md`.
