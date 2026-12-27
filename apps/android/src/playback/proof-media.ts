/** The tones that a build for the core checks or the playback proof has. */
export const proofMedia = {
  peakSample: 10_000,
  /** As long as the shared Player checks expect. */
  check: { file: "check.wav", frequency: 440, seconds: 60 },
  book: [
    { file: "book-1.wav", frequency: 220, seconds: 30 },
    { file: "book-2.wav", frequency: 330, seconds: 30 },
  ],
} as const;
