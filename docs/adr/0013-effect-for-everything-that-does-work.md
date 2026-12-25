# Effect for everything that does work

The core, the Sources and each app's platform code are written with [Effect](https://effect.website/) 4. Soundfold's hardest code deals with lost connections, two devices and an app that was killed. Effect puts each expected failure in the type, so the compiler catches one that nobody handled. It also cancels related work together, closes what was opened, and traces what happened. Screens stay ordinary React, and pure rules stay plain functions.

The owner chose Effect over plain TypeScript for these guarantees. It is hard to undo, because it shapes the signature of almost every function outside the screens.

## Considered options

- **Typed results in plain TypeScript, with Zod checking server data:** smaller and more familiar, but cancelling, cleaning up and tracing would be ours to build and get right.
- **Effect's own React state library instead of Zustand:** one library fewer, but Effect labels it unstable, so a minor update may break it. Zustand is the window between the core and React.
- **Effect in the screens too:** it adds little to code that only draws state and sends commands.

## Consequences

- Vite+ alone misses an Effect that is created and never run. Checks run through Effect's checker, `@effect/tsgo`, which caught it in our test. It supports only certain Vite+ versions, so Vite+ updates wait for it.
- A small sample added about 150 kB of compressed code, most of it from Schema.
- Effect compiled for Hermes, Android's JavaScript engine, after one piece of newer syntax was converted. It hasn't been run there. The first Android build ticket must prove it on the phone with the screen locked, before features are built on it.

The [code rules](../code-rules.md#effect) say where Effect is used and what checks it.
