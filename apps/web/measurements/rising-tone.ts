import { flacOf } from "../journeys/made-up-audio.ts";
import type { Rising } from "../journeys/recorded-sound.ts";

const RATE = 16_000;
export const RISING_SECONDS = 60;
export const rising: Rising = { lowest: 400, rise: 20 };

export const risingFlac = () =>
  flacOf(
    Int16Array.from({ length: RISING_SECONDS * RATE }, (_, index) => {
      const at = index / RATE;
      const waves = rising.lowest * at + (rising.rise / 2) * at * at;
      return Math.round(16_384 * Math.sin(2 * Math.PI * waves));
    }),
    RATE,
  );
