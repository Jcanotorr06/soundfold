const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");
const { mkdir, writeFile } = require("node:fs/promises");
const { join } = require("node:path");

module.exports = function withTestSources(config) {
  config = withAndroidManifest(config, (config) => {
    const { manifest } = config.modResults;
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    application.$["android:networkSecurityConfig"] = "@xml/test_source_network";
    for (const feature of ["android.hardware.camera", "android.hardware.camera.autofocus"]) {
      manifest["uses-feature"] ??= [];
      manifest["uses-feature"].push({ $: { "android:name": feature, "android:required": "false" } });
    }
    return config;
  });

  return withDangerousMod(config, ["android", async (config) => {
    const resource = join(config.modRequest.platformProjectRoot, "app/src/main/res/xml");
    await mkdir(resource, { recursive: true });
    await writeFile(join(resource, "test_source_network.xml"), `<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`);
    return config;
  }]);
};
