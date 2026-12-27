import { copyFileSync, mkdirSync } from "node:fs";
import * as path from "node:path";

import { type ConfigPlugin, withDangerousMod } from "expo/config-plugins";

/** Puts the licence of the icons in the APK, because it asks for its notice in every copy of them. */
const withLicences: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    "android",
    (project) => {
      const { platformProjectRoot, projectRoot } = project.modRequest;
      const licences = path.join(platformProjectRoot, "app/src/main/assets/licences");
      mkdirSync(licences, { recursive: true });
      copyFileSync(
        path.join(projectRoot, "../../packages/design/src/LICENSE.phosphor"),
        path.join(licences, "phosphor.txt"),
      );
      return project;
    },
  ]);

export default withLicences;
