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

const withPlaybackProof: ConfigPlugin = (config) => {
  if (process.env.EXPO_PUBLIC_PLAYBACK_PROOF !== "1") return config;

  return withDangerousMod(
    withAndroidManifest(config, (manifest) => {
      const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest.modResults);
      app.$["android:networkSecurityConfig"] = "@xml/playback_proof_network";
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
        const main = path.join(project.modRequest.platformProjectRoot, "app/src/main");
        const resources = path.join(main, "res/xml");
        const assets = path.join(main, "assets/playback-proof");
        mkdirSync(resources, { recursive: true });
        mkdirSync(assets, { recursive: true });
        writeFileSync(
          path.join(resources, "playback_proof.xml"),
          '<automotiveApp><uses name="media"/></automotiveApp>\n',
        );
        writeFileSync(
          path.join(resources, "playback_proof_network.xml"),
          '<network-security-config><domain-config cleartextTrafficPermitted="true"><domain includeSubdomains="false">localhost</domain></domain-config></network-security-config>\n',
        );
        for (const { file, frequency, seconds } of [proofMedia.track, ...proofMedia.book]) {
          writeFileSync(path.join(assets, file), tone(frequency, seconds));
        }
        return project;
      },
    ],
  );
};

export default withPlaybackProof;
