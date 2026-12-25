import { copyFileSync, mkdirSync } from "node:fs";
import * as path from "node:path";

import { type ConfigPlugin, withDangerousMod } from "expo/config-plugins";

// Media3 shows this drawable in its playback notification. The app's own file replaces the one inside
// Media3, because Android's build prefers an app's resource to a library's with the same name.
const NAME = "media3_notification_small_icon.xml";

const withNotificationIcon: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    "android",
    (project) => {
      const { platformProjectRoot, projectRoot } = project.modRequest;
      const drawables = path.join(platformProjectRoot, "app/src/main/res/drawable");
      mkdirSync(drawables, { recursive: true });
      copyFileSync(path.join(projectRoot, "icons/notification.xml"), path.join(drawables, NAME));
      return project;
    },
  ]);

export default withNotificationIcon;
