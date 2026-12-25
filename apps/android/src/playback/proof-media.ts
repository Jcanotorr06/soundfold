export const proofMedia = {
  peakSample: 10_000,
  track: { file: "track.wav", frequency: 440, seconds: 12 },
  book: [
    { file: "book-1.wav", frequency: 220, seconds: 30 },
    { file: "book-2.wav", frequency: 330, seconds: 30 },
  ],
} as const;
