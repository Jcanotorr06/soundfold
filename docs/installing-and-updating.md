# Installing and updating

How each app reaches a listener, how it is signed, and how it learns about a newer version. Every app comes from [GitHub Releases](https://github.com/Jcanotorr06/soundfold/releases). How a release is made is in [Branches and releases](branching-and-releases.md#releasing).

An update never loses a Place, an unsent edit or a Download.

## Supported systems

| App | Runs on |
| --- | --- |
| Android phone and TV | Android 10 or later |
| Windows | Windows 11 |
| Browser | The current and previous major versions of Chrome, Edge, Firefox and Safari |

What has been confirmed, as of December 2026:

- **Browser.** The empty web app's build passed its [keyboard journey](testing.md#web-app) in Chromium 153 and 161, Firefox 155 and 162, WebKit 26.6 and 27.2, and Edge 159. WebKit stands in for Safari, which runs only on Apple devices. On Windows it has no key that reaches a link, so there the test moves focus to the link itself. In Safari, that key is Option+Tab unless the listener changes a setting. The tools allow older versions too: [Vite](https://vite.dev/guide/build#browser-compatibility) builds for Chrome and Edge 111, Firefox 114 and Safari 16.4, and [Tailwind](https://tailwindcss.com/docs/compatibility) needs Chrome 111, Firefox 128 and Safari 16.4.
- **Windows 11.** Electron [supports Windows 10 and later](https://github.com/electron/electron/blob/main/README.md#platform-support), on x64 and arm64. That comes from its documentation, and nothing has run in Electron yet.
- **Android.** The empty app installed, opened and passed its [journey](testing.md#android-app) on emulators with Android 10 and 17. With measuring code added, it also ran on a Pixel 9 with Android 17.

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

## Windows

- **Getting the update.** The listener downloads the official installer and runs it.
- **Install guide.** It points to the official release and explains that SmartScreen may warn. If Windows blocks an unsigned installer, it says to wait for a signed build.
- **Signing.** The first public release [can ship unsigned](adr/0007-windows-distribution-and-updates.md). After it, apply for SignPath once Soundfold meets its [requirements](https://signpath.org/terms). Ship signed installers once the release workflow signs reliably and an upgrade from an unsigned build keeps the listener's settings. A new signing identity can still trigger warnings while it [builds reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

## Browser

The app is a folder of static files, served on localhost or at an HTTPS address. Neither needs Docker. The [servers need some setup](connecting-sources.md#server-access-from-the-browser-app) before a browser can reach them.

Settings shows the running version. When a newer one is available, it links to the new files and the deployment instructions. Whoever hosts Soundfold replaces the entire build at the same address. Open tabs keep running, and listeners reload when convenient.
