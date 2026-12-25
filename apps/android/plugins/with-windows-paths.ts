import {
  type ConfigPlugin,
  withAppBuildGradle,
  withPlugins,
  withProjectBuildGradle,
} from "expo/config-plugins";

// Lets the app build on Windows from any folder.

// The Ninja in Android's default CMake 3.22.1 can't make a path of more than 260 characters, and the
// native code that pnpm installs goes past that. The Ninja in this version can.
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

const withRelativeHermes: ConfigPlugin = (config) =>
  withAppBuildGradle(config, (app) => {
    app.modResults.contents += RELATIVE_HERMES;
    return app;
  });

const withWindowsPaths: ConfigPlugin = (config) =>
  withPlugins(config, [withNewerCmake, withRelativeHermes]);

export default withWindowsPaths;
