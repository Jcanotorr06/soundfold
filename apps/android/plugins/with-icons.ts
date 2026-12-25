import { copyFileSync, mkdirSync } from "node:fs";
import * as path from "node:path";

import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidStyles,
  withDangerousMod,
  withPlugins,
} from "expo/config-plugins";

// The icons that Expo's own adaptiveIcon setting doesn't cover.

// Media3 shows this drawable in its playback notification. The app's own file replaces the one inside
// Media3, because Android's build prefers an app's resource to a library's with the same name.
const NOTIFICATION = "media3_notification_small_icon.xml";

const withNotificationIcon: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    "android",
    (project) => {
      const { platformProjectRoot, projectRoot } = project.modRequest;
      const drawables = path.join(platformProjectRoot, "app/src/main/res/drawable");
      mkdirSync(drawables, { recursive: true });
      copyFileSync(
        path.join(projectRoot, "icons/notification.xml"),
        path.join(drawables, NOTIFICATION),
      );
      return project;
    },
  ]);

// While the app starts, Android 12 and later show the icon on this color, and older ones show only the
// color. Expo's template has a placeholder picture here.
const withStartColor: ConfigPlugin = (config) =>
  withAndroidStyles(config, (styles) => {
    styles.modResults = AndroidConfig.Styles.assignStylesValue(styles.modResults, {
      add: true,
      parent: { name: "Theme.App.SplashScreen", parent: "AppTheme" },
      name: "android:windowBackground",
      value: "@color/iconBackground",
    });
    return styles;
  });

const withIcons: ConfigPlugin = (config) =>
  withPlugins(config, [withNotificationIcon, withStartColor]);

export default withIcons;
