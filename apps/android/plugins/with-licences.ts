import { copyFileSync, mkdirSync } from "node:fs";
import * as path from "node:path";

import { type ConfigPlugin, withAppBuildGradle, withDangerousMod } from "expo/config-plugins";

/** Puts the licence of the icons in the APK, because it asks for its notice in every copy of them. */
const withLicences: ConfigPlugin = (config) =>
  withDangerousMod(
    withAppBuildGradle(config, (project) => {
      project.modResults.contents +=
        '\napply from: rootProject.file("../plugins/android-licences.gradle")\n';
      return project;
    }),
    [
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
    ],
  );

export default withLicences;
