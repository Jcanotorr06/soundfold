import type { PlayerSnapshot, RemoteCommand } from "@soundfold/core";
import * as Redacted from "effect/Redacted";

/**
 * Media keys, headset buttons and the browser's own controls. The browser sends them all here once
 * something has played.
 */
export function openMediaControls(press: (command: RemoteCommand) => void) {
  // Playwright's WebKit for Windows has none.
  const session = "mediaSession" in navigator ? navigator.mediaSession : undefined;
  const buttons: ReadonlyArray<readonly [MediaSessionAction, MediaSessionActionHandler]> = [
    ["play", () => press({ type: "play" })],
    ["pause", () => press({ type: "pause" })],
    ["nexttrack", () => press({ type: "next" })],
    ["previoustrack", () => press({ type: "previous" })],
    ["seekto", ({ seekTime }) => press({ type: "seek", positionSeconds: seekTime ?? 0 })],
  ];
  /** Beside next and previous in music, they would only be in the way. */
  const skipButtons: typeof buttons = [
    ["seekbackward", () => press({ type: "skip-back" })],
    ["seekforward", () => press({ type: "skip-forward" })],
  ];
  for (const [action, handler] of buttons) session?.setActionHandler(action, handler);
  let shown: PlayerSnapshot | undefined;

  return {
    show: (state: PlayerSnapshot) => {
      if (!session) return;
      const { item, status, positionSeconds, speed } = state;
      const isPlaying = status === "playing" || status === "reconnecting";
      if (item !== shown?.item) {
        const artwork = item?.cover ? [{ src: Redacted.value(item.cover) }] : [];
        session.metadata = item
          ? new MediaMetadata({ title: item.title, artist: item.secondLine ?? "", artwork })
          : null;
      }
      if (item?.medium !== shown?.item?.medium) {
        const isSpoken = item !== undefined && item.medium !== "music";
        for (const [action, handler] of skipButtons)
          session.setActionHandler(action, isSpoken ? handler : null);
      }
      session.playbackState = item ? (isPlaying ? "playing" : "paused") : "none";
      if (item) {
        session.setPositionState({
          duration: item.durationSeconds,
          position: positionSeconds,
          playbackRate: speed,
        });
      }
      shown = state;
    },
    close: () => {
      if (!session) return;
      session.metadata = null;
      session.playbackState = "none";
      for (const [action] of [...buttons, ...skipButtons]) session.setActionHandler(action, null);
    },
  };
}
