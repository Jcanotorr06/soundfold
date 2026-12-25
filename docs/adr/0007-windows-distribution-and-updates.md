# Windows distribution and updates

Soundfold distributes Windows installers through GitHub Releases, and the first public one can ship unsigned. SignPath signs open-source projects for free, but only once they have released something, so waiting for a signature would block the release that makes one possible.

Updates are a notice with a link, and the listener runs the installer. The app never needs GitHub credentials, even while the repository is private. [Electron Builder private update requirements](https://www.electron.build/docs/features/auto-update/#private-github-update-repo)

## Considered options

- **Azure's low-cost signing:** accepts individuals only in the US and Canada.

## Consequences

- Windows may warn about the installer or block it. Signing doesn't stop the warnings at first, because a new identity has to build reputation.
- Moving to signed installers needs a test that an upgrade from an unsigned one keeps the listener's settings.

The [installing and updating guide](../installing-and-updating.md#windows) records the steps.
