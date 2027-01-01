# Contributing

Thank you for helping. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Report a problem

[Open an issue](https://github.com/Jcanotorr06/soundfold/issues/new/choose), and attach the file from **Settings → Diagnostics → Export diagnostics**. It leaves out addresses, names and titles, but everyone can read it, so look through it first.

For a vulnerability, follow [SECURITY.md](SECURITY.md) instead.

## Suggest something

Check the [v1 spec](https://github.com/Jcanotorr06/soundfold/issues/62) first. It says what each release contains and what v1 leaves out. If your idea isn't there, open an issue that says what you want to do and what gets in the way today.

## Send a change

Small fixes can go straight to a pull request. For anything bigger, ask in an issue before you start, so that you don't build something that can't be merged. New Kotlin code and packages with native code always need the owner's approval first.

### Set up

You need Git, [Node.js](https://nodejs.org) 24.11 or later, and [pnpm](https://pnpm.io/installation). Fork the repo and clone your fork, then run:

```sh
git switch develop
pnpm install
pnpm --filter @soundfold/web dev
```

The last command starts the browser app and prints its address. You can connect it to your own servers, or to [test servers with made-up media](docs/testing.md#sources), which need Docker. For the Android app, see [how to build and run it](docs/journeys.md#android-app).

### Make the change

- Start your branch from `develop`, not `main`, which holds only released code.
- Read the [guides](AGENTS.md#guides) that match your change. They say how Soundfold should work and how the code is written. If a change alters what a guide says, update the guide too.
- Use the words in the [glossary](GLOSSARY.md), in code as well as in text.
- Write commit messages as [Conventional Commits](docs/code-rules.md#commit-messages).
- Commit, then run `pnpm verify`. It runs the same checks as GitHub.

### Open the pull request

Aim it at `develop`, and give it a Conventional Commits title. Say what changes and how you tried it. If it changes a screen, add pictures from before and after.

The checks start once the owner has approved the run, and the owner reviews and merges.

## Licence of your work

By contributing, you agree to license your work under [Soundfold's terms](README.md#licence), including the App Store exception. You keep your copyright, and there is nothing to sign. If you copy or adapt code from another project, follow the [rules for borrowing](docs/code-rules.md#borrowing-code).
