import { fontWidth } from "@soundfold/design";
import { type ConfigPlugin, withPlugins } from "expo/config-plugins";
import expoFont from "expo-font/plugin";

// The browser's Mona Sans is in a format that Android can't read, so fonts/ holds the original file from
// https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/monasans, unchanged.

const withFonts: ConfigPlugin = (config) =>
  withPlugins(config, [
    expoFont({
      android: {
        fonts: [
          {
            fontFamily: "Mona Sans",
            fontDefinitions: [
              { path: "./fonts/MonaSans.ttf", weight: 400, axes: { wdth: fontWidth } },
            ],
          },
        ],
      },
    }),
  ]);

export default withFonts;
