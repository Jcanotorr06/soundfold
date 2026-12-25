# Prototype: does Effect keep running with the screen locked?

Throwaway code for issue #73. Never merge it. It runs a long Effect program (a tick every 2 s, each with a request, retries and time limits) and measures it with the screen locked. It also shows plurals, start-up times, and what Hermes lacks.

`modules/lock-probe` holds a foreground service that keeps JavaScript running, as playback will.

## Run it on the phone

1. Build the app from `apps/android`: `npx expo prebuild --platform android --clean`, then `./gradlew :app:assembleRelease` in `android/`. Install the APK with `adb install -r`.
2. Allow the probe to show notifications, and put the phone on the same network as this PC.
3. Start the server: `node probe-tools/server.mjs probe.log`.
4. Run `LOG=probe.log bash probe-tools/lock-test.sh <device> <a name> 1 <this PC's address, without a port> 600`. Use `0` in place of `1` to run without the service.
5. Open `sfprobe://probe` to see the plurals and start-up times.

## Over wireless debugging

adb may drop while the phone sleeps, so let the phone run the steps itself:

1. `adb push probe-tools/on-phone.sh /data/local/tmp/`
2. `adb shell "nohup sh /data/local/tmp/on-phone.sh <a name> 1 <this PC's address> 600 > /dev/null 2>&1 &"`
3. Read `/data/local/tmp/<a name>.txt` when it ends with "finished", then run `node probe-tools/summary.mjs <log> <a name>`.

If Windows blocks the server, `tailscale serve --bg --tcp 8099 tcp://localhost:8099` lets a phone on the same Tailscale network reach it. `tailscale serve --tcp=8099 off` undoes only that.
