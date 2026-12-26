import { mkdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withDangerousMod,
} from "expo/config-plugins";
import { proofMedia } from "../src/playback/proof-media.ts";

// Exact-length, local test signals. The Book changes pitch at the file boundary.
function tone(frequency: number, seconds: number) {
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
      Math.round(proofMedia.peakSample * Math.sin((2 * Math.PI * frequency * frame) / sampleRate)),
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
        "@xml/playback_proof",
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
          path.join(folder, "playback_proof.xml"),
          '<automotiveApp><uses name="media"/></automotiveApp>\n',
        );
        return project;
      },
    ],
  );

const withTones = (
  config: Parameters<ConfigPlugin>[0],
  tones: ReadonlyArray<{ file: string; frequency: number; seconds: number }>,
) =>
  withDangerousMod(config, [
    "android",
    (project) => {
      const { platformProjectRoot } = project.modRequest;
      const folder = path.join(platformProjectRoot, "app/src/main/assets/playback-proof");
      mkdirSync(folder, { recursive: true });
      for (const { file, frequency, seconds } of tones)
        writeFileSync(path.join(folder, file), tone(frequency, seconds));
      return project;
    },
  ]);

/** What only the builds for trying out and checking playback have. */
const withPlaybackProof: ConfigPlugin = (config) => {
  const isProof = isOn("PLAYBACK_PROOF");
  const withAudio = withTones(config, [
    ...(isProof ? proofMedia.book : []),
    ...(isOn("CORE_CHECKS") ? [proofMedia.check] : []),
  ]);
  return isProof || isOn("PLAYER_DEVELOPMENT") ? withCar(withAudio) : withAudio;
};

export default withPlaybackProof;
