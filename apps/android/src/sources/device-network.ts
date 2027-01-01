import { makeFetchNetwork } from "@soundfold/core";
import { isDeviceOnline } from "../playback/android-player.ts";
import { deviceFetch } from "./device-fetch.ts";

export const deviceNetwork = makeFetchNetwork(
  (address, options) => {
    const controller = new AbortController();
    return {
      response: deviceFetch(address, { ...options, signal: controller.signal }),
      cancel: () => controller.abort(),
    };
  },
  (cause) => {
    // Expo surfaces the platform's certificate error in the rejected fetch. Keep only its category.
    if (
      cause instanceof Error &&
      /certificate|certpathvalidator|trust anchor|hostname .+ not verified/iu.test(cause.message)
    ) {
      return "untrusted-certificate";
    }
    return isDeviceOnline() ? "unreachable" : "offline";
  },
  (address) => new WebSocket(address),
);
