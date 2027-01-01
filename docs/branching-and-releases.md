# Branches and releases

How a change gets from an idea to an installed release.

## Branches

| Branch | Holds | Starts from | Merges into |
|---|---|---|---|
| `develop` | Finished work for the next release | | |
| `main` | Released code; the default branch on GitHub | | |
| `<type>/<short-name>` | One ticket's work, such as `feat/sleep-timer` | `develop` | `develop` |
| `release/<version>` | A release being prepared | `develop` | `main` |
| `hotfix/<version>` | An urgent fix to the released version | `main` | `main` |
| `research/<name>` | Findings linked from a ticket | `develop` | Never merged |

`<type>` is a Conventional Commits type. Branch names that T3 creates (`t3/...`) are fine as they are.

### Until 0.1.0

`main` holds no app code yet. Agents that start from the default branch read its copy of `AGENTS.md`, and GitHub reads the issue form from there. So when `AGENTS.md`, this file or `.github/ISSUE_TEMPLATE` changes on `develop`, open a PR from `develop` into `main` as well. From 0.1.0, `main` changes only through release and hotfix PRs. Delete this section then.

## Where tickets come from

The [v1 spec](https://github.com/Jcanotorr06/soundfold/issues/62) has one issue per release under it, and each release's build tickets go under that. Split a release into tickets when the one before it ships, so that they reflect what was learned. Close the release's issue when it ships, and the spec at `1.0.0`.

## From ticket to `develop`

1. One ticket gets one branch, one worktree and one PR. If it needs another ticket's unmerged work, mark it as blocked by that ticket and wait.
2. Every commit follows [Conventional Commits](https://www.conventionalcommits.org/), with [optional scopes](code-rules.md#commit-messages). Merges keep every commit, so before opening the PR, squash false starts and rebase onto `origin/develop`. Rewrite only your own work branch, never a shared one: `develop`, `main`, `release/...` or `hotfix/...`.
3. Open the PR with `--base develop`, because GitHub otherwise aims it at `main`. Give it a Conventional Commits title, which becomes the merge commit's title, and write `Refs #<ticket>` in the body.
4. The owner merges, once the checks pass and the branch is up to date with `develop`. An agent merges only when the owner says so for that PR.
5. After the merge, close the ticket by hand. GitHub acts on `Closes #<ticket>` only when it reaches `main`, which can be weeks later. A closed ticket means done and on `develop`; `CHANGELOG.md` says what is released.
6. Remove the branch and its worktree: `git worktree remove <folder>`, then `git branch -d <branch>`. Both refuse to drop unsaved work, but the first deletes ignored files without asking, so look for any worth keeping. Once packages are installed, it leaves part of the folder behind on Windows. Delete that too. Keep `research/` and `prototype/` branches, which are never merged and which tickets and guides link to.

Every change goes through a PR, docs included, and always as a merge commit. `git log --first-parent develop` shows one line per PR.

## Pictures in a PR

After the PR has a number, run this from the repo root with the [before and after images](testing.md#what-earns-a-test):

```sh
pnpm --silent pr:evidence 123 ./library-before.png ./library-after.png
```

Pass relative or absolute paths and give the files in each upload distinct names. Set `origin` to push to the GitHub repository that holds the PR. The command pushes an image commit outside the branches under `evidence/pr-<number>`. It leaves the checkout and index untouched. Paste the printed Markdown into the PR's Evidence section and describe what each picture shows in its alt text.

Run the same command with more images to add another batch. Previous links use their own commit IDs and keep working. If another upload moves the tag while your upload is running, run the command again.

## Versions

All the apps share one version number, so a version means the same code everywhere.

Set it in the root `package.json`. Vite uses it for the browser app, and Expo uses it for the Android app and its package.

- `0.1.0` is the first release. The middle number goes up for new features, and the last for a release with only fixes.
- Each release stage brings at least one new middle number: Android phone and browser, then Android Auto, then Windows, then Android TV. The [v1 spec](https://github.com/Jcanotorr06/soundfold/issues/62) says what each release contains and when a stage is done.
- `1.0.0` is the release where all four stages are done.

## Releasing

The owner decides when; there is no schedule. `.github/workflows/release.yml` does the building and publishing.

1. Create `release/<version>` from `develop`. Set the version and add its entry to `CHANGELOG.md`: a few lines for listeners, saying what they will notice. Put them under a heading with just the version, such as `## 0.1.0`, and keep each paragraph on one line, because GitHub shows line breaks. Push the branch only once it has both: without them, its run stops.
2. Open the PR into `main`. The branch now takes only fixes, while features continue on `develop`.
3. Release candidates are built from the branch as `<version>-rc.1`, `-rc.2` and so on. Every push to the branch makes one, and so does running the workflow on it by hand, so push fixes together. Pushes made while one is being built share the next. They are published as pre-releases, and a released app never offers them as updates. Each one goes through the [release checks](testing.md#before-a-release), and the owner tries one before approving.
4. The owner merges the PR. **That merge is the approval to publish.** Automation then builds every app that has reached its release stage, tags the merge commit `v<version>`, and publishes them together with the changelog entry as the GitHub Release. If any build fails, nothing is tagged or published. If the failure was not in the code, run the failed jobs again within 3 days, or all of them later. Otherwise fix it on the release branch and merge that into `main` again.
5. Open a PR from `main` into `develop`, so that fixes made on the release branch aren't lost. If it conflicts, resolve it on a branch from `develop` with `main` merged into it, and open the PR from there.

### Urgent fixes

Create `hotfix/<version>` from `main`, raising only the last number, then follow the release steps from the changelog entry onwards. If a release branch is open, merge `main` into that too.

Only the newest version gets fixes. Someone on an older one updates.

### Builds from `develop`

Made only when the owner asks: run the **Release** workflow on `develop`, with `gh workflow run release.yml --ref develop`. GitHub allows that once the workflow is on `main` too. The run's page then has the APK for 3 days, as the artifact named `signed`. These builds install as a separate app, "Soundfold Dev", [with its own signing key](installing-and-updating.md#signing), so they can't disturb the released one, and with [their own icon](visual-design.md#app-icon). PRs run checks but don't build every app, because a private repo has a limited monthly allowance of build time.

## Protection

GitHub can't protect branches in a private repo on the free plan. Until the repo is public, a hook blocks pushes to `develop` and `main`. `pnpm install` turns it on for the clone. It then covers every worktree whose branch contains `.githooks`.

When the repo goes public, replace the hook with GitHub's branch protection: PRs and passing checks required on `develop` and `main`. Leave "Automatically delete head branches" off until then, because a merged PR from `main` into `develop` could delete `main`.
