# pnpm and Vite+, with Expo keeping its own build

pnpm manages packages, and Vite+ is the one tool for linting, formatting, type checking, tests, running tasks and building the web app. Expo keeps its own bundler and build for Android, and Vite+ only starts its scripts.

pnpm stops the install when a patch no longer fits or its version isn't installed, which the [patched playback library](0008-android-playback-on-a-patched-library.md) depends on. It also stops a package from importing something it hasn't declared. Vite+ replaces several separately configured tools with one. In a small test, version 1.12 worked with pnpm 12, ran scripts in a package that doesn't use Vite, and its linter caught every boundary violation we planted.

## Considered options

- **Bun:** its documentation doesn't say what an install does when a patch stops fitting.
- **npm:** needs another tool for patches.
- **pnpm alone:** enough to run tasks in a repo this small, but leaves the other tools to be chosen and configured one by one.
- **Turborepo or Nx:** adds a tool that only runs tasks. Turborepo's boundary checks are still experimental.

## Consequences

- Vite+ is young and releases often, and its documentation doesn't mention Expo or pnpm 12. Pin its exact version.
- The Android prototype used npm and asked for a short path without spaces. pnpm's default layout has since built the app on the owner's PC, from a path with a space, once a newer CMake was set to allow long paths. If the layout causes trouble later, set `nodeLinker: hoisted`.
