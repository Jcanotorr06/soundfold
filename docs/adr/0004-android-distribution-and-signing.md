# Android distribution and signing

Soundfold distributes its Android APKs through GitHub Releases, for both phone and car, and the owner completes Google's full developer verification before the first public one. Google is extending verification to apps installed outside the Play Store, and registration lets listeners keep installing and updating official APKs with Android's standard prompts.

Stable APKs and release candidates share one package ID and signing key, so the owner can test an upgrade in place with real app data. The owner holds that key.

## Considered options

- **Google's free developer account:** rejected because it stops at 50 authorized devices.
- **A public Play Store listing:** out of scope for v1.

## Consequences

- Android Auto runs an app from outside the Play Store only after the listener turns on its developer mode and **Unknown sources**, so the car release needs a setup guide.
- Losing every copy of the signing key means every listener has to uninstall and reinstall.
- Installing a release candidate replaces the stable app on that device.

The [installing and updating guide](../installing-and-updating.md#android) records the steps.
