# Installing and updating

How each app reaches a listener, how it is signed, and how it learns about a newer version. Every app comes from [GitHub Releases](https://github.com/Jcanotorr06/soundfold/releases). How a release is made is in [Branches and releases](branching-and-releases.md#releasing).

An update never loses a Place, an unsent edit or a Download.

## About Soundfold

Open **Settings → About** on Android or in the browser to see the running version, read the GPL-3.0-or-later licence and its App Store exception, find the source, and read the third-party licences for that build.

## Supported systems

| App | Runs on |
| --- | --- |
| Android phone and TV | Android 10 or later |
| Windows | Windows 11 |
| Browser | The current and previous major versions of Chrome, Edge, Firefox and Safari |

What has been confirmed, as of December 2026:

- **Browser.** The empty web app's build passed its [keyboard journey](journeys.md#web-app) in Chromium 153 and 161, Firefox 155 and 162, WebKit 26.6 and 27.2, and Edge 159. WebKit stands in for Safari, which runs only on Apple devices. On Windows it has no key that reaches a link, so there the test moves focus to the link itself. In Safari, that key is Option+Tab unless the listener changes a setting. The tools allow older versions too: [Vite](https://vite.dev/guide/build#browser-compatibility) builds for Chrome and Edge 111, Firefox 114 and Safari 16.4, and [Tailwind](https://tailwindcss.com/docs/compatibility) needs Chrome 111, Firefox 128 and Safari 16.4.
- **Windows 11.** Electron [supports Windows 10 and later](https://github.com/electron/electron/blob/main/README.md#platform-support), on x64 and arm64. That comes from its documentation, and nothing has run in Electron yet.
- **Android.** The empty app installed, opened and passed its [journey](journeys.md#android-app) on emulators with Android 10 and 17. With measuring code added, it also ran on a Pixel 9 with Android 17.

## Guides for listeners

They live in `docs/setup/` and are linked from the README: installing each app, turning on Android Auto, and preparing the servers for the browser app.

## While releases are private

Testers sign in to GitHub in their browser and get the build from GitHub Releases, which keeps GitHub credentials out of Soundfold. They install the APK or the Windows installer over the existing app, or replace their local or hosted browser build. Soundfold doesn't check for updates.

## Once releases are public

An update notice offers only newer stable builds for that app, never release candidates. Soundfold never installs an update itself.

| | Android and browser | Windows |
| --- | --- | --- |
| Automatic check | Off by default. Once turned on, when the app opens, at most once every 24 hours per installation or browser profile | At launch, unless turned off in Settings |
| Newer version found | A quiet notice in Settings | A notice that links to the installer |

On Android and in the browser, Settings also has **Check for updates**. It contacts GitHub immediately and reports a clear error if it fails.

## Android

- **Getting the update.** Settings links to the official APK, and the listener installs it through Android's usual prompt. Android Auto updates with the phone app. Obtainium is optional.
- **TV.** When the TV APK ships, Settings shows a QR code for the official release page, so the listener can open the install guide on their phone.
- **Verification.** The owner completes full developer verification in the Android Developer Console, and registers the release package and signing certificate, before the first public APK. That includes a public release candidate. [Android developer verification](https://developer.android.com/developer-verification)
- **Install guide.** It points to the official APK and explains how to allow installs from a browser or file manager if Android asks.
- **Android Auto guide.** It ships with the Android Auto release and explains how to turn on Android Auto's developer mode and **Unknown sources** on the phone. That is a separate setting from Android's permission to install an APK. [Android Auto testing guide](https://developer.android.com/training/cars/testing)

### Signing

- The package ID is `io.github.jcanotorr06.soundfold`. Changing it would make every listener reinstall and lose what is on the device.
- Stable APKs and release candidates share that package ID and one signing key, so installing a candidate replaces stable on that device and keeps its data. Each APK in that sequence, including the final release after its candidates, gets a higher `versionCode`. [Android app signing](https://developer.android.com/studio/publish/app-signing) · [Android versioning](https://developer.android.com/studio/publish/versioning)
- The owner holds the release key and keeps two encrypted backups, one in their password manager and one offline. The release workflow signs with a protected copy that nothing else can use.
- Soundfold Dev has its own package ID and key, so it installs beside stable. When developer verification applies to an unregistered Dev build, install it over USB with Android Debug Bridge (ADB). [Verification FAQ](https://developer.android.com/developer-verification/guides/faq)

#### Create the keys

The owner runs these commands in a private PowerShell window on Windows. Use `keytool` from the JDK or Android Studio. The commands use separate PKCS#12 files and certificates valid for about 50 years. Enter a different strong password for each file at the `keytool` prompts and save both passwords in the password manager. Keep the files outside the checkout and any synced folder. [JDK keytool reference](https://docs.oracle.com/en/java/javase/21/docs/specs/man/keytool.html)

```powershell
$keytool = 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
$signingDir = Join-Path $env:LOCALAPPDATA 'Soundfold\signing'
New-Item -ItemType Directory -Force -Path $signingDir | Out-Null

$releaseStore = Join-Path $signingDir 'soundfold-release.p12'
$devStore = Join-Path $signingDir 'soundfold-dev.p12'
if (!(Test-Path -LiteralPath $releaseStore)) {
    & $keytool -genkeypair -storetype PKCS12 -keystore $releaseStore `
        -alias soundfold-release -keyalg RSA -keysize 3072 -sigalg SHA256withRSA `
        -validity 18263 -dname 'CN=Soundfold'
    if ($LASTEXITCODE -ne 0) { throw 'Release key generation failed.' }
}
if (!(Test-Path -LiteralPath $devStore)) {
    & $keytool -genkeypair -storetype PKCS12 -keystore $devStore `
        -alias soundfold-dev -keyalg RSA -keysize 3072 -sigalg SHA256withRSA `
        -validity 18263 -dname 'CN=Soundfold Dev'
    if ($LASTEXITCODE -ne 0) { throw 'Dev key generation failed.' }
}

& $keytool -list -v -storetype PKCS12 -keystore $releaseStore -alias soundfold-release
& $keytool -list -v -storetype PKCS12 -keystore $devStore -alias soundfold-dev
```

Enter the saved password for each listing. Check that both entries say `PrivateKeyEntry`, that their SHA-256 certificate fingerprints differ, and that the expiration dates are about 50 years out. Record the **release certificate's SHA-256 fingerprint** in [the signing issue](https://github.com/Jcanotorr06/soundfold/issues/115). Compare that fingerprint with `apksigner verify --print-certs <apk>` when checking signed APKs. [Android apksigner reference](https://developer.android.com/tools/apksigner)

#### Back up and check the release key

Attach the encrypted `soundfold-release.p12` to the release entry in the password manager and copy it to an offline drive. Keep a separate offline recovery copy of the password so the offline backup can be opened if the vault is unavailable. Download the attachment into the private signing folder as `vault-restore.p12`. Run the block below once for that file and again for the file on the reconnected drive. Retrieve the password using the corresponding recovery method each time.

```powershell
$backup = Read-Host 'Full path to the restored vault file or offline copy'
& $keytool -list -v -storetype PKCS12 -keystore $backup -alias soundfold-release
if ($LASTEXITCODE -ne 0) { throw 'The backup could not be opened.' }

$request = Join-Path $signingDir 'backup-check.csr'
& $keytool -certreq -storetype PKCS12 -keystore $backup `
    -alias soundfold-release -file $request
if ($LASTEXITCODE -ne 0) { throw 'The backup could not sign the test request.' }
```

Check the displayed certificate fingerprint against the original for each copy. A successful request proves the restored private key can sign. Remove the test request and downloaded vault copy when finished, then disconnect the offline drive.

#### Prepare the workflow copies

Keep the encrypted workflow copies in the owner's custody until the [release workflow](https://github.com/Jcanotorr06/soundfold/issues/116) is ready and the repository supports protected GitHub Actions environments. A public repository or a private repository on a plan with environment secrets and branch restrictions can use this setup. [GitHub environment availability](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

- Use separate `android-release` and `android-dev` environments. Permit `main`, `release/*` and `hotfix/*` branch refs for `android-release`, and `develop` for `android-dev`. Any workflow on an allowed ref can request the environment. Use rulesets to restrict creation of those refs to the owner and give the owner control over which commits reach them. Review all workflow changes and the code they run before those changes reach an allowed ref. [GitHub deployment branch rules](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#deployment-branches-and-tags) · [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)
- Reference the environments only from their signing jobs. Give each signing job the unsigned APK from the build job and limit the signing job to signing and verifying it. Keep the release merge as the approval to publish and run the Dev signing job only on an owner's manual dispatch. Before provisioning the keys, use throwaway signing material to check that untrusted refs are denied, the Dev job can reach only its own environment, and unreviewed workflow changes cannot reach a branch allowed to sign.
- Store `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` as environment secrets in each environment. The owner enters the matching passwords directly in GitHub's environment settings. Run the following in the same private PowerShell window as the key creation commands to send each encrypted file straight to its environment as Base64. Keep both values out of repository-level secrets, the checkout and logs. [GitHub environment secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets#creating-secrets-for-an-environment)

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes($releaseStore)) |
    gh secret set ANDROID_KEYSTORE_BASE64 --env android-release --repo Jcanotorr06/soundfold
[Convert]::ToBase64String([IO.File]::ReadAllBytes($devStore)) |
    gh secret set ANDROID_KEYSTORE_BASE64 --env android-dev --repo Jcanotorr06/soundfold
```

## Windows

- **Getting the update.** The listener downloads the official installer and runs it.
- **Install guide.** It points to the official release and explains that SmartScreen may warn. If Windows blocks an unsigned installer, it says to wait for a signed build.
- **Signing.** The first public release [can ship unsigned](adr/0007-windows-distribution-and-updates.md). After it, apply for SignPath once Soundfold meets its [requirements](https://signpath.org/terms). Ship signed installers once the release workflow signs reliably and an upgrade from an unsigned build keeps the listener's settings. A new signing identity can still trigger warnings while it [builds reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

## Browser

The app is a folder of static files, served on localhost or at an HTTPS address. Neither needs Docker. The [browser setup guide](setup/browser.md) shows how to serve the build with support for saved links and reloads, and how to prepare both Sources.

When a newer version is available, Settings links to the new files and the deployment instructions. The [browser setup guide](setup/browser.md#update-the-app) explains how to replace the whole build at the same origin so browser storage stays available to the app.

### Setup verification

In December 2026, a production build served with Caddy 2.10.2 on Windows passed sign-in and streamed an MP3 Track, Book and Episode from localhost and from a separate HTTPS origin with a trusted local certificate. The checks used the [disposable Source fixtures](testing.md#sources), with Navidrome 0.65.0 and 0.66.0 and Audiobookshelf 3.0.0 and 3.0.1. They verified Audiobookshelf's refresh and a playback request using the new access token, and reloaded an Episode page at the same URL. See [the proxy settings and the version-specific findings](connecting-sources.md#server-access-from-the-browser-app).

Those checks passed in Chrome for Testing 158, 159 and 161, Edge 159, Playwright Firefox 162 and Playwright WebKit 27.2. Direct requests and browser reloads returned the app shell at each of the 17 production route patterns, including checks with Library and Search query strings. Switching Caddy to a fresh build directory at the same HTTPS address kept a copied asset reachable at its old URL and kept the remembered Source. About showed the new version after sign-in. Safari on Apple devices, the remaining supported browser versions and private-network permission prompts still need release verification.
