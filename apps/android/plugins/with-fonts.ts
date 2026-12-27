import { fontWidth } from "@soundfold/design";
import { type ConfigPlugin, withPlugins } from "expo/config-plugins";
import expoFont from "expo-font/plugin";

// The browser's fonts are in a format that Android can't read, so fonts/ holds the original files, unchanged:
// https://github.com/google/fonts/tree/58a6923cdbc8a7eb5a813428af765824828c5634/ofl/commissioner
// https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/monasans

const withFonts: ConfigPlugin = (config) =>
  withPlugins(config, [
    expoFont({
      android: {
        fonts: [
          {
            fontFamily: "Commissioner",
            // Both read one file, which goes into the app once.
            fontDefinitions: [
              { path: "./fonts/Commissioner.ttf", weight: 400 },
              { path: "./fonts/Commissioner.ttf", weight: 700 },
            ],
          },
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
