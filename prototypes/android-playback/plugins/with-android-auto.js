// PROTOTYPE. The two manifest entries Android Auto needs, and plain HTTP for the local test server.
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins')
const fs = require('fs'), path = require('path')
module.exports = config => {
  config = withAndroidManifest(config, c => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults)
    app.$['android:usesCleartextTraffic'] = 'true'
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      app, 'com.google.android.gms.car.application', '@xml/automotive_app_desc', 'resource')
    return c
  })
  return withDangerousMod(config, ['android', c => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'automotive_app_desc.xml'),
      '<automotiveApp>\n  <uses name="media"/>\n</automotiveApp>\n')
    return c
  }])
}
