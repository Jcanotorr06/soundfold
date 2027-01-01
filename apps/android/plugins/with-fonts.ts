import { fontWidth } from "@soundfold/design";
import { type ConfigPlugin, withPlugins } from "expo/config-plugins";
import expoFont from "expo-font/plugin";

import { fontFiles } from "../fonts/font-files.ts";

const withFonts: ConfigPlugin = (config) =>
  withPlugins(config, [
    expoFont({
      android: {
        fonts: [
          {
            fontFamily: "Commissioner",
            // Both read one file, which goes into the app once.
            fontDefinitions: [
              { path: `./fonts/${fontFiles.commissioner}`, weight: 400 },
              { path: `./fonts/${fontFiles.commissioner}`, weight: 700 },
            ],
          },
          {
            fontFamily: "Mona Sans",
            fontDefinitions: [
              { path: `./fonts/${fontFiles.monaSans}`, weight: 400, axes: { wdth: fontWidth } },
            ],
          },
        ],
      },
    }),
  ]);

export default withFonts;
