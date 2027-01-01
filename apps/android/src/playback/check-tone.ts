/** The tone that a build for the core checks has, as long as the shared Player checks expect. */
export const checkTone = {
  file: "check.wav",
  folder: "playback-checks",
  frequency: 440,
  seconds: 60,
  peakSample: 10_000,
} as const;
