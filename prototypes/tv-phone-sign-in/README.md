# Phone-assisted sign-in on Android TV

Throwaway prototype for [Phone-assisted sign-in on Android TV](https://github.com/Jcanotorr06/soundfold/issues/43). Can a listener sign in to both Sources on a real TV, in one pass from the phone, and recover when one Source fails?

The TV’s **Connect a Source** screen offers **Connect with phone** and **Enter details on TV**. Both use the same Source sign-in checks. After a phone transfer, the TV reports the result for each Source. A failed Source can be retried with a fresh QR code. The result for the other Source remains visible.

## Run on a phone and TV

1. Run `npm ci` once, then `npm run apk` in this directory. The script uses the local Android SDK and builds one APK for both devices. The APK is at `android/app/build/outputs/apk/release/app-release.apk`.
2. Run `docker compose up -d --pull never` and `node prepare-sources.mjs`. Use the disposable account details in `test-accounts.local.json`. The setup also checks sign-in with both Navidrome methods and with Audiobookshelf directly from the PC.
3. Install the APK on both devices with `adb -s DEVICE install -r android/app/build/outputs/apk/release/app-release.apk`. Connect both devices to the same local network.
4. On the TV’s ADB connection, run `adb -s TV reverse tcp:14533 tcp:14533` and `adb -s TV reverse tcp:14378 tcp:14378`. The Sources use these two loopback addresses. The phone and TV exchange the pairing data directly over the local network.
5. Open **Soundfold TV Sign-in Prototype** on both devices. Choose **Connect with phone** on TV, use **Scan TV code** on the phone, select Sources, enter the disposable details and choose **Approve and send**.

For an emulator without Android TV, set `EXPO_PUBLIC_TV_SIGN_IN_TEST_AS_TV=1` before building to exercise the TV screen. Build with that variable unset for the phone and TV trial.

Run `docker compose down` after the trial. It removes the disposable containers and their in-memory accounts. Remove the TV’s two reverse rules with `adb -s TV reverse --remove tcp:14533` and `adb -s TV reverse --remove tcp:14378`.

## Physical trial

| Try | Observe on TV |
| --- | --- |
| Send the TV’s Navidrome API key and the Audiobookshelf password together. | Both Sources say **Connected**. |
| Start a new code and send the Navidrome account name and password. | Navidrome says **Connected**. |
| Send a correct Navidrome sign-in and an incorrect Audiobookshelf password. Retry Audiobookshelf alone. | Navidrome stays connected. Audiobookshelf offers to retry, then connects with the correct details. |
| Scan a code, cancel on the TV, then approve on the phone. Repeat after the two-minute expiration. | The old approvals fail. A new code allows another attempt. |
| Use **Enter details on TV** with the remote and go Back. | Manual entry works and Back returns to **Connect a Source**. |

Record camera pickup from the usual viewing distance and whether the prompts and retries made sense with the remote. Review the decoded QR and the app’s diagnostic output without publishing live pairing codes or the disposable credentials. The owner decides whether the results are enough to include QR setup in the TV release.

## The transfer

The QR code contains the TV’s local endpoint, a SHA-256 fingerprint of its temporary TLS certificate, and a one-time random pairing token. Android TLS proves that the TV holds the certificate’s private key. The phone verifies the fingerprint before it sends the token and the selected Source details. Cancellation and expiration close the listener. After the first accepted transfer, the TV closes it and deletes the temporary key. The app reports only per-Source outcomes. Source requests stay on the ADB-forwarded loopback connections, and sessions are discarded after verification. The prototype uses local IPv4 and test accounts only.
