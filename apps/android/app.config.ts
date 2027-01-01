import { readFileSync } from "node:fs";

import type { ConfigContext } from "expo/config";

// oxlint-disable-next-line typescript/no-unsafe-assignment -- The workspace package owns the release version.
const { version }: { readonly version: string } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

// The release workflow sets both. Any other build is the released app, with Android's lowest version code.
const isDev = process.env.SOUNDFOLD_DEV === "1";
const versionCode = Number(process.env.SOUNDFOLD_VERSION_CODE ?? 1);

export default ({ config }: ConfigContext) => ({
  ...config,
  version,
  ...(isDev && { name: "Soundfold Dev", scheme: "soundfold-dev" }),
  android: {
    ...config.android,
    versionCode,
    ...(isDev && {
      package: "io.github.jcanotorr06.soundfold.dev",
      adaptiveIcon: {
        foregroundImage: "./icons/dev-foreground.png",
        monochromeImage: "./icons/dev-monochrome.png",
        backgroundColor: "#EDF5F7",
      },
    }),
  },
});
