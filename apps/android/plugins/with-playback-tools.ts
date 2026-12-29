import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withDangerousMod,
} from "expo/config-plugins";
import { checkTone } from "../src/playback/check-tone.ts";

/** A test signal of an exact length. */
function tone({ frequency, seconds, peakSample }: typeof checkTone) {
  const sampleRate = 48_000;
  const frames = sampleRate * seconds;
  const pcm = Buffer.alloc(44 + frames * 2);
  pcm.write("RIFF");
  pcm.writeUInt32LE(pcm.length - 8, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(sampleRate, 24);
  pcm.writeUInt32LE(sampleRate * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 36);
  pcm.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++) {
    pcm.writeInt16LE(
      Math.round(peakSample * Math.sin((2 * Math.PI * frequency * frame) / sampleRate)),
      44 + frame * 2,
    );
  }
  return pcm;
}

const isOn = (flag: string) => process.env[`EXPO_PUBLIC_${flag}`] === "1";

/** Lets Android Auto list the app, which it only does for one that can be used there. */
const withCar: ConfigPlugin = (config) =>
  withDangerousMod(
    withAndroidManifest(config, (manifest) => {
      const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest.modResults);
      AndroidConfig.Manifest.addMetaDataItemToMainApplication(
        app,
        "com.google.android.gms.car.application",
        "@xml/development_car",
        "resource",
      );
      return manifest;
    }),
    [
      "android",
      (project) => {
        const folder = path.join(project.modRequest.platformProjectRoot, "app/src/main/res/xml");
        mkdirSync(folder, { recursive: true });
        writeFileSync(
          path.join(folder, "development_car.xml"),
          '<automotiveApp><uses name="media"/></automotiveApp>\n',
        );
        return project;
      },
    ],
  );

const withTone: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    "android",
    (project) => {
      const { platformProjectRoot } = project.modRequest;
      const folder = path.join(platformProjectRoot, "app/src/main/assets", checkTone.folder);
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, checkTone.file), tone(checkTone));
      return project;
    },
  ]);

/** What only the builds for trying out and checking playback have. */
const withPlaybackTools: ConfigPlugin = (config) => {
  const withAudio = isOn("CORE_CHECKS") ? withTone(config) : config;
  return isOn("PLAYER_DEVELOPMENT") ? withCar(withAudio) : withAudio;
};

export default withPlaybackTools;
