import { type CoverPixels, type Light, lightFromCover } from "./cover-light.ts";
import type { Palette, Theme } from "./tokens.ts";

export interface CoverSource {
  /** Stays the same while the picture does. A server may put a new password salt in every address. */
  readonly id: string;
  readonly address: string;
}

/** What a cover gives a screen, with the addresses of its background and of the glow behind it. */
interface LitScreen {
  readonly colors: Palette;
  readonly backdrop: string | undefined;
  readonly glow: string | undefined;
}
export type LitScreens = Record<Theme, LitScreen>;

// Browsers and Android's Hermes both have it, but this package uses the types of neither.
declare const btoa: (bytes: string) => string;

/** An address that holds the image itself. */
export const pngAddress = (png: Uint8Array) =>
  `data:image/png;base64,${btoa(Array.from(png, (byte) => String.fromCharCode(byte)).join(""))}`;

const toScreen = ({ colors, backdrop, glow }: Light): LitScreen => ({
  colors,
  backdrop: backdrop && pngAddress(backdrop),
  glow: glow && pngAddress(glow),
});
const toScreens = ({ light, dark }: Record<Theme, Light>): LitScreens => ({
  light: toScreen(light),
  dark: toScreen(dark),
});

/** For a screen with no cover, or with one whose colors can't be read. */
export const unlit = toScreens(lightFromCover(undefined));

/**
 * Gives the light of a cover, or the base palette if `read` can't get its pixels. Each cover is read
 * and blurred once, and the last `most` of them are kept, at about 10 KB each.
 */
export function litScreens(read: (address: string) => Promise<CoverPixels>, most = 200) {
  const kept = new Map<string, Promise<LitScreens>>();
  return ({ id, address }: CoverSource): Promise<LitScreens> => {
    const screens =
      kept.get(id) ??
      read(address).then(
        (pixels) => toScreens(lightFromCover(pixels)),
        () => {
          // The server may only be out of reach, so read it again next time.
          kept.delete(id);
          return unlit;
        },
      );
    // A map keeps its order, so putting the cover back makes it the newest.
    kept.delete(id);
    kept.set(id, screens);
    const [oldest] = kept.keys();
    if (kept.size > most && oldest !== undefined) kept.delete(oldest);
    return screens;
  };
}
