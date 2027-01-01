import {
  type ConfigPlugin,
  withAppBuildGradle,
  withGradleProperties,
  withPlugins,
  withProjectBuildGradle,
} from "expo/config-plugins";

// What the native project that Expo generates needs before it builds correctly from this repo.

// The Ninja in Android's default CMake 3.22.1 can't make a path of more than 260 characters, and the
// native code that pnpm installs goes past that. The Ninja in this version can. The release workflow
// installs the same version.
const NEWER_CMAKE = `subprojects {
  ["com.android.application", "com.android.library"].each { id ->
    plugins.withId(id) { android.externalNativeBuild.cmake.version = "3.31.6" }
  }
}

`;
// React Native's plugin sets up the app at once, and after that it is too late to change CMake.
const REACT_NATIVE = 'apply plugin: "com.facebook.react.rootproject"';

const withNewerCmake: ConfigPlugin = (config) =>
  withProjectBuildGradle(config, (project) => {
    const { contents } = project.modResults;
    if (!contents.includes(REACT_NATIVE)) throw new Error(`build.gradle has no ${REACT_NATIVE}`);
    project.modResults.contents = contents.replace(REACT_NATIVE, NEWER_CMAKE + REACT_NATIVE);
    return project;
  });

// Expo gives the full path of Hermes, and React Native starts it with cmd, which stops at a space.
const RELATIVE_HERMES = `
if (org.gradle.internal.os.OperatingSystem.current().isWindows()) {
  react {
    def hermes = new File(hermesCommand.get()).toPath()
    hermesCommand = rootDir.parentFile.toPath().relativize(hermes).toString()
  }
}
`;

// Without this, Gradle keeps the old bundle when only the packages changed, their text included.
const WATCH_PACKAGES = `
tasks.withType(com.facebook.react.tasks.BundleHermesCTask).configureEach {
  inputs.files(fileTree("$rootDir/../../../packages") { exclude "**/node_modules/**" })
  inputs.files(
    "$rootDir/../../../package.json",
    "$rootDir/../../../pnpm-lock.yaml",
    "$rootDir/../../../README.md",
    "$rootDir/../../../LICENSE",
    "$rootDir/../../../tools/licences.ts",
    "$rootDir/../../../tools/shipped-licences.ts",
    fileTree("$rootDir/../fonts") { include "*-OFL.txt" }
  )
  inputs.property("playerDevelopment", System.getenv("EXPO_PUBLIC_PLAYER_DEVELOPMENT") ?: "")
  inputs.property("coverLight", System.getenv("EXPO_PUBLIC_COVER_LIGHT") ?: "")
  inputs.property("notices", System.getenv("EXPO_PUBLIC_NOTICES") ?: "")
  inputs.property("coreChecks", System.getenv("EXPO_PUBLIC_CORE_CHECKS") ?: "")
}
`;

// Expo's template signs a release with a debug key that anyone has. The release workflow signs later.
const UNSIGNED = `
if (project.hasProperty("unsigned")) android.buildTypes.release.signingConfig = null
`;

const KTLINT = `
configurations { soundfoldKtlint }
dependencies { soundfoldKtlint "com.pinterest.ktlint:ktlint-cli:1.8.0" }
tasks.register("ktlintCheck", JavaExec) {
  classpath = configurations.soundfoldKtlint
  mainClass = "com.pinterest.ktlint.Main"
  workingDir = rootDir.parentFile
  args "modules/**/src/**/*.kt"
}
`;

const withBundleSettings: ConfigPlugin = (config) =>
  withAppBuildGradle(config, (app) => {
    app.modResults.contents += RELATIVE_HERMES + WATCH_PACKAGES + UNSIGNED + KTLINT;
    return app;
  });

const withMedia3Version: ConfigPlugin = (config) =>
  withGradleProperties(config, (project) => {
    project.modResults.push({
      type: "property",
      key: "AudioBrowser_media3Version",
      value: "1.11.2",
    });
    return project;
  });

const withNativeBuild: ConfigPlugin = (config) =>
  withPlugins(config, [withNewerCmake, withBundleSettings, withMedia3Version]);

export default withNativeBuild;
